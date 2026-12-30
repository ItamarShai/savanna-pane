// The chat page's script. The same file runs in the app window, in the browser, and in the
// Safari sidebar, where window.SafariAppTransport carries requests through the extension.
(function () {
  var token = new URLSearchParams(location.search).get('t') || '';
  // In the Safari sidebar, the extension provides this. Elsewhere the page talks to its server directly.
  var T = window.SafariAppTransport || null;
  var sidebar = !!(T && T.sidebar);
  if (sidebar) { document.body.classList.add('sidebar'); document.getElementById('title').textContent = '{{SAFARI_APP}}'; }
  var $ = function (id) { return document.getElementById(id); };
  var log = $('log'), input = $('input');
  var current = null, steps = null, text = '', busy = false, stepEls = {};

  function api(path, body) {
    if (T) return T.api(path, body);
    return fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-chat-token': token, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Request failed'); return j; }); });
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; }
  function atBottom() { return log.scrollHeight - log.scrollTop - log.clientHeight < 80; }
  function add(node) { var stick = atBottom(); $('empty').hidden = true; log.appendChild(node); if (stick) log.scrollTop = log.scrollHeight; return node; }

  // A small, safe Markdown subset: everything is escaped first, then a few patterns become tags.
  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }
  // A table row's cells, without the outer pipes; "\|" stays in the cell as a pipe.
  function cells(l) {
    return l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(function (c) { return c.replace(/\\\|/g, '|').trim(); });
  }
  function render(md) {
    var out = [], lines = md.split('\n'), i = 0, para = [], list = null;
    function flush() {
      if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; }
      if (list) { out.push('<' + list.tag + (list.start > 1 ? ' start="' + list.start + '"' : '') + '>' + list.items.map(function (x) { return '<li>' + inline(x) + '</li>'; }).join('') + '</' + list.tag + '>'); list = null; }
    }
    for (; i < lines.length; i++) {
      var line = lines[i];
      if (/^```/.test(line)) {
        flush();
        var code = [];
        for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
        out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }
      var m;
      if (!line.trim()) { flush(); continue; }
      // A table: a row of cells, then a line of dashes, then more rows. It scrolls sideways when wide.
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(lines[i + 1])) {
        flush();
        var aligns = cells(lines[i + 1]).map(function (c) { return /^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''; });
        var row = function (tag, l) {
          return '<tr>' + cells(l).map(function (c, k) { return '<' + tag + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(c) + '</' + tag + '>'; }).join('') + '</tr>';
        };
        var head = row('th', line), body = [];
        for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) body.push(row('td', lines[i]));
        i--;
        out.push('<div class="table"><table><thead>' + head + '</thead><tbody>' + body.join('') + '</tbody></table></div>');
        continue;
      }
      if ((m = line.match(/^#{1,6}\s+(.*)$/))) { flush(); out.push('<h3>' + inline(m[1]) + '</h3>'); continue; }
      if ((m = line.match(/^\s*[-*]\s+(.*)$/))) { if (para.length || (list && list.tag !== 'ul')) flush(); list = list || { tag: 'ul', items: [] }; list.items.push(m[1]); continue; }
      if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { if (para.length || (list && list.tag !== 'ol')) flush(); list = list || { tag: 'ol', items: [], start: parseInt(line, 10) || 1 }; list.items.push(m[1]); continue; }
      if (list) flush();
      para.push(line.trim());
    }
    flush();
    return out.join('');
  }

  // ----- smooth reveal -----
  // Text arrives in bursts. It is held in `queued` and revealed a few characters per frame, faster
  // when more is waiting, so it reads as steady writing. Finished paragraphs are drawn once; only
  // the paragraph still being written is redrawn.
  var queued = '', frame = 0, instant = false, doneLen = 0, doneEl = null, liveEl = null;
  // How often text arrives, smoothed: the reveal spreads each burst over about that long, so it
  // keeps moving between bursts instead of catching up and stopping.
  var lastArrival = 0, gap = 250, speed = 0.06;
  function arrived() {
    var now = Date.now();
    if (lastArrival && now - lastArrival < 3000) gap = gap * 0.7 + (now - lastArrival) * 0.3;
    lastArrival = now;
    // A steady speed that shows what is waiting over a little longer than the gap between bursts
    // (0.4 to 1.2 s), between 50 and 150 characters a second; faster only when a lot is waiting.
    speed = Math.max(0.05, queued.length / Math.min(1200, Math.max(400, gap * 1.5)));
    if (queued.length < 500) speed = Math.min(speed, 0.15);
  }
  function startReply() {
    current = add(el('div', 'msg claude'));
    doneEl = current.appendChild(el('div', 'blocks'));
    liveEl = current.appendChild(el('div', 'blocks'));
    doneLen = 0; steps = null;
  }
  // Where the finished part of the text ends: the last blank line outside a code block.
  function boundary(t) {
    var at = 0, re = /\n\s*\n/g, m;
    while ((m = re.exec(t))) {
      var before = t.slice(0, m.index);
      if ((before.match(/^```/gm) || []).length % 2 === 0) at = m.index + m[0].length;
    }
    return at;
  }
  function paint() {
    if (!current) return;
    var stick = atBottom();
    var b = boundary(text);
    if (b > doneLen) { doneEl.insertAdjacentHTML('beforeend', render(text.slice(doneLen, b))); doneLen = b; }
    liveEl.innerHTML = render(text.slice(doneLen));
    if (stick) log.scrollTop = log.scrollHeight;
  }
  var lastStep = 0, carry = 0;
  function step(now) {
    frame = 0;
    if (!queued) { lastStep = 0; return; }
    var dt = lastStep ? Math.min(100, now - lastStep) : 16;
    lastStep = now;
    carry += speed * dt;
    var n = Math.floor(carry);
    if (n < 1) { frame = requestAnimationFrame(step); return; }
    carry -= n;
    // Do not stop in the middle of a word when the word end is close.
    var sp = queued.slice(n, n + 8).search(/\s/);
    if (sp >= 0 && sp + n < queued.length) { n += sp; carry -= sp; }   // borrowed from the next frames
    text += queued.slice(0, n);
    queued = queued.slice(n);
    paint();
    if (queued) frame = requestAnimationFrame(step); else lastStep = 0;
  }
  // Shows everything still held back, at once: before anything else is added to the log.
  function flushText() {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    lastStep = 0; carry = 0;
    if (queued) { text += queued; queued = ''; paint(); }
  }

  function setBusy(b) {
    busy = b;
    $('send').hidden = b;
    $('stop').hidden = !b;
    if (!b) { flushText(); current = null; steps = null; text = ''; }
  }
  function handle(ev) {
    var stick;
    if (ev.type !== 'text') flushText();
    switch (ev.type) {
      case 'replay':
        resetLog();
        instant = true;
        try { ev.events.forEach(handle); } finally { instant = false; }
        setBusy(ev.busy);
        break;
      case 'reset': resetLog(); setBusy(false); break;
      case 'user':
        add(el('div', 'msg user', ev.text));
        if (ev.page) add(el('div', 'about', 'With ' + (ev.page.title || ev.page.url)));
        setBusy(true);
        break;
      case 'break': current = null; text = ''; break;
      case 'text':
        if (!current) startReply();
        if (instant || document.hidden) { text += ev.text; paint(); break; }
        queued += ev.text;
        arrived();
        if (!frame) frame = requestAnimationFrame(step);
        break;
      case 'tool':
        if (!steps) { steps = add(el('div', 'steps')); current = null; text = ''; }
        stepEls[ev.id] = el('div', 'step running', ev.label);
        stick = atBottom();
        steps.appendChild(stepEls[ev.id]);
        if (stick) log.scrollTop = log.scrollHeight;
        break;
      case 'tool_done':
        if (stepEls[ev.id]) {
          stepEls[ev.id].classList.remove('running');
          if (!ev.ok) { stepEls[ev.id].classList.add('failed'); stepEls[ev.id].textContent += ' (did not work' + (ev.note ? ': ' + ev.note : '') + ')'; }
        }
        break;
      case 'site_ask': siteAsk(ev); break;
      case 'site_answer': siteAnswered(ev.id, ev.choice); break;
      case 'done':
        Object.keys(stepEls).forEach(function (k) { stepEls[k].classList.remove('running'); });
        Object.keys(asks).forEach(function (k) { siteAnswered(k, null); });
        if (ev.stopped) add(el('div', 'note', 'Stopped.'));
        else if (ev.interrupted) interrupted(ev);
        else if (!ev.ok) add(el('div', 'note error', ev.error || 'Something went wrong.'));
        setBusy(false);
        break;
    }
  }
  // Claude was cut off by the app quitting or restarting: say so, and offer to send the message again
  // the way the input would, with the page and window it would use now.
  function interrupted(ev) {
    var box = add(el('div', 'note error', ev.error || 'Claude stopped before it finished.'));
    if (!ev.resend) return;
    var row = el('div', 'resend');
    var btn = el('button', '', 'Send again');
    btn.type = 'button';
    btn.addEventListener('click', function () {
      if (busy) return;
      row.remove();
      input.value = ev.resend;
      $('form').requestSubmit();
    });
    row.appendChild(btn);
    box.appendChild(row);
  }
  // "May Claude work on this site?", asked the first time Claude acts on a site in a chat.
  var asks = {};
  function siteAsk(ev) {
    var box = el('div', 'ask');
    var q = el('p', 'ask-q');
    q.appendChild(document.createTextNode('Allow Claude to work on '));
    q.appendChild(el('b', '', ev.site));
    q.appendChild(document.createTextNode('?'));
    box.appendChild(q);
    box.appendChild(el('p', 'ask-sub', 'Claude will read the page and can click, type and fill in forms there.'));
    var row = el('div', 'ask-row');
    [['once', 'Allow for this chat', 'primary'], ['always', 'Always allow', ''], ['deny', 'Don\u2019t allow', '']].forEach(function (b) {
      var btn = el('button', b[2], b[1]);
      btn.type = 'button';
      btn.addEventListener('click', function () {
        row.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
        api('/api/site/answer', { id: ev.id, choice: b[0] }).catch(function () { row.querySelectorAll('button').forEach(function (x) { x.disabled = false; }); });
      });
      row.appendChild(btn);
    });
    box.appendChild(row);
    // The quieter fourth choice: never ask again, for any site.
    var all = el('button', 'ask-all', 'Allow all websites');
    all.type = 'button';
    all.title = 'Claude won\u2019t ask before working on a site. Turn this off with Allow All Websites in the menu bar menu.';
    all.addEventListener('click', function () {
      box.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
      api('/api/site/answer', { id: ev.id, choice: 'all' }).catch(function () { box.querySelectorAll('button').forEach(function (x) { x.disabled = false; }); });
    });
    box.appendChild(all);
    asks[ev.id] = box;
    steps = null; current = null; text = '';
    add(box);
  }
  function siteAnswered(id, choice) {
    var box = asks[id];
    if (!box) return;
    delete asks[id];
    var site = box.querySelector('b').textContent;
    box.className = 'note';
    box.textContent = choice === 'all' ? 'You allowed Claude on all websites. To be asked again, turn off Allow All Websites in the {{SAFARI_APP}} menu bar menu.'
      : choice === 'always' ? 'You allowed Claude on ' + site + ' from now on.'
      : choice === 'once' ? 'You allowed Claude on ' + site + ' for this chat.'
      : choice === 'deny' ? 'You did not allow Claude on ' + site + '.'
      : 'Claude did not get an answer about ' + site + '.';
  }

  function resetLog() {
    Array.prototype.slice.call(log.children).forEach(function (c) { if (c.id !== 'empty') c.remove(); });
    $('empty').hidden = false;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    current = null; steps = null; text = ''; queued = ''; stepEls = {}; asks = {};
  }

  // ----- setup: install Claude Code, sign in, and (in the app) check Safari -----
  var bridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.app;
  var gateKey = '', gateMode = '', gateCode = '', polling = null, inFlight = false, pressed = false;
  function poll(ms) { if (polling) clearInterval(polling); polling = setInterval(checkStatus, ms); }
  function gate(mode, s, check) {
    $('connecting').hidden = true;
    var key = [mode, s.installing, s.installError, check && check.code, pressed].join('|');
    $('gate').hidden = false; log.hidden = true; $('form').hidden = true; $('new').hidden = true;
    $('account').textContent = s.profile ? 'profile ' + s.profile : '';
    if (key === gateKey) return;
    gateKey = key; gateMode = mode; gateCode = (check && check.code) || '';
    var o = { title: '', text: '', steps: [], button: '', disabled: false, small: '', alt: '' };
    if (mode === 'install' && s.app) {
      o.title = 'Install Claude Code';
      o.text = s.installing ? 'Installing Claude Code. This takes about a minute.'
        : s.installError ? 'The install did not finish: ' + s.installError
        : 'This app talks to Claude through Claude Code, a free program from Anthropic. It installs into your home folder and needs no password.';
      o.button = s.installing ? 'Installing' : s.installError ? 'Try again' : 'Install';
      o.disabled = !!s.installing;
    } else if (mode === 'install') {
      o.title = 'Claude Code is needed';
      o.text = 'This chat uses Claude Code for your Claude account. Install it from claude.com/claude-code, then reload this page.';
    } else if (mode === 'signin') {
      o.title = 'Use your Claude Code sign-in';
      o.text = pressed ? (s.app ? 'Finish signing in to Claude Code in your browser. This ' + (sidebar ? 'panel' : 'window') + ' will continue on its own.' : 'Finish signing in to Claude Code in the Terminal window that just opened. This page will continue on its own.')
        : 'This app works through Claude Code, Anthropic\'s own program, on your Mac. Sign in to Claude Code with your own Claude account, for your own use, on Anthropic\'s sign-in page. This app never sees your password.';
      o.button = pressed ? 'Open the sign-in page again' : 'Sign in to Claude Code';
      if (s.app && (bridge || sidebar)) o.alt = 'Use an API key instead';
      else if (sidebar) o.small = '';
      else o.small = 'Using an API key instead? Quit this chat, set ANTHROPIC_API_KEY, and start it again.';
    } else if (mode === 'safari' && gateCode === 'NOT_AUTHORIZED') {
      o.title = 'Allow control of Safari';
      o.text = 'macOS asks whether this app may control Safari. If you chose "Don\'t Allow", open System Settings, go to Privacy & Security, then Automation, and switch on Safari for this app.';
      o.button = 'Open System Settings';
    } else if (mode === 'safari' && gateCode === 'JS_DISABLED') {
      o.title = 'One Safari setting';
      o.text = 'Safari needs permission to let this app read and click pages. You only do this once.';
      o.steps = ['In Safari, open the Safari menu and choose Settings.', 'Click Advanced and tick "Show features for web developers".', 'Click the Developer tab that appears and tick "Allow JavaScript from Apple Events".'];
      o.button = 'Open Safari';
    } else if (mode === 'safari' && gateCode === 'NO_EXTENSION') {
      o.title = 'Turn on the Safari extension';
      o.text = '{{SAFARI_APP}} works through its Safari extension. You only do this once.';
      o.steps = ['In Safari, open the Safari menu and choose Settings.', 'Click Extensions and tick {{SAFARI_APP}}.', 'Then click the {{SAFARI_APP}} button in Safari\'s toolbar on any page to open the side panel.'];
      o.button = 'Check again';
    } else if (mode === 'safari' && gateCode === 'TIMEOUT') {
      // The first check waits while macOS asks for permission, so a slow answer looks like a timeout.
      o.title = 'Waiting for Safari';
      o.text = 'macOS may be asking whether {{SAFARI_APP}} can control Safari. Look for that message, which can be behind other windows, and choose Allow. If there is no message, open Safari, then check again.';
      o.button = 'Check again';
    } else {
      o.title = 'Safari did not answer';
      o.text = (check && check.message) || 'Something went wrong while checking Safari.';
      o.button = 'Check again';
    }
    $('gate-title').textContent = o.title;
    $('gate-text').textContent = o.text;
    var ol = $('gate-steps');
    ol.textContent = '';
    o.steps.forEach(function (t) { ol.appendChild(el('li', '', t)); });
    ol.hidden = !o.steps.length;
    $('signin').textContent = o.button; $('signin').hidden = !o.button; $('signin').disabled = o.disabled;
    $('gate-small').textContent = o.small; $('gate-small').hidden = !o.small;
    $('gate-alt').textContent = o.alt; $('gate-alt-row').hidden = !o.alt;
    if (mode !== 'signin') $('keybox').hidden = true;
  }
  function ready(s) {
    $('connecting').hidden = true;
    if (polling) { clearInterval(polling); polling = null; }
    var was = !$('gate').hidden;
    $('gate').hidden = true; log.hidden = false; $('form').hidden = false; $('new').hidden = false;
    gateKey = ''; pressed = false;
    // Short, so it fits under the name: "Max plan", "API key", or "Claude account".
    var bits = [s.viaKey ? 'API key' : s.plan ? s.plan.charAt(0).toUpperCase() + s.plan.slice(1) + ' plan' : 'Claude account'];
    if (s.profile) bits.push('profile ' + s.profile);
    $('account').textContent = bits.join(', ');
    $('account').title = s.account || '';
    if (s.update) { $('update-version').textContent = s.update.version; $('update-link').href = s.update.url; $('update').hidden = false; }
    if (was) input.focus();
    return true;
  }
  function unreachable(e) {
    $('connecting').hidden = true;
    $('gate').hidden = false; log.hidden = true; $('form').hidden = true; $('new').hidden = true;
    gateKey = 'unreachable'; gateMode = 'unreachable';
    $('gate-title').textContent = 'Can\'t reach {{SAFARI_APP}}';
    $('gate-text').textContent = (e && e.message) || 'The app did not answer.';
    $('gate-steps').hidden = true; $('gate-small').hidden = true; $('gate-alt-row').hidden = true;
    $('signin').textContent = 'Start {{SAFARI_APP}}'; $('signin').hidden = false; $('signin').disabled = false;
    if (!polling) poll(4000);
  }
  function checkStatus() {
    if (inFlight) return Promise.resolve(false);
    inFlight = true;
    return api('/api/status').then(function (s) {
      if (s.app) { document.querySelector('header h1').textContent = '{{SAFARI_APP}}'; document.title = '{{SAFARI_APP}}'; }
      if (!s.installed) { gate('install', s); if (s.installing && !polling) poll(2000); return false; }
      if (!s.signedIn) { if (gateMode === 'install') pressed = false; gate('signin', s); return false; }
      if (s.app && !s.safariOk) {
        return api('/api/safari-check', {}).then(function (c) {
          if (c.ok) return ready(s);
          gate('safari', s, c);
          if (!polling) poll(3000);
          return false;
        });
      }
      return ready(s);
    }).catch(function (e) {
      // The sidebar cannot reach the app: say so, instead of leaving an empty panel.
      if (sidebar) unreachable(e);
      return false;
    }).then(function (r) { inFlight = false; return r; });
  }
  $('signin').addEventListener('click', function () {
    var fail = function (e) { $('gate-text').textContent = e.message; };
    // The app has no window: setup happens here, through the app. When the app is not running, the
    // button starts it.
    if (sidebar && gateMode === 'unreachable') { T.openApp(); poll(3000); return; }
    if (gateMode === 'install') api('/api/install', {}).then(function () { poll(2000); checkStatus(); }).catch(fail);
    else if (gateMode === 'signin') api('/api/login', {}).then(function () { pressed = true; poll(2500); checkStatus(); }).catch(fail);
    else if (gateCode === 'NOT_AUTHORIZED') api('/api/open', { what: 'automation' }).catch(fail);
    else if (gateCode === 'JS_DISABLED') api('/api/open', { what: 'safari' }).catch(fail);
    else checkStatus();
  });
  $('gate-alt').addEventListener('click', function () {
    // In the panel the app asks for the key in a dialog of its own, so the key never passes through a page.
    if (sidebar) { api('/api/ask-key', {}).then(function () { poll(2500); }).catch(function (e) { $('gate-text').textContent = e.message; }); return; }
    $('keybox').hidden = false; $('gate-alt-row').hidden = true; $('key').focus(); });
  function saveKey() {
    var k = $('key').value.trim();
    if (!k || !bridge) return;
    $('key').value = '';
    $('gate-text').textContent = 'Saving the key in your Mac\'s keychain.';
    // The app stores the key and restarts this page. The key never goes to the local server.
    bridge.postMessage({ type: 'setKey', key: k });
  }
  $('savekey').addEventListener('click', saveKey);
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') saveKey(); });

  function grow() { input.style.height = 'auto'; input.style.height = Math.min(160, input.scrollHeight) + 'px'; }
  input.addEventListener('input', grow);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit(); }
  });
  // ----- the page you are on -----
  // In the sidebar it is the page the sidebar is open on. In the app window, "Add current page"
  // takes the page in Safari's front window. Either way it is read again when you send.
  var pageOn = false;
  function showPage(info) {
    pageOn = !!info;
    $('page').hidden = !pageOn;
    $('add-page').hidden = pageOn;
    if (info) { $('page-label').textContent = info.title || info.url; $('page-label').title = info.url || ''; }
  }
  function addPage() {
    var get = sidebar ? T.getContext() : api('/api/front-page');
    return get.then(showPage).catch(function (err) { add(el('div', 'note error', err.message)); });
  }
  $('add-page').addEventListener('click', addPage);
  $('page-remove').addEventListener('click', function () { showPage(null); input.focus(); });

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = input.value.trim();
    if (!t || busy) return;
    input.value = '';
    grow();
    var body = { text: t };
    var ready = Promise.resolve();
    // The panel says which tab it is in, so Claude works in that window.
    if (sidebar && T.panelTab) ready = T.panelTab().then(function (id) { if (id) body.panelTab = id; }).catch(function () {});
    if (pageOn && sidebar) ready = ready.then(function () { return T.getContext(); }).then(function (c) { body.context = c; showPage(c); });
    else if (pageOn) body.front = true;
    ready.then(function () { return api('/api/send', body); }).then(function () { if (T && T.kick) T.kick(); }).catch(function (err) {
      add(el('div', 'note error', err.message));
      if (!input.value) { input.value = t; grow(); }
    });
  });
  if (sidebar) {
    document.querySelector('#empty h2').textContent = 'Ask about this page';
    $('empty-text').textContent = 'I can read this page and the text you highlight on it, or do things on it for you: click, type and fill in forms.';
    $('add-page').textContent = 'Add this page';
    $('close').hidden = false;
    $('close').addEventListener('click', function () { T.close(); });
    addPage();
  }
  $('stop').addEventListener('click', function () { api('/api/stop', {}); });
  $('new').addEventListener('click', function () { api('/api/new', {}); input.focus(); });

  // ----- past chats -----
  var listing = false;
  function when(ms) {
    var d = new Date(ms), now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today, ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    var y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }
  function showChats(on) {
    listing = on;
    document.body.classList.toggle('listing', on);
    $('chats').hidden = !on;
    $('history').setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) loadChats(); else input.focus();
  }
  function loadChats() {
    var list = $('chats-list');
    api('/api/chats').then(function (r) {
      list.textContent = '';
      $('chats-empty').hidden = r.chats.length > 0;
      r.chats.forEach(function (c) {
        var li = el('li', c.id === r.current ? 'current' : '');
        var open = el('button', 'open');
        open.type = 'button';
        open.appendChild(el('span', '', c.title));
        open.appendChild(el('small', '', (c.id === r.current ? 'Current chat · ' : '') + when(c.updated)));
        open.addEventListener('click', function () {
          if (c.id === r.current) { showChats(false); return; }
          api('/api/chats/open', { id: c.id }).then(function () { showChats(false); if (T && T.kick) T.kick(); })
            .catch(function (err) { $('chats-empty').hidden = false; $('chats-empty').textContent = err.message; });
        });
        var del = el('button', 'icon del');
        del.type = 'button';
        del.title = 'Delete this chat';
        del.setAttribute('aria-label', 'Delete "' + c.title + '"');
        del.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>';
        del.addEventListener('click', function () {
          if (!confirm('Delete "' + c.title + '"? This cannot be undone.')) return;
          api('/api/chats/delete', { id: c.id }).then(loadChats)
            .catch(function (err) { $('chats-empty').hidden = false; $('chats-empty').textContent = err.message; });
        });
        li.appendChild(open);
        li.appendChild(del);
        list.appendChild(li);
      });
    }).catch(function (err) { list.textContent = ''; $('chats-empty').hidden = false; $('chats-empty').textContent = err.message; });
  }
  $('history').addEventListener('click', function () { showChats(!listing); });
  $('chats-close').addEventListener('click', function () { showChats(false); });
  $('new').addEventListener('click', function () { if (listing) showChats(false); });

  checkStatus().then(function (ok) { if (ok) input.focus(); });
  if (T) T.subscribe(handle);
  else {
    var es = new EventSource('/api/events?t=' + encodeURIComponent(token));
    es.onmessage = function (m) { handle(JSON.parse(m.data)); };
  }
})();
