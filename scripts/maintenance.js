#!/usr/bin/env node
// Manutenção periódica (agende diariamente via cron/systemd):
// - aplica a política de retenção de cada fonte (ex.: Google 30 dias, Yelp 24h)
// - remove empresas sem nenhuma fonte válida que não estejam em listas
// - limpa cache expirado e sessões vencidas
import { initDb, getDb } from '../src/db/index.js';
import { cache } from '../src/core/infra.js';

await initDb();
const db = getDb();
const now = new Date().toISOString();
const expiredSources = (await db.run('DELETE FROM company_sources WHERE expires_at IS NOT NULL AND expires_at < ?', now)).changes;
const orphans = (await db.run(`DELETE FROM companies WHERE id NOT IN (SELECT company_id FROM company_sources)
  AND id NOT IN (SELECT company_id FROM list_items)`)).changes;
// empresas em listas cujas fontes expiraram: marca para reconsulta
const stale = await db.all('SELECT id, data_json FROM companies WHERE id NOT IN (SELECT company_id FROM company_sources)');
for (const r of stale) {
  const d = JSON.parse(r.data_json);
  d.extra = { ...d.extra, stale: true };
  await db.run('UPDATE companies SET data_json = ? WHERE id = ?', JSON.stringify(d), r.id);
}
const sessions = (await db.run('DELETE FROM sessions WHERE expires_at < ?', now)).changes;
const cached = await cache.purgeExpired();
console.log({ expiredSources, orphans, staleInLists: stale.length, sessions, cached });
