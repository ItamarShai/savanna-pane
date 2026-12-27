// The toolbar button opens a SAFARI_APP panel on the current page. The panel talks to the
// app through this script and the extension's native half, because Safari does not let a web page,
// or a panel inside one, reach the app's local server directly.
const APP = '{{SAFARI_APP_BUNDLE_ID}}';
// Every native message, from this script and from the panel, goes through one queue, one at a time:
// Safari loses answers when two native messages overlap. Each has a time limit, since Safari still
// loses one now and then, and a lost answer must not hold up the queue for long.
let nativeChain = Promise.resolve();
const native = (msg, ms) => {
  const limit = ms || (msg && (msg.action === 'start' || (msg.action === 'api' && msg.launch !== false)) ? 25000 : 4000);
  const send = () => Promise.race([
    browser.runtime.sendNativeMessage(APP, msg),
    new Promise((_, no) => setTimeout(() => no(new Error(`No answer from the app in ${limit / 1000} s.`)), limit))
  ]);
  const p = nativeChain.then(send, send);
  nativeChain = p.catch(() => {});
  return p;
};
// The extension uses Manifest V2 because only there can Safari keep its background page running
// (persistent: true), which the job bridge needs. These helpers keep the code working under V3 too.
const toolbarButton = browser.action || browser.browserAction;
const injectFunc = (tabId, func, args) => browser.scripting
  ? browser.scripting.executeScript({ target: { tabId }, func, args })
  : browser.tabs.executeScript(tabId, { code: `(${func})(...${JSON.stringify(args)})` });
const injectFile = (tabId, file) => browser.scripting
  ? browser.scripting.executeScript({ target: { tabId }, files: [file] })
  : browser.tabs.executeScript(tabId, { file });

// Tabs whose panel is open. The panel reports when it opens or closes; after a page load in one of
// these tabs the panel is put back, so it stays beside the pages you browse, as a side panel would.
const panelTabs = new Set();
// show: open it, never toggle it shut (for the app, which opens the panel when you open the app).
async function openPanel(tabId, reopen, show) {
  await injectFunc(tabId, (id, again, open) => {
    window.__safariAppTab = id;
    if (again) window.__safariAppReopen = true;
    if (open) window.__safariAppShow = true;
  }, [tabId, !!reopen, !!show]);
  await injectFile(tabId, 'panel.js');
  // Safari's own pages accept the script without running it: make sure the panel is really there.
  const r = await injectFunc(tabId, () => !!window.__safariAppPanel, []);
  const there = Array.isArray(r) && r.length && (r[0] && r[0].result !== undefined ? r[0].result : r[0]) === true;
  if (!there) throw new Error('This page cannot hold the panel.');
}
// Safari's start page, blank tabs and sites the extension may not use cannot hold a panel (Safari
// hides their address). There the toolbar button shows the chat in its popup instead, set per tab.
const isStartPage = (url) => !url || /^(favorites:|about:|safari-resource:|bookmarks:|history:)/i.test(url);
const POPUP = 'sidebar.html#popup';
function setPopupFor(tab) {
  if (!tab || tab.id === undefined) return;
  try { toolbarButton.setPopup({ tabId: tab.id, popup: isStartPage(tab.url) ? POPUP : '' }); } catch (e) {}
}
browser.tabs.onUpdated.addListener((id, change, tab) => { if (change.url !== undefined || change.status) setPopupFor(tab); });
browser.tabs.onActivated.addListener(({ tabId }) => browser.tabs.get(tabId).then(setPopupFor).catch(() => {}));
browser.tabs.query({}).then((tabs) => tabs.forEach(setPopupFor)).catch(() => {});
toolbarButton.onClicked.addListener(async (tab) => {
  // Start the app in the background if it is not running, so the panel finds it ready.
  native({ action: 'start' }).catch(() => null);
  try {
    await openPanel(tab.id, false);
  } catch (e) {
    // A page that cannot hold the panel after all (a PDF, say): show the popup for this tab, and
    // the panel once a web page loads here.
    panelTabs.add(tab.id);
    try { toolbarButton.setPopup({ tabId: tab.id, popup: POPUP }); if (toolbarButton.openPopup) await toolbarButton.openPopup(); } catch (err) {}
  }
});
browser.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== 'complete' || !panelTabs.has(tabId)) return;
  if (!/^(https?|file):/i.test(tab.url || '')) return;
  // A page that already has the panel (a same-page change) answers toggle; skip it.
  injectFunc(tabId, () => !!window.__safariAppPanel, []).then((r) => {
    const has = Array.isArray(r) ? (r[0] && (r[0].result !== undefined ? r[0].result : r[0])) : false;
    if (!has) return openPanel(tabId, true);
  }).catch(() => {});
});
browser.tabs.onRemoved.addListener((tabId) => panelTabs.delete(tabId));

browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg !== 'object') return;
  // Only this extension's own parts can send these: web pages have no access to runtime messages.
  if (!sender || sender.id !== browser.runtime.id) return;
  pollJobs();   // the open panel keeps the job loop alive
  if (msg.type === 'panelState' && sender.tab) {
    if (msg.open) panelTabs.add(sender.tab.id); else panelTabs.delete(sender.tab.id);
    return;
  }
  // The panel's requests to the app: over the direct line when the app is running.
  if (msg.type === 'native') {
    const m = msg.msg || {};
    if (m.action === 'api' && typeof m.path === 'string' && m.path.startsWith('/api/')) {
      return directCall(m.method === 'POST' ? 'POST' : 'GET', m.path, m.body, 20000).then((r) => r || native(m));
    }
    return native(m);
  }
  if (msg.type === 'getContext') return browser.tabs.sendMessage(msg.tabId, { type: 'collect' });
  if (msg.type === 'closePanel') return browser.tabs.sendMessage(msg.tabId, { type: 'close' });
});

// ---------- bridge: jobs from the app ----------
// The app cannot reliably message the extension, so the extension keeps asking it for work. Each
// request is answered at once (see the queue in native()); results go back the same way. Polling never
// starts the app (launch: false): if it is not running, the loop backs off and tries again.
// Status codes of every request each tab makes, kept from the moment its page starts loading, for
// read_network_requests. Keyed by tab id; a tab's list starts over when its top page changes.
// Safari reports nothing for a new tab's first page (loaded over about:blank), only what follows.
const netLog = new Map();
if (browser.webRequest) {
  const MAX = 500;
  const note = (d, rec) => {
    if (d.tabId < 0) return;
    let list = netLog.get(d.tabId);
    if (!list) netLog.set(d.tabId, (list = []));
    list.push(rec);
    if (list.length > MAX) list.splice(0, list.length - MAX);
  };
  const filter = { urls: ['<all_urls>'] };
  try {
    // Safari calls a frame's own page main_frame too, so only the top frame (frameId 0) starts over.
    const top = (d) => d.type === 'main_frame' && (d.frameId === 0 || d.frameId === undefined);
    browser.webRequest.onBeforeRequest.addListener((d) => { if (top(d)) netLog.set(d.tabId, []); }, filter);
    browser.webRequest.onCompleted.addListener((d) => note(d, { url: d.url, method: d.method, status: d.statusCode, type: d.type, frameId: d.frameId }), filter);
    browser.webRequest.onErrorOccurred.addListener((d) => note(d, { url: d.url, method: d.method, error: d.error || 'failed', type: d.type, frameId: d.frameId }), filter);
  } catch (e) { setTimeout(() => noteError('webRequest: ' + e), 0); }
  browser.tabs.onRemoved.addListener((id) => netLog.delete(id));
}

const OPS = {
  // Opens a tab. Returns the extension's ids for it, and its 0-based index in its window.
  async newTab({ url, active, windowId }) {
    const opts = { url: url || 'about:blank', active: active !== false };
    if (Number.isInteger(windowId)) opts.windowId = windowId;
    const tab = await browser.tabs.create(opts);
    // Claude opens its tabs in the window you chat from: the panel goes with them, so it is there
    // when you switch to one, as Claude in Chrome's panel is beside its tab group.
    try {
      const siblings = await browser.tabs.query({ windowId: tab.windowId });
      if (siblings.some((t) => t.id !== tab.id && panelTabs.has(t.id))) panelTabs.add(tab.id);
    } catch (e) {}
    return { tabId: tab.id, windowId: tab.windowId, index: tab.index, url: tab.url || opts.url };
  },
  // Test op (stage 1 spike): tries each way of running code in the page's own (MAIN) world and
  // reports what each could see. window.__pageMark is set by the test in the page's world, and
  // window.__isoMark in the extension's isolated world: MAIN-world code must see only the first.
  async probeMain({ tabId, global = '__pageMark' }) {
    const out = {};
    // pageGlobal: a variable the page's own scripts define (e.g. "mw" on Wikipedia).
    const see = (name) => ({
      pageGlobal: typeof window[name],
      isoMark: window.__isoMark === undefined ? null : window.__isoMark,
      hasBrowser: typeof browser !== 'undefined'
    });
    const attempt = async (name, fn) => {
      const t0 = Date.now();
      const limit = new Promise((_, no) => setTimeout(() => no(new Error('no answer in 5 s')), 5000));
      try { out[name] = { value: await Promise.race([fn(), limit]) }; } catch (e) { out[name] = { error: String((e && e.message) || e) }; }
      out[name].ms = Date.now() - t0;
    };
    await attempt('isolatedMark', async () => (await browser.tabs.executeScript(tabId, { code: 'window.__isoMark = "iso"; true' }))[0]);
    out.hasScriptingApi = !!browser.scripting;
    await attempt('scriptingMain', async () => {
      if (!browser.scripting) throw new Error('no browser.scripting');
      const [r] = await browser.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: see, args: [global] });
      return r && r.result;
    });
    await attempt('scriptingIsolated', async () => {
      if (!browser.scripting) throw new Error('no browser.scripting');
      const [r] = await browser.scripting.executeScript({ target: { tabId }, func: see, args: [global] });
      return r && r.result;
    });
    // Classic fallback: an isolated content script adds a <script> to the page and reads back
    // what it saw through a DOM attribute. Inline text first, then a src from the extension.
    const viaTag = (kind) => browser.tabs.executeScript(tabId, { code: `(async () => {
      const root = document.documentElement, key = 'data-safari-app-probe';
      root.removeAttribute(key);
      const s = document.createElement('script');
      ${kind === 'inline'
        ? `s.textContent = 'document.documentElement.setAttribute(' + JSON.stringify(key) + ', JSON.stringify((' + ${JSON.stringify(String(see))} + ')(' + ${JSON.stringify(JSON.stringify(global))} + ')))';`
        : `s.src = ${JSON.stringify(browser.runtime.getURL('probe-main.js'))}; s.dataset.global = ${JSON.stringify(global)};`}
      const loaded = new Promise((r) => { s.onload = () => r('load'); s.onerror = () => r('error'); setTimeout(() => r('timeout'), 1500); });
      (document.head || root).appendChild(s);
      const how = ${kind === 'inline' ? "'inline'" : 'await loaded'};
      s.remove();
      const v = root.getAttribute(key); root.removeAttribute(key);
      return { how, saw: v ? JSON.parse(v) : null };
    })()` }).then((r) => r[0]);
    await attempt('inlineTag', () => viaTag('inline'));
    await attempt('srcTag', () => viaTag('src'));
    return out;
  },
  // Test op: what Safari says the extension may access, and the tab's state.
  async access({ tabId }) {
    const tab = await browser.tabs.get(tabId);
    const all = await browser.permissions.getAll();
    let origin = null, allowed = null;
    try { origin = new URL(tab.url).origin + '/*'; allowed = await browser.permissions.contains({ origins: [origin] }); } catch (e) { allowed = String(e); }
    return { url: tab.url, status: tab.status, origin, allowed, granted: all };
  },
  // Runs source text in a tab and returns its value as a string. world 'MAIN' evaluates it in the
  // page's own world (subject to the page's eval policy); 'ISOLATED' runs it in the extension's world.
  async evalIn({ tabId, source, world = 'MAIN' }) {
    if (world === 'ISOLATED') {
      const [v] = await browser.tabs.executeScript(tabId, { code: source });
      return { v: v === undefined || v === null ? null : String(v) };
    }
    const [r] = await browser.scripting.executeScript({
      target: { tabId }, world: 'MAIN', args: [source],
      func: (src) => {
        try { const v = (0, eval)(src); return { v: v === undefined || v === null ? null : String(v) }; }
        catch (e) { return { e: String((e && e.message) || e), name: e && e.name }; }
      }
    });
    return r && r.result;
  },
  // ----- windows and tabs, addressed as the engine does: a window id and a 1-based tab index -----
  async newWindow({ width = 1280, height = 900, x = -1, y = -1 }) {
    const opts = { url: 'about:blank', width, height, focused: false };
    if (x >= 0 && y >= 0) { opts.left = x; opts.top = y; }
    const w = await browser.windows.create(opts);
    return { windowId: w.id };
  },
  async raise({ windowId }) { await browser.windows.update(windowId, { focused: true }); return true; },
  async windowBounds({ windowId, width, height }) {
    if (width && height) await browser.windows.update(windowId, { width, height });
    const w = await browser.windows.get(windowId);
    return { x: w.left, y: w.top, width: w.width, height: w.height };
  },
  // The window and place of a tab the panel is in, so Claude can work in that window.
  async tabById({ tabId }) {
    const t = await browser.tabs.get(tabId);
    return { windowId: t.windowId, index: t.index + 1, url: t.url || '', title: t.title || '' };
  },
  async listTabs({ windowId }) {
    const tabs = await windowTabs(windowId);
    if (!tabs) return null;
    tabs.sort((a, b) => a.index - b.index);
    const cur = tabs.find((t) => t.active);
    return { current: cur ? cur.index + 1 : 1, tabs: tabs.map((t) => ({ index: t.index + 1, url: t.url || '', title: t.title || '' })) };
  },
  async allTabs() {
    const wins = await browser.windows.getAll({ populate: true, windowTypes: ['normal'] });
    wins.sort((a, b) => (b.focused ? 1 : 0) - (a.focused ? 1 : 0));
    return wins.map((w) => {
      const tabs = (w.tabs || []).slice().sort((a, b) => a.index - b.index);
      const cur = tabs.find((t) => t.active);
      return { windowId: w.id, current: cur ? cur.index + 1 : 1, tabs: tabs.map((t) => ({ index: t.index + 1, url: t.url || '', title: t.title || '', tab: t.id })) };
    });
  },
  async closeTab({ windowId, index }) { await browser.tabs.remove((await tabAt(windowId, index)).id); return true; },
  async setURL({ windowId, index, url }) { await browser.tabs.update((await tabAt(windowId, index)).id, { url }); return true; },
  async capture({ windowId }) {
    try {
      const url = await Promise.race([browser.tabs.captureVisibleTab(windowId, { format: 'png' }), sleep(8000).then(() => null)]);
      return url ? { url } : { detail: 'Safari did not answer in 8 s. If this site is not allowed yet, allow it first' };
    }
    catch (e) { return { detail: String((e && e.message) || e) }; }
  },
  async showTab({ windowId, index }) { await browser.tabs.update((await tabAt(windowId, index)).id, { active: true }); return true; },
  // Runs source text in the tab's top frame, in this extension's isolated world: it shares the page's
  // DOM, and pages' content security policies do not apply to it (they block eval in the page's own
  // world). Console, network and dialogs come from the page-world hooks (hooks.js). Returns the
  // result as a string, or a { code } the engine turns into the same errors as AppleScript's.
  async run({ windowId, index, source, expectCount = 0, allFrames = false }) {
    const tabs = await windowTabs(windowId);
    if (!tabs) return { code: 'NOWINDOW' };
    if ((expectCount > 0 && tabs.length !== expectCount) || index > tabs.length) return { code: 'COUNT' };
    const tab = tabs.find((t) => t.index === index - 1);
    // Safari hides the address and title of a page on a site this extension is not allowed on.
    if (!tab.url) return { code: tab.status === 'loading' ? 'NOVALUE' : 'HIDDEN' };
    if (!/^(https?|file):/i.test(tab.url)) return { code: 'NOVALUE' };
    if (!(await canReach(tab))) return { code: 'NOACCESS', host: new URL(tab.url).host };
    let out;
    // Every frame at once: the answer is the list of each frame's value. A frame from a site this
    // extension may not touch can leave that call waiting, so after 5 s settle for the top frame.
    if (allFrames) {
      const all = await Promise.race([browser.tabs.executeScript(tab.id, { code: source, allFrames: true }).catch(() => null), sleep(5000).then(() => null)]);
      if (all) return { value: JSON.stringify(all.map((v) => (v === undefined ? null : v))) };
    }
    // A page in the middle of being replaced can leave a script unanswered; give up after 15 s and
    // let the engine try again, as it does when AppleScript finds no page.
    try { out = await Promise.race([browser.tabs.executeScript(tab.id, { code: source }), sleep(15000).then(() => 'timeout')]); }
    catch (e) { return { code: 'NOVALUE', detail: String((e && e.message) || e) }; }
    if (out === 'timeout') return { code: 'NOVALUE', detail: 'no answer in 15 s' };
    const v = out && out[0];
    if (allFrames) return { value: JSON.stringify([v === undefined ? null : v]), topOnly: true };
    if (v === undefined || v === null) return { code: 'NOVALUE' };
    return { value: typeof v === 'string' ? v : JSON.stringify(v) };
  },
  // Runs javascript_tool code in the page's own (MAIN) world, so it sees the page's variables and
  // its console and fetch go through the page-world hooks. source is an expression (usually an async
  // function call); its value is awaited and turned into text here, since DOM nodes and functions
  // cannot be sent back. Returns { value }, { error } when the code threw, or { blocked } when the
  // page's content security policy forbids eval (the engine then runs it in the isolated world).
  async runMain({ windowId, index, source }) {
    const tab = await tabAt(windowId, index);
    // Safari hides the address and title of a page on a site this extension is not allowed on.
    if (!tab.url) return { code: tab.status === 'loading' ? 'NOVALUE' : 'HIDDEN' };
    if (!/^(https?|file):/i.test(tab.url)) return { code: 'NOVALUE' };
    if (!(await canReach(tab))) return { code: 'NOACCESS', host: new URL(tab.url).host };
    const [r] = await browser.scripting.executeScript({
      target: { tabId: tab.id }, world: 'MAIN', args: [source],
      func: async (src) => {
        const show = (v) => {
          if (v === undefined) return 'undefined';
          if (typeof v === 'string') return v;
          if (typeof v === 'function') return String(v).slice(0, 2000);
          if (typeof Element !== 'undefined' && v instanceof Element) return v.outerHTML.slice(0, 5000);
          try { const j = JSON.stringify(v, null, 2); if (j !== undefined) return j.length > 50000 ? j.slice(0, 50000) + '\n... (truncated)' : j; } catch (e) {}
          return String(v);
        };
        let p;
        try { p = (0, eval)(src); } catch (e) {
          const msg = String((e && e.message) || e);
          if (e && e.name === 'EvalError' && /unsafe-eval|Content Security Policy/i.test(msg)) return { blocked: msg };
          return { error: (e && e.name ? e.name + ': ' : '') + msg };
        }
        try { return { value: show(await p) }; } catch (e) {
          return { error: e instanceof Error ? (e.name || 'Error') + ': ' + e.message : show(e) };
        }
      }
    });
    return (r && r.result) || { code: 'NOVALUE' };
  },
  // The requests a tab has made since its page started loading, with their status codes (see
  // netLog above). The page's own records have no status for requests made before its script ran.
  async netLog({ windowId, index, clear = false }) {
    const tabs = await windowTabs(windowId);
    if (!tabs) return { code: 'NOWINDOW' };
    const tab = tabs.find((t) => t.index === index - 1);
    if (!tab) return { code: 'COUNT' };
    const list = netLog.get(tab.id) || [];
    if (clear) netLog.set(tab.id, []);
    return { requests: list, watching: Boolean(browser.webRequest) };
  },
  // Opened from the app: the panel in the front window's tab. A page that cannot hold it (Safari's
  // start page, or a site the extension is not allowed on) gets it once a web page loads there.
  async openPanel({ windowId, index } = {}) {
    const [tab] = Number.isInteger(windowId) ? [await tabAt(windowId, index)] : await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab) return { opened: false, reason: 'NO_TAB' };
    try {
      if (isStartPage(tab.url)) throw new Error('start page');
      await openPanel(tab.id, false, true);
      return { opened: true };
    } catch (e) {
      // Safari's own pages: the chat is in the toolbar button's popup there. Open it if Safari lets
      // us; the panel opens by itself once a web page loads in this tab.
      panelTabs.add(tab.id);
      let popup = false;
      try { setPopupFor(tab); if (toolbarButton.openPopup) { await toolbarButton.openPopup(); popup = true; } } catch (err) {}
      return { opened: popup, popup, pending: true };
    }
  },
  // Real key presses (see src/keys.js) go to the front tab of Safari's front window: is that this tab?
  async keyTarget({ windowId, index }) {
    const w = await browser.windows.getLastFocused();
    const t = await tabAt(windowId, index);
    return { ok: !!(w && w.id === windowId && t.active) };
  },
  async ping() { const m = browser.runtime.getManifest(); return { pong: true, version: m.version, manifest: m.manifest_version }; }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The tab at a 1-based index in a window.
// A window's tabs, or null only when the window is really gone. Safari now and then answers a
// query with nothing (or an error) for a window that is open; one such answer used to make the
// engine give up its window for good.
async function windowTabs(windowId) {
  // tabs.query({ windowId }) can answer with nothing for a window that is open (seen for many
  // seconds after a tab leaves an error page), so a window's tabs come from the list of all
  // windows, as allTabs gets them. Only a window missing from that list for 2 s counts as closed.
  const until = Date.now() + 2000;
  for (;;) {
    try {
      const wins = await browser.windows.getAll({ populate: true, windowTypes: ['normal'] });
      const w = wins.find((x) => x.id === windowId);
      if (w && w.tabs && w.tabs.length) return w.tabs;
    } catch (e) {}
    try {
      const tabs = await browser.tabs.query({ windowId });
      if (tabs.length) return tabs;
    } catch (e) {}
    if (Date.now() > until) return null;
    await sleep(250);
  }
}

async function tabAt(windowId, index) {
  const tabs = (await windowTabs(windowId)) || [];
  const tab = tabs.find((t) => t.index === index - 1);
  if (!tab) throw new Error(`There is no tab ${index} in that window.`);
  return tab;
}

// Whether the user has let this extension act on url's site. Safari grants access one site at a
// time, and on a site not yet allowed it leaves scripts waiting instead of failing, so ask first.
// Whether a script can run in the tab now. The permission list is not enough: Safari can list a
// site it has not been allowed on, and then leaves scripts there waiting forever. So a one-line
// script that runs at once on any page must answer within 1.5 s. A page still loading gets the
// benefit of the doubt (the real script has its own time limit).
async function canReach(tab) {
  if (!(await allowedOn(tab.url))) return false;
  const probe = () => Promise.race([
    browser.tabs.executeScript(tab.id, { code: '1', runAt: 'document_start' }).then(() => 'ok', () => 'error'),
    sleep(1500).then(() => 'timeout')
  ]);
  if ((await probe()) !== 'timeout') return true;   // an error here is the real script's to report
  // No answer. A page still loading may just be busy: wait (up to 10 s) for it to finish, then ask
  // once more. A finished page that does not answer has not been allowed.
  const until = Date.now() + 10000;
  for (;;) {
    let now = null;
    try { now = await Promise.race([browser.tabs.get(tab.id), sleep(1000).then(() => null)]); } catch (e) {}
    if (!now || now.status !== 'loading' || Date.now() > until) break;
    await sleep(250);
  }
  return (await probe()) !== 'timeout';
}

async function allowedOn(url) {
  let host;
  try { host = new URL(url).hostname; } catch (e) { return false; }
  let all;
  try { all = await Promise.race([browser.permissions.getAll(), sleep(2000).then(() => null)]); } catch (e) { all = null; }
  if (!all) return false;
  return (all.origins || []).some((o) => {
    if (o === '<all_urls>' || o === '*://*/*') return true;
    const m = o.match(/^[^:]+:\/\/(\*\.)?([^/]+)\//);
    if (!m) return false;
    return host === m[2] || (!!m[1] && host.endsWith('.' + m[2])) || m[2] === '*';
  });
}

// Page-world capture (hooks.js) in every frame from document_start, so console messages and
// requests made while a page loads are recorded too.
async function registerHooks() {
  if (!browser.scripting || !browser.scripting.registerContentScripts) return;
  try {
    const have = await browser.scripting.getRegisteredContentScripts({ ids: ['safari-app-hooks'] });
    if (have && have.length) return;
  } catch (e) {}
  try {
    await browser.scripting.registerContentScripts([{
      id: 'safari-app-hooks', js: ['hooks.js'], matches: ['<all_urls>'],
      runAt: 'document_start', allFrames: true, world: 'MAIN'
    }]);
  } catch (e) { console.warn('[bridge] could not register page hooks:', String((e && e.message) || e)); }
}
registerHooks();
// Safari now and then loses the answer to a native message; without a time limit the caller
// (the job loop above all) would wait for it forever.
// The direct line: the background script may call the app's server on this Mac itself, which is
// faster and, unlike native messages, never loses answers. The native half says where the server
// is; if a direct call fails (the app restarted, say), the next calls ask again and use native
// messages meanwhile.
let direct = null, directAsked = 0;
async function directServer() {
  if (direct) return direct;
  if (Date.now() - directAsked < 3000) return null;
  directAsked = Date.now();
  try {
    const r = await native({ action: 'server' }, 3000);
    if (r && r.port && r.token) direct = { port: r.port, token: r.token };
  } catch (e) {}
  return direct;
}
async function directCall(method, path, body, ms) {
  const d = await directServer();
  if (!d) return null;
  try {
    const res = await fetch(`http://127.0.0.1:${d.port}${path}`, {
      method, headers: { 'x-chat-token': d.token, 'content-type': 'application/json' },
      body: method === 'POST' ? JSON.stringify(body || {}) : undefined, signal: AbortSignal.timeout(ms)
    });
    if (res.status === 403) { direct = null; return null; }
    return { status: res.status, body: await res.text() };
  } catch (e) {
    if (!(e && e.name === 'TimeoutError')) direct = null;
    if (e && e.name === 'TimeoutError') throw new Error(`No answer from the app in ${ms / 1000} s.`);
    return null;
  }
}
const api = async (method, path, body, ms = 4000) => {
  const r = (await directCall(method, path, body, ms)) || await native({ action: 'api', method, path, body, launch: false }, ms);
  if (!r || r.error) throw new Error((r && r.error) || 'The app did not answer.');
  if (r.status !== 200) throw new Error(`The app answered ${r.status}.`);
  return r.body ? JSON.parse(r.body) : {};
};

async function runJob(job) {
  let result;
  try {
    const op = Object.prototype.hasOwnProperty.call(OPS, job.op) ? OPS[job.op] : null;
    if (!op) throw new Error(`The extension does not support "${job.op}" yet.`);
    // No operation may hold up its caller for long: Safari sometimes leaves a call unanswered.
    const limit = sleep(25000).then(() => { throw new Error(`Safari did not answer "${job.op}" within 25 seconds.`); });
    result = { ok: true, value: await Promise.race([op(job.args || {}), limit]) };
  } catch (e) {
    result = { ok: false, error: String((e && e.message) || e) };
  }
  // The result must arrive: a lost one leaves the engine waiting for nothing. Retry, and note
  // failures so the next poll reports them to the app.
  for (let attempt = 1; attempt <= 6; attempt++) {
    try { await api('POST', '/api/bridge/result', { id: job.id, ...result }); return; }
    catch (e) {
      noteError(`result of job ${job.id} (${job.op}), try ${attempt}: ${String((e && e.message) || e)}`);
      await sleep(250 * attempt);
    }
  }
}

// Recent failures talking to the app, sent along with each poll (see status() in src/bridge.js).
const bridgeErrors = [];
function noteError(text) {
  bridgeErrors.push(new Date().toISOString().slice(11, 19) + ' ' + text.slice(0, 200));
  if (bridgeErrors.length > 8) bridgeErrors.shift();
}
let polling = false;
const seenJobs = new Set();
// Safari runs one copy of this script per Safari profile, and each copy sees only its own
// profile's windows. Every copy tells the app who it is, which windows it has and when its profile
// last had focus, so the app can send each job to the copy that can do it (see src/bridge.js).
const boot = Date.now();
const instance = boot.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
let focusedAt = 0;
async function whoAmI() {
  let windows = [];
  try {
    const wins = await Promise.race([browser.windows.getAll({ windowTypes: ['normal'] }), sleep(1500).then(() => null)]);
    if (wins) {
      windows = wins.map((w) => w.id);
      if (wins.some((w) => w.focused) && !focusedAt) focusedAt = Date.now();
    }
  } catch (e) {}
  return {
    version: browser.runtime.getManifest().version, manifest: browser.runtime.getManifest().manifest_version,
    ops: Object.keys(OPS), boot, instance, windows, focusedAt, errors: bridgeErrors, direct: !!direct
  };
}
// Window changes are reported at once, not on the next poll (which can be 25 s away).
let helloTimer = null;
function hello() {
  clearTimeout(helloTimer);
  helloTimer = setTimeout(async () => {
    try { await api('POST', '/api/bridge/hello', await whoAmI()); } catch (e) {}
  }, 100);
}
browser.windows.onFocusChanged.addListener((id) => { if (id !== browser.windows.WINDOW_ID_NONE) { focusedAt = Date.now(); } hello(); });
browser.windows.onCreated.addListener(hello);
browser.windows.onRemoved.addListener(hello);
// The loop can get stuck: Safari sometimes never settles a native request, and after a long session
// it can stop running this page's timers, so even the time limits do not fire. Each wake checks
// when the loop last went round; a loop stuck for 20 s is replaced, and exits if it ever resumes.
let loopGen = 0, lastTurn = 0;
async function pollJobs() {
  if (polling && Date.now() - lastTurn < 20000) return;
  if (polling) noteError(`poll loop stuck for ${Math.round((Date.now() - lastTurn) / 1000)} s: restarted`);
  polling = true;
  const gen = ++loopGen;
  lastTurn = Date.now();
  const info = async () => encodeURIComponent(JSON.stringify(await whoAmI()));
  let failures = 0;
  for (;;) {
    if (gen !== loopGen) return;
    lastTurn = Date.now();
    try {
      // Short polls: Safari sometimes loses the answer to a native request, and this loop then waits
      // for its time limit before asking again, so a long poll would let jobs stall for half a minute.
      // The same limit ends a poll that a sleep of the Mac cut off.
      // Polls answer at once (they share the queue with the panel's requests, so they must not wait
      // in the app); between empty ones the loop rests briefly.
      // Over the direct line a poll waits in the app for a job. Over native messages it is answered
      // at once (it shares their queue with the panel), and the loop rests briefly between polls.
      const long = !!direct;
      const { job } = await api('GET', `/api/bridge/next?wait=${long ? 8000 : 1}&info=${await info()}`, undefined, long ? 10000 : 3000);
      failures = 0;
      if (!job && !long) await sleep(300);
      // A job can come twice if its acknowledgement was slow; run it once.
      if (job && !seenJobs.has(job.id)) {
        seenJobs.add(job.id);
        if (seenJobs.size > 500) seenJobs.delete(seenJobs.values().next().value);
        api('POST', '/api/bridge/ack', { id: job.id }).catch((e) => noteError(`ack of job ${job.id}: ${String((e && e.message) || e)}`));
        runJob(job);   // keep polling while the job runs
      }
    } catch (e) {
      const msg = String((e && e.message) || e);
      noteError('poll: ' + msg);
      // A lost answer is not the app being away: ask again at once. When the app is away (quit,
      // restarting), keep asking every few seconds, so it is reached soon after it comes back.
      if (/^No answer from the app/.test(msg) && failures === 0) continue;
      failures++;
      await sleep(Math.min(4000, 500 * 2 ** Math.min(failures, 3)));
    }
  }
}
// Safari starts this script only when something wakes it, and may suspend it when idle. Ordinary
// browsing wakes it, and each wake restarts the loop if it is not already running.
browser.runtime.onStartup.addListener(pollJobs);
browser.runtime.onInstalled.addListener(pollJobs);
browser.tabs.onActivated.addListener(() => pollJobs());
browser.tabs.onUpdated.addListener(() => pollJobs());
browser.windows.onFocusChanged.addListener(() => pollJobs());
setInterval(() => pollJobs(), 15000);
pollJobs();
