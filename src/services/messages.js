// Modelos de mensagem com variáveis e registro de contatos feitos pelo WhatsApp.
import { getDb } from '../db/index.js';
import { HttpError } from '../http/server-kit.js';
import { onlyDigits } from '../core/text.js';

export const VARIABLES = [
  ['nome', 'Nome do prestador/empresa'], ['servico', 'Serviço pesquisado (ex.: costureira)'], ['cidade', 'Cidade'], ['bairro', 'Bairro'],
  ['saudacao', 'Bom dia / Boa tarde / Boa noite (pelo horário)'], ['meu_nome', 'Seu nome'], ['minha_empresa', 'Nome da sua empresa'],
];

export const DEFAULT_TEMPLATE = {
  name: 'Primeiro contato',
  body: '{saudacao}! Tudo bem? Encontrei o seu contato ({nome}) e gostaria de saber se você está atendendo como {servico} aqui em {cidade}. Pode me passar mais informações e valores?',
};

export const CV_TEMPLATE = {
  name: 'Enviar currículo',
  body: '{saudacao}! Meu nome é {meu_nome}, moro em {cidade} e estou em busca de uma oportunidade de jovem aprendiz / estágio na área de programação. Vocês estão contratando ou recebendo currículos? Posso enviar o meu por aqui. Meu currículo: (cole aqui o link do seu currículo)',
};

export function listTemplates(orgId) {
  const db = getDb();
  let rows = db.prepare('SELECT * FROM message_templates WHERE org_id = ? ORDER BY is_default DESC, name').all(orgId);
  if (!rows.length) {
    db.prepare('INSERT INTO message_templates (org_id, name, body, is_default) VALUES (?, ?, ?, 1)').run(orgId, DEFAULT_TEMPLATE.name, DEFAULT_TEMPLATE.body);
    db.prepare('INSERT INTO message_templates (org_id, name, body, is_default) VALUES (?, ?, ?, 0)').run(orgId, CV_TEMPLATE.name, CV_TEMPLATE.body);
    rows = db.prepare('SELECT * FROM message_templates WHERE org_id = ? ORDER BY is_default DESC, name').all(orgId);
  }
  return rows.map((r) => ({ ...r, is_default: !!r.is_default }));
}

function validate({ name, body }) {
  if (!String(name || '').trim()) throw new HttpError(400, 'Dê um nome à mensagem');
  if (!String(body || '').trim()) throw new HttpError(400, 'Escreva o texto da mensagem');
  if (String(body).length > 3000) throw new HttpError(400, 'Mensagem muito longa (máx. 3000 caracteres)');
}

export function saveTemplate(orgId, id, { name, body, is_default }) {
  validate({ name, body });
  const db = getDb();
  db.exec('BEGIN');
  try {
    if (is_default) db.prepare('UPDATE message_templates SET is_default = 0 WHERE org_id = ?').run(orgId);
    let tid = id;
    if (id) {
      const r = db.prepare("UPDATE message_templates SET name = ?, body = ?, is_default = COALESCE(?, is_default), updated_at = datetime('now') WHERE id = ? AND org_id = ?")
        .run(name.trim(), body, is_default === undefined ? null : is_default ? 1 : 0, id, orgId);
      if (!r.changes) throw new HttpError(404, 'Mensagem não encontrada');
    } else {
      tid = Number(db.prepare('INSERT INTO message_templates (org_id, name, body, is_default) VALUES (?, ?, ?, ?)').run(orgId, name.trim(), body, is_default ? 1 : 0).lastInsertRowid);
    }
    if (!db.prepare('SELECT 1 FROM message_templates WHERE org_id = ? AND is_default = 1').get(orgId)) db.prepare('UPDATE message_templates SET is_default = 1 WHERE id = ?').run(tid);
    db.exec('COMMIT');
    return listTemplates(orgId).find((t) => t.id === tid);
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function deleteTemplate(orgId, id) {
  const db = getDb();
  db.prepare('DELETE FROM message_templates WHERE id = ? AND org_id = ?').run(id, orgId);
  if (!db.prepare('SELECT 1 FROM message_templates WHERE org_id = ? AND is_default = 1').get(orgId)) {
    db.prepare('UPDATE message_templates SET is_default = 1 WHERE id = (SELECT id FROM message_templates WHERE org_id = ? ORDER BY id LIMIT 1)').run(orgId);
  }
}

export function greeting(date = new Date(), tz = 'America/Sao_Paulo') {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(date));
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

/** Substitui {variáveis}. Variável sem valor some sem deixar "{...}" na mensagem. */
export function renderTemplate(body, vars) {
  return String(body).replace(/\{\s*([a-z_]+)\s*\}/gi, (_, k) => {
    const v = vars[k.toLowerCase()];
    return v == null ? '' : String(v);
  }).replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
}

/** Melhor número para WhatsApp: confirmado → provável → celular → qualquer. */
export function whatsappPhone(c) {
  const p = c.phones || [];
  return p.find((x) => x.whatsapp === 'confirmed') || p.find((x) => x.whatsapp === 'likely') || p.find((x) => x.type === 'mobile') || p.find((x) => x.type === 'fixed') || null;
}

export function waUrl(e164, text, mode = 'app') {
  const n = onlyDigits(e164);
  return mode === 'web' ? `https://web.whatsapp.com/send?phone=${n}&text=${encodeURIComponent(text)}` : `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

export function logContact(user, { company_id, template_id, phone, list_id }) {
  const db = getDb();
  if (!db.prepare('SELECT 1 FROM companies WHERE id = ? AND org_id = ?').get(company_id, user.org_id)) throw new HttpError(404, 'Empresa não encontrada');
  db.prepare('INSERT INTO contact_log (org_id, user_id, company_id, phone, template_id) VALUES (?, ?, ?, ?, ?)').run(user.org_id, user.id, company_id, phone || null, template_id || null);
  if (list_id) db.prepare(`UPDATE list_items SET status = 'contatado' WHERE list_id = ? AND company_id = ? AND status = 'novo'
    AND list_id IN (SELECT id FROM lists WHERE org_id = ?)`).run(list_id, company_id, user.org_id);
  return { ok: true };
}

export function contactedIds(orgId) {
  return new Set(getDb().prepare('SELECT DISTINCT company_id FROM contact_log WHERE org_id = ?').all(orgId).map((r) => r.company_id));
}
