import { createHttp, ConnectorError } from '../core/infra.js';
import { CompanyBuilder } from '../core/model.js';

/**
 * Classe base de todo conector.
 *
 * Para criar uma nova integração basta adicionar um arquivo em src/connectors/builtin/ (ou em
 * DATA_DIR/connectors/) exportando por padrão uma subclasse com `static meta` e os métodos que ela suporta,
 * ou um manifesto JSON em src/connectors/manifests/. Depois: POST /api/connectors/reload — sem rebuild.
 *
 * Capacidades:
 *   search(query, location, opts)  → Company[]   pesquisa por termo/segmento/local
 *   lookupCnpj(cnpj)               → Company|null consulta direta por CNPJ
 *   enrich(company)                → Partial<Company>|null completa dados de uma empresa já encontrada
 *   geocode(text)                  → {lat,lng,bbox,...}|null
 */
export class Connector {
  static meta = {
    id: 'base',
    name: 'Base',
    category: 'other', // maps | social | directory | public_data | web | marketplace | reference | partner
    description: '',
    docsUrl: null,
    auth: [], // [{ key, label, required, secret, help }]
    capabilities: [],
    rateLimit: { rps: 2 },
    defaultEnabled: false,
    retentionDays: null, // política de armazenamento exigida pelos termos da fonte (null = sem limite)
    status: 'stable', // stable | beta | requires_partnership | template
    returns: [], // campos que a fonte costuma trazer: phone, email, website, socials, cnpj, rating, hours
    terms: '',
    costNote: '',
  };

  constructor({ orgId, credentials = {}, options = {}, signal, fetchImpl } = {}) {
    this.meta = this.constructor.meta;
    this.orgId = orgId;
    this.credentials = credentials;
    this.options = options;
    this.signal = signal;
    this.http = createHttp({ connectorId: this.meta.id, rps: this.meta.rateLimit?.rps ?? 2, burst: this.meta.rateLimit?.burst, fetchImpl, signal });
  }

  /** Credencial salva para a organização ou, como alternativa, variável de ambiente. */
  cred(key) {
    return this.credentials[key] || process.env[key] || null;
  }

  missingCredentials() {
    return (this.meta.auth || []).filter((a) => a.required !== false && !this.cred(a.key)).map((a) => a.key);
  }

  requireCreds() {
    const miss = this.missingCredentials();
    if (miss.length) throw new ConnectorError(`Credenciais ausentes: ${miss.join(', ')}`, { code: 'not_configured' });
  }

  builder(externalId, url) {
    return new CompanyBuilder(this.meta.id, externalId, url);
  }

  /** Texto de busca a partir da consulta estruturada. */
  queryText(q, loc, { withLocation = false } = {}) {
    const parts = [q.name || q.terms || q.segment?.label || '', ...(q.products || []), ...(q.services || [])].filter(Boolean);
    let s = [...new Set(parts)].join(' ').trim();
    if (withLocation && loc) {
      const where = [loc.district, loc.city, loc.state].filter(Boolean).join(', ');
      if (where) s += (s ? ' em ' : '') + where;
    }
    return s;
  }

  async test() {
    this.requireCreds();
    if (!this.search) return { ok: true, message: 'Credenciais presentes' };
    const r = await this.search(
      { terms: 'padaria', filters: {} },
      { city: 'São Paulo', state: 'SP', lat: -23.5505, lng: -46.6333, radius_m: 2000, bbox: [-23.57, -46.66, -23.53, -46.61] },
      { limit: 3 },
    );
    return { ok: true, message: `Conexão OK — ${r.length} resultado(s) de teste` };
  }
}

export { ConnectorError };
