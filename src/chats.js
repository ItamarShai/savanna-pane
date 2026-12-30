// Past chats, kept on this Mac: one JSON file per conversation with the events the chat page shows
// (so it can be drawn again) and Claude Code's session id (so it can be continued with --resume).
import { readFileSync, writeFileSync, readdirSync, mkdirSync, unlinkSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const ID = /^[a-z0-9]{6,32}$/;

// The streamed text of a reply arrives as many small pieces: join neighbours, so a saved chat holds
// one text event per paragraph of the reply instead of hundreds. Bookkeeping events are dropped.
export function compactEvents(events) {
  const out = [];
  for (const ev of events) {
    if (!ev || ev.type === 'init' || ev.type === 'reset' || ev.type === 'replay') continue;
    const { seq, ...e } = ev;
    const last = out[out.length - 1];
    if (e.type === 'text' && last && last.type === 'text') last.text += e.text;
    else out.push(e.type === 'text' ? { type: 'text', text: e.text } : e);
  }
  return out;
}

// A chat's title: its first message, on one line and short.
export function titleOf(events) {
  const first = events.find((e) => e.type === 'user');
  const t = first ? String(first.text).replace(/\s+/g, ' ').trim() : '';
  return t.length > 80 ? t.slice(0, 79) + '…' : t || 'Untitled chat';
}

// The message Claude never answered, if the chat ends with one: the app quit or restarted while
// Claude was working, so the run's "done" was never saved. null when the last message has a reply.
export function interruptedText(events) {
  let user = -1, done = -1;
  events.forEach((e, i) => { if (e.type === 'user') user = i; else if (e.type === 'done') done = i; });
  return user > done ? String(events[user].text || '') : null;
}

export class ChatStore {
  constructor(dir) {
    this.dir = dir;
  }

  newId() { return Date.now().toString(36) + randomBytes(4).toString('hex'); }

  file(id) {
    if (!ID.test(String(id))) throw new Error('Unknown chat.');
    return join(this.dir, `${id}.json`);
  }

  // Newest first: [{ id, title, created, updated }].
  list(limit = 200) {
    let names = [];
    try { names = readdirSync(this.dir).filter((n) => n.endsWith('.json')); } catch { return []; }
    const out = [];
    for (const n of names) {
      try {
        const j = JSON.parse(readFileSync(join(this.dir, n), 'utf8'));
        if (j && ID.test(j.id)) out.push({ id: j.id, title: j.title, created: j.created, updated: j.updated });
      } catch {}
    }
    return out.sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, limit);
  }

  load(id) {
    const j = JSON.parse(readFileSync(this.file(id), 'utf8'));
    return { id: j.id, title: j.title, created: j.created, updated: j.updated, sessionId: j.sessionId || null, events: Array.isArray(j.events) ? j.events : [] };
  }

  // Writes the chat; returns the saved record. Written to a temporary file first, so a crash never
  // leaves half a file behind.
  save({ id, created, sessionId, events }, now = Date.now()) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const compact = compactEvents(events);
    const rec = { id, title: titleOf(compact), created: created || now, updated: now, sessionId: sessionId || null, events: compact };
    const target = this.file(id);
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(rec), { mode: 0o600 });
    renameSync(tmp, target);
    return rec;
  }

  remove(id) {
    try { unlinkSync(this.file(id)); return true; } catch { return false; }
  }

  exists(id) { try { return statSync(this.file(id)).isFile(); } catch { return false; } }
}
