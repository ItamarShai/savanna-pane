// Test helper for the page-world probe: loaded as <script src> from the extension, so it shows
// whether pages' content security policies let extension scripts into the page's own world.
(() => {
  const name = document.currentScript && document.currentScript.dataset.global;
  document.documentElement.setAttribute('data-safari-app-probe', JSON.stringify({
    pageGlobal: typeof window[name],
    isoMark: window.__isoMark === undefined ? null : window.__isoMark,
    hasBrowser: typeof browser !== 'undefined'
  }));
})();
