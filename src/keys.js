// Real key presses (#23). Pages that check event.isTrusted ignore the key events the runtime makes
// with script, so when the app's key helper (app/keys/main.swift) has Accessibility permission, the
// type and key actions send real ones to Safari instead. Safari passes them to the front tab of its
// front window, even while Safari is in the background, so they are only used when that tab is the
// one being worked on (the caller checks). Safari's own shortcuts (select all, copy, paste, undo)
// do not run in the background, so those stay with the runtime's script versions.
import { spawn } from 'node:child_process';
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// macOS virtual key codes (ANSI layout).
const CODES = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, '=': 24, 9: 25, 7: 26, '-': 27, 8: 28, 0: 29, ']': 30, o: 31, u: 32,
  '[': 33, i: 34, p: 35, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43, '/': 44, n: 45, m: 46, '.': 47, '`': 50
};
// Named keys: code, and the characters the key types (some pages read them).
const NAMED = {
  enter: [36, '\r'], return: [36, '\r'], tab: [48, '\t'], space: [49, ' '], backspace: [51, '\b'],
  escape: [53, '\u001b'], esc: [53, '\u001b'], delete: [117, '\u007f'], del: [117, '\u007f'],
  home: [115], end: [119], pageup: [116], page_up: [116], pagedown: [121], page_down: [121],
  arrowleft: [123], left: [123], arrowright: [124], right: [124], arrowdown: [125], down: [125], arrowup: [126], up: [126],
  f1: [122], f2: [120], f3: [99], f4: [118], f5: [96], f6: [97], f7: [98], f8: [100], f9: [101], f10: [109], f11: [103], f12: [111]
};
const MODS = { cmd: 'cmd', command: 'cmd', meta: 'cmd', ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', opt: 'alt', shift: 'shift' };
// Safari's menu shortcuts: they only work while Safari is the active app, so the runtime does them.
const MENU_KEYS = new Set(['a', 'c', 'v', 'x', 'z', 'y']);

const press = (code, chars, flags = []) => [
  { code, down: true, flags, ...(chars ? { chars } : {}) },
  { code, down: false, flags, ...(chars ? { chars } : {}) }
];

// Key events for text: each character goes in as itself, so any language or emoji works.
export function textEvents(text) {
  const out = [];
  const chars = Array.from(String(text));
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '\r' && chars[i + 1] === '\n') continue;
    if (ch === '\n' || ch === '\r') out.push(...press(36, '\r'));
    else if (ch === '\t') out.push(...press(48, '\t'));
    else out.push(...press(CODES[ch.toLowerCase()] ?? 0, ch));
  }
  return out;
}

// Key events for "cmd+shift+k Enter" style combos, or null when the runtime should do them instead.
export function comboEvents(text, repeat = 1) {
  const combos = String(text || '').split(/\s+/).filter(Boolean);
  if (!combos.length) return null;
  const one = [];
  for (const combo of combos) {
    const parts = combo.split('+').filter(Boolean);
    if (!parts.length) return null;
    const name = parts.pop();
    const flags = [];
    for (const p of parts) {
      const m = MODS[p.toLowerCase()];
      if (!m) return null;
      if (!flags.includes(m)) flags.push(m);
    }
    const lower = name.toLowerCase();
    if ((flags.includes('cmd') || flags.includes('ctrl')) && MENU_KEYS.has(lower)) return null;
    if (NAMED[lower]) { one.push(...press(NAMED[lower][0], NAMED[lower][1], flags)); continue; }
    if (Array.from(name).length !== 1 || CODES[lower] === undefined) return null;
    const ch = flags.includes('shift') ? name.toUpperCase() : name;
    one.push(...press(CODES[lower], flags.includes('cmd') || flags.includes('ctrl') ? lower : ch, flags));
  }
  const n = Math.max(1, Math.min(100, Number(repeat) || 1));
  const out = [];
  for (let i = 0; i < n; i++) out.push(...one);
  return out;
}

export class Keys {
  constructor(helper) {
    this.helper = helper;
    this.checked = 0;
    this.granted = false;
  }

  // Runs the helper through Launch Services, so macOS judges its own permission, not this process's.
  run(args, timeout = 15000) {
    const dir = mkdtempSync(join(tmpdir(), 'safari-app-keys-'));
    const file = join(dir, 'out.txt');
    return new Promise((resolve) => {
      const p = spawn('/usr/bin/open', ['-g', '-W', '-n', '--stdout', file, this.helper, '--args', ...args], { stdio: 'ignore' });
      const timer = setTimeout(() => p.kill('SIGTERM'), timeout);
      const done = () => {
        clearTimeout(timer);
        let text = '';
        try { text = readFileSync(file, 'utf8').trim(); } catch {}
        try { rmSync(dir, { recursive: true, force: true }); } catch {}
        resolve(text);
      };
      p.on('error', done);
      p.on('close', done);
    });
  }

  // Whether the helper may send keys. Checked at most every 30 seconds.
  async available() {
    if (Date.now() - this.checked < 30000) return this.granted;
    this.granted = (await this.run(['check'])).endsWith('granted');
    this.checked = Date.now();
    return this.granted;
  }

  async send(events) {
    if (!events.length) return true;
    const r = await this.run(['events', JSON.stringify(events)], 30000 + events.length * 20);
    if (/no permission/.test(r)) { this.granted = false; this.checked = Date.now(); }
    return /^sent /m.test(r);
  }
}
