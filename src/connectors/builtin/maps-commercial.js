// Conectores de mapas comerciais: Google Places (New), Foursquare, HERE, TomTom, Azure Maps (sucessor do Bing Maps),
// Apple Maps Server API e Yelp Fusion. Todos usam a localização resolvida (lat/lng + raio).
import { Connector, ConnectorError } from '../base.js';
import { normalizeUf } from '../../core/model.js';

// ───────────────────────── Google Places API (New) ─────────────────────────
export class GooglePlaces extends Connector {
  static meta = {
    id: 'google_places', handlesPhrases: true, name: 'Google Maps Platform — Places API (New)', category: 'maps',
    description: 'Text Search da Places API (New): nome, endereço, telefone, site, avaliação, horário e link do Google Maps. Até 60 resultados por busca (3 páginas).',
    docsUrl: 'https://developers.google.com/maps/documentation/places/web-service/text-search',
    auth: [{ key: 'GOOGLE_MAPS_API_KEY', label: 'Chave de API (Places API New ativada)', secret: true }],
    capabilities: ['search', 'geocode'], rateLimit: { rps: 5 }, defaultEnabled: true, retentionDays: 30,
    returns: ['phone', 'website', 'rating', 'hours'],
    terms: 'Termos da Google Maps Platform: conteúdo não pode ser armazenado além do place_id (lat/lng por até 30 dias). O Busca guarda o place_id e expira os dados brutos em 30 dias.',
    costNote: 'Cobrado por requisição (SKU Text Search Pro/Enterprise conforme campos), com cota mensal gratuita. Cada pesquisa faz até "Máx. de requisições" chamadas.',
    optionsSchema: [
      { key: 'maxRequests', label: 'Máx. de requisições por pesquisa (custo)', default: '12' },
      { key: 'maxPhrases', label: 'Frases por segmento (ex.: costureira, ateliê de costura…)', default: '4' },
      { key: 'coverage', label: 'Cobertura: "normal" ou "ampla" (grade 2×2 na cidade, mais resultados e mais custo)', default: 'normal' },
    ],
  };
  static FIELDS = ['places.id', 'places.displayName', 'places.formattedAddress', 'places.addressComponents', 'places.location', 'places.nationalPhoneNumber',
    'places.internationalPhoneNumber', 'places.websiteUri', 'places.rating', 'places.userRatingCount', 'places.types', 'places.primaryTypeDisplayName',
    'places.googleMapsUri', 'places.businessStatus', 'places.regularOpeningHours.weekdayDescriptions', 'nextPageToken'].join(',');

  /**
   * Cobre a cidade com várias consultas: cada frase do segmento ("costureira", "ateliê de costura",
   * "ajustes de roupas"...) e, na cobertura ampla, uma grade 2×2 sobre a área — a Places API devolve
   * no máximo 60 lugares por consulta, então uma consulta só nunca traz todos os prestadores da cidade.
   */
  async search(q, loc, { limit = 300 } = {}) {
    this.requireCreds();
    const maxReq = Number(this.options.maxRequests) || 12;
    const phrases = q.name ? [q.name] : (q.segment?.queries?.length ? q.segment.queries.slice(0, Number(this.options.maxPhrases) || 4) : [this.queryText(q, loc)]);
    const extra = [...(q.products || []), ...(q.services || [])].join(' ');
    const where = [loc?.district, loc?.city, loc?.state].filter(Boolean).join(', ');
    let cells = [null];
    if (this.options.coverage === 'ampla' && loc?.bbox && ['city', 'state'].includes(loc.precision)) {
      const [s0, w0, n0, e0] = loc.bbox, mLat = (s0 + n0) / 2, mLng = (w0 + e0) / 2;
      cells = [[s0, w0, mLat, mLng], [s0, mLng, mLat, e0], [mLat, w0, n0, mLng], [mLat, mLng, n0, e0]];
    }
    const seen = new Map();
    let requests = 0;
    outer: for (const phrase of phrases) {
      for (const cell of cells) {
        let pageToken;
        for (let page = 0; page < 3; page++) {
          if (requests >= maxReq || seen.size >= limit) break outer;
          const body = { textQuery: [phrase, extra].filter(Boolean).join(' ') + (where ? ` em ${where}` : ''), languageCode: 'pt-BR', regionCode: 'BR', pageSize: 20, pageToken };
          if (cell) body.locationRestriction = { rectangle: { low: { latitude: cell[0], longitude: cell[1] }, high: { latitude: cell[2], longitude: cell[3] } } };
          else if (loc?.lat != null) body.locationBias = { circle: { center: { latitude: loc.lat, longitude: loc.lng }, radius: Math.min(loc.radius_m || 10000, 50000) } };
          // tipo do Google só para comércios bem tipados; prestadores autônomos costumam estar mal classificados
          if (q.segment?.google && !q.name && !q.segment.service && phrase === phrases[0]) body.includedType = q.segment.google;
          const call = () => this.http.post('https://places.googleapis.com/v1/places:searchText', body, {
            headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': this.cred('GOOGLE_MAPS_API_KEY'), 'X-Goog-FieldMask': GooglePlaces.FIELDS },
          });
          let data;
          requests++;
          try { data = await call(); } catch (e) {
            if (e.status !== 400 || !body.includedType) throw e;
            delete body.includedType; // tipo não suportado: repete só com o texto
            data = await call();
          }
          for (const p of data?.places || []) if (!seen.has(p.id)) seen.set(p.id, this.toCompany(p, loc));
          pageToken = data?.nextPageToken;
          if (!pageToken) break;
        }
      }
    }
    return [...seen.values()];
  }

  toCompany(p, loc) {
    const b = this.builder(p.id, p.googleMapsUri);
    if (loc?.ddd) b.extra('ddd', loc.ddd);
    const comp = (type) => p.addressComponents?.find((c) => c.types?.includes(type));
    b.name(p.displayName?.text)
      .address({
        street: comp('route')?.longText, number: comp('street_number')?.longText,
        district: comp('sublocality_level_1')?.longText || comp('sublocality')?.longText,
        city: comp('administrative_area_level_2')?.longText || comp('locality')?.longText,
        state: comp('administrative_area_level_1')?.shortText, cep: comp('postal_code')?.longText,
        formatted: p.formattedAddress,
      })
      .geo(p.location?.latitude, p.location?.longitude)
      .phone(p.nationalPhoneNumber || p.internationalPhoneNumber)
      .url(p.websiteUri)
      .set('rating', p.rating).set('reviews_count', p.userRatingCount)
      .set('status', p.businessStatus === 'CLOSED_PERMANENTLY' ? 'fechada' : p.businessStatus === 'OPERATIONAL' ? 'ativa' : null)
      .set('opening_hours', p.regularOpeningHours?.weekdayDescriptions?.join('; '))
      .category(p.primaryTypeDisplayName?.text || (p.types || []).filter((t) => !['point_of_interest', 'establishment', 'health'].includes(t))[0]);
    return b.build();
  }

  async geocode(text) {
    this.requireCreds();
    const data = await this.http.post('https://places.googleapis.com/v1/places:searchText', { textQuery: text, languageCode: 'pt-BR', regionCode: 'BR', pageSize: 1 }, {
      headers: { 'X-Goog-Api-Key': this.cred('GOOGLE_MAPS_API_KEY'), 'X-Goog-FieldMask': 'places.location,places.viewport,places.formattedAddress' },
    });
    const p = data?.places?.[0];
    if (!p) return null;
    const v = p.viewport;
    return { lat: p.location.latitude, lng: p.location.longitude, label: p.formattedAddress, bbox: v ? [v.low.latitude, v.low.longitude, v.high.latitude, v.high.longitude] : null };
  }
}

// ───────────────────────── Foursquare Places API ─────────────────────────
export class Foursquare extends Connector {
  static meta = {
    id: 'foursquare', name: 'Foursquare Places API', category: 'maps',
    description: 'Busca de locais da Foursquare com telefone, site, e-mail e redes sociais (Instagram, Facebook, Twitter) quando disponíveis.',
    docsUrl: 'https://docs.foursquare.com/developer/reference/place-search',
    auth: [{ key: 'FOURSQUARE_API_KEY', label: 'Service API Key', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 10 }, defaultEnabled: true, returns: ['phone', 'website', 'email', 'socials', 'rating'],
    terms: 'Termos da Foursquare Places API; atribuição obrigatória.', costNote: 'Campos "Pro"/"Premium" (tel, email, social_media) são cobrados por chamada.',
    optionsSchema: [{ key: 'apiVersion', label: 'X-Places-Api-Version', default: '2025-06-17' }],
  };
  async search(q, loc, { limit = 50 } = {}) {
    this.requireCreds();
    if (loc?.lat == null && !loc?.city) throw new ConnectorError('Foursquare precisa de localização', { code: 'needs_location' });
    const data = await this.http.get('https://places-api.foursquare.com/places/search', {
      headers: { Authorization: `Bearer ${this.cred('FOURSQUARE_API_KEY')}`, 'X-Places-Api-Version': this.options.apiVersion || '2025-06-17' },
      query: {
        query: this.queryText(q, loc), limit: Math.min(limit, 50),
        ll: loc?.lat != null ? `${loc.lat},${loc.lng}` : undefined, radius: loc?.lat != null ? Math.min(loc.radius_m || 10000, 100000) : undefined,
        near: loc?.lat == null ? [loc.city, loc.state, 'Brasil'].filter(Boolean).join(', ') : undefined,
        fields: 'fsq_place_id,name,latitude,longitude,location,tel,email,website,social_media,categories,rating,link,hours',
      },
    });
    return (data?.results || []).map((p) => {
      const b = this.builder(p.fsq_place_id || p.fsq_id, p.link ? `https://foursquare.com${p.link}` : null);
      if (loc?.ddd) b.extra('ddd', loc.ddd);
      const l = p.location || {};
      b.name(p.name).geo(p.latitude ?? p.geocodes?.main?.latitude, p.longitude ?? p.geocodes?.main?.longitude)
        .address({ street: l.address, district: l.neighborhood?.[0], city: l.locality, state: l.region, cep: l.postcode, formatted: l.formatted_address })
        .phone(p.tel).email(p.email).url(p.website)
        .social('instagram', p.social_media?.instagram).social('facebook', p.social_media?.facebook_id).social('twitter', p.social_media?.twitter)
        .set('rating', p.rating ? p.rating / 2 : null).set('opening_hours', p.hours?.display)
        .category((p.categories || []).map((c) => c.name));
      return b.build();
    });
  }
}

// ───────────────────────── HERE Geocoding & Search (Discover) ─────────────────────────
export class Here extends Connector {
  static meta = {
    id: 'here', name: 'HERE Places (Geocoding & Search v7)', category: 'maps',
    description: 'Endpoint /discover da HERE: estabelecimentos com telefone fixo, celular, site e e-mail.',
    docsUrl: 'https://www.here.com/docs/bundle/geocoding-and-search-api-v7-api-reference/page/index.html',
    auth: [{ key: 'HERE_API_KEY', label: 'API Key', secret: true }],
    capabilities: ['search', 'geocode'], rateLimit: { rps: 5 }, defaultEnabled: true, returns: ['phone', 'website', 'email', 'hours'],
    terms: 'Termos HERE; armazenamento de resultados restrito conforme contrato.', costNote: 'Plano gratuito com cota mensal; excedente cobrado.',
  };
  async search(q, loc, { limit = 100 } = {}) {
    this.requireCreds();
    if (loc?.lat == null) throw new ConnectorError('HERE precisa de coordenadas', { code: 'needs_location' });
    const data = await this.http.get('https://discover.search.hereapi.com/v1/discover', {
      query: { at: `${loc.lat},${loc.lng}`, q: this.queryText(q, loc), limit: Math.min(limit, 100), lang: 'pt-BR', in: 'countryCode:BRA', apiKey: this.cred('HERE_API_KEY') },
    });
    return (data?.items || []).filter((i) => i.resultType === 'place' || !i.resultType).map((i) => {
      const b = this.builder(i.id);
      if (loc?.ddd) b.extra('ddd', loc.ddd);
      const a = i.address || {};
      b.name(i.title).geo(i.position?.lat, i.position?.lng)
        .address({ street: a.street, number: a.houseNumber, district: a.district, city: a.city, state: a.stateCode || a.state, cep: a.postalCode, formatted: a.label })
        .category((i.categories || []).map((c) => c.name))
        .set('opening_hours', i.openingHours?.[0]?.text?.join('; '));
      for (const c of i.contacts || []) {
        (c.phone || []).forEach((p) => b.phone(p.value));
        (c.mobile || []).forEach((p) => b.phone(p.value));
        (c.www || []).forEach((w) => b.url(w.value));
        (c.email || []).forEach((e) => b.email(e.value));
      }
      return b.build();
    });
  }
  async geocode(text) {
    this.requireCreds();
    const d = await this.http.get('https://geocode.search.hereapi.com/v1/geocode', { query: { q: text, in: 'countryCode:BRA', lang: 'pt-BR', limit: 1, apiKey: this.cred('HERE_API_KEY') } });
    const i = d?.items?.[0];
    if (!i) return null;
    const m = i.mapView;
    return { lat: i.position.lat, lng: i.position.lng, label: i.address?.label, bbox: m ? [m.south, m.west, m.north, m.east] : null, city: i.address?.city, district: i.address?.district };
  }
}

// ───────────────────────── TomTom Search API ─────────────────────────
function tomtomLike(self, data, loc) {
  return (data?.results || []).filter((r) => r.poi).map((r) => {
    const b = self.builder(r.id);
    if (loc?.ddd) b.extra('ddd', loc.ddd);
    const a = r.address || {};
    b.name(r.poi.name).geo(r.position?.lat, r.position?.lon)
      .address({ street: a.streetName, number: a.streetNumber, district: a.municipalitySubdivision, city: a.municipality, state: normalizeUf(a.countrySubdivisionCode || a.countrySubdivision), cep: a.postalCode || a.extendedPostalCode, formatted: a.freeformAddress })
      .phone(r.poi.phone).url(r.poi.url)
      .category(r.poi.categories || []);
    return b.build();
  });
}

export class TomTom extends Connector {
  static meta = {
    id: 'tomtom', name: 'TomTom Search API', category: 'maps',
    description: 'Busca de POIs da TomTom com telefone e site.', docsUrl: 'https://developer.tomtom.com/search-api/documentation/search-service/search',
    auth: [{ key: 'TOMTOM_API_KEY', label: 'API Key', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 5 }, defaultEnabled: true, returns: ['phone', 'website'],
    terms: 'Termos TomTom Developer.', costNote: 'Cota diária gratuita; excedente cobrado.',
  };
  async search(q, loc, { limit = 100 } = {}) {
    this.requireCreds();
    const data = await this.http.get(`https://api.tomtom.com/search/2/search/${encodeURIComponent(this.queryText(q, loc))}.json`, {
      query: { key: this.cred('TOMTOM_API_KEY'), lat: loc?.lat, lon: loc?.lng, radius: loc?.lat != null ? Math.min(loc.radius_m || 10000, 50000) : undefined, limit: Math.min(limit, 100), countrySet: 'BR', language: 'pt-BR', idxSet: 'POI' },
    });
    return tomtomLike(this, data, loc);
  }
}

// ───────────────────────── Azure Maps (sucessor do Bing Maps) ─────────────────────────
export class AzureMaps extends Connector {
  static meta = {
    id: 'azure_maps', name: 'Azure Maps Search (antigo Bing Maps)', category: 'maps',
    description: 'A Microsoft descontinuou as chaves gratuitas do Bing Maps e migrou os clientes para o Azure Maps. Busca de POIs com telefone e site.',
    docsUrl: 'https://learn.microsoft.com/rest/api/maps/search/get-search-poi',
    auth: [{ key: 'AZURE_MAPS_KEY', label: 'Subscription key', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 5 }, defaultEnabled: true, returns: ['phone', 'website'], terms: 'Termos Microsoft Azure Maps.',
  };
  async search(q, loc, { limit = 100 } = {}) {
    this.requireCreds();
    const data = await this.http.get('https://atlas.microsoft.com/search/poi/json', {
      query: { 'api-version': '1.0', query: this.queryText(q, loc), 'subscription-key': this.cred('AZURE_MAPS_KEY'), lat: loc?.lat, lon: loc?.lng, radius: loc?.lat != null ? Math.min(loc.radius_m || 10000, 50000) : undefined, countrySet: 'BR', language: 'pt-BR', limit: Math.min(limit, 100) },
    });
    return tomtomLike(this, data, loc);
  }
}

// ───────────────────────── Apple Maps Server API ─────────────────────────
export class AppleMaps extends Connector {
  static meta = {
    id: 'apple_maps', name: 'Apple Maps Server API', category: 'maps',
    description: 'Busca de locais do Apple Maps (nome, endereço, categoria). Exige conta Apple Developer e token JWT do MapKit.',
    docsUrl: 'https://developer.apple.com/documentation/applemapsserverapi',
    auth: [{ key: 'APPLE_MAPS_AUTH_TOKEN', label: 'Maps auth token (JWT assinado com a chave MapKit)', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 5 }, defaultEnabled: true, returns: [], terms: 'Termos Apple Developer Program / MapKit.',
  };
  async accessToken() {
    if (this._tok && this._tokExp > Date.now()) return this._tok;
    const r = await this.http.get('https://maps-api.apple.com/v1/token', { headers: { Authorization: `Bearer ${this.cred('APPLE_MAPS_AUTH_TOKEN')}` } });
    this._tok = r.accessToken;
    this._tokExp = Date.now() + (r.expiresInSeconds || 1800) * 900;
    return this._tok;
  }
  async search(q, loc, { limit = 50 } = {}) {
    this.requireCreds();
    const tok = await this.accessToken();
    const data = await this.http.get('https://maps-api.apple.com/v1/search', {
      headers: { Authorization: `Bearer ${tok}` },
      query: { q: this.queryText(q, loc, { withLocation: loc?.lat == null }), searchLocation: loc?.lat != null ? `${loc.lat},${loc.lng}` : undefined, lang: 'pt-BR', limitToCountries: 'BR', resultTypeFilter: 'Poi' },
    });
    return (data?.results || []).slice(0, limit).map((r) => {
      const s = r.structuredAddress || {};
      return this.builder(r.id || `${r.name}@${r.coordinate?.latitude},${r.coordinate?.longitude}`)
        .name(r.name).geo(r.coordinate?.latitude, r.coordinate?.longitude)
        .address({ street: s.thoroughfare, number: s.subThoroughfare, district: s.subLocality, city: s.locality, state: s.administrativeAreaCode, cep: s.postCode, formatted: (r.formattedAddressLines || []).join(', ') })
        .category(r.poiCategory).build();
    });
  }
}

// ───────────────────────── Yelp Fusion ─────────────────────────
export class Yelp extends Connector {
  static meta = {
    id: 'yelp', name: 'Yelp Fusion API', category: 'maps',
    description: 'Negócios cadastrados no Yelp com telefone e avaliações. Cobertura no Brasil é limitada.',
    docsUrl: 'https://docs.developer.yelp.com/reference/v3_business_search',
    auth: [{ key: 'YELP_API_KEY', label: 'API Key', secret: true }],
    capabilities: ['search'], rateLimit: { rps: 5 }, defaultEnabled: true, returns: ['phone', 'rating'], retentionDays: 1,
    terms: 'Termos Yelp Fusion: cache de conteúdo limitado a 24h (exceto IDs).',
  };
  async search(q, loc, { limit = 50 } = {}) {
    this.requireCreds();
    const data = await this.http.get('https://api.yelp.com/v3/businesses/search', {
      headers: { Authorization: `Bearer ${this.cred('YELP_API_KEY')}` },
      query: { term: this.queryText(q, loc), latitude: loc?.lat, longitude: loc?.lng, location: loc?.lat == null ? [loc?.city, loc?.state, 'Brasil'].filter(Boolean).join(', ') : undefined, radius: loc?.lat != null ? Math.min(loc.radius_m || 10000, 40000) : undefined, limit: Math.min(limit, 50), locale: 'pt_BR' },
    });
    return (data?.businesses || []).map((x) => {
      const l = x.location || {};
      return this.builder(x.id, x.url?.split('?')[0])
        .name(x.name).geo(x.coordinates?.latitude, x.coordinates?.longitude)
        .address({ street: l.address1, complement: l.address2, city: l.city, state: l.state, cep: l.zip_code, formatted: (l.display_address || []).join(', ') })
        .phone(x.phone).set('rating', x.rating).set('reviews_count', x.review_count)
        .set('status', x.is_closed ? 'fechada' : null)
        .category((x.categories || []).map((c) => c.title)).build();
    });
  }
}

export default GooglePlaces;
