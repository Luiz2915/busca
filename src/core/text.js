export const stripAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
export const norm = (s) => stripAccents(s).toLowerCase().replace(/\s+/g, ' ').trim();

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'the', 'ltda', 'me', 'eireli', 'epp', 'sa', 's/a', 'cia', 'filial', 'matriz', '-', '&']);

export function tokens(s) {
  return norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((t) => t && !STOP.has(t));
}

function trigrams(s) {
  const t = '  ' + norm(s).replace(/[^a-z0-9]+/g, ' ') + ' ';
  const set = new Set();
  for (let i = 0; i < t.length - 2; i++) set.add(t.slice(i, i + 3));
  return set;
}

// Similaridade combinada (Jaccard de tokens + trigramas), 0..1
export function similarity(a, b) {
  if (!a || !b) return 0;
  const ta = new Set(tokens(a)), tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const jt = inter / (ta.size + tb.size - inter);
  const ga = trigrams(a), gb = trigrams(b);
  let gi = 0;
  for (const g of ga) if (gb.has(g)) gi++;
  const jg = gi / (ga.size + gb.size - gi);
  // contém o outro (ex.: "Sorriso" vs "Clínica Sorriso Ltda")
  const contains = [...ta].every((t) => tb.has(t)) || [...tb].every((t) => ta.has(t)) ? 0.15 : 0;
  return Math.min(1, Math.max(jt, jg) + contains);
}

export function haversine(a, b) {
  if (a?.lat == null || b?.lat == null) return Infinity;
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const onlyDigits = (s) => String(s ?? '').replace(/\D+/g, '');

export function formatCnpj(c) {
  const d = onlyDigits(c);
  if (d.length !== 14) return null;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function isValidCnpj(c) {
  const d = onlyDigits(c);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((acc, wi, i) => acc + Number(d[i]) * wi, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export function domainOf(url) {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : 'http://' + url);
    return u.hostname.replace(/^www\./, '').toLowerCase();
  } catch { return null; }
}

export function titleCase(s) {
  if (!s) return s;
  const small = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
  return String(s).toLowerCase().split(/\s+/).map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
