#!/usr/bin/env node
// Baixa os arquivos do CNPJ do mês mais recente no servidor público da Receita Federal (WebDAV).
// Uso: node scripts/fetch-receita.js --dest=rfzip [--mes=2026-11] [--token=YggdBLfdninEJX9]
// O token é o do compartilhamento público da Receita; se a Receita trocar, informe o novo em --token ou RF_TOKEN.
import { mkdirSync, createWriteStream, existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const TOKEN = args.token || process.env.RF_TOKEN || 'YggdBLfdninEJX9';
const HOST = 'https://arquivos.receitafederal.gov.br';
const DEST = args.dest || 'rfzip';
const AUTH = 'Basic ' + Buffer.from(`${TOKEN}:`).toString('base64');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) BuscaBot/1.0 (+https://github.com/Luiz2915/busca)';

async function propfind(path) {
  const res = await fetch(`${HOST}/public.php/webdav/${path}`, { method: 'PROPFIND', headers: { Authorization: AUTH, Depth: '1', 'User-Agent': UA } });
  if (!res.ok) throw new Error(`PROPFIND ${path || '/'} → HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const xml = await res.text();
  return [...xml.matchAll(/<d:href>([^<]+)<\/d:href>/gi)].map((m) => decodeURIComponent(m[1]));
}

async function download(url, file) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      let res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.status === 401 || res.status === 403) res = await fetch(url, { headers: { 'User-Agent': UA, Authorization: AUTH } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const size = Number(res.headers.get('content-length')) || 0;
      if (existsSync(file) && size && statSync(file).size === size) { console.log(`  já baixado: ${file}`); res.body?.cancel(); return; }
      let got = 0, next = 200e6;
      const body = Readable.fromWeb(res.body);
      body.on('data', (c) => { got += c.length; if (got >= next) { console.log(`  ${file}: ${(got / 1e6).toFixed(0)}/${(size / 1e6).toFixed(0)} MB`); next += 200e6; } });
      await pipeline(body, createWriteStream(file));
      console.log(`  ✓ ${file} (${(statSync(file).size / 1e6).toFixed(0)} MB)`);
      return;
    } catch (e) {
      console.warn(`  tentativa ${attempt} falhou para ${url}: ${e.message}`);
      if (attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

// Diagnóstico visível no GitHub: "::error::" vira anotação pública da execução
const fail = (msg) => { console.log(`::error::${String(msg).replace(/\r?\n/g, ' | ').slice(0, 900)}`); process.exit(1); };
const notice = (msg) => console.log(`::notice::${String(msg).replace(/\r?\n/g, ' | ').slice(0, 900)}`);

// Fonte 1: WebDAV público (layout de 2026). Fonte 2/3: listagens HTML antigas (Apache), caso ainda existam.
async function viaWebdav() {
  const months = (await propfind('')).map((h) => h.match(/(\d{4}-\d{2})\/?$/)?.[1]).filter(Boolean).sort();
  if (!months.length) throw new Error('WebDAV respondeu sem pastas de mês (token pode ter mudado)');
  const mes = args.mes || months.at(-1);
  const files = (await propfind(`${mes}/`)).map((h) => h.match(/\/([^/]+\.zip)$/i)?.[1]).filter(Boolean);
  return { mes, files, url: (f) => `${HOST}/public.php/dav/files/${TOKEN}/${mes}/${f}` };
}
async function viaHtml(base) {
  const res = await fetch(base, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${base} → HTTP ${res.status}`);
  const months = [...(await res.text()).matchAll(/href="(\d{4}-\d{2})\/?"/g)].map((m) => m[1]).sort();
  if (!months.length) throw new Error(`${base} sem pastas de mês`);
  const mes = args.mes || months.at(-1);
  const r2 = await fetch(`${base}${mes}/`, { headers: { 'User-Agent': UA } });
  const files = [...(await r2.text()).matchAll(/href="([^"]+\.zip)"/gi)].map((m) => decodeURIComponent(m[1]));
  return { mes, files, url: (f) => `${base}${mes}/${f}` };
}

const tries = [
  ['WebDAV', () => viaWebdav()],
  ['arquivos.receitafederal.gov.br/dados', () => viaHtml(`${HOST}/dados/cnpj/dados_abertos_cnpj/`)],
  ['dadosabertos.rfb.gov.br', () => viaHtml('https://dadosabertos.rfb.gov.br/CNPJ/dados_abertos_cnpj/')],
];
let src = null;
const errors = [];
for (const [name, fn] of tries) {
  try { src = await fn(); src.name = name; break; } catch (e) { errors.push(`${name}: ${e.cause?.code || ''} ${e.message}`); console.warn(`[${name}]`, e.message, e.cause || ''); }
}
if (!src) fail(`Nenhuma fonte da Receita respondeu — ${errors.join(' ; ')}`);
const files = src.files.filter((f) => /^(Estabelecimentos\d|Empresas\d|Municipios|Cnaes)\.zip$/i.test(f));
notice(`Fonte: ${src.name} · mês ${src.mes} · ${files.length} arquivos`);
if (!files.some((f) => /^Estabelecimentos/i.test(f))) fail(`Arquivos de Estabelecimentos não encontrados em ${src.name} (${src.files.slice(0, 20).join(', ')})`);
mkdirSync(DEST, { recursive: true });
// 4 downloads em paralelo (o servidor da Receita limita a velocidade por conexão); menores primeiro
const t0 = Date.now();
const queue = [...files].sort((a, b) => (/Estab/i.test(a) ? 1 : 0) - (/Estab/i.test(b) ? 1 : 0));
try {
  await Promise.all(Array.from({ length: Number(args.paralelo) || 4 }, async () => {
    while (queue.length) { const f = queue.shift(); await download(src.url(f), join(DEST, f)); }
  }));
} catch (e) { fail(`Falha no download: ${e.cause?.code || ''} ${e.message}`); }
notice(`Download concluído em ${Math.round((Date.now() - t0) / 60000)} min`);
writeFileSync(join(DEST, 'MES'), src.mes);
console.log('✓ Download concluído');
