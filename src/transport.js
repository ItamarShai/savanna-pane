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
//                                          (expectCount > 0 and the window has a different count),
//                                          NOVALUE when the tab cannot run scripts, and (extension
//                                          only) NOACCESS when the user has not allowed the site.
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

// Reaches Safari through the app and its Safari extension (see bridge.js). Window ids are the
// extension's, not AppleScript's, so the two transports' ids must not be mixed. Page scripts run in
// the extension's isolated world (see run in app/extension/web/background.js), so Session tells the
// runtime to take console, network and dialog records from the page-world hooks (src/page-hooks.js).
const ALLOW_STEPS = `in Safari, click the ${SAFARI_APP.name} button in the toolbar on that page, or open Safari Settings > Websites > ${SAFARI_APP.name} and set the site to Allow.`;

// What to tell Claude when the extension may not touch a site.
export function noAccessMessage(host) {
  return `${SAFARI_APP.name} is not allowed on ${host || 'this site'} yet. Ask the user to allow it: ${ALLOW_STEPS}`;
}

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

  async newWindow(width = 1280, height = 900, { x = -1, y = -1 } = {}) {
    return (await this.job('newWindow', { width, height, x, y })).windowId;
  }
  // Safari's extension API cannot tell whether other windows cover this one; nothing to do.
  async reveal() { return { moved: false }; }
  raise(windowId) { return this.job('raise', { windowId }); }
  windowBounds(windowId, width, height) { return this.job('windowBounds', { windowId, width, height }); }
  listTabs(windowId) { return this.job('listTabs', { windowId }); }
  allTabs() { return this.job('allTabs'); }
  async newTab(windowId) { return (await this.openTab({ windowId, active: false })).index + 1; }
  closeTab(windowId, index) { return this.job('closeTab', { windowId, index }); }
  setURL(windowId, index, url) { return this.job('setURL', { windowId, index, url }); }
  showTab(windowId, index) { return this.job('showTab', { windowId, index }); }
  // The tab's requests with status codes, recorded by the extension from the start of the load.
  tabById(tabId) { return this.job('tabById', { tabId }); }
  keyTarget(windowId, index) { return this.job('keyTarget', { windowId, index }); }
  async netLog(windowId, index, clear = false) {
    const r = await this.job('netLog', { windowId, index, clear });
    return r && Array.isArray(r.requests) ? r.requests : this.fail(r);
  }

  // The visible part of the window's active tab, as a PNG data URL.
  async captureTab(windowId) {
    const r = await this.job('capture', { windowId });
    if (!r || !r.url) throw new SafariError(`Safari could not capture the page${r && r.detail ? ` (${r.detail})` : ''}.`, 'CAPTURE');
    return r.url;
  }

  // Extension only: runs source in the page's own world (see runMain in background.js). Resolves to
  // { value } or { error } (the code threw), or { blocked } when the page's security policy forbids
  // it, in which case the caller falls back to run().
  async runInPage(windowId, index, source) {
    const r = await this.job('runMain', { windowId, index, source }, 50000);
    if (r && ('value' in r || 'error' in r || 'blocked' in r)) return r;
    return this.fail(r);
  }

  // allFrames: run in every frame of the tab; resolves to a JSON list of each frame's value.
  async run(windowId, index, source, expectCount = 0, { allFrames = false } = {}) {
    const r = await this.job('run', allFrames ? { windowId, index, source, expectCount, allFrames } : { windowId, index, source, expectCount }, 50000);
    if (r && typeof r.value === 'string') return r.value;
    return this.fail(r);
  }

  // Turns the extension's { code } answers into the same errors as AppleScript's.
  fail(r) {
    const code = (r && r.code) || 'NOVALUE';
    if (code === 'NOWINDOW') throw new SafariError('The Safari automation window was closed.', 'NOWINDOW');
    if (code === 'COUNT') throw new SafariError('The tab list changed.', 'COUNT');
    if (code === 'NOACCESS') throw new SafariError(noAccessMessage(r.host), 'NOACCESS');
    if (code === 'HIDDEN') {
      const e = new SafariError(
        `${SAFARI_APP.name} cannot see this tab's address: it is an empty start page, or a website ${SAFARI_APP.name} is not allowed on yet. ` +
        `If it is a website, ask the user to allow it: ${ALLOW_STEPS}`, 'NOACCESS');
      e.hidden = true;
      throw e;
    }
    throw new SafariError(
      'This tab cannot run scripts right now (an empty start page, a PDF, an error page, or a page still loading). Navigate it to a web page first.',
      'NOVALUE'
    );
  }
}

// The transport for this process, chosen with SAFARI_APP_TRANSPORT: "extension", "applescript",
// or "auto" (the default): the extension when the app has written its server details, so Safari's
// "Allow JavaScript from Apple Events" setting is not needed, and AppleScript otherwise.
export function createTransport(env = process.env, home = homedir()) {
  let want = String(env.SAFARI_APP_TRANSPORT || 'auto').toLowerCase();
  if (want === 'auto') want = appRunning(env, home) ? 'extension' : 'applescript';
  if (want === 'applescript') return new AppleScriptTransport();
  if (want === 'extension') return new ExtensionTransport({ env });
  throw new Error(`Unknown SAFARI_APP_TRANSPORT "${env.SAFARI_APP_TRANSPORT}". Use "auto", "extension" or "applescript".`);
}

// Whether the app's server details are there and complete (the app writes them when it starts).
function appRunning(env, home) {
  const file = findServerFile(env, home);
  if (!file) return false;
  try { const j = JSON.parse(readFileSync(file, 'utf8')); return Boolean(j.port && j.token); } catch { return false; }
}
