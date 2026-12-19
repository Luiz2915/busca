import { flags } from '../core/model.js';
import { norm, haversine, similarity, onlyDigits, domainOf } from '../core/text.js';
import { getDb } from '../db/index.js';

const BOOL_FILTERS = ['has_phone', 'has_mobile', 'has_whatsapp', 'has_email', 'has_website', 'has_social', 'has_instagram', 'has_facebook', 'has_linkedin', 'has_youtube', 'has_tiktok', 'has_twitter', 'has_cnpj'];

/** Mantém apenas empresas dentro do local pesquisado (tolerante a campos ausentes). */
export function inLocation(c, loc) {
  if (!loc || (!loc.city && !loc.state && !loc.district && !loc.cep)) return true;
  const dist = haversine(c, loc);
  // Sem cidade, UF nem coordenadas não há como saber onde fica: descarta (evita resultados de outros estados)
  if (dist === Infinity && !c.address.city && !c.address.state && !c.address.cep) return false;
  // Pesquisa por cidade: registro só com UF (sem cidade e sem coordenadas) não comprova a cidade
  if (loc.city && dist === Infinity && !c.address.city) return false;
  const r = loc.radius_m ? loc.radius_m * 1.5 : Infinity;
  if (loc.state && c.address.state && c.address.state.length === 2 && c.address.state !== loc.state) return false;
  if (loc.city && c.address.city && norm(c.address.city) !== norm(loc.city)) {
    // nome da cidade divergente, mas muito perto do centro (ex.: região metropolitana grafada diferente)
    if (!(dist < Math.min(r, 3000))) return false;
  }
  if (loc.precision !== 'state' && dist !== Infinity && dist > r && loc.precision !== 'none') return false;
  if (loc.district && c.address.district && !norm(c.address.district).includes(norm(loc.district).replace(/^setor |^bairro /, ''))) {
    if (!(dist < (loc.radius_m || 2500))) return false;
  }
  if (loc.cep && c.address.cep && loc.precision === 'cep' && onlyDigits(c.address.cep).slice(0, 5) !== onlyDigits(loc.cep).slice(0, 5) && !(dist < 2000)) return false;
  return true;
}

export function passesFilters(c, f = {}, { phase = 'final' } = {}) {
  const fl = flags(c);
  for (const k of BOOL_FILTERS) {
    if (f[k] === undefined || f[k] === null) continue;
    if (k === 'has_whatsapp' && f.whatsapp_confirmed_only) { if (fl.has_whatsapp_confirmed !== !!f[k]) return false; continue; }
    // Antes do enriquecimento só descarta o que o enriquecimento não pode mudar:
    // "sem X" já violado (ter X não deixa de existir) e campos que nenhum enriquecedor adiciona.
    if (phase === 'pre') {
      if (f[k] === false && fl[k]) return false;
      continue;
    }
    if (fl[k] !== !!f[k]) return false;
  }
  if (f.min_rating && (c.rating == null || c.rating < f.min_rating)) return phase === 'pre' ? c.rating == null : false;
  if (f.status === 'ativa' && c.status && !/ativa|operational/i.test(c.status)) return false;
  if (f.exclude_mei && (c.legal_nature === '2135' || /empres[aá]rio individual/i.test(c.legal_nature || ''))) return false;
  return true;
}

/** Pontuação: relevância do nome/segmento, completude dos contatos, quantidade de fontes e avaliação. */
export function score(c, q) {
  const fl = flags(c);
  let s = 0;
  const target = q.name || q.terms;
  if (target) s += similarity(c.name, target) * 3;
  if (q.segment && c.categories.some((x) => q.segment.label.toLowerCase().includes(String(x).toLowerCase().slice(0, 6)))) s += 0.5;
  for (const p of [...(q.products || []), ...(q.services || [])]) if (norm(`${c.name} ${c.description || ''} ${(c.products || []).join(' ')}`).includes(norm(p))) s += 1;
  // prestadores de serviço: o que importa é conseguir falar com a pessoa (WhatsApp/telefone)
  const svc = !!q.segment?.service;
  s += fl.has_phone * 1 + fl.has_whatsapp * (svc ? 1.5 : 0.8) + fl.has_whatsapp_confirmed * 0.5 + fl.has_email * (svc ? 0.4 : 1) + fl.has_website * (svc ? 0.2 : 0.5) + fl.has_social * 0.5 + fl.has_cnpj * (svc ? 0.1 : 0.4);
  s += Math.min(new Set(c.sources.map((x) => x.connector)).size - 1, 4) * 0.5;
  if (c.rating) s += (c.rating - 3) * 0.3 + Math.min(Math.log10((c.reviews_count || 0) + 1), 3) * 0.2;
  if (c.status && /fechad|baixad|inapt/i.test(c.status)) s -= 3;
  return Math.round(s * 100) / 100;
}

/** Lista de supressão (opt-out LGPD): remove quem pediu para não ser contatado. */
export async function suppressionFilter(orgId) {
  const rows = await getDb().all('SELECT kind, value FROM suppression WHERE org_id = ? OR org_id IS NULL', orgId);
  if (!rows.length) return (c) => c;
  const set = new Set(rows.map((r) => `${r.kind}:${r.value}`));
  return (c) => {
    if (c.cnpj && set.has('cnpj:' + onlyDigits(c.cnpj))) return null;
    const d = domainOf(c.website);
    if (d && set.has('domain:' + d)) return null;
    c.phones = c.phones.filter((p) => !set.has('phone:' + p.e164));
    c.emails = c.emails.filter((e) => !set.has('email:' + e.value) && !set.has('domain:' + e.value.split('@')[1]));
    return c;
  };
}
