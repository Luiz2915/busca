// Orquestrador: interpreta → resolve local → consulta todas as fontes em paralelo → consolida →
// enriquece → filtra → pontua → salva. Emite eventos de progresso (SSE) a cada etapa.
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { getDb, tx } from '../db/index.js';
import { activeConnectors, instantiate } from '../connectors/registry.js';
import { recordUsage, audit } from '../services/audit.js';
import { upsertCompany } from '../services/companies.js';
import { parseQuery } from './parser.js';
import { resolveLocation } from './location.js';
import { dedupe, mergeTwo, finalize } from './merge.js';
import { inLocation, passesFilters, score, suppressionFilter } from './filters.js';
import { similarity, norm } from '../core/text.js';
import { flags } from '../core/model.js';

const jobs = new Map(); // buscas em andamento ou recentes (para SSE)
const CNPJ_ORDER = ['receita_local', 'brasilapi_cnpj', 'cnpj_ws'];

export const getJob = (id) => jobs.get(id);

export class SearchJob extends EventEmitter {
  constructor({ orgId, userId, text, overrides = {}, sources, limit = 50000, enrich = true, fetchImpl }) {
    super();
    this.setMaxListeners(50);
    this.id = randomUUID();
    this.orgId = orgId;
    this.userId = userId;
    this.text = text || '';
    this.overrides = overrides;
    this.onlySources = sources;
    this.limit = Math.min(Number(limit) || 50000, 50000); // sem limite prático: traz tudo que as fontes devolverem
    this.enrichEnabled = enrich !== false;
    this.fetchImpl = fetchImpl;
    this.status = 'pending';
    this.stats = { sources: {}, raw: 0, merged: 0, afterFilters: 0, enrichment: {}, warnings: [] };
    this.events = [];
    this.results = [];
    this.ctrl = new AbortController();
    jobs.set(this.id, this);
    setTimeout(() => jobs.delete(this.id), 30 * 60e3).unref?.();
  }

  emitEv(type, data) {
    const ev = { type, data, t: Date.now() };
    this.events.push(ev);
    this.emit('event', ev);
  }

  cancel() { this.ctrl.abort(new Error('cancelado')); }

  conn(id) { return instantiate(this.orgId, id, { signal: this.ctrl.signal, fetchImpl: this.fetchImpl }); }

  async timed(id, fn) {
    const t0 = performance.now();
    let timer;
    try {
      const r = await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('Tempo limite da fonte excedido')), config.connectorTimeoutMs); })]);
      return { ok: true, value: r, ms: performance.now() - t0 };
    } catch (e) {
      return { ok: false, error: e, ms: performance.now() - t0 };
    } finally { clearTimeout(timer); }
  }

  async run() {
    const db = getDb();
    try {
      this.status = 'running';
      this.query = parseQuery(this.text, this.overrides);
      const q = this.query;
      await db.run('INSERT INTO searches (id, org_id, user_id, query_text, query_json, status) VALUES (?, ?, ?, ?, ?, ?)',
        this.id, this.orgId, this.userId ?? null, this.text, JSON.stringify(q), 'running');
      this.emitEv('parsed', { query: q });

      let companies = [];
      if (q.cnpj) {
        companies = await this.cnpjLookup(q.cnpj);
        this.loc = null;
      } else {
        this.loc = await resolveLocation(this.orgId, q.location, { signal: this.ctrl.signal });
        this.stats.warnings.push(...this.loc.warnings);
        this.emitEv('location', { location: this.loc });
        const raw = await this.fanOut(q, this.loc);
        this.stats.raw = raw.length;
        companies = dedupe(raw);
      }
      this.stats.merged = companies.length;
      this.emitEv('merged', { count: companies.length });

      // filtro de local + filtros que o enriquecimento não altera
      companies = companies.filter((c) => inLocation(c, this.loc) && passesFilters(c, q.filters, { phase: 'pre' }));
      if (this.enrichEnabled && !this.ctrl.signal.aborted) companies = await this.enrich(companies, q);
      const sup = await suppressionFilter(this.orgId);
      companies = companies.map(sup).filter(Boolean).filter((c) => passesFilters(c, q.filters));
      this.stats.afterFilters = companies.length;
      for (const c of companies) c.score = score(c, q);
      // automático: quem dá para chamar no WhatsApp/telefone vem primeiro, depois pela pontuação
      const reach = (c) => (c.phones.some((p) => p.whatsapp) ? 2 : c.phones.length ? 1 : 0);
      companies.sort((a, b) => reach(b) - reach(a) || b.score - a.score);
      companies = companies.slice(0, this.limit);

      // persistência
      await tx(async (t) => {
        for (let i = 0; i < companies.length; i++) {
          const c = companies[i];
          c.id = await upsertCompany(this.orgId, c, t);
          await t.run('INSERT OR REPLACE INTO search_results (search_id, company_id, rank, score) VALUES (?, ?, ?, ?)', this.id, c.id, i, c.score);
        }
      });
      // não guarda a lista na memória do processo: a leitura vem do banco (searchSnapshot)
      this.results = companies.length > 2000 ? [] : companies.map((c) => ({ ...c, flags: flags(c) }));
      this.resultCount = companies.length;
      this.status = this.ctrl.signal.aborted ? 'cancelled' : 'done';
      await db.run("UPDATE searches SET status = ?, stats_json = ?, result_count = ?, finished_at = datetime('now') WHERE id = ?",
        this.status, JSON.stringify({ ...this.stats, location: this.loc }), companies.length, this.id);
      audit(this.orgId, this.userId, 'search.run', { id: this.id, text: this.text, results: companies.length });
      this.emitEv('done', { count: companies.length, stats: this.stats });
    } catch (e) {
      console.error('[search]', e);
      this.status = 'error';
      this.error = e.message;
      await db.run("UPDATE searches SET status = 'error', stats_json = ?, finished_at = datetime('now') WHERE id = ?", JSON.stringify({ ...this.stats, error: e.message }), this.id);
      this.emitEv('error', { message: e.message });
    }
    return this;
  }

  /** Consulta todas as fontes de busca ativas em paralelo. */
  async fanOut(q, loc) {
    const list = await activeConnectors(this.orgId, 'search', this.onlySources);
    if (!list.length) this.stats.warnings.push('Nenhuma fonte de busca ativa e configurada. Ative fontes em "Fontes de dados".');
    const all = [];
    await Promise.all(list.map(async (c) => {
      this.stats.sources[c.id] = { name: c.name, status: 'running' };
      this.emitEv('source', { id: c.id, name: c.name, status: 'running' });
      // Fontes de mapa/redes que fazem uma consulta por vez: repete com as frases do segmento
      // (ex.: "costureira", "ateliê de costura", "ajustes de roupas") e junta tudo.
      const phrases = !q.name && q.segment?.queries?.length && !c.handlesPhrases && ['maps', 'social'].includes(c.category) ? q.segment.queries.slice(0, 3) : null;
      const r = await this.timed(c.id, async () => {
        if (!phrases) return (await this.conn(c.id)).search(q, loc, { limit: this.limit });
        const conn = await this.conn(c.id), acc = [];
        for (const ph of phrases) acc.push(...await conn.search({ ...q, terms: ph }, loc, { limit: this.limit }));
        return acc;
      });
      const st = r.ok
        ? { name: c.name, status: 'ok', count: r.value.length, ms: Math.round(r.ms) }
        : { name: c.name, status: ['needs_location', 'needs_terms', 'not_configured'].includes(r.error.code) ? 'skipped' : 'error', error: r.error.message, ms: Math.round(r.ms) };
      this.stats.sources[c.id] = st;
      recordUsage(this.orgId, c.id, { results: st.count || 0, ok: r.ok, ms: r.ms });
      if (r.ok) all.push(...r.value);
      this.emitEv('source', { id: c.id, ...st });
    }));
    return all;
  }

  async cnpjLookup(cnpj) {
    const list = (await activeConnectors(this.orgId, 'cnpj')).sort((a, b) => (CNPJ_ORDER.indexOf(a.id) + 99) % 99 - (CNPJ_ORDER.indexOf(b.id) + 99) % 99);
    let found = null;
    for (const c of list) {
      this.emitEv('source', { id: c.id, name: c.name, status: 'running' });
      const r = await this.timed(c.id, async () => (await this.conn(c.id)).lookupCnpj(cnpj));
      const st = r.ok ? { name: c.name, status: 'ok', count: r.value ? 1 : 0, ms: Math.round(r.ms) } : { name: c.name, status: 'error', error: r.error.message, ms: Math.round(r.ms) };
      this.stats.sources[c.id] = st;
      this.emitEv('source', { id: c.id, ...st });
      recordUsage(this.orgId, c.id, { results: st.count || 0, ok: r.ok, ms: r.ms });
      if (r.ok && r.value) { found = found ? mergeTwo(found, r.value) : r.value; if (found.phones.length && found.emails.length) break; }
    }
    return found ? [finalize(found)] : [];
  }

  /** Enriquecimento: CNPJ por nome na base local, consulta cadastral, site institucional e Instagram. */
  async enrich(companies, q) {
    const active = new Set((await activeConnectors(this.orgId, 'enrich')).map((c) => c.id));
    const st = this.stats.enrichment;
    const needsContact = (c) => !c.emails.length || !Object.keys(c.socials).length || !c.phones.some((p) => p.whatsapp === 'confirmed');

    // 1. CNPJ por correspondência de nome + cidade na base local da Receita
    if (active.has('receita_local')) {
      const rl = await this.conn('receita_local');
      if (rl.available()) {
        let n = 0;
        for (const c of companies.filter((x) => !x.cnpj && x.address.city).slice(0, 300)) {
          try {
            const cands = await rl.search({ name: c.name, filters: {} }, { city: c.address.city, state: c.address.state }, { limit: 5 });
            const best = cands.map((x) => ({ x, s: Math.max(similarity(x.name, c.name), similarity(x.legal_name || '', c.name)) })).sort((a, b) => b.s - a.s)[0];
            const phoneMatch = best && best.x.phones.some((p) => c.phones.some((cp) => cp.e164 === p.e164));
            if (best && (best.s >= 0.88 || (best.s >= 0.6 && phoneMatch)) && (!c.address.district || !best.x.address.district || norm(best.x.address.district) === norm(c.address.district) || phoneMatch)) {
              Object.assign(c, finalize(mergeTwo(c, best.x)));
              n++;
            }
          } catch { /* ignora */ }
        }
        st.cnpj_match = n;
      }
    }

    const run = async (id, items, max) => {
      if (!active.has(id) || !items.length) return;
      const conn = await this.conn(id);
      const queue = items.slice(0, max);
      let ok = 0, fail = 0;
      this.emitEv('enrich', { id, status: 'running', total: queue.length });
      const worker = async () => {
        while (queue.length && !this.ctrl.signal.aborted) {
          const c = queue.shift();
          const r = await this.timed(id, () => conn.enrich(c));
          if (r.ok && r.value) { Object.assign(c, finalize(mergeTwo(c, r.value))); ok++; } else if (!r.ok) fail++;
        }
      };
      await Promise.all(Array.from({ length: config.crawler.concurrency }, worker));
      st[id] = { enriched: ok, failed: fail };
      recordUsage(this.orgId, id, { calls: ok + fail, results: ok, ok: fail === 0 });
      this.emitEv('enrich', { id, status: 'done', enriched: ok, failed: fail });
    };

    // 2. Sites institucionais
    if (config.crawler.enabled) await run('website_crawler', companies.filter((c) => c.website && needsContact(c)), config.crawler.maxSitesPerSearch);
    // 3. Instagram (contas profissionais)
    await run('instagram_graph', companies.filter((c) => c.socials.instagram && needsContact(c)), 40);
    // 4. Consulta cadastral (depois do site, que pode revelar o CNPJ) para quem tem CNPJ mas não tem dados da Receita
    const cnpjSource = ['brasilapi_cnpj', 'cnpj_ws'].find((id) => active.has(id));
    if (cnpjSource) await run(cnpjSource, companies.filter((c) => c.cnpj && !c.sources.some((s) => ['receita_local', 'brasilapi_cnpj', 'cnpj_ws'].includes(s.connector))), 30);
    return companies;
  }
}

export function startSearch(opts) {
  const job = new SearchJob(opts);
  setImmediate(() => job.run());
  return job;
}

// Versão enxuta para a tabela (o detalhe completo vem de /api/companies/:id); full=true para exportar
const slim = (c) => ({
  id: c.id, name: c.name, legal_name: c.legal_name, cnpj: c.cnpj, categories: (c.categories || []).slice(0, 2),
  phones: c.phones.map(({ e164, display, type, whatsapp }) => ({ e164, display, type, whatsapp })),
  emails: c.emails.map(({ value }) => ({ value })), website: c.website,
  socials: Object.fromEntries(Object.entries(c.socials || {}).map(([k, v]) => [k, { handle: v.handle, url: v.url }])),
  address: { district: c.address?.district, city: c.address?.city, state: c.address?.state },
  rating: c.rating, reviews_count: c.reviews_count, lat: c.lat, lng: c.lng,
  sources: [...new Set(c.sources.map((x) => x.connector))].map((connector) => ({ connector })), score: c.score, flags: c.flags,
});

export async function searchSnapshot(orgId, id, { full = false } = {}) {
  const db = getDb();
  const job = jobs.get(id);
  if (job && job.orgId === orgId && (job.status === 'running' || job.status === 'pending')) {
    return { id, status: job.status, query: job.query, stats: job.stats, location: job.loc, results: [], events: job.events };
  }
  const s = await db.get('SELECT * FROM searches WHERE id = ? AND org_id = ?', id, orgId);
  if (!s) return null;
  const rows = await db.all(`SELECT c.id, c.data_json, r.score FROM search_results r JOIN companies c ON c.id = r.company_id WHERE r.search_id = ? ORDER BY r.rank`, id);
  const stats = JSON.parse(s.stats_json || '{}');
  const sup = await suppressionFilter(orgId);
  const qf = JSON.parse(s.query_json).filters || {};
  const results = [];
  for (const r of rows) {
    const c = sup(JSON.parse(r.data_json));
    if (!c || !passesFilters(c, qf)) continue;
    const item = { id: r.id, ...c, score: r.score, flags: flags(c) };
    results.push(full ? item : slim(item));
  }
  return {
    id, status: s.status, text: s.query_text, query: JSON.parse(s.query_json), stats, location: stats.location || null,
    created_at: s.created_at, finished_at: s.finished_at, results,
  };
}
