// Resolve o local da pesquisa (CEP, bairro, cidade, estado) em coordenadas, raio e área de busca.
import { getDb, tx } from '../db/index.js';
import { cache } from '../core/infra.js';
import { norm, haversine } from '../core/text.js';
import { UFS } from '../core/model.js';
import { KNOWN_CITIES } from './parser.js';
import { activeConnectors, instantiate } from '../connectors/registry.js';
import { getRfDb } from '../db/rf.js';

/** UFs que a base da Receita cobre (ex.: GO): em cidades homônimas sem UF, são as preferidas. */
function rfUfs() {
  try { return String(getRfDb()?.prepare("SELECT v FROM rf_meta WHERE k = 'ufs'").get()?.v || '').split(',').map((s) => s.trim()).filter(Boolean); } catch { return []; }
}

const STATE_CAPITALS = { AC: 'Rio Branco', AL: 'Maceió', AP: 'Macapá', AM: 'Manaus', BA: 'Salvador', CE: 'Fortaleza', DF: 'Brasília', ES: 'Vitória', GO: 'Goiânia', MA: 'São Luís', MT: 'Cuiabá', MS: 'Campo Grande', MG: 'Belo Horizonte', PA: 'Belém', PB: 'João Pessoa', PR: 'Curitiba', PE: 'Recife', PI: 'Teresina', RJ: 'Rio de Janeiro', RN: 'Natal', RS: 'Porto Alegre', RO: 'Porto Velho', RR: 'Boa Vista', SC: 'Florianópolis', SP: 'São Paulo', SE: 'Aracaju', TO: 'Palmas' };

let ibgeLoading = null;
/** Garante a tabela de municípios do IBGE (carrega uma vez, sob demanda). */
export async function ensureMunicipios(orgId) {
  const db = getDb();
  if (await db.get('SELECT 1 FROM municipios LIMIT 1')) return true;
  if (!ibgeLoading) {
    ibgeLoading = (async () => {
      const c = await instantiate(orgId, 'ibge');
      if (!c) return false;
      const list = await c.municipios();
      await tx(async (t) => {
        for (const m of list) await t.run('INSERT OR REPLACE INTO municipios (ibge_id, nome, nome_norm, uf) VALUES (?, ?, ?, ?)', m.ibge_id, m.nome, norm(m.nome), m.uf);
      });
      return true;
    })().catch((e) => { console.warn('[ibge] não foi possível carregar municípios:', e.message); ibgeLoading = null; return false; });
  }
  return ibgeLoading;
}

export async function findMunicipio(name, uf) {
  const db = getDb();
  const n = norm(name);
  const rows = await db.all('SELECT * FROM municipios WHERE nome_norm = ?' + (uf ? ' AND uf = ?' : ''), ...(uf ? [n, uf] : [n]));
  if (rows.length === 1) return rows[0];
  if (rows.length > 1) {
    // homônimos: prefere o de UF informada ou o mais populoso conhecido
    const k = KNOWN_CITIES[n];
    const cover = rfUfs();
    return rows.find((r) => r.uf === k?.uf) || rows.find((r) => cover.includes(r.uf)) || rows[0];
  }
  return null;
}

async function geocode(orgId, text, signal) {
  const key = 'geo:' + norm(text);
  const hit = await cache.get(key);
  if (hit !== undefined) return hit;
  const order = ['google_places', 'here', 'osm_photon', 'osm_nominatim'];
  const geos = (await activeConnectors(orgId, 'geocode')).sort((a, b) => (order.indexOf(a.id) + 99) % 99 - (order.indexOf(b.id) + 99) % 99);
  for (const g of geos) {
    try {
      const r = await (await instantiate(orgId, g.id, { signal })).geocode(text);
      if (r) { await cache.set(key, { ...r, provider: g.id }, 30 * 86400); return { ...r, provider: g.id }; }
    } catch (e) {
      console.warn(`[geocode] ${g.id}: ${e.message}`);
    }
  }
  return null;
}

function radiusFromBbox(bbox, fallback) {
  if (!bbox) return fallback;
  const d = haversine({ lat: bbox[0], lng: bbox[1] }, { lat: bbox[2], lng: bbox[3] });
  return Math.max(1000, Math.min(Math.round(d / 2), 50000));
}

/**
 * @returns {Promise<{city,state,district,cep,lat,lng,radius_m,bbox,ibge_id,ddd,label,precision,warnings:string[]}>}
 */
export async function resolveLocation(orgId, loc = {}, { signal } = {}) {
  const out = { city: loc.city || null, state: loc.state || null, district: loc.district || null, cep: loc.cep || null, lat: null, lng: null, radius_m: null, bbox: null, ibge_id: null, ddd: null, label: null, precision: 'none', warnings: [] };

  if (out.cep) {
    const v = (await activeConnectors(orgId, 'cep'))[0];
    if (v) {
      try {
        const r = await (await instantiate(orgId, v.id, { signal })).cep(out.cep);
        if (r) Object.assign(out, { city: out.city || r.city, state: out.state || r.state, district: out.district || r.district, ibge_id: r.ibge_id, ddd: r.ddd, street: r.street });
        else out.warnings.push(`CEP ${out.cep} não encontrado`);
      } catch (e) { out.warnings.push(`ViaCEP indisponível: ${e.message}`); }
    }
  }

  if (out.city) {
    await ensureMunicipios(orgId);
    const m = await findMunicipio(out.city, out.state);
    if (m) Object.assign(out, { city: m.nome, state: m.uf, ibge_id: out.ibge_id || m.ibge_id });
    else if (loc.unverified && await getDb().get('SELECT 1 FROM municipios LIMIT 1')) out.warnings.push(`Cidade "${out.city}" não reconhecida na base do IBGE`);
  }

  const parts = [out.street && out.cep ? out.street : null, out.district, out.city, out.state ? UFS[out.state] : null, 'Brasil'].filter(Boolean);
  const text = out.city || out.district || out.state ? parts.join(', ') : null;
  let g = text ? await geocode(orgId, text, signal) : null;
  if (!g && out.city) {
    const k = KNOWN_CITIES[norm(out.city)];
    if (k) g = { lat: k.lat, lng: k.lng, provider: 'local' };
  }
  if (!g && out.state && !out.city) {
    const k = KNOWN_CITIES[norm(STATE_CAPITALS[out.state])];
    if (k) { g = { lat: k.lat, lng: k.lng, provider: 'local' }; out.warnings.push('Busca estadual centrada na capital'); }
  }
  if (g) {
    out.lat = g.lat; out.lng = g.lng; out.bbox = g.bbox || null; out.label = g.label || null;
    if (out.cep && out.street) { out.precision = 'cep'; out.radius_m = 1500; out.bbox = null; }
    else if (out.district) { out.precision = 'district'; out.radius_m = Math.min(radiusFromBbox(g.bbox, 2500), 4000); }
    else if (out.city) { out.precision = 'city'; out.radius_m = radiusFromBbox(g.bbox, 15000); }
    else if (out.state) { out.precision = 'state'; out.radius_m = 50000; }
    // área muito grande para Overpass/APIs: usa círculo em vez de bbox estadual
    if (out.bbox && haversine({ lat: out.bbox[0], lng: out.bbox[1] }, { lat: out.bbox[2], lng: out.bbox[3] }) > 120000) out.bbox = null;
  } else if (text) {
    out.warnings.push('Não foi possível geocodificar o local; fontes que exigem coordenadas serão ignoradas');
  }
  out.label ||= [out.district, out.city, out.state].filter(Boolean).join(', ') || null;
  return out;
}
