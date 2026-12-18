// Base da Receita Federal (CNPJ) em arquivo SQLite separado: DATA_DIR/rf.db.
// Pode vir de dois jeitos: gerada localmente (scripts/import-receita.js) ou baixada pronta de RF_DATA_URL
// (arquivo .db.gz publicado todo mês pelo GitHub Actions — veja .github/workflows/receita.yml).
import { DatabaseSync } from 'node:sqlite';
import { existsSync, createWriteStream, renameSync, statSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { config } from '../config.js';

export const RF_FILE = resolve(config.dataDir, 'rf.db');

export const RF_SCHEMA = `
  CREATE TABLE IF NOT EXISTS rf_estabelecimentos (
    cnpj TEXT PRIMARY KEY, cnpj_basico TEXT NOT NULL, matriz INTEGER, nome_fantasia TEXT,
    razao_social TEXT, natureza_juridica TEXT, porte TEXT, situacao TEXT, data_inicio TEXT,
    cnae_principal TEXT, cnaes_secundarios TEXT, logradouro TEXT, numero TEXT, complemento TEXT,
    bairro TEXT, cep TEXT, uf TEXT, municipio_rf TEXT, municipio_nome TEXT,
    telefone1 TEXT, telefone2 TEXT, email TEXT
  );
  CREATE INDEX IF NOT EXISTS rf_basico ON rf_estabelecimentos(cnpj_basico);
  CREATE INDEX IF NOT EXISTS rf_loc ON rf_estabelecimentos(uf, municipio_nome, cnae_principal);
  CREATE INDEX IF NOT EXISTS rf_cep ON rf_estabelecimentos(cep);
  CREATE VIRTUAL TABLE IF NOT EXISTS rf_fts USING fts5(cnpj UNINDEXED, nome, bairro, cnaes, tokenize = 'unicode61 remove_diacritics 2');
  CREATE TABLE IF NOT EXISTS rf_cnaes (codigo TEXT PRIMARY KEY, descricao TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS rf_meta (k TEXT PRIMARY KEY, v TEXT);
`;

let db = null;
let status = { state: 'none', message: 'Base da Receita não carregada' };

export function getRfDb() {
  if (db) return db;
  if (!existsSync(RF_FILE)) return null;
  db = new DatabaseSync(RF_FILE);
  db.exec('PRAGMA query_only = ON;');
  return db;
}

export function openRfForWrite(file = RF_FILE) {
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;');
  d.exec(RF_SCHEMA);
  return d;
}

export const rfStatus = () => {
  const d = getRfDb();
  if (d) {
    try {
      const n = d.prepare('SELECT count(*) n FROM rf_estabelecimentos').get().n;
      const meta = Object.fromEntries(d.prepare('SELECT k, v FROM rf_meta').all().map((r) => [r.k, r.v]));
      return { state: 'ready', count: n, ...meta };
    } catch { /* arquivo incompleto */ }
  }
  return status;
};

/** Baixa a base pronta (RF_DATA_URL, .db.gz) se ainda não existir. Roda em segundo plano na inicialização. */
export async function ensureRfData(url = process.env.RF_DATA_URL) {
  // falhas de rede passageiras: tenta até 6 vezes, 30 s entre tentativas
  for (let i = 1; i <= 6; i++) {
    await downloadOnce(url);
    if (!url || existsSync(RF_FILE) || status.state !== 'error') return;
    console.warn(`[receita] nova tentativa em 30 s (${i}/6)`);
    await new Promise((r) => setTimeout(r, 30000));
  }
}

async function downloadOnce(url) {
  if (!url || existsSync(RF_FILE) || status.state === 'downloading') return;
  const tmp = RF_FILE + '.part';
  status = { state: 'downloading', message: 'Baixando base da Receita…' };
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': config.userAgent } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = Readable.fromWeb(res.body);
    await pipeline(body, ...(url.endsWith('.gz') ? [createGunzip()] : []), createWriteStream(tmp));
    renameSync(tmp, RF_FILE);
    db = null;
    const s = rfStatus();
    console.log(`[receita] base carregada: ${s.count?.toLocaleString('pt-BR')} estabelecimentos (${(statSync(RF_FILE).size / 1e6).toFixed(0)} MB)`);
  } catch (e) {
    try { unlinkSync(tmp); } catch {}
    status = { state: 'error', message: `Falha ao baixar base da Receita: ${e.cause?.code || ''} ${e.message}`.replace(/\s+/g, ' ') };
    console.warn('[receita]', status.message);
  }
}
