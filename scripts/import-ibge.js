#!/usr/bin/env node
// Pré-carrega os 5.570 municípios do IBGE (também acontece automaticamente na primeira pesquisa).
import { getDb } from '../src/db/index.js';
import { loadConnectors } from '../src/connectors/registry.js';
import { ensureMunicipios } from '../src/search/location.js';

getDb().exec('DELETE FROM municipios');
await loadConnectors();
const ok = await ensureMunicipios(null);
console.log(ok ? `✓ ${getDb().prepare('SELECT count(*) n FROM municipios').get().n} municípios` : '✗ falhou (verifique o acesso à internet)');
