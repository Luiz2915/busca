// Redes sociais (APIs oficiais) e marketplaces.
import { Connector, ConnectorError } from '../base.js';
import { extractPhones } from '../../core/phone.js';

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

// ───────────────────────── Instagram Graph API — Business Discovery ─────────────────────────
export class InstagramBusiness extends Connector {
  static meta = {
    id: 'instagram_graph', name: 'Instagram Graph API — Business Discovery', category: 'social',
    description: 'Enriquecimento: para empresas cujo @ do Instagram já é conhecido, lê bio, site, seguidores e contatos públicos de contas Business/Creator. A API oficial não oferece busca aberta por palavra-chave.',
    docsUrl: 'https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery',
    auth: [
      { key: 'META_ACCESS_TOKEN', label: 'Token de acesso (app Meta com instagram_basic + business_discovery)', secret: true },
      { key: 'IG_BUSINESS_ACCOUNT_ID', label: 'ID da sua conta Instagram Business', secret: false },
    ],
    capabilities: ['enrich'], rateLimit: { rps: 1 }, defaultEnabled: true, returns: ['website', 'phone', 'email', 'socials'],
    terms: 'Políticas da Plataforma Meta: use somente dados públicos de contas profissionais, para a finalidade aprovada no App Review.',
    optionsSchema: [{ key: 'graphVersion', label: 'Versão da Graph API', default: 'v21.0' }],
  };
  async enrich(c) {
    const handle = c.socials?.instagram?.handle;
    if (!handle) return null;
    this.requireCreds();
    const v = this.options.graphVersion || 'v21.0';
    const fields = `business_discovery.username(${handle}){username,name,biography,website,followers_count,media_count,profile_picture_url}`;
    let d;
    try {
      d = await this.http.get(`https://graph.facebook.com/${v}/${this.cred('IG_BUSINESS_ACCOUNT_ID')}`, { query: { fields, access_token: this.cred('META_ACCESS_TOKEN') } });
    } catch (e) {
      if (e.status === 400) return null; // conta pessoal ou inexistente
      throw e;
    }
    const bd = d?.business_discovery;
    if (!bd) return null;
    const b = this.builder(bd.id || handle, `https://instagram.com/${bd.username}`);
    b.social('instagram', bd.username).url(bd.website).set('description', bd.biography);
    for (const p of extractPhones(bd.biography)) b.phone(p.e164, { whatsapp: /whats|zap|wpp/i.test(bd.biography) && p.type === 'mobile' ? 'likely' : null });
    for (const e of String(bd.biography || '').match(EMAIL_RE) || []) b.email(e);
    b.extra('instagram_followers', bd.followers_count).extra('instagram_posts', bd.media_count);
    return b.build();
  }
  async test() {
    this.requireCreds();
    const r = await this.enrich({ socials: { instagram: { handle: 'instagram' } } });
    return { ok: !!r, message: r ? 'OK — Business Discovery respondeu' : 'Sem retorno' };
  }
}

// ───────────────────────── Facebook Pages Search ─────────────────────────
export class FacebookPages extends Connector {
  static meta = {
    id: 'facebook_pages', name: 'Facebook Graph API — Páginas', category: 'social',
    description: 'Busca de Páginas comerciais (endpoint /pages/search). Exige o recurso "Page Public Metadata Access" aprovado no App Review da Meta.',
    docsUrl: 'https://developers.facebook.com/docs/pages-api/search-pages',
    auth: [{ key: 'META_ACCESS_TOKEN', label: 'Token de acesso do app', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 1 }, defaultEnabled: true, returns: ['phone', 'website', 'email', 'socials'], status: 'requires_partnership',
    terms: 'Políticas da Plataforma Meta.', optionsSchema: [{ key: 'graphVersion', label: 'Versão da Graph API', default: 'v21.0' }],
  };
  async search(q, loc, { limit = 50 } = {}) {
    this.requireCreds();
    const v = this.options.graphVersion || 'v21.0';
    const d = await this.http.get(`https://graph.facebook.com/${v}/pages/search`, {
      query: { q: this.queryText(q, loc, { withLocation: true }), fields: 'id,name,location,link,phone,website,emails,single_line_address,category_list,verification_status', limit: Math.min(limit, 100), access_token: this.cred('META_ACCESS_TOKEN') },
    });
    return (d?.data || []).map((p) => {
      const l = p.location || {};
      const b = this.builder(p.id, p.link || `https://facebook.com/${p.id}`);
      if (loc?.ddd) b.extra('ddd', loc.ddd);
      return b.name(p.name).social('facebook', p.link || p.id).phone(p.phone).url(p.website)
        .address({ street: l.street, city: l.city, state: l.state, cep: l.zip, formatted: p.single_line_address })
        .geo(l.latitude, l.longitude).category((p.category_list || []).map((c) => c.name))
        .email((p.emails || []).join(',')).build();
    });
  }
}

// ───────────────────────── YouTube Data API v3 ─────────────────────────
export class YouTube extends Connector {
  static meta = {
    id: 'youtube', name: 'YouTube Data API v3', category: 'social',
    description: 'Encontra canais de empresas e extrai site, telefone e e-mail publicados na descrição do canal.',
    docsUrl: 'https://developers.google.com/youtube/v3/docs/search/list',
    auth: [{ key: 'YOUTUBE_API_KEY', label: 'Chave de API (YouTube Data API v3)', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 2 }, defaultEnabled: false, returns: ['website', 'email', 'phone', 'socials'],
    terms: 'Termos dos Serviços de API do YouTube.', costNote: 'search.list consome 100 unidades da cota diária (padrão 10.000).',
  };
  async search(q, loc, { limit = 25 } = {}) {
    this.requireCreds();
    const key = this.cred('YOUTUBE_API_KEY');
    const s = await this.http.get('https://www.googleapis.com/youtube/v3/search', { query: { part: 'snippet', type: 'channel', q: this.queryText(q, loc, { withLocation: true }), regionCode: 'BR', relevanceLanguage: 'pt', maxResults: Math.min(limit, 50), key } });
    const ids = (s?.items || []).map((i) => i.id?.channelId || i.snippet?.channelId).filter(Boolean);
    if (!ids.length) return [];
    const ch = await this.http.get('https://www.googleapis.com/youtube/v3/channels', { query: { part: 'snippet,statistics', id: ids.join(','), key } });
    return (ch?.items || []).map((c) => {
      const desc = c.snippet?.description || '';
      const b = this.builder(c.id, `https://youtube.com/channel/${c.id}`);
      b.name(c.snippet?.title).set('description', desc.slice(0, 500)).social('youtube', c.snippet?.customUrl ? `https://youtube.com/${c.snippet.customUrl}` : `https://youtube.com/channel/${c.id}`);
      for (const u of desc.match(/https?:\/\/[^\s)]+/g) || []) b.url(u);
      for (const e of desc.match(EMAIL_RE) || []) b.email(e);
      for (const p of extractPhones(desc)) b.phone(p.e164);
      b.extra('youtube_subscribers', Number(c.statistics?.subscriberCount) || null);
      return b.build();
    });
  }
}

// ───────────────────────── Mercado Livre Developers ─────────────────────────
export class MercadoLivre extends Connector {
  static meta = {
    id: 'mercadolivre', name: 'Mercado Livre Developers', category: 'marketplace',
    description: 'Encontra vendedores (lojas) que anunciam produtos ligados à pesquisa, com cidade, reputação e link da loja. A API não expõe telefone/e-mail de vendedores.',
    docsUrl: 'https://developers.mercadolivre.com.br/pt_br/itens-e-buscas',
    auth: [{ key: 'MELI_ACCESS_TOKEN', label: 'Access token OAuth do app Mercado Livre', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 3 }, defaultEnabled: false, returns: [], terms: 'Termos do Mercado Livre Developers.',
  };
  async search(q, loc, { limit = 50 } = {}) {
    this.requireCreds();
    const headers = { Authorization: `Bearer ${this.cred('MELI_ACCESS_TOKEN')}` };
    const d = await this.http.get('https://api.mercadolibre.com/sites/MLB/search', { headers, query: { q: this.queryText(q, loc), limit: 50 } });
    const sellers = new Map();
    for (const it of d?.results || []) {
      const s = it.seller || {};
      if (!s.id || sellers.has(s.id)) continue;
      const addr = it.seller_address || it.address || {};
      const city = addr.city?.name || addr.city_name, state = addr.state?.id?.replace('BR-', '') || addr.state_name;
      if (loc?.city && city && !city.toLowerCase().includes(loc.city.toLowerCase())) continue;
      sellers.set(s.id, { s, city, state, example: it.title, permalink: s.permalink });
    }
    return [...sellers.values()].slice(0, limit).map(({ s, city, state, example, permalink }) =>
      this.builder(s.id, permalink || `https://www.mercadolivre.com.br/perfil/${s.nickname}`)
        .name(s.nickname || `Vendedor ${s.id}`).address({ city, state }).category('Loja no Mercado Livre')
        .set('products', [example]).extra('meli_seller_id', s.id).extra('meli_official_store', s.official_store_id || null).build());
  }
}

export default InstagramBusiness;
