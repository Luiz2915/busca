import { Router, HttpError, readBody, send, sse } from '../http/server-kit.js';
import { getDb, json } from '../db/index.js';
import * as auth from '../auth/index.js';
import { listConnectors, updateConnectorSettings, instantiate, loadConnectors, connectorLoadErrors } from '../connectors/registry.js';
import { parseQuery } from '../search/parser.js';
import { publicTaxonomy } from '../search/taxonomy.js';
import { startSearch, getJob, searchSnapshot } from '../search/orchestrator.js';
import { getCompany, saveCompanyData } from '../services/companies.js';
import { mergeTwo, finalize } from '../search/merge.js';
import { flags } from '../core/model.js';
import * as lists from '../services/lists.js';
import { audit } from '../services/audit.js';
import * as messages from '../services/messages.js';
import { normalizePhone } from '../core/phone.js';
import { getRfDb, rfStatus } from '../db/rf.js';
import { onlyDigits, domainOf } from '../core/text.js';

export const router = new Router();
const PUBLIC = new Set(['POST /api/auth/register', 'POST /api/auth/login', 'GET /api/health', 'GET /api/health/receita']);

export async function handleApi(req, res, url) {
  const m = router.match(req.method, url.pathname);
  if (!m) throw new HttpError(404, 'Rota não encontrada');
  const ctx = { req, res, url, params: m.params, query: Object.fromEntries(url.searchParams) };
  if (!PUBLIC.has(`${req.method} ${url.pathname}`)) {
    ctx.user = await auth.authenticate(req);
    if (!ctx.user) throw new HttpError(401, 'Faça login para continuar');
    // proteção CSRF para sessões por cookie: exige cabeçalho próprio em métodos que alteram estado
    if (ctx.user.via !== 'api_key' && req.method !== 'GET' && req.headers['x-requested-with'] !== 'busca') throw new HttpError(403, 'Cabeçalho X-Requested-With ausente');
  }
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) ctx.body = await readBody(req);
  for (const h of m.route.handlers) {
    const r = await h(ctx);
    if (res.headersSent || res.writableEnded) return;
    if (r !== undefined) return send(res, 200, r);
  }
}

const admin = ({ user }) => { if (user.role !== 'admin') throw new HttpError(403, 'Apenas administradores'); };
const intParam = (v) => { const n = Number(v); if (!Number.isInteger(n)) throw new HttpError(400, 'ID inválido'); return n; };

// ───────── Saúde e autenticação ─────────
router.get('/api/health', () => ({ ok: true, version: '1.0.0', time: new Date().toISOString() }));
// Diagnóstico agregado da base da Receita (só contagens, nenhum dado pessoal)
router.get('/api/health/receita', async ({ query }) => {
  const d = getRfDb();
  if (!d) return rfStatus();
  const uf = String(query.uf || 'GO').toUpperCase().slice(0, 2);
  const q1 = (sql, ...a) => { try { return d.prepare(sql).all(...a); } catch (e) { return [{ erro: e.message }]; } };
  return {
    status: rfStatus(),
    porUf: q1('SELECT uf, count(*) n FROM rf_estabelecimentos GROUP BY uf ORDER BY n DESC LIMIT 5'),
    situacoes: q1('SELECT situacao, count(*) n FROM rf_estabelecimentos GROUP BY situacao ORDER BY n DESC LIMIT 5'),
    municipiosTop: q1('SELECT municipio_nome, municipio_rf, count(*) n FROM rf_estabelecimentos WHERE uf = ? GROUP BY municipio_nome, municipio_rf ORDER BY n DESC LIMIT 8', uf),
    semMunicipio: q1('SELECT count(*) n FROM rf_estabelecimentos WHERE municipio_nome IS NULL'),
    costura: q1("SELECT cnae_principal, count(*) n FROM rf_estabelecimentos WHERE uf = ? AND cnae_principal LIKE '14126%' GROUP BY cnae_principal", uf),
    testeCostureiraGoiania: await (async () => {
      try {
        const c = await instantiate(null, 'receita_local');
        const q = parseQuery('Costureira', { segment: 'costureira', location: { city: 'Goiânia' } });
        const r = await c.search(q, { city: 'Goiânia', state: 'GO' }, { limit: 1000 });
        return { encontrados: r.length, comTelefone: r.filter((x) => x.phones.length).length, cnaes: q.segment?.cnae };
      } catch (e) { return { erro: e.message }; }
    })(),
    exemploLinha: q1('SELECT cnae_principal, situacao, uf, municipio_rf, municipio_nome, length(telefone1) tel_len, bairro IS NOT NULL tem_bairro FROM rf_estabelecimentos LIMIT 3'),
  };
});

router.post('/api/auth/register', async ({ body, res }) => {
  const u = await auth.register(body);
  const s = await auth.createSession({ ...u });
  send(res, 201, { user: s.user }, { 'Set-Cookie': auth.sessionCookie(s.token, s.expires) });
});
router.post('/api/auth/login', async ({ body, res }) => {
  const s = await auth.login(body);
  send(res, 200, { user: s.user }, { 'Set-Cookie': auth.sessionCookie(s.token, s.expires) });
});
router.post('/api/auth/logout', async ({ req, res }) => { await auth.logout(req); send(res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookie() }); });
router.get('/api/me', async ({ user }) => {
  const db = getDb();
  const org = await db.get('SELECT * FROM orgs WHERE id = ?', user.org_id);
  const used = (await db.get("SELECT count(*) n FROM searches WHERE org_id = ? AND created_at >= date('now', 'start of month')", user.org_id)).n;
  return { user, org: { id: org.id, name: org.name, monthly_search_limit: org.monthly_search_limit, searches_this_month: used } };
});

// ───────── Chaves de API ─────────
router.get('/api/api-keys', ({ user }) => getDb().all('SELECT id, name, prefix, last_used_at, created_at FROM api_keys WHERE org_id = ?', user.org_id));
router.post('/api/api-keys', async ({ user, body }) => ({ key: await auth.createApiKey(user, body.name), note: 'Guarde esta chave: ela não será exibida novamente.' }));
router.delete('/api/api-keys/:id', async ({ user, params }) => { await getDb().run('DELETE FROM api_keys WHERE id = ? AND org_id = ?', intParam(params.id), user.org_id); return { ok: true }; });

// ───────── Conectores (fontes de dados) ─────────
router.get('/api/connectors', async ({ user }) => ({ connectors: await listConnectors(user.org_id), loadErrors: connectorLoadErrors() }));
router.put('/api/connectors/:id', admin, async ({ user, params, body }) => {
  const r = await updateConnectorSettings(user.org_id, params.id, body);
  if (!r) throw new HttpError(404, 'Conector não encontrado');
  await audit(user.org_id, user.id, 'connector.update', { id: params.id, enabled: body.enabled, credentials: body.credentials ? Object.keys(body.credentials) : undefined });
  return r;
});
router.post('/api/connectors/:id/test', admin, async ({ user, params }) => {
  const c = await instantiate(user.org_id, params.id);
  if (!c) throw new HttpError(404, 'Conector não encontrado');
  try { return await c.test(); } catch (e) { return { ok: false, message: e.message }; }
});
router.post('/api/connectors/reload', admin, async ({ user }) => {
  const r = await loadConnectors();
  await audit(user.org_id, user.id, 'connector.reload', r);
  return r;
});

// ───────── Pesquisa ─────────
router.get('/api/taxonomy', () => publicTaxonomy());
router.post('/api/parse', ({ body }) => parseQuery(body.q || '', body.overrides || {}));

router.post('/api/searches', async ({ user, body, res, query }) => {
  const db = getDb();
  const org = await db.get('SELECT monthly_search_limit FROM orgs WHERE id = ?', user.org_id);
  const used = (await db.get("SELECT count(*) n FROM searches WHERE org_id = ? AND created_at >= date('now', 'start of month')", user.org_id)).n;
  if (used >= org.monthly_search_limit) throw new HttpError(429, 'Limite mensal de pesquisas atingido');
  if (!body.q?.trim() && !body.overrides) throw new HttpError(400, 'Digite o que deseja pesquisar');
  const job = startSearch({ orgId: user.org_id, userId: user.id, text: body.q || '', overrides: body.overrides, sources: body.sources, limit: body.limit, enrich: body.enrich });
  if (query.wait === 'true' || body.wait) {
    await new Promise((r) => job.on('event', (ev) => (ev.type === 'done' || ev.type === 'error') && r()));
    return send(res, 200, await searchSnapshot(user.org_id, job.id));
  }
  send(res, 202, { id: job.id, status: job.status });
});
router.get('/api/searches', ({ user, query }) => getDb().all(`SELECT id, query_text, status, result_count, created_at, finished_at FROM searches
  WHERE org_id = ? ORDER BY created_at DESC LIMIT ?`, user.org_id, Math.min(Number(query.limit) || 50, 200)));
router.get('/api/searches/:id', async ({ user, params }) => {
  const s = await searchSnapshot(user.org_id, params.id);
  if (!s) throw new HttpError(404, 'Pesquisa não encontrada');
  return s;
});
router.post('/api/searches/:id/cancel', ({ user, params }) => {
  const j = getJob(params.id);
  if (!j || j.orgId !== user.org_id) throw new HttpError(404, 'Pesquisa não está em andamento');
  j.cancel();
  return { ok: true };
});
router.get('/api/searches/:id/events', async ({ user, params, res, req }) => {
  const j = getJob(params.id);
  const stream = sse(res);
  if (!j || j.orgId !== user.org_id) {
    const s = await searchSnapshot(user.org_id, params.id);
    stream.send(s ? 'done' : 'error', s ? { count: s.results.length, stats: s.stats } : { message: 'Pesquisa não encontrada' });
    return stream.close();
  }
  for (const ev of j.events) stream.send(ev.type, ev.data);
  if (j.status === 'done' || j.status === 'error' || j.status === 'cancelled') return stream.close();
  const on = (ev) => { stream.send(ev.type, ev.data); if (ev.type === 'done' || ev.type === 'error') { j.off('event', on); stream.close(); } };
  j.on('event', on);
  req.on('close', () => j.off('event', on));
});
router.get('/api/searches/:id/export', async ({ user, params, res, query }) => {
  const s = await searchSnapshot(user.org_id, params.id, { full: true });
  if (!s) throw new HttpError(404, 'Pesquisa não encontrada');
  await audit(user.org_id, user.id, 'search.export', { id: params.id, count: s.results.length });
  if (query.format === 'json') return send(res, 200, s.results, { 'Content-Disposition': `attachment; filename="busca-${params.id.slice(0, 8)}.json"` });
  send(res, 200, lists.toCsv(s.results), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="busca-${params.id.slice(0, 8)}.csv"` });
});

// ───────── Empresas ─────────
router.get('/api/companies/:id', async ({ user, params }) => {
  const c = await getCompany(user.org_id, intParam(params.id));
  if (!c) throw new HttpError(404, 'Empresa não encontrada');
  const inLists = await getDb().all('SELECT l.id, l.name, i.status FROM list_items i JOIN lists l ON l.id = i.list_id WHERE i.company_id = ?', c.id);
  return { ...c, flags: flags(c), lists: inLists };
});
router.post('/api/companies/:id/enrich', async ({ user, params, body }) => {
  const id = intParam(params.id);
  let c = await getCompany(user.org_id, id);
  if (!c) throw new HttpError(404, 'Empresa não encontrada');
  const ids = body.connectors || (await listConnectors(user.org_id)).filter((x) => x.enabled && x.configured && x.capabilities.includes('enrich')).map((x) => x.id);
  const report = {};
  for (const cid of ids) {
    const conn = await instantiate(user.org_id, cid);
    if (!conn?.enrich) continue;
    try {
      const r = await conn.enrich(c);
      report[cid] = r ? 'ok' : 'sem dados';
      if (r) c = { id, ...finalize(mergeTwo(c, r)) };
    } catch (e) { report[cid] = 'erro: ' + e.message; }
  }
  await saveCompanyData(user.org_id, id, c);
  return { company: { ...c, flags: flags(c) }, report };
});

// ───────── Listas ─────────
router.get('/api/lists', ({ user }) => lists.listLists(user.org_id));
router.post('/api/lists', ({ user, body }) => lists.createList(user, body));
router.get('/api/lists/:id', async ({ user, params }) => {
  const l = await lists.getList(user.org_id, intParam(params.id));
  if (!l) throw new HttpError(404, 'Lista não encontrada');
  return l;
});
router.delete('/api/lists/:id', async ({ user, params }) => { await lists.deleteList(user.org_id, intParam(params.id)); return { ok: true }; });
router.post('/api/lists/:id/items', ({ user, params, body }) => lists.addToList(user.org_id, intParam(params.id), body.company_ids));
router.patch('/api/lists/:id/items/:cid', async ({ user, params, body }) => { await lists.updateItem(user.org_id, intParam(params.id), intParam(params.cid), body); return { ok: true }; });
router.delete('/api/lists/:id/items/:cid', async ({ user, params }) => { await lists.removeFromList(user.org_id, intParam(params.id), intParam(params.cid)); return { ok: true }; });
router.get('/api/lists/:id/export', async ({ user, params, res, query }) => {
  const l = await lists.getList(user.org_id, intParam(params.id));
  if (!l) throw new HttpError(404, 'Lista não encontrada');
  await audit(user.org_id, user.id, 'list.export', { id: l.id, count: l.items.length });
  const fname = l.name.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase();
  if (query.format === 'json') return send(res, 200, l.items, { 'Content-Disposition': `attachment; filename="${fname}.json"` });
  send(res, 200, lists.toCsv(l.items), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fname}.csv"` });
});

// ───────── Mensagens automáticas (WhatsApp) ─────────
router.get('/api/templates', async ({ user }) => ({ templates: await messages.listTemplates(user.org_id), variables: messages.VARIABLES }));
router.post('/api/templates', ({ user, body }) => messages.saveTemplate(user.org_id, null, body));
router.put('/api/templates/:id', ({ user, params, body }) => messages.saveTemplate(user.org_id, intParam(params.id), body));
router.delete('/api/templates/:id', async ({ user, params }) => { await messages.deleteTemplate(user.org_id, intParam(params.id)); return { ok: true }; });
// Monta a mensagem para uma empresa (útil para integrações via API)
router.get('/api/templates/:id/render', async ({ user, params, query }) => {
  const t = (await messages.listTemplates(user.org_id)).find((x) => x.id === intParam(params.id));
  const c = await getCompany(user.org_id, intParam(query.company_id));
  if (!t || !c) throw new HttpError(404, 'Mensagem ou empresa não encontrada');
  const me = await getDb().get('SELECT u.name, o.name org FROM users u JOIN orgs o ON o.id = u.org_id WHERE u.id = ?', user.id);
  const text = messages.renderTemplate(t.body, { nome: c.name, servico: query.servico || c.categories?.[0] || '', cidade: c.address?.city, bairro: c.address?.district, saudacao: messages.greeting(), meu_nome: me?.name, minha_empresa: me?.org });
  const phone = messages.whatsappPhone(c);
  return { text, phone: phone?.e164 || null, url: phone ? messages.waUrl(phone.e164, text, query.mode) : null };
});
router.post('/api/contacts', ({ user, body }) => messages.logContact(user, { ...body, company_id: intParam(body.company_id) }));
router.get('/api/contacts', async ({ user }) => [...await messages.contactedIds(user.org_id)]);

// ───────── LGPD: supressão (opt-out) ─────────
function normSuppression(kind, value) {
  if (kind === 'phone') return normalizePhone(value)?.e164;
  if (kind === 'email') return String(value).trim().toLowerCase();
  if (kind === 'cnpj') return onlyDigits(value).length === 14 ? onlyDigits(value) : null;
  if (kind === 'domain') return domainOf(value);
  return null;
}
router.get('/api/suppression', ({ user }) => getDb().all('SELECT * FROM suppression WHERE org_id = ? ORDER BY created_at DESC', user.org_id));
router.post('/api/suppression', async ({ user, body }) => {
  const v = normSuppression(body.kind, body.value);
  if (!v) throw new HttpError(400, 'Valor inválido para o tipo informado');
  await getDb().run('INSERT OR IGNORE INTO suppression (org_id, kind, value, reason) VALUES (?, ?, ?, ?)', user.org_id, body.kind, v, body.reason || null);
  await audit(user.org_id, user.id, 'suppression.add', { kind: body.kind });
  return { ok: true, value: v };
});
router.delete('/api/suppression/:id', async ({ user, params }) => { await getDb().run('DELETE FROM suppression WHERE id = ? AND org_id = ?', intParam(params.id), user.org_id); return { ok: true }; });

// ───────── Uso e auditoria ─────────
router.get('/api/usage', ({ user }) => getDb().all(`SELECT connector_id, sum(calls) calls, sum(results) results, sum(1 - ok) errors, round(avg(ms)) avg_ms
  FROM usage WHERE org_id = ? AND created_at >= date('now', 'start of month') GROUP BY connector_id ORDER BY calls DESC`, user.org_id));
router.get('/api/audit', admin, async ({ user }) => (await getDb().all('SELECT * FROM audit_log WHERE org_id = ? ORDER BY id DESC LIMIT 200', user.org_id)).map((r) => ({ ...r, detail: json.parse(r.detail_json) })));

