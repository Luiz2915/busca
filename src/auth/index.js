import { getDb } from '../db/index.js';
import { config } from '../config.js';
import { hashPassword, verifyPassword, sha256, token } from '../core/crypto.js';
import { HttpError, parseCookies } from '../http/server-kit.js';
import { audit } from '../services/audit.js';

const COOKIE = 'busca_session';

export async function register({ email, password, name, orgName }) {
  const db = getDb();
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'E-mail inválido');
  if (!password || String(password).length < 8) throw new HttpError(400, 'A senha precisa ter ao menos 8 caracteres');
  if (await db.get('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'E-mail já cadastrado');
  const firstUser = !(await db.get('SELECT 1 FROM users LIMIT 1'));
  if (!firstUser && !config.publicRegistration) throw new HttpError(403, 'Cadastro público desativado');
  const org = await db.run('INSERT INTO orgs (name, monthly_search_limit) VALUES (?, ?)',
    orgName || name || email.split('@')[0], config.defaultOrgSearchLimit);
  const orgId = Number(org.lastInsertRowid);
  // Quem cria a organização é admin dela (gerencia fontes e credenciais)
  const u = await db.run('INSERT INTO users (org_id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    orgId, email, name || null, hashPassword(String(password)), 'admin');
  const user = { id: Number(u.lastInsertRowid), org_id: orgId, email, name, role: 'admin' };
  audit(orgId, user.id, 'user.register', { email });
  return user;
}

export async function login({ email, password }) {
  const db = getDb();
  const u = await db.get('SELECT * FROM users WHERE email = ?', String(email || '').trim().toLowerCase());
  if (!u || !verifyPassword(String(password || ''), u.password_hash)) throw new HttpError(401, 'E-mail ou senha incorretos');
  return createSession(u);
}

export async function createSession(u) {
  const t = token();
  const expires = new Date(Date.now() + config.sessionDays * 86400e3).toISOString();
  await getDb().run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(t), u.id, expires);
  return { token: t, expires, user: publicUser(u) };
}

export function sessionCookie(t, expires) {
  return `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expires).toUTCString()}${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

export async function logout(req) {
  const t = parseCookies(req)[COOKIE];
  if (t) await getDb().run('DELETE FROM sessions WHERE token_hash = ?', sha256(t));
}

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, org_id: u.org_id });

// Autentica por cookie de sessão ou por chave de API (Authorization: Bearer bsk_...)
export async function authenticate(req) {
  const db = getDb();
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer bsk_')) {
    const k = await db.get('SELECT * FROM api_keys WHERE key_hash = ?', sha256(auth.slice(7)));
    if (!k) return null;
    await db.run("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?", k.id);
    const u = await db.get('SELECT * FROM users WHERE id = ?', k.user_id);
    return u ? { ...publicUser(u), via: 'api_key' } : null;
  }
  const t = parseCookies(req)[COOKIE];
  if (!t) return null;
  const row = await db.get(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`, sha256(t), new Date().toISOString());
  return row ? publicUser(row) : null;
}

export async function createApiKey(user, name) {
  const raw = 'bsk_' + token(24);
  await getDb().run('INSERT INTO api_keys (org_id, user_id, name, prefix, key_hash) VALUES (?, ?, ?, ?, ?)',
    user.org_id, user.id, name || 'Chave de API', raw.slice(0, 10), sha256(raw));
  audit(user.org_id, user.id, 'api_key.create', { name });
  return raw;
}
