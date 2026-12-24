// Lets the chat page run inside the Safari panel. Requests go through the extension to the app;
// events are fetched by polling, since the panel cannot hold a connection to the app open.
(() => {
  const tabId = Number((location.hash.match(/tab=(\d+)/) || [])[1]);
  // Gives up after a while, so the panel can say what is wrong instead of waiting forever.
  const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what)), ms))]);
  // Talk to the extension's native half directly; fall back to going through the background script.
  const relay = async (msg) => {
    const ms = msg.launch === false ? 8000 : 30000;
    const late = '{{SAFARI_APP}} did not answer. Open it from your Applications folder, then close and reopen this panel.';
    try {
      if (browser.runtime.sendNativeMessage) return await within(browser.runtime.sendNativeMessage('{{SAFARI_APP_BUNDLE_ID}}', msg), ms, late);
    } catch (e) {
      if (String(e && e.message) === late) throw e;
    }
    return within(browser.runtime.sendMessage({ type: 'native', msg }), ms, late);
  };
  async function api(path, body, { launch = true } = {}) {
    const r = await relay({ action: 'api', method: body === undefined ? 'GET' : 'POST', path, body, launch });
    if (!r) throw new Error('{{SAFARI_APP}} did not answer.');
    if (r.error) throw new Error(r.error);
    const j = r.body ? JSON.parse(r.body) : {};
    if (r.status >= 400) throw new Error(j.error || 'Request failed');
    return j;
  }
  let kick = null, paused = false, asked = 0;
  const waiting = {};
  // Ask the page the panel sits on for its address, title, selection and text, over the direct line.
  const askPage = () => new Promise((ok, no) => {
    const id = ++asked;
    waiting[id] = ok;
    window.parent.postMessage({ safariApp: 'context', id }, '*');
    setTimeout(() => { if (waiting[id]) { delete waiting[id]; no(new Error('This page cannot be read.')); } }, 3000);
  });
  // The panel's frame tells us when it is hidden, so a hidden panel stops checking for news.
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || typeof e.data.safariApp !== 'string') return;
    if (e.data.safariApp === 'context-reply') { const done = waiting[e.data.id]; delete waiting[e.data.id]; if (done) done(e.data.ctx); return; }
    if (e.data.safariApp !== 'shown' && e.data.safariApp !== 'hidden') return;
    paused = e.data.safariApp === 'hidden';
    if (!paused && kick) kick();
  });
  window.SafariAppTransport = {
    sidebar: true,
    api,
    subscribe(handle) {
      // Short polls, often while Claude is working. (Holding a poll open in the app loses replies:
      // Safari drops some answers when two long native requests overlap, and the job bridge
      // already holds one.) One poll at a time; events already shown are skipped.
      let since = 0, epoch = 0, busy = false, timer = null, inFlight = false, again = false;
      const tick = async () => {
        clearTimeout(timer);
        if (paused) return;
        if (inFlight) { again = true; return; }
        inFlight = true;
        let wait;
        try {
          // Never starts the app: if you quit it, it stays quit until you send something.
          const p = await api(`/api/poll?since=${since}&epoch=${epoch}`, undefined, { launch: false });
          if (p.replay) handle({ type: 'replay', events: p.events, busy: p.busy });
          else p.events.forEach((ev) => { if (ev.seq > since) handle(ev); });
          since = p.last; epoch = p.epoch; busy = p.busy;
          wait = busy ? 200 : 2500;
        } catch (e) {
          busy = false;
          wait = 2500;
        }
        inFlight = false;
        timer = setTimeout(tick, again ? 0 : wait);
        again = false;
      };
      kick = tick;
      tick();
    },
    kick() { if (kick) setTimeout(kick, 150); },
    getContext() {
      // The direct line to the page first; the background script as a fallback.
      return askPage().catch(() => within(browser.runtime.sendMessage({ type: 'getContext', tabId }), 3000, 'This page cannot be read.')).then((c) => {
        if (!c || !c.url) throw new Error('This page cannot be read.');
        return c;
      });
    },
    close() {
      window.parent.postMessage({ safariApp: 'close' }, '*');
      try { browser.runtime.sendMessage({ type: 'closePanel', tabId }).catch(() => {}); } catch (e) {}
    },
    openApp() { relay({ action: 'open' }).catch(() => {}); }
  };
})();
