// The first-run checklist (welcome.html). It asks the app how setup stands once a second and ticks
// steps off: the extension is known to Safari (unsigned extensions allowed), it is on, and the panel
// is open on this page. The page holds no token: it can only read that state and ask the app to show
// the extension's settings.
(function () {
  var steps = ['s-unsigned', 's-enable', 's-panel'];
  function panelOpen() {
    // The panel docks by narrowing the page (see panel.js).
    return /calc\(/.test(document.documentElement.style.width || '');
  }
  function show(state) {
    var ext = state.extension;
    var done = [
      ext === 'off' || ext === 'on' || state.connected,
      ext === 'on' || state.connected,
      panelOpen()
    ];
    var current = done.indexOf(false);
    steps.forEach(function (id, i) {
      var el = document.getElementById(id);
      el.classList.toggle('done', !!done[i]);
      el.classList.toggle('current', i === current);
    });
    document.getElementById('finish').hidden = current !== -1;
  }
  function tick() {
    fetch('/welcome/state', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(show)
      .catch(function () {})
      .then(function () { setTimeout(tick, 1000); });
  }
  document.getElementById('open-ext').addEventListener('click', function () {
    fetch('/welcome/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'extension' }) }).catch(function () {});
  });
  tick();
})();
