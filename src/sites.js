// Per-site permission: before Claude works on a site for the first time, the chat asks the user.
// The chat server keeps the answers (SiteGate); the MCP server, a separate process, asks it over
// the app's local HTTP server before a tool touches a page (askSite).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// The part of a URL that permission is given for: its host without "www.". '' for pages that are
// not web sites (about:blank, the start page), which need no permission.
export function siteOf(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return '';
    return u.host.toLowerCase().replace(/^www\./, '');
  } catch { return ''; }
}

// Tools that never touch a page's content, so need no permission.
export const NO_SITE_TOOLS = new Set(['tabs_context_mcp', 'tabs_create_mcp', 'tabs_close_mcp', 'resize_window', 'update_plan', 'shortcuts_list', 'switch_browser']);

export class SiteGate {
  // file: where "Always allow" answers, and "Allow all websites", are kept. emit: adds an event to the chat (the panel shows
  // a question for 'site_ask' and settles it on 'site_answer').
  constructor({ file, emit, now = () => Date.now() }) {
    this.file = file;
    this.emit = emit;
    this.now = now;
    this.always = new Set();
    this.all = false;
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      for (const h of saved.always || []) this.always.add(String(h));
      this.all = saved.all === true;
    } catch {}
    this.forChat = new Set();     // "Allow for this chat"
    this.denied = new Set();      // "Don't allow", for this chat
    this.asks = new Map();        // id -> { site, answer, waiters: [] }
    this.nextId = 1;
  }

  allowed(site) { return !site || this.all || this.always.has(site) || this.forChat.has(site); }

  // "Allow all websites": no more questions, on any site, until it's turned off. Turning it on
  // answers the questions still waiting.
  setAll(on) {
    this.all = !!on;
    this.save();
    if (this.all) for (const [id, r] of this.asks) if (!r.answer) this.answer(id, 'all');
    return this.all;
  }

  // A new chat starts with only the "Always allow" sites; unanswered questions are dropped.
  newChat() {
    this.forChat.clear();
    this.denied.clear();
    for (const id of [...this.asks.keys()]) this.answer(id, 'deny', { quiet: true });
    this.asks.clear();
  }

  // Asks about a site, or joins the question already asked. Resolves { answer } once answered, or
  // { pending: id } after `wait` ms, so the caller can ask again without holding a connection.
  ask(site, { id = null, wait = 45000 } = {}) {
    if (this.allowed(site)) return Promise.resolve({ answer: 'allow' });
    if (this.denied.has(site)) return Promise.resolve({ answer: 'deny' });
    let rec = id && this.asks.get(Number(id));
    if (!rec || rec.site !== site) {
      rec = [...this.asks.values()].find((r) => r.site === site && !r.answer);
      if (!rec) {
        rec = { id: this.nextId++, site, answer: null, waiters: [] };
        this.asks.set(rec.id, rec);
        this.emit({ type: 'site_ask', id: rec.id, site });
      }
    }
    if (rec.answer) return Promise.resolve({ answer: rec.answer });
    return new Promise((resolve) => {
      const timer = setTimeout(() => { rec.waiters = rec.waiters.filter((w) => w !== done); resolve({ pending: rec.id }); }, wait);
      const done = (answer) => { clearTimeout(timer); resolve({ answer }); };
      rec.waiters.push(done);
    });
  }

  // The user's answer: 'once' (this chat), 'always', 'all' (every site), or 'deny'.
  answer(id, choice, { quiet = false } = {}) {
    const rec = this.asks.get(Number(id));
    if (!rec || rec.answer) return false;
    const answer = choice === 'deny' ? 'deny' : 'allow';
    rec.answer = answer;
    if (choice === 'always') { this.always.add(rec.site); this.save(); }
    else if (choice === 'all') { if (!this.all) { this.all = true; this.save(); } }
    else if (choice === 'deny') this.denied.add(rec.site);
    else this.forChat.add(rec.site);
    if (!quiet) this.emit({ type: 'site_answer', id: rec.id, site: rec.site, choice });
    for (const w of rec.waiters) w(answer);
    rec.waiters = [];
    if (choice === 'all') for (const [other, r] of this.asks) if (!r.answer) this.answer(other, 'all', { quiet });
    return true;
  }

  // Stop pressed: questions waiting for an answer count as "Don't allow".
  stopAll() { for (const [id, r] of this.asks) if (!r.answer) this.answer(id, 'deny'); }

  save() {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify({ all: this.all, always: [...this.always].sort() }, null, 2));
    } catch {}
  }
}

// MCP server side: waits until the chat's user allows the site (resolves) or not (throws message).
// call(method, path, body) reaches the app's local server (ExtensionTransport.call).
export async function askSite(call, site, { maxMs = 15 * 60000 } = {}) {
  const until = Date.now() + maxMs;
  let id = null;
  while (Date.now() < until) {
    const r = await call('POST', '/api/site/ask', { site, id });
    if (r.answer === 'allow') return;
    if (r.answer === 'deny') {
      throw new Error(`The user did not allow Claude to work on ${site}. Do not try ${site} again in this chat; tell the user what you wanted to do there, and ask how they want to go on.`);
    }
    id = r.pending || id;
  }
  throw new Error(`The user did not answer whether Claude may work on ${site}. Stop here and tell them you are waiting for that.`);
}
