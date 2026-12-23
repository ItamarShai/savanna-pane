// How the engine reaches Safari. Session, the tools and the chat call a transport, never safari.js
// directly, so a second way in (the Safari extension) can sit behind the same calls.
//
// A transport addresses a window by an opaque id and a tab by its 1-based position in that window,
// as AppleScript does. Every method is async unless noted; failures throw SafariError (see osa.js).
//
//   name                                   'applescript' or 'extension' (sync property)
//   version()                              Safari's version string
//   newWindow(width, height, place)        open the automation window; returns its id
//   reveal(windowId)                       show the window without taking focus; returns { moved }
//   raise(windowId)                        bring the window to the front
//   windowBounds(windowId, width?, height?) read (or resize to) the window's bounds
//   listTabs(windowId)                     { current, tabs: [{ index, url, title }] }, or null if the window is gone
//   allTabs()                              every Safari window: [{ windowId, front, tabs: [...] }]
//   newTab(windowId)                       open a tab; returns its index
//   closeTab(windowId, index)
//   setURL(windowId, index, url)           start loading url in the tab
//   showTab(windowId, index)               make the tab the window's current tab
//   run(windowId, index, source, expectCount?)
//                                          run JavaScript in the tab's top frame; returns its string
//                                          result. Throws code COUNT when the tab list changed
//                                          (expectCount > 0 and the window has a different count).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import * as safari from './safari.js';
import { SafariError } from './osa.js';
import { SAFARI_APP } from './brand.js';

export class AppleScriptTransport {
  get name() { return 'applescript'; }
  version() { return safari.safariVersion(); }
  newWindow(width, height, place) { return safari.newWindow(width, height, place); }
  reveal(windowId) { return safari.reveal(windowId); }
  raise(windowId) { return safari.raise(windowId); }
  windowBounds(windowId, width, height) { return safari.windowBounds(windowId, width, height); }
  listTabs(windowId) { return safari.listTabs(windowId); }
  allTabs() { return safari.allTabs(); }
  newTab(windowId) { return safari.newTab(windowId); }
  closeTab(windowId, index) { return safari.closeTab(windowId, index); }
  setURL(windowId, index, url) { return safari.setURL(windowId, index, url); }
  showTab(windowId, index) { return safari.showTab(windowId, index); }
  run(windowId, index, source, expectCount = 0) { return safari.doJS(windowId, index, source, expectCount); }
}

// Where the app writes its local server's port and token: server.json in the app group container it
// shares with the extension. SAFARI_APP_SERVER_FILE points elsewhere (tests, development).
export function findServerFile(env = process.env, home = homedir()) {
  if (env.SAFARI_APP_SERVER_FILE) return env.SAFARI_APP_SERVER_FILE;
  const root = join(home, 'Library', 'Group Containers');
  let names = [];
  try { names = readdirSync(root); } catch { return null; }
  // The group is "group.<bundleId>" for local builds, "<TEAMID>.<bundleId>" for signed ones.
  const hit = names.filter((n) => n === `group.${SAFARI_APP.bundleId}` || n.endsWith(`.${SAFARI_APP.bundleId}`))
    .map((n) => join(root, n, 'server.json')).find((f) => existsSync(f));
  return hit || null;
}

// Reaches Safari through the app and its Safari extension (see bridge.js). Only opening a tab works
// so far; the other methods say so instead of falling back silently.
export class ExtensionTransport {
  constructor({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
    this.env = env;
    this.fetch = fetchImpl;
  }

  get name() { return 'extension'; }

  server() {
    const file = findServerFile(this.env);
    if (!file) throw new SafariError(`${SAFARI_APP.name} is not running. Open it, then try again.`, 'NOT_RUNNING');
    try {
      const j = JSON.parse(readFileSync(file, 'utf8'));
      if (!j.port || !j.token) throw new Error('incomplete');
      return j;
    } catch {
      throw new SafariError(`Could not read ${SAFARI_APP.name}'s server details (${file}). Quit and reopen the app.`, 'NOT_RUNNING');
    }
  }

  async call(method, path, body) {
    const { port, token } = this.server();
    let r;
    try {
      r = await this.fetch(`http://127.0.0.1:${port}${path}`, {
        method, headers: { 'x-chat-token': token, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(70000)
      });
    } catch {
      throw new SafariError(`${SAFARI_APP.name} is not running. Open it, then try again.`, 'NOT_RUNNING');
    }
    if (!r.ok) throw new SafariError(`${SAFARI_APP.name} answered ${r.status}.`, 'APP');
    return r.json();
  }

  status() { return this.call('GET', '/api/bridge/status'); }

  async job(op, args = {}, timeout = 20000) {
    const r = await this.call('POST', '/api/bridge/submit', { op, args, timeout });
    if (!r.ok) throw new SafariError(r.error || 'The Safari extension reported an error.', r.code || 'EXTENSION');
    return r.value;
  }

  async version() { const r = await this.job('ping'); return `extension ${r.version}`; }
  // Opens a tab through the extension. Returns { tabId, windowId, index (0-based), url }.
  openTab({ url = 'about:blank', active = true, windowId } = {}) { return this.job('newTab', { url, active, windowId }); }
  // The interface's newTab: a 1-based index, like AppleScript's.
  async newTab(windowId) { return (await this.openTab({ windowId })).index + 1; }

  unsupported(what) {
    return Promise.reject(new SafariError(`The extension transport cannot ${what} yet. Use SAFARI_APP_TRANSPORT=applescript.`, 'NOT_SUPPORTED'));
  }
  newWindow() { return this.unsupported('open a window'); }
  reveal() { return this.unsupported('show a window'); }
  raise() { return this.unsupported('bring a window forward'); }
  windowBounds() { return this.unsupported('size a window'); }
  listTabs() { return this.unsupported('list tabs'); }
  allTabs() { return this.unsupported('list tabs'); }
  closeTab() { return this.unsupported('close tabs'); }
  setURL() { return this.unsupported('navigate'); }
  showTab() { return this.unsupported('switch tabs'); }
  run() { return this.unsupported('run scripts in pages'); }
}

// The transport for this process, chosen with SAFARI_APP_TRANSPORT (default: applescript).
export function createTransport(env = process.env) {
  const want = String(env.SAFARI_APP_TRANSPORT || 'applescript').toLowerCase();
  if (want === 'applescript') return new AppleScriptTransport();
  if (want === 'extension') return new ExtensionTransport({ env });
  throw new Error(`Unknown SAFARI_APP_TRANSPORT "${env.SAFARI_APP_TRANSPORT}". Use "applescript" or "extension".`);
}
