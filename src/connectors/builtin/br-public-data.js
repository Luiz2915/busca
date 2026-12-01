// Dados públicos brasileiros: CNPJ (BrasilAPI, CNPJ.ws, base local da Receita Federal), ViaCEP e IBGE.
import { Connector, ConnectorError } from '../base.js';
import { getRfDb, rfStatus } from '../../db/rf.js';
import { norm, onlyDigits, titleCase } from '../../core/text.js';

// ───────────────────────── BrasilAPI — CNPJ (espelho dos dados abertos da Receita) ─────────────────────────
export class BrasilApiCnpj extends Connector {
  static meta = {
    id: 'brasilapi_cnpj', name: 'BrasilAPI — CNPJ (Receita Federal)', category: 'public_data',
    description: 'Consulta cadastral por CNPJ com base nos dados abertos da Receita Federal: razão social, CNAE, endereço, telefones e e-mail declarados.',
    docsUrl: 'https://brasilapi.com.br/docs#tag/CNPJ', auth: [], capabilities: ['cnpj', 'enrich'],
    rateLimit: { rps: 2 }, defaultEnabled: true, returns: ['phone', 'email', 'cnpj'],
    terms: 'Dados públicos (Lei 12.527/2011). Dados de empresário individual podem ser dados pessoais — tratar conforme a LGPD.',
  };
  async lookupCnpj(cnpj) {
    try {
      const d = await this.http.get(`https://brasilapi.com.br/api/cnpj/v1/${onlyDigits(cnpj)}`, { retries: 1 });
      return d ? this.toCompany(d) : null;
    } catch (e) {
      if (e.status === 404 || e.status === 400) return null;
      throw e;
    }
  }
  toCompany(d) {
    const b = this.builder(onlyDigits(d.cnpj), `https://brasilapi.com.br/api/cnpj/v1/${onlyDigits(d.cnpj)}`);
    b.cnpj(d.cnpj).name(titleCase(d.nome_fantasia) || titleCase(d.razao_social)).set('legal_name', d.razao_social)
      .address({ street: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' '), number: d.numero, complement: d.complemento, district: titleCase(d.bairro), city: titleCase(d.municipio), state: d.uf, cep: String(d.cep || '') })
      .phone(d.ddd_telefone_1).phone(d.ddd_telefone_2).email(d.email)
      .set('cnae', d.cnae_fiscal ? String(d.cnae_fiscal) : null).category(d.cnae_fiscal_descricao)
      .set('status', d.descricao_situacao_cadastral?.toLowerCase()).set('founded_at', d.data_inicio_atividade)
      .set('size', d.porte || d.descricao_porte).set('legal_nature', d.natureza_juridica)
      .extra('cnaes_secundarios', (d.cnaes_secundarios || []).filter((c) => c.codigo).map((c) => `${c.codigo} ${c.descricao}`))
      .extra('socios', (d.qsa || []).length || null);
    return b.build();
  }
  async enrich(c) {
    return c.cnpj ? this.lookupCnpj(c.cnpj) : null;
  }
  async test() {
    const r = await this.lookupCnpj('00000000000191');
    return { ok: !!r, message: r ? `OK — ${r.legal_name}` : 'Sem resposta' };
  }
}

// ───────────────────────── CNPJ.ws (API pública) ─────────────────────────
export class CnpjWs extends Connector {
  static meta = {
    id: 'cnpj_ws', name: 'CNPJ.ws — API pública', category: 'public_data',
    description: 'Consulta por CNPJ (dados da Receita). A API pública permite 3 consultas/minuto; com token comercial o limite é maior.',
    docsUrl: 'https://docs.cnpj.ws/', auth: [{ key: 'CNPJWS_TOKEN', label: 'Token comercial (opcional)', required: false, secret: true }],
    capabilities: ['cnpj', 'enrich'], rateLimit: { rps: 0.05, burst: 1 }, defaultEnabled: false, returns: ['phone', 'email', 'cnpj'],
    terms: 'Termos CNPJ.ws.',
  };
  async lookupCnpj(cnpj) {
    const tok = this.cred('CNPJWS_TOKEN');
    const base = tok ? 'https://comercial.cnpj.ws/cnpj/' : 'https://publica.cnpj.ws/cnpj/';
    try {
      const d = await this.http.get(base + onlyDigits(cnpj), { headers: tok ? { 'x_api_token': tok } : {}, retries: 1 });
      const e = d.estabelecimento || {};
      return this.builder(onlyDigits(cnpj)).cnpj(cnpj).name(titleCase(e.nome_fantasia) || titleCase(d.razao_social)).set('legal_name', d.razao_social)
        .address({ street: [e.tipo_logradouro, e.logradouro].filter(Boolean).join(' '), number: e.numero, complement: e.complemento, district: titleCase(e.bairro), city: e.cidade?.nome, state: e.estado?.sigla, cep: e.cep })
        .phone(e.ddd1 && e.telefone1 ? e.ddd1 + e.telefone1 : null).phone(e.ddd2 && e.telefone2 ? e.ddd2 + e.telefone2 : null).email(e.email)
        .set('cnae', e.atividade_principal?.id).category(e.atividade_principal?.descricao)
        .set('status', e.situacao_cadastral?.toLowerCase()).set('founded_at', e.data_inicio_atividade)
        .set('size', d.porte?.descricao).set('legal_nature', d.natureza_juridica?.descricao).build();
    } catch (err) {
      if (err.status === 404 || err.status === 400) return null;
      throw err;
    }
  }
  async enrich(c) { return c.cnpj ? this.lookupCnpj(c.cnpj) : null; }
  async test() { const r = await this.lookupCnpj('00000000000191'); return { ok: !!r, message: r ? `OK — ${r.legal_name}` : 'Sem resposta' }; }
}

// ───────────────────────── Base local: dados abertos do CNPJ (Receita Federal) ─────────────────────────
export class ReceitaLocal extends Connector {
  static meta = {
    id: 'receita_local', name: 'Receita Federal — base aberta do CNPJ (local)', category: 'public_data',
    description: 'Pesquisa na base completa de estabelecimentos da Receita Federal importada localmente (scripts/import-receita.js). Permite buscar por nome, CNAE, cidade, bairro e CEP, com telefones e e-mails declarados — a fonte brasileira mais abrangente.',
    docsUrl: 'https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica---cnpj', auth: [],
    capabilities: ['search', 'cnpj', 'enrich'], rateLimit: { rps: 100 }, defaultEnabled: true, returns: ['phone', 'email', 'cnpj'], handlesPhrases: true,
    terms: 'Dados públicos da Receita Federal. Telefones/e-mails de empresário individual e MEI são dados pessoais: use base legal adequada (ex.: legítimo interesse) e respeite opt-out.',
    optionsSchema: [
      { key: 'onlyActive', label: 'Somente situação ATIVA', default: true, type: 'boolean' },
      { key: 'excludeIndividual', label: 'Excluir empresário individual (natureza 213-5)', default: false, type: 'boolean' },
    ],
  };

  available() {
    try { return !!getRfDb()?.prepare('SELECT 1 FROM rf_estabelecimentos LIMIT 1').get(); } catch { return false; }
  }

  async search(q, loc, { limit = 50000 } = {}) {
    if (!this.available()) { const st = rfStatus(); throw new ConnectorError(st.state === 'downloading' ? 'Base da Receita ainda está sendo baixada — tente em alguns minutos' : st.message, { code: 'not_configured' }); }
    const where = [], args = [];
    const useFts = !!(q.name || (q.terms && !q.segment?.cnae?.length));
    if (this.options.onlyActive !== false && q.filters?.status !== 'todas') where.push("e.situacao = '02'");
    if (this.options.excludeIndividual || q.filters?.exclude_mei) where.push("COALESCE(e.natureza_juridica, '') <> '2135'");
    if (loc?.state) { where.push('e.uf = ?'); args.push(loc.state); }
    if (loc?.city) { where.push('e.municipio_nome = ?'); args.push(norm(loc.city).toUpperCase()); }
    if (loc?.cep && !loc.cepAsCenter) { where.push('e.cep LIKE ?'); args.push(onlyDigits(loc.cep).slice(0, loc.cepPrefix || 8) + '%'); }
    if (loc?.district) { where.push('e.bairro LIKE ?'); args.push('%' + norm(loc.district).toUpperCase() + '%'); }
    const cnaes = q.segment?.cnae || [];
    if (cnaes.length) {
      where.push('(' + cnaes.map(() => '(e.cnae_principal LIKE ? OR e.cnaes_secundarios LIKE ?)').join(' OR ') + ')');
      for (const c of cnaes) args.push(c + '%', '%' + c + '%');
    }
    if (q.filters?.has_phone === true || q.filters?.has_whatsapp === true) where.push("COALESCE(e.telefone1, '') <> ''");
    if (q.filters?.has_email === true) where.push("COALESCE(e.email, '') <> ''");
    if (q.filters?.has_whatsapp === true) where.push("(substr(e.telefone1, 3, 1) = '9' AND length(e.telefone1) = 11 OR substr(e.telefone2, 3, 1) = '9' AND length(e.telefone2) = 11)");
    let sql;
    if (useFts) {
      const text = (q.name || q.terms).split(/\s+/).map((t) => t.replace(/["*]/g, '')).filter((t) => t.length > 1).map((t) => `"${t}"*`).join(' ');
      sql = `SELECT e.* FROM rf_fts f JOIN rf_estabelecimentos e ON e.cnpj = f.cnpj WHERE rf_fts MATCH ? ${where.length ? 'AND ' + where.join(' AND ') : ''} LIMIT ?`;
      args.unshift(`nome : ${text}`);
    } else {
      if (!cnaes.length && !loc?.cep && !loc?.district) throw new ConnectorError('Informe segmento, nome ou palavra-chave', { code: 'needs_terms' });
      // quem tem o segmento como atividade PRINCIPAL vem antes de quem só tem como secundária
      const order = cnaes.length ? `ORDER BY CASE WHEN ${cnaes.map(() => 'e.cnae_principal LIKE ?').join(' OR ')} THEN 0 ELSE 1 END` : '';
      sql = `SELECT e.* FROM rf_estabelecimentos e ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ${order} LIMIT ?`;
      if (cnaes.length) args.push(...cnaes.map((c) => c + '%'));
    }
    args.push(limit);
    const rows = getRfDb().prepare(sql).all(...args);
    return rows.map((r) => this.toCompany(r));
  }

  toCompany(r) {
    const desc = r.cnae_principal ? getRfDb().prepare('SELECT descricao FROM rf_cnaes WHERE codigo = ?').get(r.cnae_principal)?.descricao : null;
    return this.builder(r.cnpj).cnpj(r.cnpj)
      .name(titleCase(r.nome_fantasia) || titleCase(String(r.razao_social || '').replace(/^[\d.\s]+/, '').replace(/\s\d{11}$/, ''))).set('legal_name', r.razao_social)
      .address({ street: titleCase(r.logradouro), number: r.numero, complement: r.complemento, district: titleCase(r.bairro), city: titleCase(r.municipio_nome), state: r.uf, cep: r.cep })
      .phone(r.telefone1).phone(r.telefone2).email(r.email)
      .set('cnae', r.cnae_principal).category(desc)
      .set('status', { '01': 'nula', '02': 'ativa', '03': 'suspensa', '04': 'inapta', '08': 'baixada' }[r.situacao] || r.situacao)
      .set('founded_at', r.data_inicio ? `${r.data_inicio.slice(0, 4)}-${r.data_inicio.slice(4, 6)}-${r.data_inicio.slice(6, 8)}` : null)
      .set('size', { '00': 'não informado', '01': 'micro empresa', '03': 'empresa de pequeno porte', '05': 'demais' }[r.porte] || null)
      .set('legal_nature', r.natureza_juridica).extra('matriz', r.matriz === 1)
      .build();
  }

  async lookupCnpj(cnpj) {
    if (!this.available()) return null;
    const r = getRfDb().prepare('SELECT * FROM rf_estabelecimentos WHERE cnpj = ?').get(onlyDigits(cnpj));
    return r ? this.toCompany(r) : null;
  }
  async enrich(c) { return c.cnpj ? this.lookupCnpj(c.cnpj) : null; }
  async test() {
    const st = rfStatus();
    return { ok: st.state === 'ready', message: st.state === 'ready' ? `${st.count.toLocaleString('pt-BR')} estabelecimentos (${st.ufs || 'base local'}, ${st.mes || ''})` : st.message };
  }
}

// ───────────────────────── ViaCEP ─────────────────────────
export class ViaCep extends Connector {
  static meta = {
    id: 'viacep', name: 'ViaCEP', category: 'reference',
    description: 'Resolve CEP em logradouro, bairro, cidade, UF, código IBGE e DDD.', docsUrl: 'https://viacep.com.br/',
    auth: [], capabilities: ['cep'], rateLimit: { rps: 3 }, defaultEnabled: true,
  };
  async cep(cep) {
    const d = await this.http.get(`https://viacep.com.br/ws/${onlyDigits(cep)}/json/`);
    if (!d || d.erro) return null;
    return { cep: d.cep, street: d.logradouro, district: d.bairro, city: d.localidade, state: d.uf, ibge_id: Number(d.ibge) || null, ddd: d.ddd };
  }
  async test() { const r = await this.cep('01001000'); return { ok: !!r, message: r ? `OK — ${r.street}, ${r.city}` : 'Sem resposta' }; }
}

// ───────────────────────── IBGE — Localidades ─────────────────────────
export class Ibge extends Connector {
  static meta = {
    id: 'ibge', name: 'IBGE — API de Localidades', category: 'reference',
    description: 'Lista oficial dos municípios brasileiros (código IBGE e UF), usada para reconhecer cidades na pesquisa.',
    docsUrl: 'https://servicodados.ibge.gov.br/api/docs/localidades', auth: [], capabilities: ['municipios'], rateLimit: { rps: 2 }, defaultEnabled: true,
  };
  async municipios() {
    const list = await this.http.get('https://servicodados.ibge.gov.br/api/v1/localidades/municipios', { timeoutMs: 30000 });
    return list.map((m) => ({
      ibge_id: m.id, nome: m.nome,
      uf: m.microrregiao?.mesorregiao?.UF?.sigla || m['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla,
    })).filter((m) => m.uf);
  }
  async test() { const r = await this.municipios(); return { ok: r.length > 5000, message: `${r.length} municípios` }; }
}

export default BrasilApiCnpj;
