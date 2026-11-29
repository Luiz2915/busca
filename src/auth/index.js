import { getDb } from '../db/index.js';
import { config } from '../config.js';
import { hashPassword, verifyPassword, sha256, token } from '../core/crypto.js';
import { HttpError, parseCookies } from '../http/server-kit.js';
import { audit } from '../services/audit.js';

const COOKIE = 'busca_session';

export function register({ email, password, name, orgName }) {
  const db = getDb();
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'E-mail inválido');
  if (!password || String(password).length < 8) throw new HttpError(400, 'A senha precisa ter ao menos 8 caracteres');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'E-mail já cadastrado');
  const firstUser = !db.prepare('SELECT 1 FROM users LIMIT 1').get();
  if (!firstUser && !config.publicRegistration) throw new HttpError(403, 'Cadastro público desativado');
  const org = db.prepare('INSERT INTO orgs (name, monthly_search_limit) VALUES (?, ?)')
    .run(orgName || name || email.split('@')[0], config.defaultOrgSearchLimit);
  const orgId = Number(org.lastInsertRowid);
  // Quem cria a organização é admin dela (gerencia fontes e credenciais)
  const u = db.prepare('INSERT INTO users (org_id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(orgId, email, name || null, hashPassword(String(password)), 'admin');
  const user = { id: Number(u.lastInsertRowid), org_id: orgId, email, name, role: 'admin' };
  audit(orgId, user.id, 'user.register', { email });
  return user;
}

export function login({ email, password }) {
  const db = getDb();
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
  if (!u || !verifyPassword(String(password || ''), u.password_hash)) throw new HttpError(401, 'E-mail ou senha incorretos');
  return createSession(u);
}

export function createSession(u) {
  const t = token();
  const expires = new Date(Date.now() + config.sessionDays * 86400e3).toISOString();
  getDb().prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(t), u.id, expires);
  return { token: t, expires, user: publicUser(u) };
}

export function sessionCookie(t, expires) {
  return `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expires).toUTCString()}${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

export function logout(req) {
  const t = parseCookies(req)[COOKIE];
  if (t) getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(t));
}

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, org_id: u.org_id });

// Autentica por cookie de sessão ou por chave de API (Authorization: Bearer bsk_...)
export function authenticate(req) {
  const db = getDb();
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer bsk_')) {
    const k = db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(sha256(auth.slice(7)));
    if (!k) return null;
    db.prepare("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?").run(k.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(k.user_id);
    return u ? { ...publicUser(u), via: 'api_key' } : null;
  }
  const t = parseCookies(req)[COOKIE];
  if (!t) return null;
  const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(t), new Date().toISOString());
  return row ? publicUser(row) : null;
}

export function createApiKey(user, name) {
  const raw = 'bsk_' + token(24);
  getDb().prepare('INSERT INTO api_keys (org_id, user_id, name, prefix, key_hash) VALUES (?, ?, ?, ?, ?)')
    .run(user.org_id, user.id, name || 'Chave de API', raw.slice(0, 10), sha256(raw));
  audit(user.org_id, user.id, 'api_key.create', { name });
  return raw;
}
