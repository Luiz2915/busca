// Taxonomia de segmentos: sinônimos em português → tags OSM, tipo do Google Places e códigos CNAE.
// Expandir aqui melhora todas as fontes ao mesmo tempo.
import { norm } from '../core/text.js';
import { SERVICE_SEGMENTS } from './services.js';

export const SEGMENTS = [
  { id: 'dentista', label: 'Clínica odontológica / dentista', syn: ['clinica odontologica', 'clinicas odontologicas', 'odontologia', 'odontologica', 'odontologico', 'dentista', 'dentistas', 'consultorio odontologico', 'ortodontia', 'ortodontista', 'implante dentario'], osm: [['amenity', 'dentist'], ['healthcare', 'dentist']], google: 'dentist', cnae: ['8630504'] },
  { id: 'clinica_medica', label: 'Clínica médica / consultório', syn: ['clinica medica', 'clinicas medicas', 'consultorio medico', 'medico', 'medicos', 'clinica', 'clinicas', 'policlinica'], osm: [['amenity', 'clinic'], ['amenity', 'doctors'], ['healthcare', 'clinic'], ['healthcare', 'doctor']], google: 'doctor', cnae: ['8630501', '8630502', '8630503'] },
  { id: 'psicologia', label: 'Psicólogo / psicologia', syn: ['psicologo', 'psicologos', 'psicologa', 'psicologia', 'terapeuta', 'psicoterapia'], osm: [['healthcare', 'psychotherapist']], cnae: ['8650003'] },
  { id: 'fisioterapia', label: 'Fisioterapia', syn: ['fisioterapia', 'fisioterapeuta', 'pilates', 'clinica de fisioterapia'], osm: [['healthcare', 'physiotherapist']], google: 'physiotherapist', cnae: ['8650004'] },
  { id: 'nutricao', label: 'Nutricionista', syn: ['nutricionista', 'nutricionistas', 'nutricao'], osm: [['healthcare', 'nutrition_counselling']], cnae: ['8650002'] },
  { id: 'laboratorio', label: 'Laboratório de análises', syn: ['laboratorio', 'laboratorios', 'analises clinicas', 'exames laboratoriais'], osm: [['healthcare', 'laboratory']], cnae: ['8640202'] },
  { id: 'farmacia', label: 'Farmácia / drogaria', syn: ['farmacia', 'farmacias', 'drogaria', 'drogarias', 'manipulacao'], osm: [['amenity', 'pharmacy']], google: 'pharmacy', cnae: ['4771701', '4771702'] },
  { id: 'otica', label: 'Ótica', syn: ['otica', 'oticas', 'optica'], osm: [['shop', 'optician']], cnae: ['4774100'] },
  { id: 'veterinaria', label: 'Clínica veterinária', syn: ['veterinaria', 'veterinarias', 'veterinario', 'clinica veterinaria', 'hospital veterinario'], osm: [['amenity', 'veterinary']], google: 'veterinary_care', cnae: ['7500100'] },
  { id: 'pet_shop', label: 'Pet shop', syn: ['pet shop', 'pet shops', 'petshop', 'banho e tosa', 'loja de animais'], osm: [['shop', 'pet'], ['shop', 'pet_grooming']], google: 'pet_store', cnae: ['4789004', '9609208'] },
  { id: 'padaria', label: 'Padaria / confeitaria', syn: ['padaria', 'padarias', 'panificadora', 'confeitaria', 'confeitarias', 'doceria'], osm: [['shop', 'bakery'], ['shop', 'pastry'], ['shop', 'confectionery']], google: 'bakery', cnae: ['4721102', '1091102', '4721103'] },
  { id: 'restaurante', label: 'Restaurante', syn: ['restaurante', 'restaurantes', 'churrascaria', 'pizzaria', 'pizzarias', 'hamburgueria', 'hamburguerias', 'sushi', 'comida japonesa', 'self service'], osm: [['amenity', 'restaurant']], google: 'restaurant', cnae: ['5611201'] },
  { id: 'lanchonete', label: 'Lanchonete / fast food', syn: ['lanchonete', 'lanchonetes', 'fast food', 'pastelaria', 'acaiteria', 'sorveteria', 'sorveterias', 'cafeteria', 'cafeterias'], osm: [['amenity', 'fast_food'], ['amenity', 'cafe'], ['amenity', 'ice_cream']], cnae: ['5611203'] },
  { id: 'bar', label: 'Bar', syn: ['bar', 'bares', 'pub', 'boteco', 'choperia'], osm: [['amenity', 'bar'], ['amenity', 'pub']], google: 'bar', cnae: ['5611204', '5611205'] },
  { id: 'academia', label: 'Academia', syn: ['academia', 'academias', 'crossfit', 'box de crossfit', 'estudio de treino'], osm: [['leisure', 'fitness_centre'], ['leisure', 'sports_centre']], google: 'gym', cnae: ['9313100'] },
  { id: 'salao_beleza', label: 'Salão de beleza', syn: ['salao de beleza', 'saloes de beleza', 'cabeleireiro', 'cabeleireiros', 'cabeleireira', 'manicure', 'esmalteria'], osm: [['shop', 'hairdresser'], ['shop', 'beauty']], google: 'hair_salon', cnae: ['9602501'] },
  { id: 'barbearia', label: 'Barbearia', syn: ['barbearia', 'barbearias', 'barbeiro'], osm: [['shop', 'hairdresser']], google: 'barber_shop', cnae: ['9602501'] },
  { id: 'estetica', label: 'Clínica de estética', syn: ['estetica', 'clinica de estetica', 'clinicas de estetica', 'esteticista', 'depilacao', 'spa'], osm: [['shop', 'beauty'], ['leisure', 'spa']], google: 'beauty_salon', cnae: ['9602502'] },
  { id: 'advocacia', label: 'Escritório de advocacia', syn: ['advocacia', 'advogado', 'advogados', 'advogada', 'escritorio de advocacia', 'escritorios de advocacia'], osm: [['office', 'lawyer']], google: 'lawyer', cnae: ['6911701'] },
  { id: 'contabilidade', label: 'Contabilidade', syn: ['contabilidade', 'contabilidades', 'contador', 'contadores', 'escritorio contabil', 'escritorios de contabilidade'], osm: [['office', 'accountant']], google: 'accounting', cnae: ['6920601'] },
  { id: 'imobiliaria', label: 'Imobiliária', syn: ['imobiliaria', 'imobiliarias', 'corretor de imoveis', 'corretora de imoveis'], osm: [['office', 'estate_agent']], google: 'real_estate_agency', cnae: ['6821801', '6821802'] },
  { id: 'oficina', label: 'Oficina mecânica', syn: ['oficina mecanica', 'oficinas mecanicas', 'oficina', 'oficinas', 'mecanica', 'auto center', 'funilaria'], osm: [['shop', 'car_repair']], google: 'car_repair', cnae: ['4520001', '4520002'] },
  { id: 'autoescola', label: 'Autoescola', syn: ['autoescola', 'autoescolas', 'auto escola', 'cfc'], osm: [['amenity', 'driving_school']], cnae: ['8599601'] },
  { id: 'escola_idiomas', label: 'Escola de idiomas', syn: ['escola de idiomas', 'escolas de idiomas', 'curso de ingles', 'escola de ingles'], osm: [['amenity', 'language_school']], cnae: ['8593700'] },
  { id: 'escola', label: 'Escola', syn: ['escola', 'escolas', 'colegio', 'colegios', 'creche', 'creches', 'escola infantil'], osm: [['amenity', 'school'], ['amenity', 'kindergarten']], google: 'school', cnae: ['8511200', '8512100', '8513900', '8520100'] },
  { id: 'hotel', label: 'Hotel / pousada', syn: ['hotel', 'hoteis', 'pousada', 'pousadas', 'hostel', 'motel'], osm: [['tourism', 'hotel'], ['tourism', 'guest_house'], ['tourism', 'hostel'], ['tourism', 'motel']], google: 'lodging', cnae: ['5510801', '5590699', '5510803'] },
  { id: 'supermercado', label: 'Supermercado / mercado', syn: ['supermercado', 'supermercados', 'mercado', 'mercados', 'mercearia', 'minimercado', 'hortifruti', 'atacadista'], osm: [['shop', 'supermarket'], ['shop', 'convenience'], ['shop', 'greengrocer']], google: 'supermarket', cnae: ['4711302', '4712100', '4711301'] },
  { id: 'material_construcao', label: 'Material de construção', syn: ['material de construcao', 'materiais de construcao', 'loja de construcao', 'ferragens', 'ferragem', 'home center'], osm: [['shop', 'doityourself'], ['shop', 'hardware']], google: 'hardware_store', cnae: ['4744099', '4744001', '4744005'] },
  { id: 'roupas', label: 'Loja de roupas', syn: ['loja de roupas', 'lojas de roupas', 'moda feminina', 'moda masculina', 'boutique', 'vestuario'], osm: [['shop', 'clothes'], ['shop', 'boutique']], google: 'clothing_store', cnae: ['4781400'] },
  { id: 'arquitetura', label: 'Arquitetura', syn: ['arquitetura', 'arquiteto', 'arquitetos', 'escritorio de arquitetura', 'design de interiores'], osm: [['office', 'architect']], cnae: ['7111100'] },
  { id: 'engenharia', label: 'Engenharia', syn: ['engenharia', 'engenheiro', 'engenheiros'], osm: [['office', 'engineer']], cnae: ['7112000'] },
  { id: 'construtora', label: 'Construtora', syn: ['construtora', 'construtoras', 'incorporadora', 'incorporadoras'], osm: [['office', 'construction_company'], ['craft', 'builder']], cnae: ['4120400'] },
  { id: 'marketing', label: 'Agência de marketing / publicidade', syn: ['agencia de marketing', 'agencias de marketing', 'marketing digital', 'agencia de publicidade', 'publicidade'], osm: [['office', 'advertising_agency']], cnae: ['7311400', '7319002', '7319004'] },
  { id: 'software', label: 'Empresas de tecnologia / software', syn: ['software', 'empresa de software', 'desenvolvimento de software', 'ti', 'tecnologia da informacao', 'informatica', 'suporte de ti', 'programador', 'programadora', 'programacao', 'desenvolvedor', 'desenvolvedora', 'dev', 'empresa de tecnologia', 'empresas de tecnologia', 'tecnologia', 'sistemas', 'aplicativos', 'sites'], queries: ['empresa de software', 'desenvolvimento de sistemas', 'empresa de tecnologia'], osm: [['office', 'it'], ['office', 'software']], cnae: ['6201501', '6202300', '6203100', '6204000', '6209100', '6311900', '6319400', '9511800'] },
  { id: 'grafica', label: 'Gráfica', syn: ['grafica', 'graficas', 'grafica rapida', 'impressao'], osm: [['shop', 'copyshop'], ['craft', 'printer']], cnae: ['1813001', '1813099'] },
  { id: 'transportadora', label: 'Transportadora', syn: ['transportadora', 'transportadoras', 'logistica', 'frete', 'mudancas'], osm: [['office', 'logistics'], ['office', 'moving_company']], cnae: ['4930202', '4930204'] },
  { id: 'floricultura', label: 'Floricultura', syn: ['floricultura', 'floriculturas', 'flores'], osm: [['shop', 'florist']], google: 'florist', cnae: ['4789002'] },
  { id: 'acougue', label: 'Açougue', syn: ['acougue', 'acougues', 'casa de carnes'], osm: [['shop', 'butcher']], cnae: ['4722901'] },
  { id: 'lavanderia', label: 'Lavanderia', syn: ['lavanderia', 'lavanderias'], osm: [['shop', 'laundry'], ['shop', 'dry_cleaning']], google: 'laundry', cnae: ['9601701'] },
  { id: 'seguros', label: 'Corretora de seguros', syn: ['corretora de seguros', 'corretoras de seguros', 'seguros', 'seguradora'], osm: [['office', 'insurance']], google: 'insurance_agency', cnae: ['6622300'] },
  { id: 'eventos', label: 'Buffet / eventos', syn: ['buffet', 'buffets', 'casa de festas', 'eventos', 'organizacao de eventos'], osm: [['craft', 'caterer'], ['amenity', 'events_venue']], cnae: ['5620102', '8230001'] },
  { id: 'fotografia', label: 'Fotografia', syn: ['fotografo', 'fotografos', 'fotografia', 'estudio fotografico'], osm: [['craft', 'photographer'], ['shop', 'photo']], cnae: ['7420001', '7420004'] },
  { id: 'dedetizacao', label: 'Dedetização / controle de pragas', syn: ['dedetizacao', 'dedetizadora', 'controle de pragas'], osm: [['office', 'pest_control']], cnae: ['8122200'] },
  { id: 'energia_solar', label: 'Energia solar', syn: ['energia solar', 'placas solares', 'fotovoltaica', 'fotovoltaico'], osm: [['shop', 'energy']], cnae: ['4321500', '3511501'] },
  { id: 'igreja', label: 'Igreja', syn: ['igreja', 'igrejas', 'templo'], osm: [['amenity', 'place_of_worship']], google: 'church', cnae: ['9491000'] },
  { id: 'concessionaria', label: 'Concessionária / loja de veículos', syn: ['concessionaria', 'concessionarias', 'revenda de veiculos', 'loja de carros', 'seminovos'], osm: [['shop', 'car']], google: 'car_dealer', cnae: ['4511101', '4511102'] },
  { id: 'posto', label: 'Posto de combustível', syn: ['posto de gasolina', 'postos de gasolina', 'posto de combustivel', 'postos'], osm: [['amenity', 'fuel']], google: 'gas_station', cnae: ['4731800'] },
  { id: 'coworking', label: 'Coworking', syn: ['coworking', 'escritorio compartilhado'], osm: [['amenity', 'coworking_space'], ['office', 'coworking']], cnae: ['8211300'] },
];

// Prestadores de serviço vêm primeiro: em empates, "costureira" ganha de "loja de roupas"
SEGMENTS.unshift(...SERVICE_SEGMENTS);

/** Radical simples em português: ignora plural e gênero (costureiras → costureir, eletricistas → eletricist). */
export function stem(word) {
  let w = norm(word).replace(/[^a-z0-9]/g, '');
  if (w.length <= 3) return w;
  if (/oes$|aes$/.test(w)) w = w.slice(0, -3) + 'a';
  else if (/res$|zes$|les$/.test(w)) w = w.slice(0, -2);
  else if (/ns$/.test(w)) w = w.slice(0, -2) + 'm';
  else if (/s$/.test(w)) w = w.slice(0, -1);
  if (w.length > 4 && /[ao]$/.test(w)) w = w.slice(0, -1);
  return w;
}
const stemPhrase = (s) => ' ' + norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean).map(stem).join(' ') + ' ';

const INDEX = SEGMENTS.flatMap((s) => s.syn.map((syn) => ({ syn: stemPhrase(syn), len: syn.length, seg: s }))).sort((a, b) => b.len - a.len);

/** Encontra o segmento cujo sinônimo mais longo aparece no texto (comparando radicais). */
export function matchSegment(text) {
  const t = stemPhrase(text);
  for (const { syn, seg } of INDEX) if (t.includes(syn)) return { segment: seg, matched: syn.trim() };
  return null;
}

/** Radicais de nome usados para achar estabelecimentos pelo nome (ex.: "costur", "alfaiat"). */
export function nameHints(seg) {
  const words = new Set();
  for (const s of seg.syn) {
    const parts = norm(s).split(/\s+/);
    if (parts.length === 1 && parts[0].length >= 4) words.add(stem(parts[0]));
  }
  return [...words].filter((w) => w.length >= 4).slice(0, 8);
}

export const segmentById = (id) => SEGMENTS.find((s) => s.id === id) || null;
export const publicTaxonomy = () => SEGMENTS.map(({ id, label, cnae, syn }) => ({ id, label, cnae, examples: syn.slice(0, 4) }));
