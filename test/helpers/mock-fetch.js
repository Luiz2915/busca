// fetch simulado com respostas no formato real de cada API (usado nos testes, sem rede).
export const calls = [];

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const html = (s, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
const text = (s, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/plain' } });

const comp = (longText, types, shortText) => ({ longText, shortText: shortText || longText, types });
export const GOOGLE_PLACES = {
  places: [
    {
      id: 'ChIJsorriso', displayName: { text: 'Clínica Sorriso Feliz' }, formattedAddress: 'R. T-55, 120 - St. Bueno, Goiânia - GO, 74230-010',
      addressComponents: [comp('120', ['street_number']), comp('Rua T-55', ['route']), comp('Setor Bueno', ['sublocality_level_1', 'sublocality']), comp('Goiânia', ['administrative_area_level_2']), comp('Goiás', ['administrative_area_level_1'], 'GO'), comp('74230-010', ['postal_code'])],
      location: { latitude: -16.7065, longitude: -49.2655 }, nationalPhoneNumber: '(62) 3222-1234', websiteUri: 'https://www.instagram.com/sorrisofelizgyn/',
      rating: 4.8, userRatingCount: 212, types: ['dentist', 'health'], primaryTypeDisplayName: { text: 'Dentista' }, googleMapsUri: 'https://maps.google.com/?cid=1', businessStatus: 'OPERATIONAL',
    },
    {
      id: 'ChIJodontovida', displayName: { text: 'OdontoVida Goiânia' }, formattedAddress: 'Av. 85, 1000 - St. Marista, Goiânia - GO',
      addressComponents: [comp('Avenida 85', ['route']), comp('1000', ['street_number']), comp('Setor Marista', ['sublocality_level_1']), comp('Goiânia', ['administrative_area_level_2']), comp('GO', ['administrative_area_level_1'])],
      location: { latitude: -16.7001, longitude: -49.2611 }, nationalPhoneNumber: '(62) 99123-4567', websiteUri: 'https://odontovida.com.br/', rating: 4.5, userRatingCount: 80, types: ['dentist'], businessStatus: 'OPERATIONAL',
    },
    {
      id: 'ChIJpaulo', displayName: { text: 'Dr. Paulo Mendes Odontologia' }, formattedAddress: 'Goiânia - GO',
      addressComponents: [comp('Goiânia', ['administrative_area_level_2']), comp('GO', ['administrative_area_level_1'])], location: { latitude: -16.69, longitude: -49.27 }, types: ['dentist'],
    },
    {
      id: 'ChIJdente', displayName: { text: 'Dente de Leite Odontopediatria' }, formattedAddress: 'Goiânia - GO',
      addressComponents: [comp('Goiânia', ['administrative_area_level_2']), comp('GO', ['administrative_area_level_1'])], location: { latitude: -16.68, longitude: -49.25 },
      nationalPhoneNumber: '(62) 3555-0001', websiteUri: 'https://linktr.ee/dentedeleite', types: ['dentist'],
    },
    {
      id: 'ChIJimplantes', displayName: { text: 'Implantes Goiás' }, formattedAddress: 'Goiânia - GO',
      addressComponents: [comp('Goiânia', ['administrative_area_level_2']), comp('GO', ['administrative_area_level_1'])], location: { latitude: -16.67, longitude: -49.26 },
      nationalPhoneNumber: '(62) 3333-4444', websiteUri: 'https://implantesgoias.com.br', types: ['dentist'],
    },
    {
      id: 'ChIJsp', displayName: { text: 'Dentista de São Paulo (fora da área)' }, formattedAddress: 'São Paulo - SP',
      addressComponents: [comp('São Paulo', ['administrative_area_level_2']), comp('SP', ['administrative_area_level_1'])], location: { latitude: -23.55, longitude: -46.63 }, nationalPhoneNumber: '(11) 3333-0000',
    },
  ],
};

export const OVERPASS = {
  elements: [
    { type: 'node', id: 101, lat: -16.70652, lon: -49.26548, tags: { amenity: 'dentist', name: 'Sorriso Feliz', phone: '+55 62 3222-1234', 'contact:instagram': 'https://instagram.com/sorrisofelizgyn', 'addr:street': 'Rua T-55', 'addr:housenumber': '120', 'addr:suburb': 'Setor Bueno', 'addr:city': 'Goiânia' } },
    { type: 'way', id: 202, center: { lat: -16.71, lon: -49.28 }, tags: { amenity: 'dentist', name: 'Clínica Odonto Center', 'contact:phone': '(62) 98888-7777', 'contact:instagram': 'odontocentergo', 'contact:whatsapp': '+5562988887777', email: 'contato@odontocenter.com.br' } },
    { type: 'node', id: 303, lat: -16.69, lon: -49.24, tags: { amenity: 'dentist' } },
  ],
};

const ODONTOVIDA_HOME = `<!doctype html><html><head><title>OdontoVida</title><meta name="description" content="Clínica odontológica em Goiânia">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Dentist","name":"OdontoVida","telephone":"+55 62 3201-0000","sameAs":["https://www.facebook.com/odontovidagyn"]}</script></head>
<body><a href="/contato">Fale conosco</a><a href="https://www.instagram.com/odontovidagyn">Instagram</a>
<a href="https://wa.me/5562991234567?text=Ol%C3%A1">WhatsApp</a><footer>OdontoVida Ltda — CNPJ 11.222.333/0001-81</footer></body></html>`;
const ODONTOVIDA_CONTATO = `<html><body><h1>Contato</h1><a href="mailto:atendimento@odontovida.com.br">atendimento@odontovida.com.br</a> Telefone: (62) 3201-0000</body></html>`;

export const BRASILAPI_11222333000181 = {
  cnpj: '11222333000181', razao_social: 'ODONTOVIDA SERVICOS ODONTOLOGICOS LTDA', nome_fantasia: 'ODONTOVIDA', descricao_situacao_cadastral: 'ATIVA',
  cnae_fiscal: 8630504, cnae_fiscal_descricao: 'Atividade odontológica', logradouro: '85', descricao_tipo_de_logradouro: 'AVENIDA', numero: '1000', bairro: 'SETOR MARISTA',
  municipio: 'GOIANIA', uf: 'GO', cep: '74160010', ddd_telefone_1: '6232010000', ddd_telefone_2: '', email: 'financeiro@odontovida.com.br', data_inicio_atividade: '2015-03-02', porte: 'MICRO EMPRESA',
  natureza_juridica: 'Sociedade Empresária Limitada', cnaes_secundarios: [{ codigo: 0, descricao: '' }], qsa: [{}],
};

export async function mockFetch(url, opts = {}) {
  const u = new URL(url);
  calls.push({ url: u.href, method: opts.method || 'GET', headers: opts.headers, body: opts.body });
  const p = u.pathname;
  switch (u.host) {
    case 'places.googleapis.com': {
      if (opts.headers?.['X-Goog-Api-Key'] !== 'test-google-key') return json({ error: { message: 'API key not valid' } }, 400);
      const body = JSON.parse(opts.body);
      if (/Goiânia|Goiás/.test(body.textQuery) && !String(opts.headers['X-Goog-FieldMask']).includes('viewport')) return json(GOOGLE_PLACES);
      if (String(opts.headers['X-Goog-FieldMask']).includes('viewport')) return json({ places: [{ location: { latitude: -16.6869, longitude: -49.2648 }, viewport: { low: { latitude: -16.83, longitude: -49.45 }, high: { latitude: -16.55, longitude: -49.1 } }, formattedAddress: 'Goiânia, GO, Brasil' }] });
      return json({ places: [] });
    }
    case 'overpass-api.de': return json(OVERPASS);
    case 'nominatim.openstreetmap.org':
      return json([{ lat: '-16.6869', lon: '-49.2648', display_name: 'Goiânia, Goiás, Brasil', boundingbox: ['-16.83', '-16.55', '-49.45', '-49.10'], address: { city: 'Goiânia', state: 'Goiás' }, addresstype: 'city' }]);
    case 'servicodados.ibge.gov.br':
      return json([
        { id: 5208707, nome: 'Goiânia', microrregiao: { mesorregiao: { UF: { sigla: 'GO' } } } },
        { id: 3550308, nome: 'São Paulo', microrregiao: { mesorregiao: { UF: { sigla: 'SP' } } } },
        { id: 5101837, nome: 'Boa Esperança do Norte', microrregiao: null, 'regiao-imediata': { 'regiao-intermediaria': { UF: { sigla: 'MT' } } } },
      ]);
    case 'viacep.com.br':
      return p.includes('74230010') ? json({ cep: '74230-010', logradouro: 'Rua T-55', bairro: 'Setor Bueno', localidade: 'Goiânia', uf: 'GO', ibge: '5208707', ddd: '62' }) : json({ erro: true });
    case 'brasilapi.com.br':
      return p.endsWith('11222333000181') ? json(BRASILAPI_11222333000181) : json({ message: 'CNPJ não encontrado' }, 404);
    case 'odontovida.com.br':
      if (p === '/robots.txt') return text('User-agent: *\nDisallow: /admin');
      if (p === '/contato') return html(ODONTOVIDA_CONTATO);
      return html(ODONTOVIDA_HOME);
    case 'implantesgoias.com.br':
      if (p === '/robots.txt') return text('User-agent: *\nDisallow: /');
      return html('<a href="mailto:nao-deveria@implantesgoias.com.br">x</a>');
    case 'places-api.foursquare.com':
      return json({ results: [{ fsq_place_id: 'fsq1', name: 'Clínica Odonto Center', latitude: -16.71001, longitude: -49.28001, location: { address: 'Rua 10', locality: 'Goiânia', region: 'GO', postcode: '74000-000' }, tel: '(62) 98888-7777', social_media: { instagram: 'odontocentergo', facebook_id: '12345' }, categories: [{ name: 'Dentista' }], rating: 8.6 }] });
    case 'discover.search.hereapi.com':
      return json({ items: [{ id: 'here:1', title: 'Implantes Goiás', resultType: 'place', position: { lat: -16.67, lng: -49.26 }, address: { label: 'Goiânia', city: 'Goiânia', stateCode: 'GO' }, contacts: [{ phone: [{ value: '+556233334444' }], www: [{ value: 'https://implantesgoias.com.br' }], email: [{ value: 'contato@implantesgoias.com.br' }] }], categories: [{ name: 'Dentista' }] }] });
    case 'api.tomtom.com':
      return json({ results: [{ id: 'tt1', poi: { name: 'OdontoVida', phone: '+55 62 99123-4567', url: 'odontovida.com.br', categories: ['dentist'] }, address: { freeformAddress: 'Av 85, Goiânia', municipality: 'Goiânia', countrySubdivisionCode: 'GO' }, position: { lat: -16.70011, lon: -49.26111 } }] });
    case 'api.yelp.com':
      return json({ businesses: [{ id: 'y1', name: 'Yelp Dentist', phone: '+556232221234', location: { city: 'Goiânia', state: 'GO', display_address: ['Goiânia'] }, coordinates: { latitude: -16.7065, longitude: -49.2655 }, rating: 4, review_count: 3, categories: [{ title: 'Dentists' }] }] });
    case 'graph.facebook.com':
      if (p.endsWith('/pages/search')) return json({ data: [{ id: '999', name: 'Sorriso Feliz Odontologia', link: 'https://www.facebook.com/sorrisofelizgyn', phone: '(62) 3222-1234', location: { city: 'Goiânia', state: 'GO', latitude: -16.7065, longitude: -49.2655 } }] });
      if (u.searchParams.get('fields')?.includes('sorrisofelizgyn')) return json({ business_discovery: { id: 'ig1', username: 'sorrisofelizgyn', name: 'Sorriso Feliz', biography: 'Clínica odontológica 🦷 WhatsApp (62) 99777-1234 · contato@sorrisofeliz.com.br', followers_count: 5400, media_count: 320 } });
      return json({ error: { message: 'Invalid user' } }, 400);
    case 'www.googleapis.com':
      if (p.endsWith('/search')) return json({ items: [{ id: { channelId: 'UC1' } }] });
      return json({ items: [{ id: 'UC1', snippet: { title: 'Canal Odonto', description: 'Site: https://canalodonto.com.br contato: canal@odonto.com.br (62) 3000-1111', customUrl: '@canalodonto' }, statistics: { subscriberCount: '1200' } }] });
    default:
      return new Response('not found', { status: 404 });
  }
}

export function installMockFetch() {
  calls.length = 0;
  globalThis.__BUSCA_FETCH__ = mockFetch;
}
