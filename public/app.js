// Busca — interface web (SPA sem framework). Todo texto vindo das fontes é inserido como texto, nunca como HTML.

// ───────────── utilitários ─────────────
const $ = (s, el = document) => el.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v; // somente para SVGs estáticos do próprio app
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const mount = (el, ...kids) => { el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)); return el; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2600); }
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

async function api(path, { method = 'GET', body } = {}) {
  let res, isJson = false;
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    try {
      res = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'busca' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
      isJson = res.headers.get('content-type')?.includes('json');
    } catch { res = null; }
    // servidor gratuito acordando: o proxy devolve HTML/502 por alguns segundos — espera e tenta de novo
    const waking = !res || (!isJson && path.startsWith('/api/') && !path.includes('/export'));
    if (!waking || Date.now() - t0 > 90000) break;
    if (i === 0) toast('Servidor acordando… só um instante');
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (!res) throw new Error('Sem conexão com o servidor da API.');
  // Hospedagem estática (ex.: Netlify) sem o servidor da API configurado devolve HTML em /api/*
  if (!isJson && path.startsWith('/api/') && !path.includes('/export')) throw new Error('O servidor não respondeu. Tente de novo em alguns segundos.');
  const data = isJson ? await res.json() : await res.text();
  if (res.status === 401 && !path.startsWith('/api/auth')) { state.user = null; route(); throw new Error('Sessão expirada'); }
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data;
}

const WA_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" style="vertical-align:-2px"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5 2.5 1 3 .8 3.6.7.6-.1 1.7-.7 2-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3zM12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2z"/></svg>';
const LOGO = `<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#ff5a1f"/><circle cx="14" cy="14" r="7" fill="none" stroke="#141a1f" stroke-width="3"/><path d="M19 19l6 6" stroke="#141a1f" stroke-width="3" stroke-linecap="round"/></svg>`;
const CAT_LABEL = { maps: 'Mapas e diretórios de locais', public_data: 'Dados públicos brasileiros', directory: 'Diretórios empresariais', social: 'Redes sociais', web: 'Sites e presença digital', marketplace: 'Marketplaces e classificados', reference: 'Referência (local, CEP, municípios)', partner: 'Parceiros', other: 'Outros' };
const SOURCE_SHORT = { google_places: 'Google', osm_overpass: 'OSM', foursquare: 'Foursquare', here: 'HERE', tomtom: 'TomTom', azure_maps: 'Azure', apple_maps: 'Apple', yelp: 'Yelp', receita_local: 'Receita', brasilapi_cnpj: 'BrasilAPI', cnpj_ws: 'CNPJ.ws', website_crawler: 'Site', instagram_graph: 'Instagram', facebook_pages: 'Facebook', youtube: 'YouTube', mercadolivre: 'M. Livre', compras_gov_fornecedores: 'Compras.gov', osm_nominatim: 'OSM busca' };
const FILTERS = [
  ['has_phone', 'Telefone'], ['has_whatsapp', 'WhatsApp'], ['has_email', 'E-mail'], ['has_website', 'Site'], ['has_social', 'Redes sociais'],
  ['has_instagram', 'Instagram'], ['has_facebook', 'Facebook'], ['has_linkedin', 'LinkedIn'], ['has_cnpj', 'CNPJ'],
];
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

const state = { user: null, org: null, taxonomy: [], connectors: [], search: null, view: 'table', selected: new Set(), lists: [], templates: [], variables: [], templateId: null, contacted: new Set() };
const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

// ───────────── WhatsApp: mensagem automática escrita na conversa ─────────────
function greeting() { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }
function currentTemplate() { return state.templates.find((t) => t.id === state.templateId) || state.templates.find((t) => t.is_default) || state.templates[0] || null; }
function waPhone(c) { const p = c.phones || []; return p.find((x) => x.whatsapp === 'confirmed') || p.find((x) => x.whatsapp === 'likely') || p.find((x) => x.type === 'mobile') || p.find((x) => x.type === 'fixed') || null; }
function renderMsg(body, c) {
  const servico = state.search?.query?.segment?.label?.split(' / ')[0]?.toLowerCase() || state.search?.query?.terms || String(c.categories?.[0] || '').toLowerCase();
  const vars = { nome: c.name, servico, cidade: c.address?.city || '', bairro: c.address?.district || '', saudacao: greeting(), meu_nome: state.user?.name || '', minha_empresa: state.org?.name || '' };
  return String(body || '').replace(/\{\s*([a-z_]+)\s*\}/gi, (_, k) => vars[k.toLowerCase()] ?? '').replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
}
function waLink(phone, text) {
  const n = phone.e164.replace(/\D/g, '');
  return store.get('busca.waMode', 'app') === 'web' ? `https://web.whatsapp.com/send?phone=${n}&text=${encodeURIComponent(text)}` : `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
/** Marcações de "enviado" ficam no navegador (grátis, por aparelho), além do que o servidor já tiver. */
function loadContacted() { try { return JSON.parse(store.get('busca.contacted', '[]')) || []; } catch { return []; } }
function saveContacted() { store.set('busca.contacted', JSON.stringify([...state.contacted])); }
/** Abre a conversa no WhatsApp com a mensagem já escrita (a pessoa só aperta enviar). */
function openWhatsApp(c, { text, listId } = {}) {
  const phone = waPhone(c);
  if (!phone) return toast('Sem telefone para WhatsApp');
  const msg = text ?? renderMsg(currentTemplate()?.body, c);
  window.open(waLink(phone, msg), '_blank', 'noopener');
  state.contacted.add(c.id);
  saveContacted();
  if (c.id) api('/api/contacts', { method: 'POST', body: { company_id: c.id, template_id: currentTemplate()?.id, phone: phone.e164, list_id: listId } }).catch(() => {});
}
function waButton(c, opts = {}) {
  const phone = waPhone(c);
  if (!phone) return null;
  const done = state.contacted.has(c.id);
  return h('button', { class: 'btn wa-btn sm' + (done ? ' done' : ''), title: (phone.whatsapp ? '' : 'Telefone sem WhatsApp confirmado — ') + 'Abre a conversa com a mensagem escrita',
    onclick: (e) => { e.stopPropagation(); openWhatsApp(c, opts); e.currentTarget.classList.add('done'); e.currentTarget.lastChild.textContent = ' Enviado'; } },
  h('span', { html: WA_ICON }), done ? ' Enviado' : ' WhatsApp');
}
function templatePicker(onChange) {
  if (!state.templates.length) return null;
  return h('label', { class: 'tpl-pick' }, 'Mensagem:', h('select', { onchange: (e) => { state.templateId = Number(e.target.value); store.set('busca.tpl', e.target.value); onChange?.(); } },
    state.templates.map((t) => h('option', { value: t.id, selected: currentTemplate()?.id === t.id }, t.name))));
}
/** Fila de envio: abre uma conversa por vez com a mensagem pronta (editável), como no envio em massa manual. */
function sendQueue(companies, { listId } = {}) {
  const items = companies.filter((c) => waPhone(c));
  if (!items.length) return toast('Nenhuma empresa com telefone para WhatsApp');
  let i = 0;
  const bg = h('div', { class: 'modal-bg' });
  const box = h('div', { class: 'modal card pad grid', style: { width: 'min(560px, 94vw)' } });
  const draw = () => {
    if (i >= items.length) { bg.remove(); toast('Fila concluída'); route(); return; }
    const c = items[i], phone = waPhone(c);
    const ta = h('textarea', { rows: 6 }, renderMsg(currentTemplate()?.body, c));
    mount(box,
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, h('h3', {}, `Enviar mensagens — ${i + 1} de ${items.length}`), h('button', { class: 'btn ghost', onclick: () => bg.remove() }, '✕')),
      h('div', { class: 'qbar' }, h('i', { style: { width: `${(i / items.length) * 100}%` } })),
      h('div', {}, h('strong', {}, c.name), h('div', { class: 'small muted' }, `${phone.display}${phone.whatsapp === 'confirmed' ? ' · WhatsApp confirmado' : phone.whatsapp ? ' · WhatsApp provável' : ' · telefone fixo'}${state.contacted.has(c.id) ? ' · já contatado' : ''}`)),
      templatePicker(draw), ta,
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } },
        h('button', { class: 'btn', onclick: () => { i++; draw(); } }, 'Pular'),
        h('button', { class: 'btn wa-btn', onclick: () => { openWhatsApp(c, { text: ta.value, listId }); i++; draw(); } }, h('span', { html: WA_ICON }), ' Abrir conversa e ir para a próxima')),
      h('p', { class: 'small muted', style: { margin: 0 } }, 'A conversa abre com o texto já escrito; é só apertar enviar no WhatsApp. Envie em ritmo humano para não ter o número bloqueado.'));
  };
  draw();
  bg.append(box);
  document.body.append(bg);
}

// ───────────── roteamento ─────────────
function route() {
  const app = $('#app');
  if (!state.user) return mount(app, AuthView());
  const [, page = 'pesquisar', id] = location.hash.replace(/^#\/?/, '/').split('/');
  const pages = { pesquisar: SearchView, listas: ListsView, historico: HistoryView, mensagens: MessagesView, fontes: SourcesView, conta: AccountView };
  mount(app, TopBar(page), h('main', {}, (pages[page] || SearchView)(id)));
}
window.addEventListener('hashchange', route);

function TopBar(page) {
  const link = (p, label) => h('a', { href: `#/${p}`, class: page === p ? 'on' : '' }, label);
  return h('header', { class: 'top' },
    h('a', { class: 'logo', href: '#/pesquisar', html: LOGO + '<span>Busca</span>' }),
    h('nav', { class: 'nav' }, link('pesquisar', 'Pesquisar'), link('listas', 'Listas'), link('historico', 'Histórico'), link('mensagens', 'Mensagens'), link('fontes', 'Fontes de dados'), link('conta', 'Conta')),
    h('div', { class: 'meta' },
      state.org ? h('span', {}, `${state.org.searches_this_month}/${state.org.monthly_search_limit} pesquisas no mês`) : null,
      h('span', {}, state.user.email),
      h('button', { onclick: async () => { await api('/api/auth/logout', { method: 'POST' }); state.user = null; route(); } }, 'Sair')));
}

// ───────────── autenticação ─────────────
function AuthView() {
  let mode = 'login';
  const err = h('div', { class: 'err' });
  const form = h('form', {});
  const render = () => mount(form,
    h('h2', {}, mode === 'login' ? 'Entrar' : 'Criar conta'),
    mode === 'register' ? h('label', { class: 'f' }, 'Seu nome', h('input', { type: 'text', name: 'name', autocomplete: 'name' })) : null,
    mode === 'register' ? h('label', { class: 'f' }, 'Empresa', h('input', { type: 'text', name: 'orgName' })) : null,
    h('label', { class: 'f' }, 'E-mail', h('input', { type: 'email', name: 'email', required: true, autocomplete: 'email' })),
    h('label', { class: 'f' }, 'Senha', h('input', { type: 'password', name: 'password', required: true, minlength: 8, autocomplete: mode === 'login' ? 'current-password' : 'new-password' })),
    err,
    h('button', { class: 'btn primary', type: 'submit' }, mode === 'login' ? 'Entrar' : 'Criar conta'),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => { mode = mode === 'login' ? 'register' : 'login'; err.textContent = ''; render(); } }, mode === 'login' ? 'Não tem conta? Cadastre-se' : 'Já tenho conta'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const body = Object.fromEntries(new FormData(form));
      const r = await api(mode === 'login' ? '/api/auth/login' : '/api/auth/register', { method: 'POST', body });
      state.user = r.user;
      await boot();
    } catch (e2) { err.textContent = e2.message; }
  });
  render();
  return h('div', { class: 'auth' },
    h('div', { class: 'art' }, h('div', { class: 'grid-bg' }),
      h('a', { class: 'logo', html: LOGO + '<span>Busca</span>' }),
      h('div', {}, h('h1', { html: 'Encontre empresas e <em>contatos comerciais</em> em dezenas de fontes.' }),
        h('p', {}, 'Mapas, dados públicos da Receita Federal, redes sociais, sites institucionais e diretórios parceiros — consolidados, deduplicados e prontos para virar listas de prospecção.')),
      h('p', { class: 'small' }, 'Somente fontes legítimas e APIs oficiais. Lista de supressão e trilha de auditoria para conformidade com a LGPD.')),
    h('div', { class: 'form' }, form));
}

// ───────────── pesquisa ─────────────
function SearchView(id) {
  const s = (state.searchForm ||= { service: '', overrides: { filters: {}, location: {} }, sources: null, enrich: false, adv: false });
  s.overrides.filters = {}; // sem filtros manuais: tudo automático (quem tem WhatsApp/telefone aparece primeiro)
  const loc = s.overrides.location;
  const root = h('div', {});
  const out = h('div', {});
  const more = h('div', { class: 'adv' + (s.adv ? '' : ' hidden') });

  const listId = 'servicos-list';
  const service = h('input', { type: 'text', list: listId, value: s.service, placeholder: 'Ex.: Costureira', autocomplete: 'off', oninput: (e) => { s.service = e.target.value; } });
  const datalist = h('datalist', { id: listId }, state.taxonomy.map((t) => h('option', { value: t.label })));

  const renderMore = () => mount(more,

    h('div', { class: 'sources-pick' }, h('strong', {}, 'Fontes:'),
      state.connectors.filter((c) => c.enabled && c.configured && c.capabilities.includes('search')).map((c) =>
        h('label', {}, h('input', { type: 'checkbox', checked: !s.sources || s.sources.includes(c.id), onchange: (e) => {
          const all = state.connectors.filter((x) => x.enabled && x.configured && x.capabilities.includes('search')).map((x) => x.id);
          const cur = new Set(s.sources || all);
          e.target.checked ? cur.add(c.id) : cur.delete(c.id);
          s.sources = cur.size === all.length ? null : [...cur];
        } }), SOURCE_SHORT[c.id] || c.name))));

  const run = async () => {
    const txt = service.value.trim();
    if (!txt) return toast('Informe o serviço ou profissão');
    if (!loc.city?.trim() && !loc.state && !loc.cep?.trim()) return toast('Informe a cidade, o estado ou o CEP');
    // serviço escolhido da lista → segmento exato; digitado → o servidor reconhece (plural, sinônimos)
    const seg = state.taxonomy.find((t) => t.label.toLowerCase() === txt.toLowerCase());
    const overrides = {
      ...s.overrides, segment: seg?.id,
      filters: Object.fromEntries(Object.entries(s.overrides.filters).filter(([, v]) => v !== undefined)),
      location: Object.fromEntries(Object.entries(loc).filter(([, v]) => v && String(v).trim()).map(([k, v]) => [k, String(v).trim()])),
    };
    try {
      const r = await api('/api/searches', { method: 'POST', body: { q: seg ? seg.label.split(' / ')[0] : txt, overrides, sources: s.sources, enrich: s.enrich } });
      location.hash = `#/pesquisar/${r.id}`;
    } catch (e) { toast(e.message); }
  };
  const onEnter = (e) => { if (e.key === 'Enter') run(); };

  renderMore();
  mount(root,
    h('div', { class: 'hero' },
      !id ? h('h1', { html: 'Encontre <em>quem faz o serviço</em> que você precisa' }) : null,
      !id ? h('p', {}, 'Escolha o serviço e a cidade, encontre os contatos e mande sua mensagem pelo WhatsApp com um clique.') : null,
      h('div', { class: 'card pad search-form', onkeydown: onEnter },
        h('div', { class: 'fields' },
          h('label', { class: 'f grow' }, 'Serviço ou profissão', service, datalist),
          h('label', { class: 'f' }, 'Cidade', h('input', { type: 'text', value: loc.city || '', placeholder: 'Ex.: Goiânia', oninput: (e) => { loc.city = e.target.value; } })),
          h('label', { class: 'f sm-f' }, 'Estado', h('select', { onchange: (e) => { loc.state = e.target.value; } }, h('option', { value: '' }, '—'), UFS.map((u) => h('option', { selected: loc.state === u }, u)))),
          h('label', { class: 'f' }, 'Bairro (opcional)', h('input', { type: 'text', value: loc.district || '', oninput: (e) => { loc.district = e.target.value; } })),
          h('label', { class: 'f sm-f' }, 'CEP (opcional)', h('input', { type: 'text', value: loc.cep || '', inputmode: 'numeric', oninput: (e) => { loc.cep = e.target.value; } })),
          h('button', { class: 'btn primary go', onclick: run }, 'Pesquisar')),
        h('button', { class: 'adv-toggle', onclick: () => { s.adv = !s.adv; more.classList.toggle('hidden', !s.adv); } }, '⚙ Fontes usadas na pesquisa'),
        more)),
    out);
  if (id) loadSearch(id, out);
  return root;
}

async function loadSearch(id, out) {
  state.selected = new Set();
  const prog = h('div', { class: 'progress card pad' }, h('div', { class: 'bar' }, h('i')), h('div', { class: 'small muted', id: 'prog-msg' }, 'Interpretando a pesquisa…'), h('div', { class: 'src-list', style: { marginTop: '10px' } }));
  mount(out, prog);
  const srcs = {};
  const renderSrc = () => mount($('.src-list', prog), Object.entries(srcs).map(([sid, x]) => h('span', { class: `src ${x.status}`, title: x.error || '' }, h('span', { class: 'dot' }), SOURCE_SHORT[sid] || x.name || sid, x.count != null ? h('b', {}, String(x.count)) : null)));
  const msg = (t) => { const m = $('#prog-msg', prog); if (m) m.textContent = t; };
  const finish = async () => {
    const snap = await api(`/api/searches/${id}`);
    state.search = snap;
    renderResults(out, snap);
    api('/api/me').then((r) => { state.org = r.org; }).catch(() => {});
  };
  const es = new EventSource(`/api/searches/${id}/events`);
  es.addEventListener('location', (e) => { const d = JSON.parse(e.data).location; msg(`Local: ${d.label || 'não informado'} — consultando fontes…`); });
  es.addEventListener('source', (e) => { const d = JSON.parse(e.data); srcs[d.id] = { ...srcs[d.id], ...d }; renderSrc(); });
  es.addEventListener('merged', (e) => msg(`${JSON.parse(e.data).count} empresas únicas após consolidar as fontes — enriquecendo…`));
  es.addEventListener('enrich', (e) => { const d = JSON.parse(e.data); msg(d.status === 'running' ? `Enriquecendo ${d.total} empresas via ${SOURCE_SHORT[d.id] || d.id}…` : `${SOURCE_SHORT[d.id] || d.id}: ${d.enriched} enriquecidas`); });
  es.addEventListener('done', () => { es.close(); finish(); });
  // Se o proxy (ex.: Netlify) cortar o streaming, acompanha por consulta periódica
  const poll = async () => {
    try {
      const snap = await api(`/api/searches/${id}`);
      if (snap.status === 'running' || snap.status === 'pending') { msg('Pesquisando…'); for (const [k, v] of Object.entries(snap.stats?.sources || {})) srcs[k] = v; renderSrc(); return setTimeout(poll, 1500); }
      state.search = snap; renderResults(out, snap);
    } catch (er) { mount(out, h('div', { class: 'warn-box' }, er.message)); }
  };
  es.addEventListener('error', (e) => { es.close(); if (e.data) { const d = JSON.parse(e.data); mount(out, h('div', { class: 'warn-box' }, d.message)); } else poll(); });
}

function contactIcons(c) {
  const f = c.flags || {};
  const wa = c.phones.find((p) => p.whatsapp === 'confirmed') || c.phones.find((p) => p.whatsapp);
  const ic = (cls, label, title) => h('span', { class: 'ic ' + cls, title: title || '' }, label);
  return h('div', { class: 'contact' },
    c.phones[0] ? ic('', '☎ ' + c.phones[0].display) : ic('no', 'sem telefone'),
    wa ? ic('wa' + (wa.whatsapp === 'likely' ? ' likely' : ''), 'WhatsApp', wa.whatsapp === 'likely' ? 'Provável: celular em cadastro comercial' : 'Confirmado (link wa.me ou cadastro)') : null,
    c.emails[0] ? ic('mail', '✉ ' + c.emails[0].value) : null,
    f.has_website ? ic('web', 'site') : null,
    c.socials.instagram ? ic('ig', 'Instagram') : null, c.socials.facebook ? ic('fb', 'Facebook') : null, c.socials.linkedin ? ic('in', 'LinkedIn') : null);
}

const escH = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function rowHtml(c) {
  const f = c.flags || {};
  const wa = c.phones.find((p) => p.whatsapp === 'confirmed') || c.phones.find((p) => p.whatsapp);
  const ic = (cls, label, title = '') => `<span class="ic ${cls}" title="${escH(title)}">${escH(label)}</span>`;
  const contacts = [
    c.phones[0] ? ic('', '☎ ' + c.phones[0].display) : ic('no', 'sem telefone'),
    wa ? ic('wa' + (wa.whatsapp === 'likely' ? ' likely' : ''), 'WhatsApp', wa.whatsapp === 'likely' ? 'Provável: celular em cadastro comercial' : 'Confirmado') : '',
    c.emails[0] ? ic('mail', '✉ ' + c.emails[0].value) : '', f.has_website ? ic('web', 'site') : '',
    c.socials?.instagram ? ic('ig', 'Instagram') : '', c.socials?.facebook ? ic('fb', 'Facebook') : '', c.socials?.linkedin ? ic('in', 'LinkedIn') : '',
  ].join('');
  const done = state.contacted.has(c.id);
  const waBtn = waPhone(c) ? `<button class="btn wa-btn sm${done ? ' done' : ''}">${WA_ICON}<span>${done ? ' Enviado' : ' WhatsApp'}</span></button>` : '';
  const sub = [c.categories?.[0], c.cnpj].filter(Boolean).join(' · ');
  return `<tr data-id="${escH(c.id)}"><td><input type="checkbox"${state.selected.has(c.id) ? ' checked' : ''}></td>`
    + `<td><div class="name">${escH(c.name)}${done ? '<span class="bdg ok-bdg">contatado</span>' : ''}</div><div class="sub">${escH(sub)}</div>${c.rating ? `<div class="sub">★ ${escH(c.rating)}${c.reviews_count ? ` (${escH(c.reviews_count)})` : ''}</div>` : ''}</td>`
    + `<td><div class="contact">${contacts}</div></td><td>${waBtn}</td>`
    + `<td class="hide-sm"><div>${escH(c.address?.district || '')}</div><div class="sub">${escH([c.address?.city, c.address?.state].filter(Boolean).join(' - '))}</div></td>`
    + `<td class="hide-sm"><div class="badges">${[...new Set(c.sources.map((x) => x.connector))].map((x) => `<span class="bdg">${escH(SOURCE_SHORT[x] || x)}</span>`).join('')}</div></td>`
    + `<td class="hide-sm score">${escH(c.score ?? '')}</td></tr>`;
}

function renderResults(out, snap) {
  const res = snap.results;
  const st = snap.stats || {};
  const srcSummary = Object.entries(st.sources || {}).map(([sid, x]) => h('span', { class: `src ${x.status}`, title: x.error || `${x.ms} ms` }, h('span', { class: 'dot' }), SOURCE_SHORT[sid] || x.name, x.count != null ? h('b', {}, String(x.count)) : null));
  const body = h('div', {});
  const selInfo = h('span', { class: 'small muted' });
  const updateSel = () => { selInfo.textContent = state.selected.size ? `${state.selected.size} selecionada(s)` : ''; };
  const draw = () => {
    if (!res.length) return mount(body, h('div', { class: 'card empty' }, h('h3', {}, 'Nenhuma empresa encontrada'), h('p', {}, 'Tente ampliar a área, remover filtros ou ativar mais fontes de dados.'), h('a', { href: '#/fontes' }, 'Ver fontes de dados →')));
    if (state.view === 'map') return mount(body, MapView(res));
    const all = h('input', { type: 'checkbox', onclick: (e) => { e.stopPropagation(); res.forEach((c) => (e.target.checked ? state.selected.add(c.id) : state.selected.delete(c.id))); draw(); updateSel(); } });
    // tabela montada como texto de uma vez (milhares de linhas sem travar) e cliques tratados por delegação
    const byId = new Map(res.map((c) => [String(c.id), c]));
    const tbody = h('tbody', { html: res.map(rowHtml).join('') });
    tbody.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      const c = byId.get(tr.dataset.id);
      if (e.target.matches('input[type=checkbox]')) { e.stopPropagation(); e.target.checked ? state.selected.add(c.id) : state.selected.delete(c.id); updateSel(); return; }
      const wa = e.target.closest('.wa-btn');
      if (wa) { e.stopPropagation(); openWhatsApp(c); wa.classList.add('done'); wa.lastChild.textContent = ' Enviado'; return; }
      openCompany(c.id);
    });
    mount(body, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, h('th', { style: { width: '28px' } }, all), h('th', {}, 'Empresa'), h('th', {}, 'Contatos'), h('th', {}, ''), h('th', { class: 'hide-sm' }, 'Local'), h('th', { class: 'hide-sm' }, 'Fontes'), h('th', { class: 'hide-sm' }, 'Pont.'))),
      tbody));
  };
  const vs = h('div', { class: 'view-switch' }, [['table', 'Tabela'], ['map', 'Mapa']].map(([k, l]) => h('button', { class: state.view === k ? 'on' : '', onclick: (e) => { state.view = k; [...vs.children].forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); draw(); } }, l)));
  mount(out,
    (st.warnings || []).length ? h('div', { class: 'warn-box' }, st.warnings.join(' · ')) : null,
    h('div', { class: 'results-head' },
      h('div', {}, h('h2', {}, `${res.length.toLocaleString('pt-BR')} empresa${res.length === 1 ? '' : 's'}`), h('div', { class: 'small muted' }, `${st.raw ?? 0} registros brutos → ${st.merged ?? 0} únicos → ${st.afterFilters ?? res.length} após filtros`)),
      h('div', { class: 'actions' }, selInfo, templatePicker(), vs,
        h('button', { class: 'btn wa-btn', onclick: () => sendQueue(state.selected.size ? res.filter((c) => state.selected.has(c.id)) : res) }, h('span', { html: WA_ICON }), state.selected.size ? ' Mandar mensagem às selecionadas' : ' Mandar mensagem a todos'),
        h('button', { class: 'btn', onclick: () => addToListModal(state.selected.size ? [...state.selected] : res.map((c) => c.id)) }, state.selected.size ? '＋ Adicionar selecionadas à lista' : '＋ Salvar todas em lista'),
        h('a', { class: 'btn', href: `/api/searches/${snap.id}/export?format=csv` }, '⬇ CSV'),
        h('a', { class: 'btn', href: `/api/searches/${snap.id}/export?format=json` }, '⬇ JSON'))),
    h('div', { class: 'src-list', style: { marginBottom: '12px' } }, srcSummary),
    body);
  draw();
}

function MapView(res) {
  const el = h('div', { id: 'map' });
  setTimeout(() => {
    if (!window.L) { el.textContent = 'Mapa indisponível (Leaflet não carregou).'; return; }
    const pts = res.filter((c) => c.lat != null);
    const map = L.map(el).setView(pts[0] ? [pts[0].lat, pts[0].lng] : [-15.79, -47.88], pts[0] ? 13 : 4);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© colaboradores do OpenStreetMap', maxZoom: 19 }).addTo(map);
    const group = [];
    for (const c of pts) {
      const pop = h('div', {}, h('strong', {}, c.name), h('br'), c.phones[0]?.display || 'sem telefone', h('br'), h('a', { href: '#', onclick: (e) => { e.preventDefault(); openCompany(c.id); } }, 'Ver detalhes'));
      group.push(L.circleMarker([c.lat, c.lng], { radius: 7, color: '#141a1f', weight: 2, fillColor: c.flags?.has_whatsapp ? '#128c4a' : '#ff5a1f', fillOpacity: 0.9 }).bindPopup(pop).addTo(map));
    }
    if (group.length > 1) map.fitBounds(L.featureGroup(group).getBounds().pad(0.1));
  }, 0);
  return el;
}

async function openCompany(id) {
  const c = await api(`/api/companies/${id}`);
  const bg = h('div', { class: 'drawer-bg', onclick: () => close() });
  const dr = h('aside', { class: 'drawer', role: 'dialog', 'aria-label': c.name });
  const close = () => { bg.remove(); dr.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', esc);
  const render = (c) => {
    const a = c.address || {};
    const prov = (s) => h('span', { class: 'prov' }, String(s).split(',').map((x) => SOURCE_SHORT[x] || x).join(' + '));
    mount(dr,
      h('header', {}, h('div', {}, h('h2', {}, c.name), h('div', { class: 'small muted' }, [c.legal_name !== c.name ? c.legal_name : null, c.cnpj].filter(Boolean).join(' · '))),
        h('button', { class: 'btn ghost', onclick: close, 'aria-label': 'Fechar' }, '✕')),
      h('section', {}, h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn primary sm', onclick: () => addToListModal([c.id]) }, '＋ Adicionar à lista'),
        h('button', { class: 'btn sm', onclick: async (e) => { e.target.disabled = true; e.target.textContent = 'Enriquecendo…'; try { const r = await api(`/api/companies/${c.id}/enrich`, { method: 'POST', body: {} }); render({ ...r.company, lists: c.lists }); toast('Dados atualizados'); } catch (er) { toast(er.message); e.target.disabled = false; } } }, '↻ Enriquecer agora'),
        waButton(c),
        safeUrl(c.website) ? h('a', { class: 'btn sm', href: c.website, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir site') : null)),
      h('section', {}, h('h3', {}, 'Telefones'), c.phones.length ? c.phones.map((p) => h('div', { class: 'row-item' },
        h('div', {}, h('a', { href: `tel:${p.e164}` }, p.display), ' ', h('span', { class: 'small muted' }, p.type === 'mobile' ? 'celular' : p.type === 'fixed' ? 'fixo' : p.type),
          p.whatsapp ? h('span', { class: 'ic wa' + (p.whatsapp === 'likely' ? ' likely' : ''), style: { marginLeft: '6px' } }, p.whatsapp === 'confirmed' ? 'WhatsApp confirmado' : 'WhatsApp provável') : null),
        h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, prov(p.source), h('button', { class: 'btn ghost sm', onclick: () => { navigator.clipboard.writeText(p.display); toast('Copiado'); } }, 'Copiar'))))
        : h('div', { class: 'muted small' }, 'Nenhum telefone encontrado')),
      h('section', {}, h('h3', {}, 'E-mails'), c.emails.length ? c.emails.map((e) => h('div', { class: 'row-item' }, h('a', { href: `mailto:${e.value}` }, e.value), prov(e.source))) : h('div', { class: 'muted small' }, 'Nenhum e-mail encontrado')),
      h('section', {}, h('h3', {}, 'Site e redes sociais'),
        safeUrl(c.website) ? h('div', { class: 'row-item' }, h('a', { href: c.website, target: '_blank', rel: 'noopener noreferrer' }, c.website), h('span', { class: 'prov' }, 'site')) : h('div', { class: 'row-item muted small' }, 'Sem site próprio'),
        Object.entries(c.socials || {}).map(([n, s]) => h('div', { class: 'row-item' }, h('div', {}, h('strong', {}, n[0].toUpperCase() + n.slice(1)), ' ', safeUrl(s.url) ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, '@' + s.handle) : '@' + s.handle), prov(s.source)))),
      h('section', {}, h('h3', {}, 'Dados cadastrais'), h('dl', { class: 'kv' },
        ...[['Endereço', a.formatted || [a.street, a.number].filter(Boolean).join(', ')], ['Bairro', a.district], ['Cidade', [a.city, a.state].filter(Boolean).join(' - ')], ['CEP', a.cep],
          ['Categorias', (c.categories || []).join(', ')], ['CNAE', c.cnae], ['Situação', c.status], ['Abertura', c.founded_at], ['Porte', c.size],
          ['Avaliação', c.rating ? `★ ${c.rating} (${c.reviews_count || 0} avaliações)` : null], ['Horário', c.opening_hours], ['Descrição', c.description]]
          .filter(([, v]) => v).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
      h('section', {}, h('h3', {}, 'Fontes e proveniência'), c.sources.map((s) => h('div', { class: 'row-item' },
        h('div', {}, h('strong', {}, SOURCE_SHORT[s.connector] || s.connector), ' ', h('span', { class: 'prov' }, s.external_id)),
        h('div', { class: 'small muted' }, new Date(s.fetched_at).toLocaleString('pt-BR'), safeUrl(s.url) ? [' · ', h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, 'ver')] : null)))),
      c.lists?.length ? h('section', {}, h('h3', {}, 'Nas listas'), c.lists.map((l) => h('div', { class: 'row-item' }, h('a', { href: `#/listas/${l.id}`, onclick: close }, l.name), h('span', { class: 'small muted' }, l.status)))) : null);
  };
  render(c);
  document.body.append(bg, dr);
}

async function addToListModal(ids) {
  if (!ids.length) return toast('Nada para adicionar');
  const lists = await api('/api/lists');
  const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && bg.remove() });
  const name = h('input', { type: 'text', placeholder: 'Nome da nova lista' });
  const add = async (listId) => { const r = await api(`/api/lists/${listId}/items`, { method: 'POST', body: { company_ids: ids } }); bg.remove(); toast(`${r.added} empresa(s) adicionada(s)`); };
  bg.append(h('div', { class: 'modal card pad grid' },
    h('h3', {}, `Adicionar ${ids.length} empresa(s) à lista`),
    lists.length ? h('div', { class: 'grid', style: { gap: '6px' } }, lists.map((l) => h('button', { class: 'btn', style: { justifyContent: 'space-between' }, onclick: () => add(l.id) }, l.name, h('span', { class: 'muted small' }, `${l.items} itens`)))) : null,
    h('div', { style: { display: 'flex', gap: '8px' } }, name, h('button', { class: 'btn primary', onclick: async () => { if (!name.value.trim()) return; const l = await api('/api/lists', { method: 'POST', body: { name: name.value } }); add(l.id); } }, 'Criar')),
    h('button', { class: 'btn ghost', onclick: () => bg.remove() }, 'Cancelar')));
  document.body.append(bg);
  name.focus();
}

// ───────────── listas ─────────────
function ListsView(id) {
  state.search = null; // a mensagem usa a categoria de cada empresa, não a última pesquisa
  const root = h('div', {}, h('div', { class: 'muted' }, 'Carregando…'));
  if (id) {
    api(`/api/lists/${id}`).then((l) => {
      const statuses = ['novo', 'contatado', 'em negociação', 'cliente', 'descartado'];
      mount(root,
        h('div', { class: 'page-head' }, h('div', {}, h('a', { href: '#/listas', class: 'small' }, '← Listas'), h('h1', {}, l.name), h('div', { class: 'muted small' }, `${l.items.length} empresas`)),
          h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
            templatePicker(),
            h('button', { class: 'btn wa-btn', onclick: () => sendQueue(l.items.filter((i) => i.list_status === 'novo'), { listId: l.id }) }, h('span', { html: WA_ICON }), ' Mandar mensagem aos "novos"'),
            h('a', { class: 'btn', href: `/api/lists/${l.id}/export?format=csv` }, '⬇ CSV (Excel)'), h('a', { class: 'btn', href: `/api/lists/${l.id}/export?format=json` }, '⬇ JSON'),
            h('button', { class: 'btn', onclick: async () => { if (confirm('Excluir esta lista?')) { await api(`/api/lists/${l.id}`, { method: 'DELETE' }); location.hash = '#/listas'; } } }, 'Excluir lista'))),
        l.items.length ? h('table', { class: 't' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Empresa'), h('th', {}, 'Contatos'), h('th', { class: 'hide-sm' }, 'Cidade'), h('th', {}, 'Status'), h('th', {}, 'Notas'), h('th', {}, ''))),
          h('tbody', {}, l.items.map((c) => h('tr', {},
            h('td', { onclick: () => openCompany(c.id) }, h('div', { class: 'name' }, c.name), h('div', { class: 'sub' }, c.categories?.[0] || '')),
            h('td', { onclick: () => openCompany(c.id) }, contactIcons(c)),
            h('td', { class: 'hide-sm' }, [c.address?.city, c.address?.state].filter(Boolean).join(' - ')),
            h('td', {}, h('select', { onchange: (e) => api(`/api/lists/${l.id}/items/${c.id}`, { method: 'PATCH', body: { status: e.target.value } }).then(() => toast('Status atualizado')) }, statuses.map((s) => h('option', { selected: c.list_status === s }, s)))),
            h('td', {}, h('input', { type: 'text', value: c.notes || '', placeholder: 'Anotar…', onchange: (e) => api(`/api/lists/${l.id}/items/${c.id}`, { method: 'PATCH', body: { notes: e.target.value } }).then(() => toast('Nota salva')) })),
            h('td', {}, h('div', { style: { display: 'flex', gap: '4px' } }, waButton(c, { listId: l.id }), h('button', { class: 'btn ghost sm', onclick: async () => { await api(`/api/lists/${l.id}/items/${c.id}`, { method: 'DELETE' }); route(); } }, 'Remover')))))))
          : h('div', { class: 'card empty' }, h('h3', {}, 'Lista vazia'), h('p', {}, 'Adicione empresas a partir dos resultados de uma pesquisa.')));
    }).catch((e) => mount(root, h('div', { class: 'warn-box' }, e.message)));
    return root;
  }
  api('/api/lists').then((lists) => {
    const name = h('input', { type: 'text', placeholder: 'Nome da lista' });
    mount(root,
      h('div', { class: 'page-head' }, h('h1', {}, 'Listas de prospecção'),
        h('div', { style: { display: 'flex', gap: '8px', width: '360px' } }, name, h('button', { class: 'btn primary', onclick: async () => { if (!name.value.trim()) return; const l = await api('/api/lists', { method: 'POST', body: { name: name.value } }); location.hash = `#/listas/${l.id}`; } }, 'Criar'))),
      lists.length ? h('div', { class: 'conns' }, lists.map((l) => h('a', { class: 'card pad', href: `#/listas/${l.id}`, style: { color: 'inherit', textDecoration: 'none' } },
        h('h3', {}, l.name), h('div', { class: 'muted small' }, `${l.items} empresas · criada em ${new Date(l.created_at + 'Z').toLocaleDateString('pt-BR')}`))))
        : h('div', { class: 'card empty' }, h('h3', {}, 'Nenhuma lista ainda'), h('p', {}, 'Faça uma pesquisa e salve os resultados em uma lista.')));
  });
  return root;
}

// ───────────── histórico ─────────────
function HistoryView() {
  const root = h('div', {}, h('div', { class: 'page-head' }, h('h1', {}, 'Histórico de pesquisas')));
  api('/api/searches').then((rows) => root.append(rows.length ? h('table', { class: 't' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Pesquisa'), h('th', {}, 'Resultados'), h('th', {}, 'Situação'), h('th', {}, 'Data'))),
    h('tbody', {}, rows.map((r) => h('tr', { onclick: () => { location.hash = `#/pesquisar/${r.id}`; } },
      h('td', { class: 'name' }, r.query_text || '(filtros)'), h('td', {}, String(r.result_count)), h('td', {}, r.status), h('td', { class: 'muted' }, new Date(r.created_at + 'Z').toLocaleString('pt-BR'))))))
    : h('div', { class: 'card empty' }, h('h3', {}, 'Nenhuma pesquisa ainda'))));
  return root;
}

// ───────────── fontes de dados ─────────────
function SourcesView() {
  const root = h('div', {}, h('div', { class: 'muted' }, 'Carregando…'));
  const isAdmin = state.user.role === 'admin';
  const load = async () => {
    const [{ connectors, loadErrors }, usage] = await Promise.all([api('/api/connectors'), api('/api/usage')]);
    state.connectors = connectors;
    const use = Object.fromEntries(usage.map((u) => [u.connector_id, u]));
    const ORDER = ['maps', 'public_data', 'social', 'web', 'directory', 'marketplace', 'reference', 'partner', 'other'];
    const cats = [...new Set(connectors.map((c) => c.category))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    const active = connectors.filter((c) => c.enabled && c.configured).length;
    mount(root,
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Fontes de dados'), h('div', { class: 'muted' }, `${active} de ${connectors.length} fontes ativas. Cada fonte é um conector independente: ative, configure credenciais e teste.`)),
        isAdmin ? h('button', { class: 'btn', onclick: async () => { const r = await api('/api/connectors/reload', { method: 'POST' }); toast(`${r.count} conectores recarregados`); load(); } }, '↻ Recarregar conectores') : null),
      loadErrors.length ? h('div', { class: 'warn-box' }, 'Falha ao carregar: ', loadErrors.map((e) => `${e.file} (${e.error})`).join('; ')) : null,
      cats.map((cat) => [h('h2', { class: 'cat-title' }, CAT_LABEL[cat] || cat), h('div', { class: 'conns' }, connectors.filter((c) => c.category === cat).map((c) => ConnectorCard(c, use[c.id], isAdmin, load)))]));
  };
  load().catch((e) => mount(root, h('div', { class: 'warn-box' }, e.message)));
  return root;
}

function ConnectorCard(c, usage, isAdmin, reload) {
  const status = c.status === 'requires_partnership' && !c.configured ? ['partner', 'Requer parceria/contrato']
    : c.enabled && c.configured ? ['on', 'Ativa'] : !c.configured ? ['need', 'Precisa configurar'] : ['off', 'Desativada'];
  const result = h('div', { class: 'small' });
  const creds = {};
  const opts = { ...c.options };
  const sw = h('input', { type: 'checkbox', checked: c.enabled, disabled: !isAdmin || !c.configured, onchange: async (e) => { await api(`/api/connectors/${c.id}`, { method: 'PUT', body: { enabled: e.target.checked } }); toast(e.target.checked ? 'Fonte ativada' : 'Fonte desativada'); reload(); } });
  return h('div', { class: 'card pad conn' },
    h('div', { class: 'hd' }, h('div', {}, h('h3', {}, c.name), h('span', { class: 'status ' + status[0] }, status[1])),
      h('label', { class: 'switch', title: c.configured ? 'Ativar/desativar' : 'Configure as credenciais primeiro' }, sw, h('span'))),
    h('p', {}, c.description),
    c.returns?.length ? h('div', { class: 'badges' }, c.returns.map((r) => h('span', { class: 'bdg' }, { phone: 'telefone', email: 'e-mail', website: 'site', socials: 'redes', cnpj: 'CNPJ', rating: 'avaliação', hours: 'horário' }[r] || r))) : null,
    usage ? h('div', { class: 'small muted' }, `Este mês: ${usage.calls} chamadas · ${usage.results} resultados · ${usage.errors} erros · ${usage.avg_ms} ms médio`) : null,
    c.terms ? h('div', { class: 'terms' }, c.terms) : null,
    c.costNote ? h('div', { class: 'terms' }, 'Custo: ' + c.costNote) : null,
    isAdmin && ((c.auth || []).length || (c.optionsSchema || []).length) ? h('details', { class: 'cfg', open: !c.configured && c.status === 'stable' ? true : null },
      h('summary', {}, 'Configurar'),
      h('div', { class: 'grid' },
        (c.auth || []).map((a) => h('label', { class: 'f' }, a.label + (a.required === false ? ' (opcional)' : ''),
          h('input', { type: a.secret === false ? 'text' : 'password', placeholder: c.credentials[a.key] || a.key, autocomplete: 'off', oninput: (e) => { creds[a.key] = e.target.value; } }))),
        (c.optionsSchema || []).map((o) => o.type === 'boolean'
          ? h('label', {}, h('input', { type: 'checkbox', checked: opts[o.key] ?? o.default, onchange: (e) => { opts[o.key] = e.target.checked; } }), ' ', o.label)
          : o.type === 'list'
            ? h('label', { class: 'f' }, o.label, h('textarea', { rows: 3, oninput: (e) => { opts[o.key] = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); } }, (opts[o.key] || []).join('\n')))
            : h('label', { class: 'f' }, o.label, h('input', { type: 'text', value: opts[o.key] ?? '', placeholder: o.default || '', oninput: (e) => { opts[o.key] = e.target.value; } }))),
        h('div', { style: { display: 'flex', gap: '8px' } },
          h('button', { class: 'btn dark sm', onclick: async () => { await api(`/api/connectors/${c.id}`, { method: 'PUT', body: { credentials: creds, options: opts } }); toast('Configuração salva'); reload(); } }, 'Salvar'),
          h('button', { class: 'btn sm', onclick: async () => { result.textContent = 'Testando…'; const r = await api(`/api/connectors/${c.id}/test`, { method: 'POST' }); result.textContent = (r.ok ? '✓ ' : '✗ ') + r.message; result.style.color = r.ok ? 'var(--ok)' : 'var(--err)'; } }, 'Testar conexão'),
          c.docsUrl ? h('a', { class: 'btn ghost sm', href: c.docsUrl, target: '_blank', rel: 'noopener' }, 'Documentação ↗') : null),
        result)) : (c.docsUrl ? h('a', { class: 'small', href: c.docsUrl, target: '_blank', rel: 'noopener' }, 'Documentação ↗') : null));
}

// ───────────── mensagens automáticas ─────────────
function MessagesView() {
  const root = h('div', {});
  const sample = { id: 0, name: 'Ateliê da Maria', categories: ['Costureira'], address: { city: 'Goiânia', district: 'Setor Bueno' }, phones: [] };
  const load = async () => {
    const r = await api('/api/templates');
    state.templates = r.templates; state.variables = r.variables;
    const mode = store.get('busca.waMode', 'app');
    mount(root,
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Mensagens automáticas'),
        h('div', { class: 'muted' }, 'Cadastre suas mensagens. Ao clicar em WhatsApp num resultado, a conversa abre com o texto já escrito e personalizado — é só apertar enviar.')),
        h('button', { class: 'btn primary', onclick: async () => { await api('/api/templates', { method: 'POST', body: { name: 'Nova mensagem', body: '{saudacao}! ' } }); load(); } }, '＋ Nova mensagem')),
      h('div', { class: 'card pad', style: { display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '14px' } },
        h('strong', {}, 'Abrir conversas no:'),
        [['app', 'App do WhatsApp (celular ou computador)'], ['web', 'WhatsApp Web (navegador)']].map(([v, l]) => h('label', {}, h('input', { type: 'radio', name: 'wamode', checked: mode === v, onchange: () => { store.set('busca.waMode', v); toast('Preferência salva'); } }), ' ', l))),
      h('div', { class: 'grid' }, state.templates.map((t) => {
        const name = h('input', { type: 'text', value: t.name });
        const body = h('textarea', { rows: 5 }, t.body);
        const prev = h('div', { class: 'wa-preview' }, renderMsg(t.body, sample));
        body.addEventListener('input', () => { prev.textContent = renderMsg(body.value, sample); });
        const insert = (k) => { const a = body.selectionStart ?? body.value.length; body.value = body.value.slice(0, a) + `{${k}}` + body.value.slice(body.selectionEnd ?? a); body.focus(); body.dispatchEvent(new Event('input')); };
        return h('div', { class: 'card pad grid' },
          h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, name, t.is_default ? h('span', { class: 'status on' }, 'Padrão') : h('button', { class: 'btn sm', onclick: async () => { await api(`/api/templates/${t.id}`, { method: 'PUT', body: { name: t.name, body: t.body, is_default: true } }); load(); } }, 'Tornar padrão')),
          h('div', { class: 'msg-grid' },
            h('div', { class: 'grid', style: { gap: '8px' } }, body,
              h('div', { class: 'vars' }, h('span', { class: 'small muted' }, 'Inserir:'), state.variables.map(([k, d]) => h('button', { class: 'chip', title: d, onclick: () => insert(k) }, `{${k}}`)))),
            h('div', {}, h('div', { class: 'small muted', style: { marginBottom: '6px' } }, 'Prévia (exemplo: Ateliê da Maria, costureira em Goiânia)'), prev)),
          h('div', { style: { display: 'flex', gap: '8px' } },
            h('button', { class: 'btn dark sm', onclick: async () => { try { await api(`/api/templates/${t.id}`, { method: 'PUT', body: { name: name.value, body: body.value } }); toast('Mensagem salva'); load(); } catch (e) { toast(e.message); } } }, 'Salvar'),
            state.templates.length > 1 ? h('button', { class: 'btn ghost sm', onclick: async () => { if (confirm('Excluir esta mensagem?')) { await api(`/api/templates/${t.id}`, { method: 'DELETE' }); load(); } } }, 'Excluir') : null));
      })));
  };
  load().catch((e) => mount(root, h('div', { class: 'warn-box' }, e.message)));
  return root;
}

// ───────────── conta ─────────────
function AccountView() {
  const root = h('div', {});
  const load = async () => {
    const [keys, sup, me] = await Promise.all([api('/api/api-keys'), api('/api/suppression'), api('/api/me')]);
    state.org = me.org;
    const kname = h('input', { type: 'text', placeholder: 'Nome da chave (ex.: integração CRM)' });
    const sk = h('select', {}, [['phone', 'Telefone'], ['email', 'E-mail'], ['cnpj', 'CNPJ'], ['domain', 'Domínio']].map(([v, l]) => h('option', { value: v }, l)));
    const sv = h('input', { type: 'text', placeholder: 'Valor' });
    const newKey = h('div', {});
    mount(root,
      h('div', { class: 'page-head' }, h('h1', {}, 'Conta e conformidade')),
      h('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))' } },
        h('div', { class: 'card pad grid' }, h('h3', {}, 'Organização'),
          h('dl', { class: 'kv' }, h('dt', {}, 'Nome'), h('dd', {}, me.org.name), h('dt', {}, 'Usuário'), h('dd', {}, `${me.user.email} (${me.user.role})`), h('dt', {}, 'Pesquisas no mês'), h('dd', {}, `${me.org.searches_this_month} de ${me.org.monthly_search_limit}`))),
        h('div', { class: 'card pad grid' }, h('h3', {}, 'Chaves de API'),
          h('p', { class: 'small muted', style: { margin: 0 } }, 'Use Authorization: Bearer <chave> para acessar a API REST (ex.: POST /api/searches?wait=true).'),
          keys.map((k) => h('div', { class: 'row-item' }, h('div', {}, h('strong', {}, k.name), ' ', h('span', { class: 'mono muted' }, k.prefix + '…')), h('button', { class: 'btn ghost sm', onclick: async () => { await api(`/api/api-keys/${k.id}`, { method: 'DELETE' }); load(); } }, 'Revogar'))),
          h('div', { style: { display: 'flex', gap: '8px' } }, kname, h('button', { class: 'btn dark', onclick: async () => { const r = await api('/api/api-keys', { method: 'POST', body: { name: kname.value } }); mount(newKey, h('div', { class: 'warn-box' }, r.note, h('div', { class: 'mono', style: { marginTop: '6px', wordBreak: 'break-all' } }, r.key))); } }, 'Gerar')),
          newKey),
        h('div', { class: 'card pad grid', style: { gridColumn: '1 / -1' } }, h('h3', {}, 'Lista de supressão (LGPD — opt-out)'),
          h('p', { class: 'small muted', style: { margin: 0 } }, 'Contatos aqui nunca aparecem em pesquisas nem exportações. Registre pedidos de remoção de titulares e empresas.'),
          h('div', { style: { display: 'flex', gap: '8px' } }, h('div', { style: { width: '160px' } }, sk), sv, h('button', { class: 'btn dark', onclick: async () => { try { await api('/api/suppression', { method: 'POST', body: { kind: sk.value, value: sv.value } }); toast('Adicionado à supressão'); load(); } catch (e) { toast(e.message); } } }, 'Adicionar')),
          sup.length ? sup.map((s) => h('div', { class: 'row-item' }, h('div', {}, h('span', { class: 'bdg' }, s.kind), ' ', h('span', { class: 'mono' }, s.value)), h('button', { class: 'btn ghost sm', onclick: async () => { await api(`/api/suppression/${s.id}`, { method: 'DELETE' }); load(); } }, 'Remover'))) : h('div', { class: 'small muted' }, 'Nenhum registro.'))));
  };
  load().catch((e) => mount(root, h('div', { class: 'warn-box' }, e.message)));
  return root;
}

// ───────────── inicialização ─────────────
async function boot() {
  const root = $('#app');
  if (root) root.innerHTML = '<div style="padding:48px 24px;text-align:center;font-size:18px"><strong>Carregando o Busca…</strong><p style="color:#777;margin-top:12px">Se o servidor estava parado, ele leva até 1 minuto para acordar. Não feche a página.</p></div>';
  try {
    const me = await api('/api/me');
    state.user = me.user; state.org = me.org;
    const [tax, conns, tpl, contacted] = await Promise.all([api('/api/taxonomy'), api('/api/connectors'), api('/api/templates'), api('/api/contacts').catch(() => [])]);
    state.taxonomy = tax; state.connectors = conns.connectors;
    state.templates = tpl.templates; state.variables = tpl.variables; state.templateId = Number(store.get('busca.tpl', 0)) || null;
    state.contacted = new Set([...loadContacted(), ...contacted]);
  } catch { state.user = null; }
  route();
}
boot();
