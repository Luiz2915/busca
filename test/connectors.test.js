import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'busca-conn-'));
const { installMockFetch, calls } = await import('./helpers/mock-fetch.js');
const { loadConnectors, getConnectorClass, allConnectorClasses } = await import('../src/connectors/registry.js');
const { initDb } = await import('../src/db/index.js');

const LOC = { city: 'Goiânia', state: 'GO', lat: -16.6869, lng: -49.2648, radius_m: 15000, bbox: [-16.83, -49.45, -16.55, -49.1], ddd: '62' };
const Q = { terms: 'dentistas', segment: { id: 'dentista', label: 'Clínica odontológica', osm: [['amenity', 'dentist']], google: 'dentist', cnae: ['8630504'] }, filters: {} };
const make = (id, credentials = {}, options = {}) => new (getConnectorClass(id))({ orgId: 1, credentials, options });

before(async () => { await initDb(); installMockFetch(); await loadConnectors(); });

test('registro carrega conectores JS e manifestos JSON', () => {
  const ids = allConnectorClasses().map((c) => c.meta.id);
  for (const id of ['google_places', 'osm_overpass', 'foursquare', 'here', 'tomtom', 'azure_maps', 'apple_maps', 'yelp', 'brasilapi_cnpj', 'receita_local', 'website_crawler', 'instagram_graph', 'facebook_pages', 'youtube', 'mercadolivre', 'compras_gov_fornecedores', 'casa_dos_dados', 'linkedin', 'ckan_dados_abertos', 'diretorios_jsonld'])
    assert.ok(ids.includes(id), id);
});

test('Google Places (New): campos, classificação de URL e paginação', async () => {
  const r = await make('google_places', { GOOGLE_MAPS_API_KEY: 'test-google-key' }).search(Q, LOC);
  const call = calls.find((c) => c.url.includes('places:searchText'));
  assert.equal(JSON.parse(call.body).includedType, 'dentist');
  assert.match(call.headers['X-Goog-FieldMask'], /places.websiteUri/);
  const s = r.find((x) => x.name === 'Clínica Sorriso Feliz');
  assert.equal(s.website, null);
  assert.equal(s.socials.instagram.handle, 'sorrisofelizgyn');
  assert.equal(s.address.district, 'Setor Bueno');
  assert.equal(s.address.cep, '74230-010');
  assert.equal(s.rating, 4.8);
  assert.equal(r.find((x) => x.name === 'Dente de Leite Odontopediatria').website, null); // linktr.ee não é site próprio
});

test('Google Places: sem chave → erro de configuração', async () => {
  await assert.rejects(() => make('google_places').search(Q, LOC), /Credenciais ausentes/);
});

test('Overpass: consulta por tags OSM e contatos', async () => {
  const c = make('osm_overpass');
  const ql = c.buildQuery(Q, LOC, 100);
  assert.match(ql, /nwr\["amenity"="dentist"\]\(-16.83,-49.45,-16.55,-49.1\)/);
  const r = await c.search(Q, LOC);
  assert.equal(r.length, 2); // elemento sem nome é ignorado
  const oc = r.find((x) => x.name === 'Clínica Odonto Center');
  assert.equal(oc.phones[0].whatsapp, 'confirmed');
  assert.equal(oc.emails[0].value, 'contato@odontocenter.com.br');
  assert.equal(oc.address.city, 'Goiânia');
});

test('Foursquare, HERE, TomTom, Yelp normalizam para o mesmo modelo', async () => {
  const f = await make('foursquare', { FOURSQUARE_API_KEY: 'k' }).search(Q, LOC);
  assert.equal(f[0].socials.instagram.handle, 'odontocentergo');
  assert.equal(f[0].rating, 4.3);
  const h = await make('here', { HERE_API_KEY: 'k' }).search(Q, LOC);
  assert.equal(h[0].emails[0].value, 'contato@implantesgoias.com.br');
  assert.equal(h[0].address.state, 'GO');
  const t = await make('tomtom', { TOMTOM_API_KEY: 'k' }).search(Q, LOC);
  assert.equal(t[0].website, 'https://odontovida.com.br');
  const y = await make('yelp', { YELP_API_KEY: 'k' }).search(Q, LOC);
  assert.equal(y[0].phones[0].e164, '+556232221234');
});

test('BrasilAPI CNPJ', async () => {
  const c = await make('brasilapi_cnpj').lookupCnpj('11.222.333/0001-81');
  assert.equal(c.cnpj, '11.222.333/0001-81');
  assert.equal(c.legal_name, 'ODONTOVIDA SERVICOS ODONTOLOGICOS LTDA');
  assert.equal(c.emails[0].value, 'financeiro@odontovida.com.br');
  assert.equal(c.address.city, 'Goiania');
  assert.equal(await make('brasilapi_cnpj').lookupCnpj('00000000000000'), null);
});

test('Crawler de sites: e-mail, WhatsApp, redes, CNPJ, JSON-LD e robots.txt', async () => {
  const w = make('website_crawler');
  const r = await w.enrich({ name: 'OdontoVida', website: 'https://odontovida.com.br/' });
  assert.ok(r.emails.some((e) => e.value === 'atendimento@odontovida.com.br'));
  assert.ok(r.phones.some((p) => p.e164 === '+5562991234567' && p.whatsapp === 'confirmed'));
  assert.ok(r.phones.some((p) => p.e164 === '+556232010000'));
  assert.equal(r.socials.instagram.handle, 'odontovidagyn');
  assert.equal(r.socials.facebook.handle, 'odontovidagyn');
  assert.equal(r.cnpj, '11.222.333/0001-81');
  // robots.txt bloqueia tudo → não acessa
  assert.equal(await w.enrich({ name: 'Implantes', website: 'https://implantesgoias.com.br' }), null);
  assert.ok(!calls.some((c) => c.url === 'https://implantesgoias.com.br/'));
});

test('Instagram Business Discovery extrai contatos da bio', async () => {
  const r = await make('instagram_graph', { META_ACCESS_TOKEN: 't', IG_BUSINESS_ACCOUNT_ID: '1' }).enrich({ socials: { instagram: { handle: 'sorrisofelizgyn' } } });
  assert.equal(r.emails[0].value, 'contato@sorrisofeliz.com.br');
  assert.equal(r.phones[0].whatsapp, 'likely');
  assert.equal(r.extra.instagram_followers, 5400);
});

test('Facebook Pages e YouTube', async () => {
  const fb = await make('facebook_pages', { META_ACCESS_TOKEN: 't' }).search(Q, LOC);
  assert.equal(fb[0].socials.facebook.handle, 'sorrisofelizgyn');
  const yt = await make('youtube', { YOUTUBE_API_KEY: 'k' }).search(Q, LOC);
  assert.equal(yt[0].website, 'https://canalodonto.com.br');
  assert.equal(yt[0].emails[0].value, 'canal@odonto.com.br');
});

test('manifesto de parceiro exige credencial e URL base', () => {
  const C = getConnectorClass('casa_dos_dados');
  assert.equal(C.meta.status, 'requires_partnership');
  assert.equal(C.isConfigured({}), false);
  assert.equal(C.isConfigured({ base_url: 'https://api.parceiro.com' }), true);
});
