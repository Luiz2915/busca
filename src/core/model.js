// Modelo normalizado de empresa. Todo conector devolve objetos neste formato,
// com proveniência (fonte) em cada telefone, e-mail e rede social.
import { normalizePhone } from './phone.js';
import { domainOf, formatCnpj, isValidCnpj, onlyDigits, norm } from './text.js';

export const SOCIAL_NETWORKS = ['instagram', 'facebook', 'linkedin', 'youtube', 'tiktok', 'twitter', 'pinterest', 'kwai'];

const SOCIAL_HOSTS = [
  [/(^|\.)instagram\.com$|(^|\.)instagr\.am$/, 'instagram'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)fb\.me$/, 'facebook'],
  [/(^|\.)linkedin\.com$/, 'linkedin'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'youtube'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)twitter\.com$|(^|\.)x\.com$/, 'twitter'],
  [/(^|\.)pinterest\.(com|com\.br)$/, 'pinterest'],
  [/(^|\.)kwai\.com$/, 'kwai'],
];
// Hosts que não são "site próprio" da empresa (agregadores, link-in-bio, WhatsApp, marketplaces)
const NOT_OWN_SITE = /(^|\.)(wa\.me|whatsapp\.com|linktr\.ee|linktree\.com|beacons\.ai|bio\.link|taplink\.cc|google\.com|goo\.gl|g\.page|maps\.app\.goo\.gl|business\.site|ifood\.com\.br|mercadolivre\.com\.br|olx\.com\.br|shopee\.com\.br|doctoralia\.com\.br|booksy\.com|wixsite\.com\/?$)$/;

export function classifyUrl(url) {
  const host = domainOf(url);
  if (!host) return { kind: 'invalid' };
  for (const [re, net] of SOCIAL_HOSTS) if (re.test(host)) return { kind: 'social', network: net, host };
  if (/(^|\.)(wa\.me|whatsapp\.com)$/.test(host)) return { kind: 'whatsapp', host };
  if (NOT_OWN_SITE.test(host)) return { kind: 'aggregator', host };
  return { kind: 'website', host };
}

export function normalizeSocial(network, value) {
  if (!value) return null;
  let v = String(value).trim();
  if (/^https?:\/\//i.test(v) || /\.(com|me|am)\//i.test(v)) {
    try {
      const u = new URL(/^https?:/i.test(v) ? v : 'https://' + v);
      const seg = u.pathname.split('/').filter(Boolean);
      if (!seg.length) return null;
      if (network === 'instagram' && ['p', 'reel', 'explore', 'stories'].includes(seg[0])) return null;
      if (network === 'facebook' && seg[0] === 'profile.php') return { handle: u.searchParams.get('id'), url: u.href };
      const handle = network === 'linkedin' || network === 'youtube' ? seg.slice(0, 2).join('/') : seg[0].replace(/^@/, '');
      return { handle, url: u.origin + u.pathname.replace(/\/$/, '') };
    } catch { return null; }
  }
  v = v.replace(/^@/, '');
  if (!/^[\w.\-]{1,80}$/.test(v)) return null;
  const base = { instagram: 'https://instagram.com/', facebook: 'https://facebook.com/', twitter: 'https://x.com/', tiktok: 'https://tiktok.com/@', youtube: 'https://youtube.com/@', linkedin: 'https://linkedin.com/company/', pinterest: 'https://pinterest.com/', kwai: 'https://kwai.com/@' }[network];
  return { handle: v, url: (base || '') + v };
}

export class CompanyBuilder {
  constructor(source, externalId, url) {
    this.c = {
      name: null, legal_name: null, cnpj: null, description: null,
      categories: [], cnae: null, products: [],
      address: { street: null, number: null, complement: null, district: null, city: null, state: null, cep: null, formatted: null },
      lat: null, lng: null,
      phones: [], emails: [], website: null, websites: [], socials: {},
      rating: null, reviews_count: null, opening_hours: null, status: null, founded_at: null, size: null, legal_nature: null,
      sources: [{ connector: source, external_id: String(externalId ?? ''), url: url || null, fetched_at: new Date().toISOString() }],
      extra: {},
    };
    this.source = source;
  }
  set(field, value) {
    if (value !== undefined && value !== null && value !== '') this.c[field] = typeof value === 'string' ? value.trim() : value;
    return this;
  }
  name(v) { return this.set('name', v); }
  address(a = {}) {
    for (const [k, v] of Object.entries(a)) if (v != null && v !== '') this.c.address[k] = String(v).trim();
    if (this.c.address.cep) {
      const d = onlyDigits(this.c.address.cep);
      this.c.address.cep = d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : null;
    }
    if (this.c.address.state) this.c.address.state = normalizeUf(this.c.address.state);
    return this;
  }
  geo(lat, lng) {
    lat = Number(lat); lng = Number(lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)) { this.c.lat = lat; this.c.lng = lng; }
    return this;
  }
  cnpj(v) {
    if (v && isValidCnpj(v)) this.c.cnpj = formatCnpj(v);
    return this;
  }
  category(...cats) {
    for (const c of cats.flat()) if (c && !this.c.categories.includes(c)) this.c.categories.push(String(c));
    return this;
  }
  phone(raw, { whatsapp = null, label = null } = {}) {
    const ddd = this.c.extra.ddd;
    for (const piece of String(raw ?? '').split(/[;,/|]| ou /)) {
      const p = normalizePhone(piece, ddd);
      if (!p) continue;
      const ex = this.c.phones.find((x) => x.e164 === p.e164);
      if (ex) { if (whatsapp === 'confirmed') ex.whatsapp = 'confirmed'; continue; }
      this.c.phones.push({ ...p, whatsapp: whatsapp || null, label, source: this.source });
    }
    return this;
  }
  email(raw) {
    for (const e of String(raw ?? '').toLowerCase().split(/[;,\s]+/)) {
      if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)) continue;
      if (/\.(png|jpe?g|gif|webp|svg)$/.test(e) || /(example|sentry|wixpress|domain)\./.test(e)) continue;
      if (!this.c.emails.some((x) => x.value === e)) this.c.emails.push({ value: e, source: this.source });
    }
    return this;
  }
  /** Classifica a URL: site próprio, rede social, WhatsApp ou agregador. */
  url(raw) {
    if (!raw) return this;
    for (const u of String(raw).split(/[\s;,]+/).filter(Boolean)) {
      const cls = classifyUrl(u);
      if (cls.kind === 'social') this.social(cls.network, u);
      else if (cls.kind === 'whatsapp') {
        const m = u.match(/(\d{10,13})/);
        if (m) this.phone(m[1], { whatsapp: 'confirmed' });
      } else if (cls.kind === 'website') {
        const href = /^https?:\/\//i.test(u) ? u : 'https://' + u;
        if (!this.c.website) this.c.website = href;
        if (!this.c.websites.includes(href)) this.c.websites.push(href);
      } else if (cls.kind === 'aggregator') {
        this.c.extra.links = [...new Set([...(this.c.extra.links || []), u])];
      }
    }
    return this;
  }
  social(network, value) {
    if (!SOCIAL_NETWORKS.includes(network)) return this;
    const s = normalizeSocial(network, value);
    if (s && s.handle && !this.c.socials[network]) this.c.socials[network] = { ...s, source: this.source };
    return this;
  }
  extra(k, v) { if (v != null) this.c.extra[k] = v; return this; }
  build() {
    if (!this.c.name) this.c.name = this.c.legal_name || '(sem nome)';
    if (!this.c.address.formatted) {
      const a = this.c.address;
      this.c.address.formatted = [[a.street, a.number].filter(Boolean).join(', '), a.complement, a.district, [a.city, a.state].filter(Boolean).join(' - '), a.cep].filter(Boolean).join(', ') || null;
    }
    delete this.c.extra.ddd;
    return this.c;
  }
}

export const UFS = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo',
  GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná',
  PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima',
  SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};
const UF_BY_NAME = Object.fromEntries(Object.entries(UFS).map(([k, v]) => [norm(v), k]));

export function normalizeUf(s) {
  if (!s) return null;
  const t = String(s).trim();
  if (/^[A-Za-z]{2}$/.test(t) && UFS[t.toUpperCase()]) return t.toUpperCase();
  const m = t.match(/^BR-([A-Z]{2})$/i);
  if (m && UFS[m[1].toUpperCase()]) return m[1].toUpperCase();
  return UF_BY_NAME[norm(t).replace(/^estado d[eo] /, '')] || t;
}

/** Indicadores derivados usados pelos filtros. */
export function flags(c) {
  const socials = Object.keys(c.socials || {});
  return {
    has_phone: c.phones.length > 0,
    has_mobile: c.phones.some((p) => p.type === 'mobile'),
    has_whatsapp: c.phones.some((p) => p.whatsapp === 'confirmed' || p.whatsapp === 'likely'),
    has_whatsapp_confirmed: c.phones.some((p) => p.whatsapp === 'confirmed'),
    has_email: c.emails.length > 0,
    has_website: !!c.website,
    has_social: socials.length > 0,
    ...Object.fromEntries(SOCIAL_NETWORKS.map((n) => ['has_' + n, socials.includes(n)])),
    has_cnpj: !!c.cnpj,
  };
}
