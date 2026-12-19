import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { getDb, json } from '../db/index.js';
import { encrypt, decrypt } from '../core/crypto.js';
import { createDeclarativeConnector } from './declarative.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIRS = {
  builtin: resolve(HERE, 'builtin'),
  manifests: resolve(HERE, 'manifests'),
  plugins: resolve(config.dataDir, 'connectors'), // conectores extras instalados sem alterar o código
};

let registry = new Map();
let loadErrors = [];

/** Descobre e carrega todos os conectores (JS e manifestos JSON). Pode ser chamado de novo a quente. */
export async function loadConnectors() {
  const next = new Map();
  const errors = [];
  const bust = `?v=${Date.now()}`;
  for (const dir of [DIRS.builtin, DIRS.plugins]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js')).sort()) {
      try {
        const mod = await import(pathToFileURL(join(dir, f)).href + bust);
        const classes = [mod.default, ...Object.values(mod)].filter((C) => typeof C === 'function' && C.meta?.id);
        for (const C of new Set(classes)) next.set(C.meta.id, C);
      } catch (e) {
        errors.push({ file: f, error: e.message });
      }
    }
  }
  for (const dir of [DIRS.manifests, join(DIRS.plugins, 'manifests')]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      try {
        const m = JSON.parse(readFileSync(join(dir, f), 'utf8'));
        const C = createDeclarativeConnector(m);
        next.set(C.meta.id, C);
      } catch (e) {
        errors.push({ file: f, error: e.message });
      }
    }
  }
  registry = next;
  loadErrors = errors;
  for (const e of errors) console.warn(`[connectors] falha ao carregar ${e.file}: ${e.error}`);
  return { count: next.size, errors };
}

export const getConnectorClass = (id) => registry.get(id);
export const allConnectorClasses = () => [...registry.values()];
export const connectorLoadErrors = () => loadErrors;

function settingsRow(orgId, id) {
  return getDb().get('SELECT * FROM connector_settings WHERE org_id = ? AND connector_id = ?', orgId, id);
}

async function credsFor(orgId, id) {
  const row = await settingsRow(orgId, id);
  try { return row?.credentials_enc ? decrypt(row.credentials_enc) : {}; } catch { return {}; }
}

/** Situação de cada conector para a organização (sem expor segredos). */
export async function listConnectors(orgId) {
  const out = [];
  for (const C of allConnectorClasses()) {
    const m = C.meta;
    const row = await settingsRow(orgId, m.id);
    const creds = await credsFor(orgId, m.id);
    const missing = (m.auth || []).filter((a) => a.required !== false && !creds[a.key] && !process.env[a.key]).map((a) => a.key);
    const opts = json.parse(row?.options_json, {});
    const optionsOk = C.isConfigured ? C.isConfigured(opts) : true;
    if (!optionsOk) missing.push('opções');
    const configured = missing.length === 0;
    const enabled = row ? !!row.enabled : !!m.defaultEnabled && configured;
    out.push({
      ...m,
      enabled,
      configured,
      missing,
      credentials: Object.fromEntries((m.auth || []).map((a) => [a.key, creds[a.key] ? (a.secret === false ? creds[a.key] : '••••' + String(creds[a.key]).slice(-4)) : process.env[a.key] ? '(variável de ambiente)' : null])),
      options: opts,
    });
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export async function updateConnectorSettings(orgId, id, { enabled, credentials, options }) {
  const C = getConnectorClass(id);
  if (!C) return null;
  const row = await settingsRow(orgId, id);
  const current = await credsFor(orgId, id);
  let nextCreds = current;
  if (credentials && typeof credentials === 'object') {
    nextCreds = { ...current };
    for (const [k, v] of Object.entries(credentials)) {
      if (!(C.meta.auth || []).some((a) => a.key === k)) continue;
      if (v === null || v === '') delete nextCreds[k];
      else if (!String(v).startsWith('••••')) nextCreds[k] = String(v).trim();
    }
  }
  const en = enabled === undefined ? (row ? row.enabled : (C.meta.defaultEnabled ? 1 : 0)) : enabled ? 1 : 0;
  const opts = options === undefined ? json.parse(row?.options_json, {}) : options;
  await getDb().run(`INSERT INTO connector_settings (org_id, connector_id, enabled, credentials_enc, options_json, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT (org_id, connector_id) DO UPDATE SET enabled = excluded.enabled, credentials_enc = excluded.credentials_enc,
      options_json = excluded.options_json, updated_at = excluded.updated_at`,
    orgId, id, en, Object.keys(nextCreds).length ? encrypt(nextCreds) : null, JSON.stringify(opts || {}));
  return (await listConnectors(orgId)).find((c) => c.id === id);
}

export async function instantiate(orgId, id, { signal, fetchImpl } = {}) {
  const C = getConnectorClass(id);
  if (!C) return null;
  const row = await settingsRow(orgId, id);
  return new C({ orgId, credentials: await credsFor(orgId, id), options: json.parse(row?.options_json, {}), signal, fetchImpl });
}

/** Conectores ativos que suportam a capacidade pedida. */
export async function activeConnectors(orgId, capability, only) {
  return (await listConnectors(orgId)).filter((c) => c.enabled && c.configured && c.capabilities.includes(capability) && (!only?.length || only.includes(c.id)));
}
