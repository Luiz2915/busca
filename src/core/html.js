// Utilitários de HTML sem dependências: robots.txt, JSON-LD, links e texto visível.
import { cache } from './infra.js';

export function extractJsonLd(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const data = JSON.parse(m[1].trim().replace(/^<!--|-->$/g, ''));
      const stack = Array.isArray(data) ? [...data] : [data];
      while (stack.length) {
        const n = stack.shift();
        if (!n || typeof n !== 'object') continue;
        if (Array.isArray(n['@graph'])) stack.push(...n['@graph']);
        if (Array.isArray(n.itemListElement)) stack.push(...n.itemListElement.map((x) => x.item || x));
        out.push(n);
      }
    } catch { /* JSON-LD malformado: ignora */ }
  }
  return out;
}

const BUSINESS_TYPES = /LocalBusiness|Organization|Store|Restaurant|Dentist|MedicalClinic|Physician|Hospital|LegalService|Attorney|AutoRepair|BeautySalon|HealthAndBeautyBusiness|ProfessionalService|FoodEstablishment|LodgingBusiness|HomeAndConstructionBusiness|Corporation|EducationalOrganization|SportsActivityLocation|FinancialService|RealEstateAgent|Pharmacy|Optician|VeterinaryCare|ChildCare|AutomotiveBusiness|EntertainmentBusiness|ShoppingCenter|TravelAgency/;
export const isBusinessNode = (n) => [].concat(n?.['@type'] || []).some((t) => BUSINESS_TYPES.test(String(t)));

export function extractLinks(html, baseUrl) {
  const out = [];
  const re = /<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    try { out.push({ href: new URL(m[1].replace(/&amp;/g, '&'), baseUrl).href, text: stripTags(m[2]).slice(0, 120) }); } catch {}
  }
  return out;
}

export function stripTags(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#64;|&commat;/g, '@').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function metaContent(html, name) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, 'i');
  const m = html.match(re);
  return m ? (m[1] ?? m[2]) : null;
}

/** Interpretação mínima de robots.txt (grupos User-agent, Disallow/Allow por prefixo). */
export function parseRobots(txt, ua = 'BuscaBot') {
  const groups = [];
  let cur = null;
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') {
      if (!cur || cur.rules.length) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(v.toLowerCase());
    } else if (cur && (k === 'disallow' || k === 'allow')) cur.rules.push({ allow: k === 'allow', path: v });
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== '*' && ua.toLowerCase().includes(a))) || groups.find((g) => g.agents.includes('*'));
  const rules = mine ? mine.rules.filter((r) => r.path) : [];
  return (path) => {
    let best = null;
    for (const r of rules) {
      const p = r.path.replace(/\*$/, '');
      const matches = r.path.includes('*') ? new RegExp('^' + p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')).test(path) : path.startsWith(p);
      if (matches && (!best || p.length > best.len)) best = { allow: r.allow, len: p.length };
    }
    return !best || best.allow;
  };
}

export async function robotsAllows(http, url) {
  const u = new URL(url);
  const key = 'robots:' + u.origin;
  let txt = await cache.get(key);
  if (txt === undefined) {
    try {
      const res = await http.request(u.origin + '/robots.txt', { raw: true, retries: 0, timeoutMs: 6000 });
      txt = res.ok ? (await res.text()).slice(0, 200000) : '';
    } catch { txt = ''; }
    await cache.set(key, txt, 86400);
  }
  return parseRobots(txt)(u.pathname + u.search);
}
