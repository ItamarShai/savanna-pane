// The toolbar button opens a SAFARI_APP panel on the current page. The panel talks to the
// app through this script and the extension's native half, because Safari does not let a web page,
// or a panel inside one, reach the app's local server directly.
const APP = '{{SAFARI_APP_BUNDLE_ID}}';
const native = (msg) => browser.runtime.sendNativeMessage(APP, msg);
// The extension uses Manifest V2 because only there can Safari keep its background page running
// (persistent: true), which the job bridge needs. These helpers keep the code working under V3 too.
const toolbarButton = browser.action || browser.browserAction;
const injectFunc = (tabId, func, args) => browser.scripting
  ? browser.scripting.executeScript({ target: { tabId }, func, args })
  : browser.tabs.executeScript(tabId, { code: `(${func})(...${JSON.stringify(args)})` });
const injectFile = (tabId, file) => browser.scripting
  ? browser.scripting.executeScript({ target: { tabId }, files: [file] })
  : browser.tabs.executeScript(tabId, { file });

toolbarButton.onClicked.addListener(async (tab) => {
  try {
    await injectFunc(tab.id, (id) => { window.__safariAppTab = id; }, [tab.id]);
    await injectFile(tab.id, 'panel.js');
  } catch (e) {
    // Safari's own pages (start page, settings, PDFs) cannot hold a panel: open the app instead.
    native({ action: 'open' }).catch(() => {});
  }
});

browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg !== 'object') return;
  // Only this extension's own parts can send these: web pages have no access to runtime messages.
  if (!sender || sender.id !== browser.runtime.id) return;
  if (msg.type === 'native') return native(msg.msg);
  if (msg.type === 'getContext') return browser.tabs.sendMessage(msg.tabId, { type: 'collect' });
  if (msg.type === 'closePanel') return browser.tabs.sendMessage(msg.tabId, { type: 'close' });
});

// ---------- bridge: jobs from the app ----------
// The app cannot reliably message the extension, so the extension keeps asking it for work. Each
// request waits up to 25 seconds in the app for a job; results go back the same way. Polling never
// starts the app (launch: false): if it is not running, the loop backs off and tries again.
const OPS = {
  // Opens a tab. Returns the extension's ids for it, and its 0-based index in its window.
  async newTab({ url, active, windowId }) {
    const opts = { url: url || 'about:blank', active: active !== false };
    if (Number.isInteger(windowId)) opts.windowId = windowId;
    const tab = await browser.tabs.create(opts);
    return { tabId: tab.id, windowId: tab.windowId, index: tab.index, url: tab.url || opts.url };
  },
  async ping() { const m = browser.runtime.getManifest(); return { pong: true, version: m.version, manifest: m.manifest_version }; }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, path, body) => {
  const r = await native({ action: 'api', method, path, body, launch: false });
  if (!r || r.error) throw new Error((r && r.error) || 'The app did not answer.');
  if (r.status !== 200) throw new Error(`The app answered ${r.status}.`);
  return r.body ? JSON.parse(r.body) : {};
};

async function runJob(job) {
  let result;
  try {
    const op = Object.prototype.hasOwnProperty.call(OPS, job.op) ? OPS[job.op] : null;
    if (!op) throw new Error(`The extension does not support "${job.op}" yet.`);
    result = { ok: true, value: await op(job.args || {}) };
  } catch (e) {
    result = { ok: false, error: String((e && e.message) || e) };
  }
  await api('POST', '/api/bridge/result', { id: job.id, ...result }).catch(() => {});
}

let polling = false;
async function pollJobs() {
  if (polling) return;
  polling = true;
  const info = encodeURIComponent(JSON.stringify({ version: browser.runtime.getManifest().version, manifest: browser.runtime.getManifest().manifest_version, ops: Object.keys(OPS) }));
  let failures = 0;
  for (;;) {
    try {
      const { job } = await api('GET', `/api/bridge/next?wait=25000&info=${info}`);
      failures = 0;
      if (job) runJob(job);   // keep polling while the job runs
    } catch (e) {
      failures++;
      console.warn('[bridge] poll failed:', String((e && e.message) || e));
      await sleep(Math.min(30000, 1000 * 2 ** Math.min(failures, 5)));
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
pollJobs();
