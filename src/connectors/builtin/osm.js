import { Connector, ConnectorError } from '../base.js';
import { norm } from '../../core/text.js';
import { stem } from '../../search/taxonomy.js';

const STOPWORDS = new Set(['para', 'com', 'sem', 'perto', 'servico', 'servicos', 'empresa', 'empresas', 'loja', 'lojas']);
const ACC = { a: 'aáàâãAÁÀÂÃ', e: 'eéêEÉÊ', i: 'iíIÍ', o: 'oóôõOÓÔÕ', u: 'uúüUÚÜ', c: 'cçCÇ' };
/** Regex que ignora acentos ("costur" casa com "Costura", "Ateliê" etc.). */
export function accentRegex(word) {
  return [...norm(word)].map((ch) => (ACC[ch] ? `[${ACC[ch]}]` : /[a-z0-9 ]/.test(ch) ? ch : '.')).join('');
}

const OSM_TERMS = 'Dados © colaboradores do OpenStreetMap, licença ODbL. Exige atribuição e compartilhamento pela mesma licença de bases derivadas.';

function osmToCompany(b, tags) {
  const t = tags || {};
  b.name(t.name || t.brand || t['name:pt'])
    .set('legal_name', t['official_name'] || t['operator'])
    .set('description', t.description)
    .set('opening_hours', t.opening_hours)
    .cnpj(t['ref:vatin']?.replace(/^BR/i, '') || t['ref:CNPJ'] || t['cnpj']);
  b.address({
    street: t['addr:street'], number: t['addr:housenumber'], complement: t['addr:unit'],
    district: t['addr:suburb'] || t['addr:neighbourhood'] || t['addr:district'],
    city: t['addr:city'], state: t['addr:state'], cep: t['addr:postcode'],
  });
  for (const k of ['phone', 'contact:phone', 'telephone', 'contact:mobile', 'mobile']) if (t[k]) b.phone(t[k]);
  for (const k of ['contact:whatsapp', 'whatsapp']) if (t[k]) b.phone(t[k], { whatsapp: 'confirmed' });
  for (const k of ['email', 'contact:email']) if (t[k]) b.email(t[k]);
  for (const k of ['website', 'contact:website', 'url']) if (t[k]) b.url(t[k]);
  for (const n of ['instagram', 'facebook', 'linkedin', 'youtube', 'tiktok', 'twitter']) if (t['contact:' + n] || t[n]) b.social(n, t['contact:' + n] || t[n]);
  b.category([t.amenity, t.shop, t.office, t.craft, t.healthcare, t.tourism, t.leisure].filter(Boolean));
  return b;
}

export class Overpass extends Connector {
  static meta = {
    id: 'osm_overpass', handlesPhrases: true, name: 'OpenStreetMap (Overpass API)', category: 'maps',
    description: 'Estabelecimentos mapeados no OpenStreetMap, com telefone, site, e-mail e redes sociais quando cadastrados pela comunidade. Gratuito, sem chave.',
    docsUrl: 'https://wiki.openstreetmap.org/wiki/Overpass_API', auth: [],
    capabilities: ['search'], rateLimit: { rps: 0.5, burst: 1 }, defaultEnabled: true,
    returns: ['phone', 'website', 'email', 'socials', 'hours'], terms: OSM_TERMS,
    optionsSchema: [{ key: 'endpoint', label: 'Endpoint Overpass', default: 'https://overpass-api.de/api/interpreter' }],
  };

  buildQuery(q, loc, limit) {
    let area;
    if (loc?.bbox) area = `(${loc.bbox.join(',')})`;
    else if (loc?.lat != null) area = `(around:${Math.min(loc.radius_m || 5000, 25000)},${loc.lat},${loc.lng})`;
    else throw new ConnectorError('Overpass precisa de uma localização (cidade, bairro ou CEP)', { code: 'needs_location' });
    const sel = [];
    for (const [k, v] of q.segment?.osm || []) sel.push(v === '*' ? `nwr["${k}"]["name"]${area};` : `nwr["${k}"="${v}"]${area};`);
    // nomes: radicais do segmento (ex.: costur|alfaiat) ou da palavra-chave, sem acento e sem plural
    const words = new Set(q.segment?.names || []);
    const text = q.name || (!q.segment ? q.terms : null);
    if (text) {
      if (q.name) words.add(q.name);
      else for (const w of norm(text).split(/\s+/)) if (w.length >= 4 && !STOPWORDS.has(w)) words.add(stem(w));
    }
    for (const p of [...(q.products || []), ...(q.services || [])]) for (const w of norm(p).split(/\s+/)) if (w.length >= 4) words.add(stem(w));
    if (words.size) sel.push(`nwr["name"~"${[...words].map(accentRegex).join('|')}",i][!"highway"][!"place"][!"boundary"][!"landuse"][!"natural"][!"waterway"]${area};`);
    if (!sel.length) throw new ConnectorError('Informe um segmento ou palavra-chave', { code: 'needs_terms' });
    return `[out:json][timeout:30];(${sel.join('')});out center tags ${limit};`;
  }

  async search(q, loc, { limit = 200 } = {}) {
    const data = await this.http.post(this.options.endpoint || 'https://overpass-api.de/api/interpreter',
      new URLSearchParams({ data: this.buildQuery(q, loc, limit) }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeoutMs: 40000 });
    return (data?.elements || []).filter((e) => e.tags?.name).map((e) => {
      const b = this.builder(`${e.type}/${e.id}`, `https://www.openstreetmap.org/${e.type}/${e.id}`);
      if (loc?.ddd) b.extra('ddd', loc.ddd);
      osmToCompany(b, e.tags);
      b.geo(e.lat ?? e.center?.lat, e.lon ?? e.center?.lon);
      if (!b.c.address.city && loc?.city) b.address({ city: loc.city, state: loc.state });
      return b.build();
    });
  }
}

export class Nominatim extends Connector {
  static meta = {
    id: 'osm_nominatim', handlesPhrases: true, name: 'OpenStreetMap (Nominatim) — localização e busca complementar', category: 'reference',
    description: 'Converte cidade, bairro ou endereço em coordenadas e área de busca. Política de uso: no máximo 1 requisição/segundo, com identificação.',
    docsUrl: 'https://operations.osmfoundation.org/policies/nominatim/', auth: [],
    capabilities: ['geocode', 'search'], rateLimit: { rps: 1, burst: 1 }, defaultEnabled: true, terms: OSM_TERMS, returns: ['phone', 'website'],
    optionsSchema: [{ key: 'endpoint', label: 'Endpoint (use instância própria em produção)', default: 'https://nominatim.openstreetmap.org' }],
  };
  async geocode(text) {
    const base = this.options.endpoint || 'https://nominatim.openstreetmap.org';
    const r = await this.http.get(`${base}/search`, { query: { q: text, format: 'jsonv2', countrycodes: 'br', limit: 1, addressdetails: 1, 'accept-language': 'pt-BR' } });
    const x = r?.[0];
    if (!x) return null;
    const bb = x.boundingbox?.map(Number); // [s, n, w, e]
    return {
      lat: Number(x.lat), lng: Number(x.lon), label: x.display_name,
      bbox: bb ? [bb[0], bb[2], bb[1], bb[3]] : null,
      city: x.address?.city || x.address?.town || x.address?.municipality || x.address?.village,
      district: x.address?.suburb || x.address?.neighbourhood, cep: x.address?.postcode,
      state_name: x.address?.state, kind: x.addresstype || x.type,
    };
  }
  /** Busca complementar de estabelecimentos por frase (ex.: "costureira, Goiânia"), até 3 frases. */
  async search(q, loc, { limit = 50 } = {}) {
    if (!loc?.city && !loc?.state) throw new ConnectorError('Nominatim precisa de cidade', { code: 'needs_location' });
    const base = this.options.endpoint || 'https://nominatim.openstreetmap.org';
    const phrases = (q.segment?.queries?.length ? q.segment.queries : [q.name || q.terms]).filter(Boolean).slice(0, 3);
    const where = [loc.district, loc.city, loc.state].filter(Boolean).join(', ');
    const out = new Map();
    for (const ph of phrases) {
      const r = await this.http.get(`${base}/search`, { query: {
        q: `${ph}, ${where}`, format: 'jsonv2', countrycodes: 'br', limit: Math.min(limit, 50), addressdetails: 1, extratags: 1, 'accept-language': 'pt-BR',
        viewbox: loc.bbox ? `${loc.bbox[1]},${loc.bbox[2]},${loc.bbox[3]},${loc.bbox[0]}` : undefined, bounded: loc.bbox ? 1 : undefined,
      } });
      for (const x of r || []) {
        if (!x.name || ['boundary', 'place', 'highway', 'landuse'].includes(x.category)) continue;
        const id = `${x.osm_type}/${x.osm_id}`;
        if (out.has(id)) continue;
        const b = this.builder(id, `https://www.openstreetmap.org/${x.osm_type}/${x.osm_id}`);
        if (loc.ddd) b.extra('ddd', loc.ddd);
        const a = x.address || {}, t = x.extratags || {};
        b.name(x.name).geo(x.lat, x.lon).category(x.type)
          .address({ street: a.road, number: a.house_number, district: a.suburb || a.neighbourhood, city: a.city || a.town || a.municipality, state: a.state, cep: a.postcode })
          .phone(t.phone || t['contact:phone']).phone(t['contact:mobile']).url(t.website || t['contact:website']).email(t.email || t['contact:email']);
        if (t['contact:whatsapp']) b.phone(t['contact:whatsapp'], { whatsapp: 'confirmed' });
        if (t['contact:instagram']) b.social('instagram', t['contact:instagram']);
        out.set(id, b.build());
      }
    }
    return [...out.values()];
  }

  async test() {
    const g = await this.geocode('Goiânia, GO');
    return { ok: !!g, message: g ? `OK — ${g.label}` : 'Sem resultado' };
  }
}

export class Photon extends Connector {
  static meta = {
    id: 'osm_photon', handlesPhrases: true, name: 'OpenStreetMap (Photon) — localização', category: 'reference',
    description: 'Geocodificação gratuita baseada no OpenStreetMap (komoot). Usada quando o Nominatim recusa o servidor.',
    docsUrl: 'https://photon.komoot.io/', auth: [], capabilities: ['geocode'], rateLimit: { rps: 1, burst: 2 }, defaultEnabled: true, terms: OSM_TERMS,
    optionsSchema: [{ key: 'endpoint', label: 'Endpoint', default: 'https://photon.komoot.io' }],
  };
  async geocode(text) {
    const base = this.options.endpoint || 'https://photon.komoot.io';
    const d = await this.http.get(`${base}/api/`, { query: { q: text, limit: 5 } });
    const feats = (d?.features || []).filter((f) => (f.properties?.countrycode || '').toUpperCase() === 'BR');
    const f = feats.find((x) => ['place', 'boundary'].includes(x.properties.osm_key)) || feats[0];
    if (!f) return null;
    const [lng, lat] = f.geometry.coordinates;
    const e = f.properties.extent; // [minLon, maxLat, maxLon, minLat]
    return { lat, lng, label: [f.properties.name, f.properties.state].filter(Boolean).join(', '), bbox: e ? [e[3], e[0], e[1], e[2]] : null, city: f.properties.city || f.properties.name };
  }
  async test() { const g = await this.geocode('Goiânia, Goiás'); return { ok: !!g, message: g ? `OK — ${g.label}` : 'Sem resultado' }; }
}

export default Overpass;
