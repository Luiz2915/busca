import { getDb } from '../db/index.js';

export function audit(orgId, userId, action, detail) {
  try {
    getDb().prepare('INSERT INTO audit_log (org_id, user_id, action, detail_json) VALUES (?, ?, ?, ?)')
      .run(orgId ?? null, userId ?? null, action, detail ? JSON.stringify(detail) : null);
  } catch (e) {
    console.error('[audit]', e.message);
  }
}

export function recordUsage(orgId, connectorId, { results = 0, ok = true, ms = 0, calls = 1 } = {}) {
  try {
    getDb().prepare('INSERT INTO usage (org_id, connector_id, calls, results, ok, ms) VALUES (?, ?, ?, ?, ?, ?)')
      .run(orgId, connectorId, calls, results, ok ? 1 : 0, Math.round(ms));
  } catch (e) {
    console.error('[usage]', e.message);
  }
}
