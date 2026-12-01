// Teste ponta a ponta: servidor HTTP real, banco SQLite real, fontes externas simuladas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'busca-e2e-'));
process.env.CONNECTOR_TIMEOUT_MS = '5000';
const { installMockFetch } = await import('./helpers/mock-fetch.js');
const { createApp } = await import('../src/server.js');

let server, base, cookie = '';
async function call(method, path, body, headers = {}) {
  const res = await fetch(base + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'busca', Cookie: cookie, ...headers },
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, body: ct.includes('json') ? await res.json() : await res.text(), headers: res.headers };
}

before(async () => {
  installMockFetch();
  const realFetch = globalThis.fetch;
  globalThis.fetch = realFetch; // o cliente de teste usa o fetch real; os conectores usam __BUSCA_FETCH__
  server = await createApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('autenticação e proteção', async () => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  const r = await call('POST', '/api/auth/register', { email: 'ana@empresa.com', password: 'senha-forte-1', name: 'Ana', orgName: 'Empresa X' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'admin');
  assert.equal((await call('GET', '/api/me')).body.org.name, 'Empresa X');
  assert.equal((await call('POST', '/api/lists', { name: 'x' }, { 'X-Requested-With': '' })).status, 403); // CSRF
});

test('configurar fontes: credenciais criptografadas e mascaradas', async () => {
  let r = await call('PUT', '/api/connectors/google_places', { credentials: { GOOGLE_MAPS_API_KEY: 'test-google-key' } });
  assert.equal(r.body.enabled, true);
  assert.equal(r.body.configured, true);
  assert.equal(r.body.credentials.GOOGLE_MAPS_API_KEY, '••••-key');
  await call('PUT', '/api/connectors/compras_gov_fornecedores', { enabled: false });
  await call('PUT', '/api/connectors/instagram_graph', { credentials: { META_ACCESS_TOKEN: 't', IG_BUSINESS_ACCOUNT_ID: '1' } });
  r = await call('POST', '/api/connectors/google_places/test');
  assert.equal(r.body.ok, true);
});

test('pesquisa do enunciado: dentistas em Goiânia com Instagram e sem site', async () => {
  const r = await call('POST', '/api/searches?wait=true', { q: 'Clínicas odontológicas em Goiânia que possuem Instagram, mas não possuem site' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = r.body;
  assert.equal(s.status, 'done');
  assert.equal(s.stats.sources.google_places.status, 'ok');
  assert.equal(s.stats.sources.osm_overpass.status, 'ok');
  const names = s.results.map((c) => c.name).sort();
  assert.deepEqual(names, ['Clínica Odonto Center', 'Clínica Sorriso Feliz']);
  for (const c of s.results) { assert.equal(c.flags.has_instagram, true); assert.equal(c.flags.has_website, false); }
  const sf = s.results.find((c) => c.name === 'Clínica Sorriso Feliz');
  assert.deepEqual([...new Set(sf.sources.map((x) => x.connector))].sort(), ['google_places', 'instagram_graph', 'osm_overpass']);
  assert.ok(sf.emails.some((e) => e.value === 'contato@sorrisofeliz.com.br')); // veio da bio do Instagram
  assert.ok(!names.includes('Dentista de São Paulo (fora da área)'));
});

test('pesquisa com site → enriquecimento por site e CNPJ', async () => {
  const r = await call('POST', '/api/searches?wait=true', { q: 'dentistas em Goiânia com site e com e-mail' });
  const ov = r.body.results.find((c) => c.name.startsWith('OdontoVida'));
  assert.ok(ov, JSON.stringify(r.body.results.map((c) => c.name)));
  assert.equal(ov.cnpj, '11.222.333/0001-81');
  assert.ok(ov.emails.some((e) => e.value === 'atendimento@odontovida.com.br'));
  assert.ok(ov.phones.some((p) => p.whatsapp === 'confirmed'));
  assert.ok(ov.sources.some((s) => s.connector === 'brasilapi_cnpj'));
  // implantesgoias bloqueia robôs: sem e-mail → não passa no filtro "com e-mail"
  assert.ok(!r.body.results.some((c) => c.name === 'Implantes Goiás'));
});

test('pesquisa assíncrona com eventos SSE', async () => {
  const r = await call('POST', '/api/searches', { q: 'dentistas em Goiânia com telefone' });
  assert.equal(r.status, 202);
  const res = await fetch(`${base}/api/searches/${r.body.id}/events`, { headers: { Cookie: cookie } });
  const txt = await res.text();
  assert.match(txt, /event: parsed/);
  assert.match(txt, /event: source/);
  assert.match(txt, /event: done/);
  const snap = await call('GET', `/api/searches/${r.body.id}`);
  assert.ok(snap.body.results.length >= 4);
  assert.ok(snap.body.results.every((c) => c.flags.has_phone));
});

test('consulta por CNPJ', async () => {
  const r = await call('POST', '/api/searches?wait=true', { q: 'CNPJ 11.222.333/0001-81' });
  assert.equal(r.body.results.length, 1);
  assert.equal(r.body.results[0].legal_name, 'ODONTOVIDA SERVICOS ODONTOLOGICOS LTDA');
});

test('listas, status, exportação CSV e supressão LGPD', async () => {
  const hist = await call('GET', '/api/searches');
  const first = hist.body.find((s) => s.query_text.startsWith('dentistas em Goiânia com telefone'));
  const snap = (await call('GET', `/api/searches/${first.id}`)).body;
  const l = await call('POST', '/api/lists', { name: 'Dentistas Goiânia' });
  const ids = snap.results.map((c) => c.id);
  assert.equal((await call('POST', `/api/lists/${l.body.id}/items`, { company_ids: ids })).body.added, ids.length);
  await call('PATCH', `/api/lists/${l.body.id}/items/${ids[0]}`, { status: 'contatado', notes: 'Retornar sexta' });
  const lst = await call('GET', `/api/lists/${l.body.id}`);
  assert.equal(lst.body.items.find((i) => i.id === ids[0]).list_status, 'contatado');
  const csv = await call('GET', `/api/lists/${l.body.id}/export`);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.body, /Retornar sexta/);
  assert.match(csv.body, /wa\.me/);

  await call('POST', '/api/suppression', { kind: 'phone', value: '(62) 3222-1234' });
  const again = await call('POST', '/api/searches?wait=true', { q: 'dentistas em Goiânia com telefone' });
  assert.ok(!again.body.results.some((c) => c.phones.some((p) => p.e164 === '+556232221234')));
});

test('API key para integração', async () => {
  const k = await call('POST', '/api/api-keys', { name: 'CRM' });
  assert.match(k.body.key, /^bsk_/);
  const saved = cookie; cookie = '';
  const r = await call('POST', '/api/parse', { q: 'padarias em São Paulo' }, { Authorization: `Bearer ${k.body.key}`, 'X-Requested-With': '' });
  assert.equal(r.status, 200);
  assert.equal(r.body.segment.id, 'padaria');
  cookie = saved;
});

test('mensagens automáticas: modelo padrão, edição, renderização e registro de contato', async () => {
  let r = await call('GET', '/api/templates');
  assert.equal(r.body.templates.length, 2); // padrão + "Enviar currículo"
  assert.ok(r.body.templates[0].is_default);
  assert.ok(r.body.templates.some((t) => t.name === 'Enviar currículo'));
  const t = await call('POST', '/api/templates', { name: 'Orçamento', body: '{saudacao}! Faz orçamento, {nome}?', is_default: true });
  assert.equal(t.body.is_default, true);
  r = await call('GET', '/api/templates');
  assert.equal(r.body.templates.filter((x) => x.is_default).length, 1);
  const hist = await call('GET', '/api/searches');
  const snap = (await call('GET', `/api/searches/${hist.body[0].id}`)).body;
  const c = snap.results.find((x) => x.phones.length);
  const rr = await call('GET', `/api/templates/${t.body.id}/render?company_id=${c.id}`);
  assert.match(rr.body.text, /^(Bom dia|Boa tarde|Boa noite)! Faz orçamento, /);
  assert.match(rr.body.url, /^https:\/\/wa\.me\/55\d+\?text=/);
  assert.equal((await call('POST', '/api/contacts', { company_id: c.id, template_id: t.body.id })).body.ok, true);
  assert.ok((await call('GET', '/api/contacts')).body.includes(c.id));
  assert.equal((await call('POST', '/api/templates', { name: '', body: 'x' })).status, 400);
});
