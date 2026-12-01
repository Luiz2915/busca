#!/usr/bin/env node
// Importa os dados abertos do CNPJ (Receita Federal) para a base local consultada pelo conector receita_local.
// A base gerada pelo robô inclui todos os CNAEs da taxonomia (src/search/taxonomy.js e services.js): ao acrescentar segmentos, rode o robô de novo.
//
// 1. Baixe os arquivos do mês em https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/
//    (Estabelecimentos0..9.zip, Empresas0..9.zip, Municipios.zip, Cnaes.zip)
// 2. npm run import:receita -- --dir=/caminho/dos/arquivos [--uf=GO,DF] [--todas-situacoes] [--out=data/rf.db]
//
// Aceita .zip (usa o utilitário `unzip` do sistema) ou os CSVs já extraídos
// (*ESTABELE*, *EMPRECSV*, *MUNICCSV*, *CNAECSV*). Codificação latin1, separador ";".
import { readdirSync, createReadStream, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { openRfForWrite, RF_FILE } from '../src/db/rf.js';
import { norm } from '../src/core/text.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
if (!args.dir) { console.error('Uso: npm run import:receita -- --dir=/caminho [--uf=GO,SP] [--todas-situacoes]'); process.exit(1); }
const UFS = args.uf ? new Set(String(args.uf).toUpperCase().split(',')) : null;
const ONLY_ACTIVE = !args['todas-situacoes'];
// --cnaes=taxonomia → só os segmentos que o Busca conhece (principal ou secundário); --cnaes=1412602,9602501 → lista própria
let CNAES = null;
if (args.cnaes === 'taxonomia') {
  const { SEGMENTS } = await import('../src/search/taxonomy.js');
  CNAES = new Set(SEGMENTS.flatMap((s) => s.cnae || []));
} else if (args.cnaes) CNAES = new Set(String(args.cnaes).split(','));
const cnaeOk = (p, sec) => !CNAES || CNAES.has(p) || (sec && sec.split(',').some((c) => CNAES.has(c)));
const db = openRfForWrite(args.out || RF_FILE);

const files = readdirSync(args.dir).map((f) => join(args.dir, f)).filter((f) => statSync(f).isFile());
const pick = (re) => files.filter((f) => re.test(basename(f).toUpperCase())).sort();

function lines(file) {
  let input;
  if (file.toLowerCase().endsWith('.zip')) {
    const p = spawn('unzip', ['-p', file]);
    p.on('error', () => { console.error('Instale o "unzip" ou extraia os arquivos manualmente.'); process.exit(1); });
    input = p.stdout;
  } else input = createReadStream(file);
  input.setEncoding('latin1');
  return createInterface({ input, crlfDelay: Infinity });
}

function parseLine(line) {
  const out = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let j = i + 1, s = '';
      for (;;) {
        const k = line.indexOf('"', j);
        if (k < 0) { s += line.slice(j); i = line.length + 1; break; }
        if (line[k + 1] === '"') { s += line.slice(j, k + 1); j = k + 2; continue; }
        s += line.slice(j, k); i = k + 2; break;
      }
      out.push(s.trim());
    } else {
      const k = line.indexOf(';', i);
      out.push((k < 0 ? line.slice(i) : line.slice(i, k)).trim());
      i = k < 0 ? line.length + 1 : k + 1;
    }
  }
  return out;
}

async function each(re, fn, label) {
  const list = pick(re);
  if (!list.length) { console.warn(`! nenhum arquivo para ${label}`); return 0; }
  let n = 0;
  db.exec('BEGIN');
  for (const f of list) {
    console.log(`→ ${label}: ${basename(f)}`);
    for await (const line of lines(f)) {
      if (!line) continue;
      fn(parseLine(line));
      if (++n % 100000 === 0) { db.exec('COMMIT'); db.exec('BEGIN'); process.stdout.write(`  ${n.toLocaleString('pt-BR')} linhas\r`); }
    }
  }
  db.exec('COMMIT');
  console.log(`  ${n.toLocaleString('pt-BR')} linhas`);
  return n;
}

const t0 = Date.now();
// CNAEs
const insCnae = db.prepare('INSERT OR REPLACE INTO rf_cnaes (codigo, descricao) VALUES (?, ?)');
await each(/CNAE/, ([c, d]) => insCnae.run(c, d), 'CNAEs');
// Municípios (código da Receita → nome)
const mun = new Map();
await each(/MUNIC/, ([c, d]) => mun.set(c, norm(d).toUpperCase()), 'Municípios');

// Estabelecimentos
const insEst = db.prepare(`INSERT OR REPLACE INTO rf_estabelecimentos (cnpj, cnpj_basico, matriz, nome_fantasia, situacao, data_inicio, cnae_principal,
  cnaes_secundarios, logradouro, numero, complemento, bairro, cep, uf, municipio_rf, municipio_nome, telefone1, telefone2, email)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const basicos = new Set();
let kept = 0;
await each(/ESTABELE/, (r) => {
  const [bas, ord, dv, mf, fant, sit, , , , , ini, cnae, cnae2, tlog, log, num, comp, bairro, cep, uf, munc, d1, t1, d2, t2, , , email] = r;
  if (UFS && !UFS.has(uf)) return;
  if (ONLY_ACTIVE && sit !== '02') return;
  if (!cnaeOk(cnae, cnae2)) return;
  const nomeMun = mun.get(munc) || null;
  insEst.run(bas + ord + dv, bas, mf === '1' ? 1 : 0, fant || null, sit, ini || null, cnae || null, cnae2 || null,
    [tlog, log].filter(Boolean).join(' ') || null, num || null, comp || null, bairro || null, cep || null, uf || null, munc || null, nomeMun,
    d1 && t1 ? d1 + t1 : null, d2 && t2 ? d2 + t2 : null, email ? email.toLowerCase() : null);
  basicos.add(bas);
  kept++;
}, 'Estabelecimentos');
console.log(`  ${kept.toLocaleString('pt-BR')} estabelecimentos mantidos`);

// Empresas (razão social, natureza jurídica, porte)
const updEmp = db.prepare('UPDATE rf_estabelecimentos SET razao_social = ?, natureza_juridica = ?, porte = ? WHERE cnpj_basico = ?');
await each(/EMPRE/, ([bas, razao, nat, , , porte]) => { if (basicos.has(bas)) updEmp.run(razao, nat, porte, bas); }, 'Empresas');

// Índice de texto completo
console.log('→ Montando índice de busca textual');
db.exec('DELETE FROM rf_fts');
db.exec(`INSERT INTO rf_fts (cnpj, nome, bairro, cnaes)
  SELECT cnpj, COALESCE(nome_fantasia, '') || ' ' || COALESCE(razao_social, ''), COALESCE(bairro, ''), COALESCE(cnae_principal, '') || ' ' || COALESCE(cnaes_secundarios, '')
  FROM rf_estabelecimentos`);
db.prepare('INSERT OR REPLACE INTO rf_meta (k, v) VALUES (?, ?)').run('ufs', UFS ? [...UFS].join(',') : 'BR');
if (args.mes) db.prepare('INSERT OR REPLACE INTO rf_meta (k, v) VALUES (?, ?)').run('mes', String(args.mes));
db.close();
console.log(`✓ Concluído em ${Math.round((Date.now() - t0) / 1000)}s`);
