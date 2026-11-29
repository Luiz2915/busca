// Motor de conectores declarativos: cada fonte é descrita por um manifesto JSON
// (URL, autenticação, paginação e mapeamento de campos). Adicionar uma fonte nova = criar um JSON.
import { Connector, ConnectorError } from './base.js';
import { extractJsonLd, isBusinessNode, robotsAllows } from '../core/html.js';

/** Lê caminho tipo "data.items[].nome|razao_social". `[]` achata arrays; `|` define alternativas. */
export function getPath(obj, expr) {
  if (!expr) return undefined;
  for (const alt of String(expr).split('|')) {
    const v = walk(obj, alt.trim().split('.').filter(Boolean));
    if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) return v;
  }
  return undefined;
}
function walk(cur, parts) {
  if (!parts.length) return cur;
  if (cur == null) return undefined;
  const [p, ...rest] = parts;
  if (p.endsWith('[]')) {
    const arr = p === '[]' ? cur : cur[p.slice(0, -2)];
    if (!Array.isArray(arr)) return undefined;
    return arr.flatMap((x) => { const v = walk(x, rest); return v === undefined ? [] : v; });
  }
  if (/^\d+$/.test(p) && Array.isArray(cur)) return walk(cur[Number(p)], rest);
  return walk(cur[p], rest);
}

export function renderTemplate(tpl, vars, { encode = false } = {}) {
  if (typeof tpl !== 'string') return tpl;
  return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => {
    const v = k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), vars);
    return v == null ? '' : encode ? encodeURIComponent(String(v)) : String(v);
  });
}
function renderDeep(x, vars) {
  if (typeof x === 'string') return renderTemplate(x, vars);
  if (Array.isArray(x)) return x.map((y) => renderDeep(y, vars));
  if (x && typeof x === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(x)) {
      const r = renderDeep(v, vars);
      if (r !== '' && r !== undefined) o[k] = r;
    }
    return o;
  }
  return x;
}

const FIELD_SETTERS = {
  name: (b, v) => b.name(first(v)),
  legal_name: (b, v) => b.set('legal_name', first(v)),
  cnpj: (b, v) => b.cnpj(first(v)),
  description: (b, v) => b.set('description', first(v)),
  category: (b, v) => b.category([].concat(v)),
  phone: (b, v) => [].concat(v).forEach((p) => b.phone(p)),
  whatsapp: (b, v) => [].concat(v).forEach((p) => b.phone(p, { whatsapp: 'confirmed' })),
  email: (b, v) => [].concat(v).forEach((e) => b.email(e)),
  website: (b, v) => [].concat(v).forEach((u) => b.url(u)),
  street: (b, v) => b.address({ street: first(v) }),
  number: (b, v) => b.address({ number: first(v) }),
  complement: (b, v) => b.address({ complement: first(v) }),
  district: (b, v) => b.address({ district: first(v) }),
  city: (b, v) => b.address({ city: first(v) }),
  state: (b, v) => b.address({ state: first(v) }),
  cep: (b, v) => b.address({ cep: first(v) }),
  address: (b, v) => b.address({ formatted: [].concat(v).join(', ') }),
  rating: (b, v) => b.set('rating', Number(first(v)) || null),
  reviews_count: (b, v) => b.set('reviews_count', Number(first(v)) || null),
  status: (b, v) => b.set('status', first(v)),
  instagram: (b, v) => b.social('instagram', first(v)),
  facebook: (b, v) => b.social('facebook', first(v)),
  linkedin: (b, v) => b.social('linkedin', first(v)),
  youtube: (b, v) => b.social('youtube', first(v)),
  tiktok: (b, v) => b.social('tiktok', first(v)),
  products: (b, v) => b.set('products', [].concat(v).map(String)),
};
const first = (v) => (Array.isArray(v) ? v[0] : v);

export function mapItem(builder, item, fields) {
  for (const [field, expr] of Object.entries(fields || {})) {
    if (field === 'lat' || field === 'lng') continue;
    const v = getPath(item, expr);
    if (v === undefined) continue;
    FIELD_SETTERS[field]?.(builder, v);
  }
  if (fields?.lat && fields?.lng) builder.geo(getPath(item, fields.lat), getPath(item, fields.lng));
  return builder.build();
}

export function createDeclarativeConnector(m) {
  if (!m.id || !m.name) throw new Error('Manifesto precisa de id e name');
  const type = m.type || 'rest_json';

  class Declarative extends Connector {
    static meta = {
      id: m.id, name: m.name, category: m.category || 'partner', description: m.description || '',
      docsUrl: m.docsUrl || null, auth: m.auth || [], capabilities: m.capabilities || ['search'],
      rateLimit: m.rateLimit || { rps: 1 }, defaultEnabled: !!m.defaultEnabled, retentionDays: m.retentionDays ?? null,
      status: m.status || 'beta', returns: m.returns || [], terms: m.terms || '', costNote: m.costNote || '',
      declarative: true, type, optionsSchema: m.options || [],
    };

    /** Opções sem valor padrão (URL base, resource_id, URLs) são obrigatórias. */
    static isConfigured(options = {}) {
      return (m.options || []).every((o) => o.required === false || (o.default !== '' && !(Array.isArray(o.default) && !o.default.length)) || (Array.isArray(options[o.key]) ? options[o.key].length : !!options[o.key]));
    }

    vars(q, loc, extra = {}) {
      const cred = Object.fromEntries((m.auth || []).map((a) => [a.key, this.cred(a.key)]));
      const opt = { ...Object.fromEntries((m.options || []).map((o) => [o.key, o.default])), ...this.options };
      return {
        query: this.queryText(q, loc), query_with_location: this.queryText(q, loc, { withLocation: true }),
        terms: q.terms || '', name: q.name || '', cnae: (q.segment?.cnae || [])[0] || '',
        city: loc?.city || '', state: loc?.state || '', district: loc?.district || '', cep: (loc?.cep || '').replace(/\D/g, ''),
        lat: loc?.lat ?? '', lng: loc?.lng ?? '', radius: loc?.radius_m ?? 5000, ibge: loc?.ibge_id ?? '',
        cred, opt, ...extra,
      };
    }

    async fetchPage(vars, r = m.request || {}) {
      const url = renderTemplate(r.url, vars, { encode: true }).replace(/([^:]\/)\/+/g, '$1');
      const headers = renderDeep(r.headers || {}, vars);
      const query = renderDeep(r.query || {}, vars);
      let body;
      if (r.body) body = r.bodyType === 'form' ? new URLSearchParams(renderDeep(r.body, vars)) : renderDeep(r.body, vars);
      if (body && !(body instanceof URLSearchParams)) headers['Content-Type'] ||= 'application/json';
      return this.http.request(url, { method: r.method || 'GET', headers, query, body });
    }

    async search(q, loc, { limit = 50 } = {}) {
      this.requireCreds();
      if ((m.requires || []).includes('cnae') && !(q.segment?.cnae || []).length) throw new ConnectorError('Fonte só pesquisa por segmento com CNAE', { code: 'needs_terms' });
      if ((m.requires || []).includes('location') && !loc?.city && !loc?.state) throw new ConnectorError('Fonte precisa de cidade ou estado', { code: 'needs_location' });
      if (type === 'jsonld_directory') return this.searchJsonLd(q, loc, limit);
      const pg = m.pagination || { type: 'none' };
      const res = m.response || {};
      const out = [];
      let page = pg.start ?? (pg.type === 'offset' ? 0 : 1);
      let cursor = null;
      for (let i = 0; i < (pg.maxPages || 1); i++) {
        const data = await this.fetchPage(this.vars(q, loc, { page, offset: page, cursor: cursor || '', limit: pg.pageSize || limit }));
        const items = [].concat(getPath(data, res.items || '[]') || []);
        for (const it of items) {
          const id = getPath(it, res.id || 'id') ?? JSON.stringify(it).slice(0, 64);
          const url = res.url ? getPath(it, res.url) : null;
          out.push(mapItem(this.builder(id, first(url)), it, res.fields));
          if (out.length >= limit) return out;
        }
        if (!items.length || pg.type === 'none') break;
        if (pg.type === 'cursor') { cursor = getPath(data, pg.path); if (!cursor) break; }
        else if (pg.type === 'offset') page += pg.pageSize || items.length;
        else page += 1;
      }
      return out;
    }

    async lookupCnpj(cnpj) {
      if (!m.cnpjRequest) return null;
      this.requireCreds();
      const data = await this.fetchPage(this.vars({}, null, { cnpj: cnpj.replace(/\D/g, '') }), m.cnpjRequest);
      const item = m.cnpjResponse?.item ? getPath(data, m.cnpjResponse.item) : data;
      if (!item) return null;
      return mapItem(this.builder(cnpj), first(item), (m.cnpjResponse || m.response)?.fields);
    }

    /** Diretórios que publicam schema.org (JSON-LD) — somente onde o robots.txt permite. */
    async searchJsonLd(q, loc, limit) {
      const urls = [].concat(this.options.urls || m.urls || []);
      if (!urls.length) throw new ConnectorError('Configure ao menos uma URL de listagem nas opções', { code: 'not_configured' });
      const out = [];
      for (const tpl of urls) {
        const url = renderTemplate(tpl, this.vars(q, loc), { encode: true });
        if (!(await robotsAllows(this.http, url))) continue;
        const html = await this.http.get(url, { as: 'text' });
        for (const n of extractJsonLd(html).filter(isBusinessNode)) {
          const b = this.builder(n['@id'] || n.url || n.name, n.url);
          b.name(n.name).set('description', n.description).phone(n.telephone).email(String(n.email || '').replace(/^mailto:/, ''));
          const a = [].concat(n.address || [])[0] || {};
          b.address({ street: a.streetAddress, district: a.addressNeighborhood, city: a.addressLocality, state: a.addressRegion, cep: a.postalCode });
          if (n.geo) b.geo(n.geo.latitude, n.geo.longitude);
          [].concat(n.sameAs || []).forEach((u) => b.url(u));
          if (n.url && !String(n.url).startsWith(new URL(url).origin)) b.url(n.url);
          out.push(b.build());
          if (out.length >= limit) return out;
        }
      }
      return out;
    }
  }
  return Declarative;
}
