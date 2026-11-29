import { onlyDigits } from './text.js';

// DDDs válidos no Brasil (Anatel)
const DDD = new Set([11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99]);

/**
 * Normaliza telefone brasileiro para E.164 (+55DDNNNNNNNNN).
 * Retorna { e164, display, type: 'mobile'|'fixed'|'tollfree'|'other' } ou null.
 */
export function normalizePhone(input, defaultDdd) {
  if (input == null) return null;
  let d = onlyDigits(input);
  if (!d) return null;
  if (/^0?(800|300|400|303|500|900)/.test(d) && d.replace(/^0/, '').length >= 10 && d.replace(/^0/, '').length <= 11) {
    const n = d.replace(/^0/, '');
    return { e164: '+55' + n, display: `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}`, type: 'tollfree' };
  }
  if (/^4\d{7}$/.test(d)) { // 4004-XXXX / 4003-XXXX (número único nacional)
    return { e164: '+55' + d, display: `${d.slice(0, 4)}-${d.slice(4)}`, type: 'other' };
  }
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  d = d.replace(/^0(\d{2})?(\d{2})(\d{8,9})$/, (_, op, ddd, n) => ddd + n); // 0 + operadora + DDD
  if ((d.length === 8 || d.length === 9) && defaultDdd) d = String(defaultDdd) + d;
  if (d.length === 10 && /^[6-9]/.test(d.slice(2))) d = d.slice(0, 2) + '9' + d.slice(2); // celular antigo sem o 9
  if (d.length !== 10 && d.length !== 11) return null;
  const ddd = Number(d.slice(0, 2));
  if (!DDD.has(ddd)) return null;
  const n = d.slice(2);
  const mobile = n.length === 9 && n.startsWith('9');
  if (n.length === 9 && !mobile) return null;
  if (n.length === 8 && !/^[2-5]/.test(n)) return null;
  const display = mobile ? `(${d.slice(0, 2)}) ${n.slice(0, 5)}-${n.slice(5)}` : `(${d.slice(0, 2)}) ${n.slice(0, 4)}-${n.slice(4)}`;
  return { e164: '+55' + d, display, type: mobile ? 'mobile' : 'fixed' };
}

/** Extrai telefones brasileiros de texto livre (sites, bios). */
export function extractPhones(text) {
  if (!text) return [];
  const out = new Map();
  const re = /(?:\+?55[\s.-]?)?\(?0?([1-9]{2})\)?[\s.-]?(9?\s?\d{4})[\s.-]?(\d{4})(?!\d)/g;
  let m;
  while ((m = re.exec(text))) {
    const p = normalizePhone(m[1] + m[2].replace(/\s/g, '') + m[3]);
    if (p) out.set(p.e164, p);
  }
  return [...out.values()];
}

/** Telefone a partir de link do WhatsApp (wa.me, api.whatsapp.com) — confirma uso comercial do número. */
export function phoneFromWhatsappLink(href) {
  const m = String(href).match(/(?:wa\.me\/|whatsapp\.com\/send\/?\?(?:[^#]*&)?phone=|whatsapp:\/\/send\?phone=)\+?(\d{10,13})/i);
  return m ? normalizePhone(m[1]) : null;
}

export const waLink = (e164) => `https://wa.me/${e164.replace(/\D/g, '')}`;
