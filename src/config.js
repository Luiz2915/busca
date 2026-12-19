import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Carrega .env simples (sem dependências). Variáveis já definidas no ambiente têm prioridade.
function loadDotEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadDotEnv(resolve(ROOT, '.env'));

const env = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : process.env[k]);
const bool = (k, d) => ['1', 'true', 'yes', 'sim'].includes(String(env(k, d)).toLowerCase());

export const config = {
  port: Number(env('PORT', 3000)),
  host: env('HOST', '0.0.0.0'),
  dataDir: resolve(ROOT, env('DATA_DIR', 'data')),
  dbFile: env('DB_FILE', ''),
  // Turso (libSQL remoto). Sem TURSO_DATABASE_URL, usa o arquivo local DB_FILE.
  tursoUrl: env('TURSO_DATABASE_URL', ''),
  tursoToken: env('TURSO_AUTH_TOKEN', ''),
  secret: env('BUSCA_SECRET', ''),
  publicRegistration: bool('PUBLIC_REGISTRATION', 'true'),
  userAgent: env('USER_AGENT', 'BuscaBot/1.0 (+https://example.com/bot; contato@example.com)'),
  contactEmail: env('CONTACT_EMAIL', 'contato@example.com'),
  httpTimeoutMs: Number(env('HTTP_TIMEOUT_MS', 15000)),
  connectorTimeoutMs: Number(env('CONNECTOR_TIMEOUT_MS', 45000)),
  crawler: {
    enabled: bool('CRAWLER_ENABLED', 'true'),
    maxSitesPerSearch: Number(env('CRAWLER_MAX_SITES', 40)),
    concurrency: Number(env('CRAWLER_CONCURRENCY', 4)),
    maxPagesPerSite: Number(env('CRAWLER_MAX_PAGES', 3)),
    respectRobots: bool('CRAWLER_RESPECT_ROBOTS', 'true'),
  },
  defaultOrgSearchLimit: Number(env('ORG_MONTHLY_SEARCH_LIMIT', 1000)),
  sessionDays: Number(env('SESSION_DAYS', 14)),
  trustProxy: bool('TRUST_PROXY', 'false'),
};

if (!existsSync(config.dataDir)) mkdirSync(config.dataDir, { recursive: true });
if (!config.dbFile) config.dbFile = resolve(config.dataDir, 'busca.db');
