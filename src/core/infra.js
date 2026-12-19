// Infraestrutura compartilhada pelos conectores: cliente HTTP, limitador de taxa e cache.
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { sleep } from './text.js';

export class ConnectorError extends Error {
  constructor(message, { status, retryable = false, code } = {}) {
    super(message);
    this.status = status;
    this.retryable = retryable;
    this.code = code;
  }
}

/** Limitador de taxa por conector (token bucket). Respeita as políticas de uso de cada API. */
const buckets = new Map();
export async function rateLimit(id, rps = 5, burst = rps) {
  let b = buckets.get(id);
  if (!b) buckets.set(id, (b = { tokens: burst, last: Date.now(), queue: Promise.resolve() }));
  const turn = b.queue.then(async () => {
    for (;;) {
      const now = Date.now();
      b.tokens = Math.min(burst, b.tokens + ((now - b.last) / 1000) * rps);
      b.last = now;
      if (b.tokens >= 1) { b.tokens -= 1; return; }
      await sleep(Math.ceil(((1 - b.tokens) / rps) * 1000));
    }
  });
  b.queue = turn.catch(() => {});
  return turn;
}

/** Cache persistente em SQLite com TTL. */
export const cache = {
  async get(key) {
    const row = await getDb().get('SELECT value, expires_at FROM cache WHERE key = ?', key);
    if (!row) return undefined;
    if (row.expires_at < Date.now()) { await getDb().run('DELETE FROM cache WHERE key = ?', key); return undefined; }
    return JSON.parse(row.value);
  },
  async set(key, value, ttlSec = 3600) {
    await getDb().run('INSERT OR REPLACE INTO cache (key, value, expires_at) VALUES (?, ?, ?)', key, JSON.stringify(value), Date.now() + ttlSec * 1000);
  },
  async purgeExpired() { return (await getDb().run('DELETE FROM cache WHERE expires_at < ?', Date.now())).changes; },
};

/**
 * fetch com timeout, novas tentativas exponenciais para 429/5xx, User-Agent identificável e
 * suporte a cancelamento. `fetchImpl` permite injetar um fetch simulado em testes.
 */
export function createHttp({ connectorId, rps = 5, burst, fetchImpl, signal: parentSignal } = {}) {
  const doFetch = fetchImpl || globalThis.__BUSCA_FETCH__ || globalThis.fetch;
  async function request(url, { method = 'GET', headers = {}, body, query, timeoutMs = config.httpTimeoutMs, retries = 2, as = 'json', raw = false } = {}) {
    if (query) {
      const u = new URL(url);
      for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
      url = u.toString();
    }
    let attempt = 0;
    for (;;) {
      await rateLimit(connectorId || new URL(url).host, rps, burst ?? Math.max(1, Math.ceil(rps)));
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
      const onAbort = () => ctrl.abort(parentSignal.reason);
      parentSignal?.addEventListener('abort', onAbort, { once: true });
      try {
        const res = await doFetch(url, {
          method,
          headers: { 'User-Agent': config.userAgent, Accept: as === 'json' ? 'application/json' : '*/*', ...headers },
          body: body === undefined ? undefined : typeof body === 'string' || body instanceof URLSearchParams ? body : JSON.stringify(body),
          signal: ctrl.signal,
          redirect: 'follow',
        });
        if (raw) return res;
        if (res.status === 429 || res.status >= 500) {
          if (attempt < retries) {
            const ra = Number(res.headers.get?.('retry-after'));
            await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 10000) : 500 * 2 ** attempt);
            attempt++;
            continue;
          }
          throw new ConnectorError(`HTTP ${res.status} em ${new URL(url).host}`, { status: res.status, retryable: true });
        }
        const text = await res.text();
        if (!res.ok) {
          let msg = text.slice(0, 300);
          try { const j = JSON.parse(text); msg = j.error?.message || j.message || j.error_description || j.error || msg; } catch {}
          throw new ConnectorError(`HTTP ${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`, { status: res.status });
        }
        if (as === 'text') return text;
        try { return text ? JSON.parse(text) : null; } catch { throw new ConnectorError('Resposta não é JSON válido'); }
      } catch (e) {
        if (e instanceof ConnectorError) throw e;
        if (parentSignal?.aborted) throw new ConnectorError('Cancelado', { code: 'aborted' });
        if (attempt < retries) { attempt++; await sleep(400 * 2 ** attempt); continue; }
        throw new ConnectorError(e.message === 'timeout' || e.name === 'AbortError' ? 'Tempo esgotado' : `Falha de rede: ${e.cause?.code || e.message}`, { retryable: true });
      } finally {
        clearTimeout(t);
        parentSignal?.removeEventListener('abort', onAbort);
      }
    }
  }
  return {
    request,
    get: (url, o) => request(url, { ...o, method: 'GET' }),
    post: (url, body, o) => request(url, { ...o, method: 'POST', body }),
  };
}
