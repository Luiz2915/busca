import { getDb, json } from '../db/index.js';
import { onlyDigits } from '../core/text.js';
import { getConnectorClass } from '../connectors/registry.js';
import { mergeTwo, finalize } from '../search/merge.js';
import { suppressionFilter } from '../search/filters.js';

function existingId(db, orgId, c) {
  if (c.cnpj) {
    const r = db.prepare('SELECT id FROM companies WHERE org_id = ? AND cnpj = ?').get(orgId, onlyDigits(c.cnpj));
    if (r) return r.id;
  }
  for (const s of c.sources) {
    const r = db.prepare(`SELECT cs.company_id id FROM company_sources cs JOIN companies co ON co.id = cs.company_id
      WHERE co.org_id = ? AND cs.connector_id = ? AND cs.external_id = ?`).get(orgId, s.connector, s.external_id);
    if (r) return r.id;
  }
  return null;
}

/** Insere ou atualiza a empresa (fundindo com o registro já salvo) e devolve o id. */
export function upsertCompany(orgId, c) {
  const db = getDb();
  const id = existingId(db, orgId, c);
  let data = c;
  if (id) {
    const prev = json.parse(db.prepare('SELECT data_json FROM companies WHERE id = ?').get(id).data_json);
    data = finalize(mergeTwo(c, prev));
    db.prepare("UPDATE companies SET name = ?, cnpj = ?, city = ?, state = ?, data_json = ?, updated_at = datetime('now') WHERE id = ?")
      .run(data.name, data.cnpj ? onlyDigits(data.cnpj) : null, data.address.city, data.address.state, JSON.stringify(data), id);
  }
  const s0 = data.sources[0];
  const companyId = id || Number(db.prepare('INSERT INTO companies (org_id, fingerprint, name, cnpj, city, state, data_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(orgId, data.cnpj ? 'cnpj:' + onlyDigits(data.cnpj) : `src:${s0.connector}:${s0.external_id}`, data.name, data.cnpj ? onlyDigits(data.cnpj) : null, data.address.city, data.address.state, JSON.stringify(data)).lastInsertRowid);
  const ins = db.prepare(`INSERT INTO company_sources (company_id, connector_id, external_id, url, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (company_id, connector_id, external_id) DO UPDATE SET fetched_at = excluded.fetched_at, expires_at = excluded.expires_at, url = excluded.url`);
  for (const s of data.sources) {
    const days = getConnectorClass(s.connector)?.meta.retentionDays;
    ins.run(companyId, s.connector, s.external_id, s.url, s.fetched_at, days ? new Date(Date.parse(s.fetched_at) + days * 86400e3).toISOString() : null);
  }
  return companyId;
}

export function getCompany(orgId, id) {
  const r = getDb().prepare('SELECT * FROM companies WHERE id = ? AND org_id = ?').get(id, orgId);
  if (!r) return null;
  const c = suppressionFilter(orgId)(json.parse(r.data_json));
  return c ? { id: r.id, ...c, updated_at: r.updated_at } : null;
}

export function saveCompanyData(orgId, id, data) {
  getDb().prepare("UPDATE companies SET name = ?, cnpj = ?, data_json = ?, updated_at = datetime('now') WHERE id = ? AND org_id = ?")
    .run(data.name, data.cnpj ? onlyDigits(data.cnpj) : null, JSON.stringify(data), id, orgId);
}
