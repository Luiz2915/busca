import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'busca-unit-'));
const { parseQuery } = await import('../src/search/parser.js');
const { normalizePhone, extractPhones, phoneFromWhatsappLink } = await import('../src/core/phone.js');
const { CompanyBuilder, classifyUrl, flags } = await import('../src/core/model.js');
const { dedupe } = await import('../src/search/merge.js');
const { passesFilters, inLocation } = await import('../src/search/filters.js');
const { getPath, renderTemplate } = await import('../src/connectors/declarative.js');
const { parseRobots } = await import('../src/core/html.js');
const { isValidCnpj, similarity } = await import('../src/core/text.js');
const { toCsv } = await import('../src/services/lists.js');

test('parser: exemplo do enunciado', () => {
  const q = parseQuery('Clínicas odontológicas em Goiânia que possuem Instagram, mas não possuem site.');
  assert.equal(q.segment.id, 'dentista');
  assert.equal(q.location.city, 'Goiânia');
  assert.equal(q.location.state, 'GO');
  assert.deepEqual(q.filters, { has_instagram: true, has_website: false });
});

test('parser: combinações de filtros, bairro, UF, CEP, CNPJ, produtos', () => {
  let q = parseQuery('pet shops no bairro Setor Bueno em Goiânia com WhatsApp e e-mail, sem site');
  assert.equal(q.segment.id, 'pet_shop');
  assert.equal(q.location.district, 'Setor Bueno');
  assert.deepEqual(q.filters, { has_whatsapp: true, has_email: true, has_website: false });
  q = parseQuery('academias no estado de Goiás sem redes sociais');
  assert.equal(q.location.state, 'GO');
  assert.equal(q.location.city, null);
  assert.equal(q.filters.has_social, false);
  q = parseQuery('oficina mecânica CEP 74230-010');
  assert.equal(q.location.cep, '74230-010');
  assert.equal(q.segment.id, 'oficina');
  q = parseQuery('CNPJ 11.222.333/0001-81');
  assert.equal(q.mode, 'cnpj');
  assert.equal(q.cnpj, '11.222.333/0001-81');
  q = parseQuery('lojas que vendem bicicletas em Uberaba/MG');
  assert.deepEqual(q.products, ['bicicletas']);
  assert.equal(q.location.city, 'Uberaba');
  assert.equal(q.location.state, 'MG');
  q = parseQuery('restaurantes em Campinas com avaliação acima de 4,5 sem MEI');
  assert.equal(q.filters.min_rating, 4.5);
  assert.equal(q.filters.exclude_mei, true);
  q = parseQuery('"Sorriso Feliz" em Goiânia');
  assert.equal(q.mode, 'name');
  assert.equal(q.name, 'Sorriso Feliz');
});

test('parser: sobrescritas da interface prevalecem', () => {
  const q = parseQuery('dentistas em Goiânia com site', { filters: { has_website: false, has_phone: true }, location: { district: 'Setor Oeste' } });
  assert.equal(q.filters.has_website, false);
  assert.equal(q.filters.has_phone, true);
  assert.equal(q.location.district, 'Setor Oeste');
});

test('telefones brasileiros: normalização, celular, WhatsApp', () => {
  assert.deepEqual(normalizePhone('(62) 3222-1234'), { e164: '+556232221234', display: '(62) 3222-1234', type: 'fixed' });
  assert.equal(normalizePhone('+55 62 99123-4567').type, 'mobile');
  assert.equal(normalizePhone('62 9123-4567').e164, '+5562991234567'); // celular antigo sem o 9
  assert.equal(normalizePhone('0800 123 4567').type, 'tollfree');
  assert.equal(normalizePhone('(20) 3222-1234'), null); // DDD inexistente
  assert.equal(normalizePhone('3222-1234', '62').e164, '+556232221234');
  assert.equal(phoneFromWhatsappLink('https://api.whatsapp.com/send?phone=5562991234567&text=oi').e164, '+5562991234567');
  assert.equal(extractPhones('Ligue (62) 3201-0000 ou WhatsApp 62 99777-1234').length, 2);
});

test('URLs: site próprio vs rede social vs agregador', () => {
  assert.equal(classifyUrl('https://www.instagram.com/x').network, 'instagram');
  assert.equal(classifyUrl('https://linktr.ee/x').kind, 'aggregator');
  assert.equal(classifyUrl('odontovida.com.br').kind, 'website');
  const c = new CompanyBuilder('t', 1).name('X').url('https://instagram.com/sorriso/').url('https://wa.me/5562991234567').build();
  assert.equal(c.website, null);
  assert.equal(c.socials.instagram.handle, 'sorriso');
  assert.equal(c.phones[0].whatsapp, 'confirmed');
  assert.equal(flags(c).has_website, false);
});

test('CNPJ e similaridade', () => {
  assert.ok(isValidCnpj('11.222.333/0001-81'));
  assert.ok(!isValidCnpj('11.222.333/0001-82'));
  assert.ok(similarity('Clínica Sorriso Feliz', 'Sorriso Feliz') > 0.8);
  assert.ok(similarity('Sorriso Feliz', 'Padaria Pão Quente') < 0.3);
});

test('deduplicação funde a mesma empresa de fontes diferentes e preserva proveniência', () => {
  const a = new CompanyBuilder('google_places', 'g1').name('Clínica Sorriso Feliz').geo(-16.7065, -49.2655).phone('(62) 3222-1234').address({ city: 'Goiânia', state: 'GO' }).build();
  const b = new CompanyBuilder('osm_overpass', 'n1').name('Sorriso Feliz').geo(-16.70652, -49.26548).social('instagram', 'sorrisofelizgyn').phone('62 3222 1234').build();
  const c = new CompanyBuilder('osm_overpass', 'n2').name('Padaria Central').geo(-16.70653, -49.26549).build();
  const d = new CompanyBuilder('receita_local', '1').cnpj('11222333000181').name('OdontoVida').address({ city: 'Goiânia' }).build();
  const e = new CompanyBuilder('brasilapi_cnpj', '2').cnpj('11.222.333/0001-81').name('ODONTOVIDA').email('x@odontovida.com.br').build();
  const out = dedupe([a, b, c, d, e]);
  assert.equal(out.length, 3);
  const s = out.find((x) => x.socials.instagram);
  assert.equal(s.name, 'Clínica Sorriso Feliz'); // nome da fonte de mapas tem prioridade
  assert.equal(s.sources.length, 2);
  assert.match(s.phones[0].source, /google_places,osm_overpass/);
  assert.equal(out.find((x) => x.cnpj).emails[0].value, 'x@odontovida.com.br');
});

test('filtros e local', () => {
  const c = new CompanyBuilder('x', 1).name('A').social('instagram', 'a').phone('62 98888-7777').address({ city: 'Goiânia', state: 'GO' }).geo(-16.7, -49.26).build();
  c.phones[0].whatsapp = 'likely';
  assert.ok(passesFilters(c, { has_instagram: true, has_website: false, has_whatsapp: true }));
  assert.ok(!passesFilters(c, { has_whatsapp: true, whatsapp_confirmed_only: true }));
  assert.ok(!passesFilters(c, { has_email: true }));
  assert.ok(passesFilters(c, { has_email: true }, { phase: 'pre' })); // enriquecimento ainda pode achar e-mail
  const loc = { city: 'Goiânia', state: 'GO', lat: -16.6869, lng: -49.2648, radius_m: 15000, precision: 'city' };
  assert.ok(inLocation(c, loc));
  const sp = new CompanyBuilder('x', 2).name('B').address({ city: 'São Paulo', state: 'SP' }).geo(-23.55, -46.63).build();
  assert.ok(!inLocation(sp, loc));
});

test('conectores declarativos: caminhos e templates', () => {
  const data = { data: { items: [{ nome: 'A', tels: [{ n: '1' }, { n: '2' }] }, { razao: 'B' }] } };
  assert.deepEqual(getPath(data, 'data.items[].nome'), ['A']);
  assert.deepEqual(getPath(data.data.items[0], 'tels[].n'), ['1', '2']);
  assert.equal(getPath(data.data.items[1], 'nome|razao'), 'B');
  assert.equal(renderTemplate('https://x/{{query}}?k={{cred.K}}', { query: 'a b', cred: { K: 'z' } }, { encode: true }), 'https://x/a%20b?k=z');
});

test('robots.txt', () => {
  const allow = parseRobots('User-agent: *\nDisallow: /admin\nAllow: /admin/public\n\nUser-agent: BadBot\nDisallow: /');
  assert.ok(allow('/contato'));
  assert.ok(!allow('/admin/x'));
  assert.ok(allow('/admin/public/a'));
  assert.ok(!parseRobots('User-agent: *\nDisallow: /')('/'));
});

test('CSV: BOM, separador ; e proteção contra fórmulas', () => {
  const c = new CompanyBuilder('x', 1).name('=HYPERLINK("http://mal")').phone('62 3222-1234').build();
  const csv = toCsv([c]);
  assert.ok(csv.startsWith('﻿Nome;'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://mal"")"`));
});

test('prestadores de serviço: plural, gênero e sinônimos', async () => {
  const { stem } = await import('../src/search/taxonomy.js');
  assert.equal(stem('costureiras'), stem('costureiro'));
  for (const [t, id] of [['costureiras em goiania', 'costureira'], ['cortadores de grama em goiania', 'jardinagem'], ['eletricistas em Goiânia', 'eletricista'],
    ['diaristas em goiania', 'diarista'], ['encanadores em goiania com whatsapp', 'encanador'], ['manicures em Goiânia', 'manicure'], ['bolos por encomenda em Anápolis', 'confeitaria_caseira']]) {
    const q = parseQuery(t);
    assert.equal(q.segment?.id, id, t);
    assert.equal(q.location.city ? true : false, true, t);
    assert.ok(q.segment.queries.length > 0);
  }
  const q = parseQuery('costureiras em goiania');
  assert.ok(q.segment.names.includes('costur'));
  assert.equal(q.segment.service, true);
  assert.equal(parseQuery('dentistas em Goiânia').segment.id, 'dentista'); // segmentos antigos continuam
});

test('local estrito: registro sem cidade nem coordenadas não entra em pesquisa por cidade', () => {
  const loc = { city: 'Goiânia', state: 'GO', lat: -16.6869, lng: -49.2648, radius_m: 15000, precision: 'city' };
  const semNada = new CompanyBuilder('compras', 1).name('Elétrica Paulista').build();
  const soUf = new CompanyBuilder('x', 2).name('Elétrica X').address({ state: 'SP' }).build();
  const soUfGo = new CompanyBuilder('x', 3).name('Costura Y').address({ state: 'GO' }).build();
  assert.ok(!inLocation(semNada, loc));
  assert.ok(!inLocation(soUf, loc));
  assert.ok(!inLocation(soUfGo, loc));
});

test('mensagens: variáveis, saudação e link do WhatsApp', async () => {
  const m = await import('../src/services/messages.js');
  const txt = m.renderTemplate('{saudacao}! Vi o contato de {nome} ({bairro}) — atende como {servico} em {cidade}?', { saudacao: 'Bom dia', nome: 'Ateliê da Maria', servico: 'costureira', cidade: 'Goiânia' });
  assert.equal(txt, 'Bom dia! Vi o contato de Ateliê da Maria — atende como costureira em Goiânia?');
  assert.equal(m.greeting(new Date('2026-11-29T12:00:00Z')), 'Bom dia'); // 09h em Brasília
  assert.equal(m.greeting(new Date('2026-11-29T23:00:00Z')), 'Boa noite');
  assert.equal(m.waUrl('+5562991234567', 'Olá, tudo bem?'), 'https://wa.me/5562991234567?text=Ol%C3%A1%2C%20tudo%20bem%3F');
  const c = new CompanyBuilder('x', 1).name('A').phone('(62) 3222-1234').phone('62 99123-4567').build();
  assert.equal(m.whatsappPhone(c).e164, '+5562991234567');
});
