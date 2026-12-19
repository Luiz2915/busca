import { getDb, json } from '../db/index.js';
import { HttpError } from '../http/server-kit.js';
import { flags } from '../core/model.js';
import { onlyDigits } from '../core/text.js';
import { suppressionFilter } from '../search/filters.js';

export const LIST_STATUSES = ['novo', 'contatado', 'em negociação', 'cliente', 'descartado'];

export function listLists(orgId) {
  return getDb().all(`SELECT l.*, (SELECT count(*) FROM list_items i WHERE i.list_id = l.id) AS items
    FROM lists l WHERE l.org_id = ? ORDER BY l.created_at DESC`, orgId);
}

export async function createList(user, { name, description }) {
  if (!name?.trim()) throw new HttpError(400, 'Informe o nome da lista');
  const r = await getDb().run('INSERT INTO lists (org_id, user_id, name, description) VALUES (?, ?, ?, ?)', user.org_id, user.id, name.trim(), description || null);
  return getList(user.org_id, Number(r.lastInsertRowid));
}

export async function getList(orgId, id) {
  const db = getDb();
  const l = await db.get('SELECT * FROM lists WHERE id = ? AND org_id = ?', id, orgId);
  if (!l) return null;
  const sup = await suppressionFilter(orgId);
  const items = (await db.all(`SELECT i.status, i.notes, i.tags, i.added_at, c.id, c.data_json FROM list_items i
    JOIN companies c ON c.id = i.company_id WHERE i.list_id = ? ORDER BY i.added_at DESC`, id))
    .map((r) => ({ r, c: sup(json.parse(r.data_json)) })).filter((x) => x.c).map(({ r, c }) => { return { id: r.id, ...c, flags: flags(c), list_status: r.status, notes: r.notes, tags: r.tags ? r.tags.split(',') : [], added_at: r.added_at }; });
  return { ...l, items };
}

export async function addToList(orgId, listId, companyIds) {
  const db = getDb();
  if (!(await db.get('SELECT 1 FROM lists WHERE id = ? AND org_id = ?', listId, orgId))) throw new HttpError(404, 'Lista não encontrada');
  let added = 0;
  for (const id of [].concat(companyIds || [])) {
    if (await db.get('SELECT 1 FROM companies WHERE id = ? AND org_id = ?', Number(id), orgId)) {
      added += (await db.run('INSERT OR IGNORE INTO list_items (list_id, company_id) VALUES (?, ?)', listId, Number(id))).changes;
    }
  }
  return { added };
}

export async function updateItem(orgId, listId, companyId, { status, notes, tags }) {
  const db = getDb();
  if (!(await db.get('SELECT 1 FROM lists WHERE id = ? AND org_id = ?', listId, orgId))) throw new HttpError(404, 'Lista não encontrada');
  if (status && !LIST_STATUSES.includes(status)) throw new HttpError(400, 'Status inválido');
  await db.run('UPDATE list_items SET status = COALESCE(?, status), notes = COALESCE(?, notes), tags = COALESCE(?, tags) WHERE list_id = ? AND company_id = ?',
    status ?? null, notes ?? null, Array.isArray(tags) ? tags.join(',') : tags ?? null, listId, companyId);
}

export async function removeFromList(orgId, listId, companyId) {
  const db = getDb();
  if (!(await db.get('SELECT 1 FROM lists WHERE id = ? AND org_id = ?', listId, orgId))) throw new HttpError(404, 'Lista não encontrada');
  await db.run('DELETE FROM list_items WHERE list_id = ? AND company_id = ?', listId, companyId);
}

export async function deleteList(orgId, id) {
  await getDb().run('DELETE FROM lists WHERE id = ? AND org_id = ?', id, orgId);
}

// ───────────── Exportação ─────────────
const COLS = [
  ['Nome', (c) => c.name], ['Razão social', (c) => c.legal_name], ['CNPJ', (c) => c.cnpj], ['Categoria', (c) => c.categories?.slice(0, 3).join(' / ')],
  ['Telefone 1', (c) => c.phones?.[0]?.display], ['Telefone 2', (c) => c.phones?.[1]?.display],
  ['WhatsApp', (c) => c.phones?.filter((p) => p.whatsapp).map((p) => `${p.display}${p.whatsapp === 'confirmed' ? '' : ' (provável)'}`).join(' | ')],
  ['Link WhatsApp', (c) => { const p = c.phones?.find((x) => x.whatsapp === 'confirmed') || c.phones?.find((x) => x.whatsapp); return p ? `https://wa.me/${onlyDigits(p.e164)}` : ''; }],
  ['E-mail', (c) => c.emails?.map((e) => e.value).join(' | ')], ['Site', (c) => c.website],
  ['Instagram', (c) => c.socials?.instagram?.url], ['Facebook', (c) => c.socials?.facebook?.url], ['LinkedIn', (c) => c.socials?.linkedin?.url],
  ['YouTube', (c) => c.socials?.youtube?.url], ['TikTok', (c) => c.socials?.tiktok?.url],
  ['Endereço', (c) => [c.address?.street, c.address?.number].filter(Boolean).join(', ')], ['Bairro', (c) => c.address?.district],
  ['Cidade', (c) => c.address?.city], ['UF', (c) => c.address?.state], ['CEP', (c) => c.address?.cep],
  ['Latitude', (c) => c.lat], ['Longitude', (c) => c.lng], ['Avaliação', (c) => c.rating], ['Nº avaliações', (c) => c.reviews_count],
  ['Situação', (c) => c.status], ['Fontes', (c) => [...new Set(c.sources?.map((s) => s.connector))].join(', ')],
  ['Status na lista', (c) => c.list_status], ['Notas', (c) => c.notes],
];

export function toCsv(rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    // previne injeção de fórmulas ao abrir no Excel
    const safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d[\d.,]*$/.test(s) ? "'" + s : s;
    return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [COLS.map((c) => c[0]).join(';')];
  for (const r of rows) lines.push(COLS.map(([, f]) => esc(f(r))).join(';'));
  return '﻿' + lines.join('\r\n');
}
