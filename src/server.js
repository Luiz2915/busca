import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { config, ROOT } from './config.js';
import { initDb } from './db/index.js';
import { loadConnectors } from './connectors/registry.js';
import { handleApi } from './routes/api.js';
import { HttpError, send, serveStatic } from './http/server-kit.js';
import { cache } from './core/infra.js';
import { ensureRfData } from './db/rf.js';

const PUBLIC_DIR = resolve(ROOT, 'public');

export async function createApp() {
  await initDb();
  const { count, errors } = await loadConnectors();
  console.log(`[busca] ${count} conectores carregados${errors.length ? `, ${errors.length} com erro` : ''}`);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (req.method === 'GET' && serveStatic(PUBLIC_DIR, req, res, url.pathname)) return;
      send(res, 404, { error: 'Não encontrado' });
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, details: e.details });
      console.error('[http]', e);
      send(res, 500, { error: 'Erro interno' });
    }
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = await createApp();
  server.listen(config.port, config.host, () => console.log(`[busca] http://localhost:${config.port}`));
  ensureRfData(); // não bloqueia: o servidor já atende enquanto baixa
  setInterval(() => ensureRfData(), 20 * 60e3).unref(); // tenta de novo se a base ainda não foi publicada
  setInterval(() => cache.purgeExpired(), 3600e3).unref();
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
