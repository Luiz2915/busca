import { createClient } from '@libsql/client';
import { config } from '../config.js';

// Banco principal (busca.db) em libSQL: arquivo local, ou remoto na Turso (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN).
// Todas as operações são assíncronas. Uma fila serializa as operações (como o SQLite síncrono fazia).
// Uma transação ocupa a fila até COMMIT/ROLLBACK: dentro de `tx(async (t) => ...)` use somente `t`, nunca getDb().
const MIGRATIONS = [
  // 1 — núcleo multi-tenant
  `
  CREATE TABLE orgs (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL,
    monthly_search_limit INTEGER NOT NULL DEFAULT 1000,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE users (
    id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id),
    email TEXT NOT NULL UNIQUE, name TEXT, password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member', created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), user_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE,
    last_used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Configuração de conectores por organização (credenciais criptografadas)
  CREATE TABLE connector_settings (
    org_id INTEGER NOT NULL REFERENCES orgs(id), connector_id TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0, credentials_enc TEXT, options_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (org_id, connector_id)
  );

  -- Empresas normalizadas e consolidadas (por organização)
  CREATE TABLE companies (
    id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id),
    fingerprint TEXT NOT NULL, name TEXT NOT NULL, cnpj TEXT, city TEXT, state TEXT,
    data_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (org_id, fingerprint)
  );
  CREATE INDEX companies_cnpj ON companies(org_id, cnpj);

  -- Dados brutos por fonte (para auditoria e política de retenção de cada fonte)
  CREATE TABLE company_sources (
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    connector_id TEXT NOT NULL, external_id TEXT NOT NULL, url TEXT,
    raw_json TEXT, fetched_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT,
    PRIMARY KEY (company_id, connector_id, external_id)
  );

  CREATE TABLE searches (
    id TEXT PRIMARY KEY, org_id INTEGER NOT NULL, user_id INTEGER,
    query_text TEXT, query_json TEXT NOT NULL, status TEXT NOT NULL,
    stats_json TEXT NOT NULL DEFAULT '{}', result_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT
  );
  CREATE INDEX searches_org ON searches(org_id, created_at);
  CREATE TABLE search_results (
    search_id TEXT NOT NULL REFERENCES searches(id) ON DELETE CASCADE,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    rank INTEGER NOT NULL, score REAL,
    PRIMARY KEY (search_id, company_id)
  );

  CREATE TABLE lists (
    id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, user_id INTEGER, name TEXT NOT NULL,
    description TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE list_items (
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'novo', notes TEXT, tags TEXT,
    added_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (list_id, company_id)
  );

  -- LGPD: lista de supressão (opt-out) e trilha de auditoria
  CREATE TABLE suppression (
    id INTEGER PRIMARY KEY, org_id INTEGER, kind TEXT NOT NULL, value TEXT NOT NULL,
    reason TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (org_id, kind, value)
  );
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY, org_id INTEGER, user_id INTEGER, action TEXT NOT NULL,
    detail_json TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE usage (
    id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, connector_id TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 1, results INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 1,
    ms INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX usage_org ON usage(org_id, created_at);

  CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);

  -- Referência: municípios IBGE (preenchida sob demanda ou por scripts/import-ibge.js)
  CREATE TABLE municipios (
    ibge_id INTEGER PRIMARY KEY, nome TEXT NOT NULL, nome_norm TEXT NOT NULL, uf TEXT NOT NULL,
    lat REAL, lng REAL, rf_code TEXT
  );
  CREATE INDEX municipios_nome ON municipios(nome_norm, uf);
  `,
  // 2 — base local de CNPJ (dados abertos da Receita Federal), importada por scripts/import-receita.js
  `
  CREATE TABLE rf_estabelecimentos (
    cnpj TEXT PRIMARY KEY, cnpj_basico TEXT NOT NULL, matriz INTEGER, nome_fantasia TEXT,
    razao_social TEXT, natureza_juridica TEXT, porte TEXT, situacao TEXT, data_inicio TEXT,
    cnae_principal TEXT, cnaes_secundarios TEXT, logradouro TEXT, numero TEXT, complemento TEXT,
    bairro TEXT, cep TEXT, uf TEXT, municipio_rf TEXT, municipio_nome TEXT,
    telefone1 TEXT, telefone2 TEXT, email TEXT
  );
  CREATE INDEX rf_basico ON rf_estabelecimentos(cnpj_basico);
  CREATE INDEX rf_loc ON rf_estabelecimentos(uf, municipio_nome, cnae_principal);
  CREATE INDEX rf_cep ON rf_estabelecimentos(cep);
  CREATE VIRTUAL TABLE rf_fts USING fts5(
    cnpj UNINDEXED, nome, bairro, cnaes, tokenize = 'unicode61 remove_diacritics 2'
  );
  CREATE TABLE rf_cnaes (codigo TEXT PRIMARY KEY, descricao TEXT NOT NULL);
  `,
  // 3 — mensagens automáticas (WhatsApp) e histórico de contatos
  `
  CREATE TABLE message_templates (
    id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), name TEXT NOT NULL, body TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX message_templates_org ON message_templates(org_id);
  CREATE TABLE contact_log (
    id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, user_id INTEGER, company_id INTEGER NOT NULL,
    channel TEXT NOT NULL DEFAULT 'whatsapp', phone TEXT, template_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX contact_log_company ON contact_log(org_id, company_id);
  `,
  // 4 — índice para achar a empresa pela fonte (sem ele, salvar 10 mil resultados varria a tabela inteira a cada um)
  `
  CREATE INDEX IF NOT EXISTS company_sources_ext ON company_sources(connector_id, external_id);
  `,
];

let client = null;
let ready = null;
let api = null;
let chain = Promise.resolve();

const exclusive = (fn) => {
  const p = chain.then(fn);
  chain = p.catch(() => {});
  return p;
};

// libSQL não aceita undefined como argumento: vira NULL
const norm = (args) => args.map((a) => (a === undefined ? null : a));

// `run` em um handle; `exec` (sem argumentos) roda scripts com várias instruções
function handle(run, runMulti) {
  return {
    async get(sql, ...args) { return (await run(sql, args)).rows[0]; },
    async all(sql, ...args) { return (await run(sql, args)).rows; },
    async run(sql, ...args) {
      const r = await run(sql, args);
      return { changes: Number(r.rowsAffected), lastInsertRowid: Number(r.lastInsertRowid ?? 0) };
    },
    exec: (sql) => runMulti(sql),
  };
}

const rawExec = (sql, args) => client.execute({ sql, args: norm(args) });
const rawMulti = (sql) => client.executeMultiple(sql);

const dbUrl = () => (config.tursoUrl ? config.tursoUrl : 'file:' + config.dbFile);

/** Abre a conexão (se ainda não aberta) e aplica as migrações. Idempotente; chame na inicialização. */
export function initDb(url = dbUrl(), authToken = config.tursoToken) {
  if (ready) return ready;
  if (!client) client = createClient(authToken ? { url, authToken } : { url });
  const pragmas = config.tursoUrl ? 'PRAGMA foreign_keys = ON;' : 'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;';
  api = makeApi();
  ready = (async () => {
    await client.executeMultiple(pragmas);
    await migrate(client);
  })();
  return ready;
}

/** Handle do banco principal (métodos com Promise). Abre o banco sozinho se ainda não foi aberto. */
export function getDb() {
  if (!api) initDb();
  return api;
}

function makeApi() {
  const h = handle(
    (sql, args) => exclusive(async () => { await ready; return rawExec(sql, args); }),
    (sql) => exclusive(async () => { await ready; return rawMulti(sql); }),
  );
  return { ...h, tx: runTx };
}

async function runTx(fn) {
  return exclusive(async () => {
    await ready;
    const t = await client.transaction('write');
    const th = handle((sql, args) => t.execute({ sql, args: norm(args) }), (sql) => t.executeMultiple(sql));
    try {
      const r = await fn(th);
      await t.commit();
      return r;
    } catch (e) {
      await t.rollback().catch(() => {});
      throw e;
    }
  });
}

/** Usado em testes: banco isolado (arquivo próprio). */
export async function openDb(file) {
  await closeDb();
  await initDb('file:' + file, undefined);
  return getDb();
}

export async function closeDb() {
  await chain.catch(() => {});
  if (client) client.close();
  client = null; ready = null; api = null; chain = Promise.resolve();
}

async function migrate(c) {
  await c.execute('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)');
  const row = (await c.execute('SELECT v FROM schema_version')).rows[0];
  let v = row ? Number(row.v) : 0;
  if (!row) await c.execute('INSERT INTO schema_version (v) VALUES (0)');
  for (; v < MIGRATIONS.length; v++) {
    const t = await c.transaction('write');
    try {
      await t.executeMultiple(MIGRATIONS[v]);
      await t.execute({ sql: 'UPDATE schema_version SET v = ?', args: [v + 1] });
      await t.commit();
    } catch (e) {
      await t.rollback().catch(() => {});
      throw e;
    }
  }
}

/** Transação: `await tx(async (t) => { await t.run(...); await t.get(...); })`. Dentro, use somente `t`. */
export function tx(fn) {
  return getDb().tx(fn);
}

export const json = {
  parse(s, d = null) {
    if (s == null) return d;
    try { return JSON.parse(s); } catch { return d; }
  },
};
