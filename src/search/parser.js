// Interpreta pesquisas em português natural e gera uma consulta estruturada.
// Ex.: "Clínicas odontológicas em Goiânia que possuem Instagram, mas não possuem site"
//   → { segment: dentista, location: { city: 'Goiânia' }, filters: { has_instagram: true, has_website: false } }
import { matchSegment, segmentById, nameHints } from './taxonomy.js';
import { UFS } from '../core/model.js';
import { isValidCnpj, formatCnpj, norm } from '../core/text.js';

const ATTRS = [
  // [regex (texto já sem acento e minúsculo), filtro]
  ['redes? sociais|rede social|midias? sociais', 'has_social'],
  ['instagram|insta|ig', 'has_instagram'],
  ['facebook|face|fb', 'has_facebook'],
  ['linkedin', 'has_linkedin'],
  ['youtube|canal no youtube', 'has_youtube'],
  ['tik ?tok', 'has_tiktok'],
  ['twitter|x\\.com', 'has_twitter'],
  ['whats ?app comercial|whats ?app|whats|zap|wpp', 'has_whatsapp'],
  ['site proprio|websites?|sites?|pagina na internet|pagina web|dominio proprio', 'has_website'],
  ['e-?mails?|correio eletronico', 'has_email'],
  ['telefones?|fones?|numero de telefone|contato telefonico', 'has_phone'],
  ['celular(?:es)?', 'has_mobile'],
  ['cnpj', 'has_cnpj'],
];
const TRIGGER = '(?:(?:e|mas|porem|ou)\\s+)?(?:que\\s+)?(?:(?:nao|ainda nao|nem)\\s+)?(?:possuem|possui|possuam|possua|tem|tenham|tenha|tendo|possuindo|contendo|com|sem|nem|e|ou|usam|usem|utilizam|estao no|estao na|esta no|esta na|aparecem no)?\\s*(?:um|uma|o|a|os|as|perfil|perfis|conta|contas|pagina|paginas|presenca)?\\s*(?:no|na|nos|nas|de|do|da|em)?\\s*';
const NEG = /\b(sem|nao|nem|nenhum|nenhuma|exceto|faltando|falta)\b/;

function fold(text) {
  // Mesmo tamanho do original: cada caractere vira sua forma sem acento e minúscula
  const s = String(text || '').normalize('NFC').replace(/[\uD800-\uDFFF]/g, ' ');
  return { orig: s, f: [...s].map((c) => c.normalize('NFD')[0].toLowerCase()).join('') };
}

export function parseQuery(input, overrides = {}) {
  const { orig } = fold(input);
  let { f } = fold(input);
  let o = orig;
  const q = {
    text: String(input || '').trim(), mode: 'keyword', name: null, terms: null, segment: null, cnpj: null,
    products: [], services: [], location: { city: null, state: null, district: null, cep: null, raw: null },
    filters: {}, explanation: [],
  };
  const cut = (start, end) => {
    o = o.slice(0, start) + ' '.repeat(end - start) + o.slice(end);
    f = f.slice(0, start) + ' '.repeat(end - start) + f.slice(end);
  };
  const cutAll = (re, fn) => {
    let m;
    const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    const found = [];
    while ((m = r.exec(f))) { found.push({ m, start: m.index, end: m.index + m[0].length, orig: o.slice(m.index, m.index + m[0].length) }); if (!m[0].length) r.lastIndex++; }
    for (const x of found.reverse()) { if (fn(x) !== false) cut(x.start, x.end); }
  };

  // 1. CNPJ
  cutAll(/(?:\bcnpj\s*:?\s*)?\b(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})\b/, ({ m }) => { if (!isValidCnpj(m[1])) return false; q.cnpj = formatCnpj(m[1]); });
  // 2. CEP
  cutAll(/\b(?:cep\s*:?\s*)?(\d{5})-?(\d{3})\b/, ({ m }) => { q.location.cep = `${m[1]}-${m[2]}`; });
  // 3. Nome entre aspas
  cutAll(/["“”']([^"“”']{2,80})["“”']/, (x) => { q.name = x.orig.slice(1, -1).trim(); });

  // 4. Avaliação mínima
  cutAll(/\b(?:com\s+)?(?:avaliacao|nota|rating|estrelas?)\s*(?:acima de|maior que|minima de|de pelo menos|>=?|a partir de)?\s*(\d(?:[.,]\d)?)\s*(?:estrelas?|\+)?/, ({ m }) => { q.filters.min_rating = Number(m[1].replace(',', '.')); });
  // 5. Situação cadastral / MEI
  cutAll(/\b(?:empresas?\s+)?(?:com\s+)?(?:cnpj\s+)?(ativas?|ativos?)\b(?!\s+(?:no|na|em)\b)/, () => { q.filters.status = 'ativa'; });
  cutAll(/\b(?:sem|excluindo|exceto|nao)\s+(?:incluir\s+)?(?:mei|meis|microempreendedor(?:es)? individua(?:l|is))\b/, () => { q.filters.exclude_mei = true; });

  // 6. Atributos de presença digital com polaridade (com/sem)
  for (const [kw, flag] of ATTRS) {
    const re = new RegExp(`(?:^|[\\s,;.])(${TRIGGER})(${kw})(?=$|[\\s,;.!?])`, 'g');
    cutAll(re, ({ m, start }) => {
      // polaridade: negação no próprio gatilho ou no trecho imediatamente anterior da mesma oração
      const before = f.slice(Math.max(0, start - 40), start);
      const clause = before.split(/[,;.]|\bmas\b|\bporem\b/).pop();
      const trig = m[1];
      const negative = NEG.test(trig) || (!/\b(com|possuem|tem|tenham|que)\b/.test(trig) && NEG.test(clause) && !/\bcom\b/.test(clause.split(NEG).pop() || ''));
      if (flag === 'has_mobile') q.filters.has_mobile = !negative;
      else q.filters[flag] = !negative;
    });
  }

  // 7. Produtos/serviços oferecidos
  cutAll(/\b(?:que\s+)?(vend[ae]m?|oferec[ae]m?|trabalh[ae]m?\s+com|especializad[ao]s?\s+em|fornec[ae]m?|fabric[ae]m?|revend[ae]m?|prestam\s+servicos?\s+de|fazem)\s+(.+?)(?=\s+(?:em|no|na|nos|nas)\s+[a-z]|\s*[,;.]|$)/, (x) => {
    const items = x.orig.slice(x.m[0].length - x.m[2].length).split(/\s*,\s*|\s+e\s+|\s+ou\s+/i).map((s) => s.trim()).filter(Boolean);
    if (/servic|presta|faz/.test(x.m[1])) q.services.push(...items); else q.products.push(...items);
  });

  // 8. Bairro / setor
  cutAll(/\b(?:no|na|do|da)?\s*(?:bairro|setor|regiao do|regiao da)\s+(.+?)(?=\s+(?:em|de|na|no|,)\s|\s*[,;.]|$)/, (x) => {
    q.location.district = x.orig.slice(x.orig.length - x.m[1].length).trim();
  });

  // 9. Cidade / estado: tenta do "em|no|na|de X" mais à direita para a esquerda
  {
    const trimRe = /(?:[\s,;.!?\-]+|\b(?:que|e|mas|com|ou|sem)\b)+$/;
    let t = f;
    while (trimRe.test(t) && t.replace(trimRe, '') !== t) t = t.replace(trimRe, '');
    const preps = [...t.matchAll(/\b(?:em|no|na|nos|nas|de|da|do|para|perto de|proximo a|proximo de|regiao de)\s+(?=[a-z])/g)].reverse();
    let chosen = null;
    for (const [i, p] of preps.entries()) {
      const start = p.index + p[0].length;
      const raw = o.slice(start, t.length).trim();
      if (!raw || raw.split(/\s+/).length > 6) continue;
      const r = classifyLocation(raw);
      if (!r) continue;
      if (!r.unverified) { chosen = { r, raw, cutFrom: p.index }; break; }
      // cidade fora da lista local: aceita só a preposição mais à direita, se "em/no/na"
      if (i === 0 && /^(em|no|na)\s/.test(p[0]) && !chosen) chosen = { r, raw, cutFrom: p.index };
    }
    if (chosen) {
      Object.assign(q.location, chosen.r);
      q.location.raw = chosen.raw;
      cut(chosen.cutFrom, t.length);
    }
  }
  if (!q.location.city && !q.location.state) {
    // "dentistas goiania" (sem preposição): tenta cidade conhecida no fim
    const m = f.replace(/\s+$/, '').match(/\s([a-z][a-z ]+?)\s*(?:[\/\-]\s*([a-z]{2}))?$/);
    if (m && KNOWN_CITIES[norm(m[1])]) {
      q.location.city = KNOWN_CITIES[norm(m[1])].name;
      q.location.state = (m[2] && UFS[m[2].toUpperCase()] ? m[2].toUpperCase() : null) || KNOWN_CITIES[norm(m[1])].uf;
      cut(m.index, f.replace(/\s+$/, '').length);
    }
  }

  // 10. Segmento e termos restantes
  const rest = o.replace(/\s+/g, ' ').replace(/^[\s,;.\-]+|[\s,;.\-]+$/g, '').replace(/(?:\s+(?:que|com|e|mas|ou|sem))+$/i, '')
    .replace(/^(?:quero|preciso de|procuro|buscar|busque|encontre|encontrar|liste|listar|me mostre|mostre|lista de|todas? as?|todos? os?)\s+/i, '')
    .replace(/\s+(?:que|com|e|mas|de|em|no|na)$/i, '').trim();
  const seg = overrides.segment ? { segment: segmentById(overrides.segment) } : matchSegment(rest);
  if (seg?.segment) {
    q.segment = { id: seg.segment.id, label: seg.segment.label, osm: seg.segment.osm, google: seg.segment.google || null, cnae: seg.segment.cnae || [], queries: seg.segment.queries || [], names: nameHints(seg.segment), service: !!seg.segment.queries };
    q.mode = 'segment';
  }
  q.terms = rest.replace(/^(?:empresas?|estabelecimentos?|negocios?|lojas?)\s+(?:de\s+)?/i, '') || seg?.segment?.label || null;
  if (q.name) q.mode = 'name';
  if (q.cnpj) q.mode = 'cnpj';

  // 11. Sobrescritas vindas da interface (filtros escolhidos manualmente)
  if (overrides.filters) for (const [k, v] of Object.entries(overrides.filters)) if (v !== undefined && v !== null && v !== '') q.filters[k] = v;
  if (overrides.location) for (const [k, v] of Object.entries(overrides.location)) if (v) q.location[k] = v;
  if (overrides.name) { q.name = overrides.name; q.mode = 'name'; }
  if (overrides.terms) q.terms = overrides.terms;
  if (overrides.products?.length) q.products = overrides.products;

  q.explanation = explain(q);
  return q;
}

const FILTER_LABELS = {
  has_phone: ['Com telefone', 'Sem telefone'], has_mobile: ['Com celular', 'Sem celular'], has_whatsapp: ['Com WhatsApp', 'Sem WhatsApp'],
  has_email: ['Com e-mail', 'Sem e-mail'], has_website: ['Com site', 'Sem site'], has_social: ['Com redes sociais', 'Sem redes sociais'],
  has_instagram: ['Com Instagram', 'Sem Instagram'], has_facebook: ['Com Facebook', 'Sem Facebook'], has_linkedin: ['Com LinkedIn', 'Sem LinkedIn'],
  has_youtube: ['Com YouTube', 'Sem YouTube'], has_tiktok: ['Com TikTok', 'Sem TikTok'], has_twitter: ['Com X/Twitter', 'Sem X/Twitter'], has_cnpj: ['Com CNPJ', 'Sem CNPJ'],
};

export function explain(q) {
  const out = [];
  if (q.cnpj) out.push({ kind: 'cnpj', label: `CNPJ ${q.cnpj}` });
  if (q.name) out.push({ kind: 'name', label: `Nome: ${q.name}` });
  if (q.segment) out.push({ kind: 'segment', label: `Segmento: ${q.segment.label}` });
  else if (q.terms && !q.name) out.push({ kind: 'terms', label: `Palavra-chave: ${q.terms}` });
  for (const p of q.products) out.push({ kind: 'product', label: `Produto: ${p}` });
  for (const s of q.services) out.push({ kind: 'service', label: `Serviço: ${s}` });
  const l = q.location;
  if (l.district) out.push({ kind: 'district', label: `Bairro: ${l.district}` });
  if (l.city) out.push({ kind: 'city', label: `Cidade: ${l.city}${l.state ? ' - ' + l.state : ''}` });
  else if (l.state) out.push({ kind: 'state', label: `Estado: ${UFS[l.state] || l.state}` });
  if (l.cep) out.push({ kind: 'cep', label: `CEP ${l.cep}` });
  for (const [k, v] of Object.entries(q.filters)) {
    if (FILTER_LABELS[k]) out.push({ kind: 'filter', key: k, value: v, label: FILTER_LABELS[k][v ? 0 : 1] });
  }
  if (q.filters.min_rating) out.push({ kind: 'filter', key: 'min_rating', label: `Avaliação ≥ ${q.filters.min_rating}` });
  if (q.filters.status === 'ativa') out.push({ kind: 'filter', key: 'status', label: 'Somente ativas' });
  if (q.filters.exclude_mei) out.push({ kind: 'filter', key: 'exclude_mei', label: 'Sem MEI/empresário individual' });
  return out;
}

// Capitais e grandes cidades reconhecidas mesmo sem a tabela do IBGE carregada (coordenadas aproximadas do centro)
export const KNOWN_CITIES = Object.fromEntries([
  ['São Paulo', 'SP', -23.5505, -46.6333], ['Rio de Janeiro', 'RJ', -22.9068, -43.1729], ['Belo Horizonte', 'MG', -19.9167, -43.9345], ['Brasília', 'DF', -15.7939, -47.8828],
  ['Salvador', 'BA', -12.9777, -38.5016], ['Fortaleza', 'CE', -3.7319, -38.5267], ['Curitiba', 'PR', -25.4284, -49.2733], ['Manaus', 'AM', -3.119, -60.0217],
  ['Recife', 'PE', -8.0476, -34.877], ['Porto Alegre', 'RS', -30.0346, -51.2177], ['Belém', 'PA', -1.4558, -48.4902], ['Goiânia', 'GO', -16.6869, -49.2648],
  ['Guarulhos', 'SP', -23.4538, -46.5333], ['Campinas', 'SP', -22.9099, -47.0626], ['São Luís', 'MA', -2.5307, -44.3068], ['Maceió', 'AL', -9.6498, -35.7089],
  ['Natal', 'RN', -5.7945, -35.211], ['Teresina', 'PI', -5.0892, -42.8019], ['Campo Grande', 'MS', -20.4697, -54.6201], ['João Pessoa', 'PB', -7.1195, -34.845],
  ['Cuiabá', 'MT', -15.601, -56.0974], ['Aracaju', 'SE', -10.9472, -37.0731], ['Florianópolis', 'SC', -27.5954, -48.548], ['Porto Velho', 'RO', -8.7612, -63.9004],
  ['Macapá', 'AP', 0.0349, -51.0694], ['Rio Branco', 'AC', -9.9754, -67.8249], ['Boa Vista', 'RR', 2.8235, -60.6758], ['Palmas', 'TO', -10.1689, -48.3317],
  ['Vitória', 'ES', -20.3155, -40.3128], ['Aparecida de Goiânia', 'GO', -16.8198, -49.2469], ['Anápolis', 'GO', -16.3281, -48.953], ['Uberlândia', 'MG', -18.9186, -48.2772],
  ['Contagem', 'MG', -19.9321, -44.0539], ['Juiz de Fora', 'MG', -21.7642, -43.3496], ['Ribeirão Preto', 'SP', -21.1704, -47.8103], ['Sorocaba', 'SP', -23.5015, -47.4526],
  ['Santos', 'SP', -23.9608, -46.3336], ['São José dos Campos', 'SP', -23.1896, -45.8841], ['Osasco', 'SP', -23.5325, -46.7917], ['Santo André', 'SP', -23.6639, -46.5383],
  ['São Bernardo do Campo', 'SP', -23.6914, -46.5646], ['Niterói', 'RJ', -22.8832, -43.1034], ['Duque de Caxias', 'RJ', -22.7856, -43.3117], ['Nova Iguaçu', 'RJ', -22.7592, -43.4511],
  ['Londrina', 'PR', -23.3045, -51.1696], ['Maringá', 'PR', -23.4205, -51.9333], ['Joinville', 'SC', -26.3045, -48.8487], ['Blumenau', 'SC', -26.9194, -49.0661],
  ['Caxias do Sul', 'RS', -29.1678, -51.1794], ['Feira de Santana', 'BA', -12.2664, -38.9663], ['Vila Velha', 'ES', -20.3297, -40.2925], ['Serra', 'ES', -20.1211, -40.3074],
  ['Jaboatão dos Guararapes', 'PE', -8.1129, -35.0148], ['Olinda', 'PE', -8.0089, -34.8553], ['Caruaru', 'PE', -8.2846, -35.9699], ['Petrolina', 'PE', -9.3891, -40.5027],
  ['Mossoró', 'RN', -5.1878, -37.3442], ['Campina Grande', 'PB', -7.2307, -35.8817], ['Imperatriz', 'MA', -5.5264, -47.4917], ['Santarém', 'PA', -2.4385, -54.6996],
  ['Rio Verde', 'GO', -17.7923, -50.9192], ['Dourados', 'MS', -22.2211, -54.8056], ['Rondonópolis', 'MT', -16.4673, -54.6372], ['Montes Claros', 'MG', -16.7282, -43.8578],
].map(([name, uf, lat, lng]) => [norm(name), { name, uf, lat, lng }]));

const UF_NAMES = Object.fromEntries(Object.entries(UFS).map(([k, v]) => [norm(v), k]));

/** Classifica um trecho de local: "Goiânia", "Goiânia/GO", "Goiás", "estado de São Paulo", "SP". */
export function classifyLocation(raw) {
  let s = norm(raw).replace(/^(?:cidade|municipio)\s+d[eoa]\s+/, '');
  const isState = /^estado\s+d[eoa]\s+/.test(s);
  s = s.replace(/^estado\s+d[eoa]\s+/, '').trim();
  let uf = null;
  const m = s.match(/^(.+?)\s*[\/,\-]\s*([a-z]{2})$/);
  if (m && UFS[m[2].toUpperCase()]) { uf = m[2].toUpperCase(); s = m[1].trim(); }
  if (/^[a-z]{2}$/.test(s) && UFS[s.toUpperCase()] && !uf) return { state: s.toUpperCase(), city: null };
  if (UF_NAMES[s] && (isState || !KNOWN_CITIES[s])) return { state: UF_NAMES[s], city: null };
  const known = KNOWN_CITIES[s];
  if (known) return { city: known.name, state: uf || known.uf };
  if (s.split(' ').length > 6 || s.length < 3) return null;
  // cidade não listada: preserva grafia original; validação final no resolvedor (IBGE)
  const original = String(raw).replace(/^(?:cidade|munic[ií]pio)\s+d[eoa]\s+/i, '').replace(/\s*[\/,\-]\s*[A-Za-z]{2}$/, '').trim();
  return { city: original.replace(/\b\p{Ll}/gu, (c, i) => (i === 0 ? c.toUpperCase() : c)), state: uf, unverified: true };
}
