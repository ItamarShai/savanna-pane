// Page-world capture for the extension transport. The build copies this file into the Safari
// extension as hooks.js, which runs it in the page's own (MAIN) world at document_start, in every
// frame. It is a file, not text to evaluate, so strict content security policies do not block it.
//
// The tools' runtime runs in the extension's isolated world, which shares the page's DOM but not its
// JavaScript objects, so it cannot see the page's console, fetch, XHR or dialogs itself. This script
// wraps those and passes what it sees to the runtime as DOM events carrying JSON strings:
//   page → runtime  '__safariAppHook'  { k: 'log', level, text, ts }
//                                      { k: 'net', id, url, method, type, ts }
//                                      { k: 'netEnd', id, status?, dur, error? }
//                                      { k: 'note', text }
//   runtime → page  '__safariAppCfg'   { app, dialogs }       how to answer alert/confirm/prompt
// Records made before the runtime arrives are kept (up to 500) and sent again when it asks with
// '__safariAppCfg', so load-time logs and requests are not lost.
/* eslint-disable */
(function () {
  if (window.__safariAppHooks) return;
  try { Object.defineProperty(window, '__safariAppHooks', { value: 1, configurable: false, enumerable: false }); } catch (e) { return; }

  var cfg = { app: 'SAFARI_APP', dialogs: 'dismiss' };
  var backlog = [], listening = false, nextId = 1;
  var send = function (rec) {
    if (!listening) { backlog.push(rec); if (backlog.length > 500) backlog.shift(); }
    try { document.dispatchEvent(new CustomEvent('__safariAppHook', { detail: JSON.stringify(rec) })); } catch (e) {}
  };
  document.addEventListener('__safariAppCfg', function (ev) {
    try { var c = JSON.parse(ev.detail); if (c && typeof c === 'object') { if (c.app) cfg.app = c.app; if (c.dialogs) cfg.dialogs = c.dialogs; } } catch (e) {}
    if (!listening) {
      listening = true;
      var old = backlog; backlog = [];
      for (var i = 0; i < old.length; i++) {
        try { document.dispatchEvent(new CustomEvent('__safariAppHook', { detail: JSON.stringify(old[i]) })); } catch (e) {}
      }
    }
  });

  function str(a) {
    if (typeof a === 'string') return a;
    if (a instanceof Error) return a.stack || (a.name + ': ' + a.message);
    if (a instanceof Element) return '<' + a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + '>';
    try { var s = JSON.stringify(a); if (s !== undefined) return s.length > 2000 ? s.slice(0, 2000) + '...' : s; } catch (e) {}
    try { return String(a); } catch (e) { return '[unprintable]'; }
  }
  function log(level, text) { send({ k: 'log', level: level, text: text, ts: Date.now() }); }

  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    var orig = console[level];
    if (typeof orig !== 'function') return;
    console[level] = function () {
      try { log(level, Array.prototype.map.call(arguments, str).join(' ')); } catch (e) {}
      return orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function (ev) {
    if (ev && ev.message) log('exception', ev.message + (ev.filename ? ' (' + ev.filename + ':' + ev.lineno + ':' + ev.colno + ')' : ''));
    else if (ev && ev.target && ev.target !== window && (ev.target.src || ev.target.href)) log('error', 'Failed to load resource: ' + (ev.target.src || ev.target.href));
  }, true);
  window.addEventListener('unhandledrejection', function (ev) { log('exception', 'Unhandled promise rejection: ' + str(ev.reason)); });

  function abs(u) { try { return new URL(u, location.href).href; } catch (e) { return String(u); } }
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var id = 0, t0 = performance.now();
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || String(input);
        var method = (init && init.method) || (input && input.method) || 'GET';
        id = nextId++;
        send({ k: 'net', id: id, url: abs(url), method: String(method).toUpperCase(), type: 'fetch', ts: Date.now() });
      } catch (e) {}
      var p = origFetch.apply(this, arguments);
      if (id) p.then(function (r) { send({ k: 'netEnd', id: id, status: r.status, dur: Math.round(performance.now() - t0) }); },
                     function (e) { send({ k: 'netEnd', id: id, error: str(e), dur: Math.round(performance.now() - t0) }); });
      return p;
    };
  }
  if (typeof XMLHttpRequest !== 'undefined') {
    var xo = XMLHttpRequest.prototype.open, xs = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      try { this.__safariAppReq = { url: abs(url), method: String(method).toUpperCase() }; } catch (e) {}
      return xo.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var req = this.__safariAppReq, x = this;
      if (req) {
        var id = nextId++, t0 = performance.now();
        send({ k: 'net', id: id, url: req.url, method: req.method, type: 'xhr', ts: Date.now() });
        x.addEventListener('loadend', function () {
          send(x.status ? { k: 'netEnd', id: id, status: x.status, dur: Math.round(performance.now() - t0) }
                        : { k: 'netEnd', id: id, status: 0, error: 'failed', dur: Math.round(performance.now() - t0) });
        });
      }
      return xs.apply(this, arguments);
    };
  }

  // Blocking dialogs would stall the tools, so they are answered automatically, as with AppleScript.
  function stub(kind, pick) {
    return function (msg) {
      var answer = pick();
      var text = '[' + cfg.app + '] ' + kind + '(' + JSON.stringify(msg === undefined ? '' : String(msg)) + ') was answered automatically with ' + JSON.stringify(answer);
      log('warn', text);
      send({ k: 'note', text: text });
      return answer;
    };
  }
  try {
    window.alert = stub('alert', function () { return undefined; });
    window.confirm = stub('confirm', function () { return cfg.dialogs === 'accept'; });
    window.prompt = stub('prompt', function () { return cfg.dialogs === 'accept' ? '' : null; });
  } catch (e) {}
})();
