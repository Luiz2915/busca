// Enriquecimento pelo site institucional da empresa: lê a página inicial e páginas de contato,
// respeitando robots.txt, e extrai e-mails, telefones, links de WhatsApp, redes sociais, CNPJ e schema.org.
import { Connector } from '../base.js';
import { extractJsonLd, extractLinks, isBusinessNode, robotsAllows, stripTags, metaContent } from '../../core/html.js';
import { extractPhones, phoneFromWhatsappLink } from '../../core/phone.js';
import { classifyUrl } from '../../core/model.js';
import { isValidCnpj } from '../../core/text.js';
import { config } from '../../config.js';

const CONTACT_HINT = /contat|contact|fale|atendimento|sobre|about|quem-somos|empresa|onde-estamos|localiza/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

export class WebsiteCrawler extends Connector {
  static meta = {
    id: 'website_crawler', name: 'Sites institucionais (enriquecimento)', category: 'web',
    description: 'Visita o site próprio da empresa (página inicial + até 2 páginas de contato) e extrai e-mails, telefones, WhatsApp (links wa.me), redes sociais, CNPJ e dados schema.org. Respeita robots.txt e identifica o robô.',
    docsUrl: null, auth: [], capabilities: ['enrich'], rateLimit: { rps: 4, burst: 4 }, defaultEnabled: true,
    returns: ['email', 'phone', 'socials', 'cnpj'],
    terms: 'Coleta apenas informações de contato comercial publicadas pela própria empresa em seu site, respeitando robots.txt.',
  };

  async fetchHtml(url) {
    if (config.crawler.respectRobots && !(await robotsAllows(this.http, url))) return null;
    const res = await this.http.request(url, { raw: true, retries: 0, timeoutMs: 10000, headers: { Accept: 'text/html,application/xhtml+xml' } });
    if (!res.ok || !/html/i.test(res.headers.get('content-type') || 'text/html')) return null;
    const buf = await res.text();
    return { html: buf.slice(0, 1_500_000), finalUrl: res.url || url };
  }

  async enrich(c) {
    if (!c.website) return null;
    const start = /^https?:/i.test(c.website) ? c.website : 'https://' + c.website;
    const b = this.builder(new URL(start).hostname, start);
    const visited = new Set();
    const queue = [start];
    const max = config.crawler.maxPagesPerSite;
    let mentionsWhats = false;
    while (queue.length && visited.size < max) {
      const url = queue.shift();
      if (visited.has(url)) continue;
      visited.add(url);
      let page;
      try { page = await this.fetchHtml(url); } catch { page = null; }
      if (!page) { if (visited.size === 1) return null; continue; }
      const { html, finalUrl } = page;
      const origin = new URL(finalUrl).origin;
      const text = stripTags(html);
      if (/whats ?app|zap\b|wpp/i.test(text)) mentionsWhats = true;

      for (const n of extractJsonLd(html).filter(isBusinessNode)) {
        b.phone(n.telephone).email(String(n.email || '').replace(/^mailto:/i, '')).cnpj(n.taxID || n.vatID);
        if (!c.name || c.name === '(sem nome)') b.name(n.name);
        [].concat(n.sameAs || []).forEach((u) => b.url(u));
        const a = [].concat(n.address || [])[0];
        if (a && typeof a === 'object') b.address({ street: a.streetAddress, city: a.addressLocality, state: a.addressRegion, cep: a.postalCode });
      }
      for (const l of extractLinks(html, finalUrl)) {
        const h = l.href;
        if (/^mailto:/i.test(h)) b.email(decodeURIComponent(h.slice(7).split('?')[0]));
        else if (/^tel:/i.test(h)) b.phone(decodeURIComponent(h.slice(4)));
        else if (/wa\.me|whatsapp\.com/i.test(h)) { const p = phoneFromWhatsappLink(h); if (p) b.phone(p.e164, { whatsapp: 'confirmed' }); }
        else {
          const cls = classifyUrl(h);
          if (cls.kind === 'social') b.social(cls.network, h);
          else if (h.startsWith(origin) && CONTACT_HINT.test(new URL(h).pathname) && !visited.has(h) && queue.length < 4) queue.push(h.split('#')[0]);
        }
      }
      for (const e of text.match(EMAIL_RE) || []) b.email(e);
      for (const p of extractPhones(text).slice(0, 6)) b.phone(p.e164);
      const cnpj = (text.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g) || []).find(isValidCnpj);
      if (cnpj) b.cnpj(cnpj);
      if (!b.c.description) b.set('description', metaContent(html, 'description') || metaContent(html, 'og:description'));
    }
    // Celular publicado no site de empresa que menciona WhatsApp → provável WhatsApp comercial
    if (mentionsWhats) for (const p of b.c.phones) if (p.type === 'mobile' && !p.whatsapp) p.whatsapp = 'likely';
    b.c.website = null; // o site já é conhecido; não duplica
    b.extra('pages_crawled', visited.size);
    return b.build();
  }

  async test() { return { ok: true, message: 'Pronto (sem credenciais)' }; }
}

export default WebsiteCrawler;
