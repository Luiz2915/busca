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
  if (!res.ok) throw new Error(`PROPFIND ${path || '/'} → HTTP ${res.status}`);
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
      await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
      console.log(`  ✓ ${file} (${(statSync(file).size / 1e6).toFixed(0)} MB)`);
      return;
    } catch (e) {
      console.warn(`  tentativa ${attempt} falhou para ${url}: ${e.message}`);
      if (attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

const months = (await propfind('')).map((h) => h.match(/(\d{4}-\d{2})\/?$/)?.[1]).filter(Boolean).sort();
if (!months.length) throw new Error('Nenhuma pasta de mês encontrada — o token de compartilhamento pode ter mudado');
const mes = args.mes || months.at(-1);
console.log(`Mês: ${mes} (disponíveis: ${months.slice(-3).join(', ')})`);
const files = (await propfind(`${mes}/`)).map((h) => h.match(/\/([^/]+\.zip)$/i)?.[1]).filter(Boolean)
  .filter((f) => /^(Estabelecimentos\d|Empresas\d|Municipios|Cnaes)\.zip$/i.test(f));
console.log(`Arquivos: ${files.join(', ')}`);
if (!files.some((f) => /^Estabelecimentos/i.test(f))) throw new Error('Arquivos de Estabelecimentos não encontrados');
mkdirSync(DEST, { recursive: true });
for (const f of files) await download(`${HOST}/public.php/dav/files/${TOKEN}/${mes}/${f}`, join(DEST, f));
writeFileSync(join(DEST, 'MES'), mes);
console.log('✓ Download concluído');
