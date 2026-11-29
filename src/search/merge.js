// Consolidação de resultados de várias fontes: identifica a mesma empresa (CNPJ, telefone, domínio,
// Instagram, nome + proximidade) e funde os campos, preservando a origem de cada dado.
import { similarity, haversine, domainOf, norm, tokens } from '../core/text.js';

const NAME_PRIORITY = ['google_places', 'here', 'foursquare', 'osm_overpass', 'tomtom', 'azure_maps', 'apple_maps', 'yelp', 'facebook_pages'];
const LEGAL_PRIORITY = ['receita_local', 'brasilapi_cnpj', 'cnpj_ws'];
const rank = (list, id) => { const i = list.indexOf(id); return i < 0 ? 50 : i; };
const sourceIds = (c) => c.sources.map((s) => s.connector);
const bestRank = (c, list) => Math.min(...sourceIds(c).map((id) => rank(list, id)));

function sameCity(a, b) {
  return !a.address.city || !b.address.city || norm(a.address.city) === norm(b.address.city);
}

export function isSameCompany(a, b) {
  if (a.cnpj && b.cnpj) return a.cnpj === b.cnpj;
  const dist = haversine(a, b);
  const sim = similarity(a.name, b.name);
  const near = dist < 300;
  if (!sameCity(a, b) && !near) return false;
  const ig = a.socials.instagram?.handle && a.socials.instagram.handle.toLowerCase() === b.socials.instagram?.handle?.toLowerCase();
  if (ig && (sim > 0.3 || near)) return true;
  const phone = a.phones.some((p) => (p.type === 'fixed' || p.type === 'mobile') && b.phones.some((q) => q.e164 === p.e164));
  if (phone && (sim > 0.35 || near)) return true;
  const da = domainOf(a.website), db = domainOf(b.website);
  if (da && da === db && (near || (sim > 0.55 && dist === Infinity))) return true;
  if (sim >= 0.85 && (near || (dist === Infinity && sameCity(a, b) && a.address.city))) return true;
  if (sim >= 0.7 && dist < 120) return true;
  return false;
}

export function mergeTwo(a, b) {
  const out = structuredClone(a);
  const preferB = (list) => bestRank(b, list) < bestRank(a, list);
  if ((!out.name || out.name === '(sem nome)') || (preferB(NAME_PRIORITY) && b.name && b.name !== '(sem nome)')) out.name = b.name;
  for (const k of ['legal_name', 'cnpj', 'cnae', 'status', 'founded_at', 'size', 'legal_nature']) {
    if (b[k] && (!out[k] || (preferB(LEGAL_PRIORITY) && ['legal_name', 'cnpj', 'cnae', 'status'].includes(k)))) out[k] = b[k];
  }
  for (const k of ['description', 'opening_hours', 'website']) if (!out[k] && b[k]) out[k] = b[k];
  if (b.rating != null && (out.rating == null || sourceIds(b).includes('google_places'))) { out.rating = b.rating; out.reviews_count = b.reviews_count ?? out.reviews_count; }
  if (out.lat == null || (preferB(NAME_PRIORITY) && b.lat != null)) { if (b.lat != null) { out.lat = b.lat; out.lng = b.lng; } }
  const filled = (x) => Object.values(x.address).filter(Boolean).length;
  if (filled(b) > filled(out)) out.address = { ...out.address, ...Object.fromEntries(Object.entries(b.address).filter(([, v]) => v)) };
  else for (const [k, v] of Object.entries(b.address)) if (!out.address[k] && v) out.address[k] = v;
  for (const p of b.phones) {
    const ex = out.phones.find((x) => x.e164 === p.e164);
    if (!ex) out.phones.push(p);
    else {
      if (p.whatsapp === 'confirmed' || (p.whatsapp === 'likely' && !ex.whatsapp)) ex.whatsapp = p.whatsapp;
      if (!String(ex.source).split(',').includes(p.source)) ex.source = `${ex.source},${p.source}`;
    }
  }
  for (const e of b.emails) {
    const ex = out.emails.find((x) => x.value === e.value);
    if (!ex) out.emails.push(e);
    else if (!String(ex.source).split(',').includes(e.source)) ex.source = `${ex.source},${e.source}`;
  }
  for (const [n, s] of Object.entries(b.socials)) if (!out.socials[n]) out.socials[n] = s;
  out.websites = [...new Set([...(out.websites || []), ...(b.websites || [])])];
  out.categories = [...new Set([...out.categories, ...b.categories])].slice(0, 8);
  out.products = [...new Set([...(out.products || []), ...(b.products || [])])];
  for (const s of b.sources) if (!out.sources.some((x) => x.connector === s.connector && x.external_id === s.external_id)) out.sources.push(s);
  out.extra = { ...b.extra, ...out.extra };
  return out;
}

/** Deduplica com union-find + bloqueio por tokens/telefones/CNPJ para não comparar todos os pares. */
export function dedupe(list) {
  const n = list.length;
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => { const a = find(i), b = find(j); if (a !== b) parent[b] = a; };
  const blocks = new Map();
  const add = (k, i) => { if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(i); };
  list.forEach((c, i) => {
    if (c.cnpj) add('c:' + c.cnpj, i);
    for (const p of c.phones) if (p.type !== 'tollfree') add('p:' + p.e164, i);
    const d = domainOf(c.website); if (d) add('d:' + d, i);
    if (c.socials.instagram?.handle) add('i:' + c.socials.instagram.handle.toLowerCase(), i);
    for (const t of tokens(c.name).filter((t) => t.length > 2).slice(0, 3)) add('t:' + t, i);
  });
  const checked = new Set();
  for (const idx of blocks.values()) {
    if (idx.length > 400) continue; // bloco genérico demais (ex.: "clinica")
    for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
      const i = idx[x], j = idx[y];
      const key = i < j ? i * n + j : j * n + i;
      if (checked.has(key)) continue;
      checked.add(key);
      if (find(i) !== find(j) && isSameCompany(list[i], list[j])) union(i, j);
    }
  }
  const groups = new Map();
  list.forEach((c, i) => { const r = find(i); groups.set(r, groups.has(r) ? mergeTwo(groups.get(r), c) : structuredClone(c)); });
  return [...groups.values()].map(finalize);
}

/** Celular em cadastro comercial sem confirmação → WhatsApp "provável". */
export function finalize(c) {
  for (const p of c.phones) if (p.type === 'mobile' && !p.whatsapp) p.whatsapp = 'likely';
  c.phones.sort((a, b) => (b.whatsapp === 'confirmed') - (a.whatsapp === 'confirmed') || (a.type === 'fixed') - (b.type === 'fixed'));
  return c;
}
