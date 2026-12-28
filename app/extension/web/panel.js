// Runs in the page when the toolbar button is clicked, and again after each page load in a tab whose
// panel is open: shows or hides the SAFARI_APP panel, docked at the right edge like a browser side
// panel, and reads the page for it. The page's own scripts cannot see the panel or this code.
(() => {
  if (window.__safariAppPanel) {
    if (window.__safariAppShow) { delete window.__safariAppShow; window.__safariAppPanel.open(); } else window.__safariAppPanel.toggle();
    return;
  }
  delete window.__safariAppShow;
  const tabId = window.__safariAppTab;
  // Set by the background script when it reopens the panel after a page load.
  const reopening = window.__safariAppReopen === true;
  // The width is the user's: dragged on the left edge, kept in the extension's storage so every page
  // and tab gets the same, between MIN and MAX_SHARE of the window.
  const MIN = 300, MAX_SHARE = 0.7;
  let width = 400;
  const clamp = (w) => Math.round(Math.max(MIN, Math.min(w, window.innerWidth * MAX_SHARE)));
  const host = document.createElement('div');
  host.style.cssText = 'all: initial; position: fixed; top: 0; right: 0; bottom: 0; width: ' + width + 'px; ' +
    'max-width: 100vw; z-index: 2147483647; background: #faf9f5; ' +
    'border-left: 1px solid rgba(0, 0, 0, 0.12); box-shadow: -2px 0 12px rgba(0, 0, 0, 0.06);';
  const root = host.attachShadow({ mode: 'closed' });
  const frame = document.createElement('iframe');
  // A fresh copy each time: Safari otherwise keeps showing the panel from before an update.
  frame.src = browser.runtime.getURL('sidebar.html') + '?v=' + Date.now() + '#tab=' + tabId;
  frame.title = '{{SAFARI_APP}}';
  frame.style.cssText = 'border: 0; width: 100%; height: 100%; display: block;';
  root.appendChild(frame);

  // The resize handle: a thin strip on the panel's left edge. While dragging, a cover over the
  // whole window keeps the mouse from being swallowed by the panel's frame or the page.
  const grip = document.createElement('div');
  grip.title = 'Drag to resize';
  grip.style.cssText = 'position: absolute; top: 0; bottom: 0; left: -4px; width: 8px; cursor: col-resize; z-index: 1;';
  const cover = document.createElement('div');
  cover.style.cssText = 'position: fixed; inset: 0; cursor: col-resize; display: none; z-index: 2;';
  root.appendChild(grip);
  root.appendChild(cover);
  const setWidth = (w) => { width = clamp(w); host.style.width = width + 'px'; if (host.style.display !== 'none') dock(true); };
  grip.addEventListener('mousedown', (e) => {
    e.preventDefault();
    cover.style.display = 'block';
    const move = (ev) => setWidth(window.innerWidth - ev.clientX);
    const up = () => {
      cover.style.display = 'none';
      window.removeEventListener('mousemove', move, true);
      window.removeEventListener('mouseup', up, true);
      try { browser.storage.local.set({ panelWidth: width }); } catch (err) {}
    };
    window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true);
  });
  grip.addEventListener('dblclick', () => { setWidth(400); try { browser.storage.local.set({ panelWidth: width }); } catch (err) {} });
  document.documentElement.appendChild(host);

  // Docking: narrow the page by the panel's width so the panel sits beside it instead of covering
  // it. The margins pin the narrowed page to the left: on right-to-left pages (Hebrew, Arabic) CSS
  // would otherwise put it on the right, under the panel. The page's own inline values are put back
  // when the panel closes. Fixed-position parts of some pages (headers, chat bubbles) may still reach
  // under the panel.
  const html = document.documentElement;
  const docked = { 'width': null, 'margin-left': '0', 'margin-right': 'auto' };
  const saved = {};
  for (const p in docked) saved[p] = [html.style.getPropertyValue(p), html.style.getPropertyPriority(p)];
  const dock = (on) => {
    docked.width = 'calc(100% - ' + width + 'px)';
    for (const p in docked) {
      if (on && window.innerWidth > width + 320) html.style.setProperty(p, docked[p], 'important');
      else if (saved[p][0]) html.style.setProperty(p, saved[p][0], saved[p][1]);
      else html.style.removeProperty(p);
    }
  };

  // The page's address, title, highlighted text and main text, read fresh each time.
  function collect() {
    const sel = String(window.getSelection ? window.getSelection() : '').trim();
    const main = document.querySelector('article, main, [role=main]') || document.body;
    const text = ((main && main.innerText) || '').replace(/\n{3,}/g, '\n\n').trim();
    return { url: location.href, title: document.title, selection: sel.slice(0, 10000), text: text.slice(0, 40000) };
  }
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'collect') return Promise.resolve(collect());
    if (msg.type === 'close') { show(false); return Promise.resolve(true); }
  });
  const show = (on) => {
    host.style.display = on ? '' : 'none';
    dock(on);
    // Tells the background script whether to bring the panel back after the next page load.
    try { browser.runtime.sendMessage({ type: 'panelState', open: on }).catch(() => {}); } catch (e) {}
    try { frame.contentWindow.postMessage({ safariApp: on ? 'shown' : 'hidden' }, '*'); } catch (e) {}
  };
  window.__safariAppPanel = { toggle() { show(host.style.display === 'none'); }, open() { if (host.style.display === 'none') show(true); } };
  show(true);
  if (reopening) delete window.__safariAppReopen;
  window.addEventListener('resize', () => setWidth(width));
  try { browser.storage.local.get('panelWidth').then((r) => { if (r && r.panelWidth) setWidth(r.panelWidth); }).catch(() => {}); } catch (e) {}

  // The direct line from the panel's frame: close it, or read the page for it. Only messages that
  // really come from our own frame count; the page cannot pose as it.
  const panelOrigin = new URL(browser.runtime.getURL('')).origin;
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data || typeof e.data.safariApp !== 'string') return;
    if (e.data.safariApp === 'close') show(false);
    if (e.data.safariApp === 'context') {
      frame.contentWindow.postMessage({ safariApp: 'context-reply', id: e.data.id, ctx: collect() }, panelOrigin);
    }
  });
})();
