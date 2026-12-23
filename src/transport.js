// How the engine reaches Safari. Session, the tools and the chat call a transport, never safari.js
// directly, so a second way in (the Safari extension) can sit behind the same calls.
//
// A transport addresses a window by an opaque id and a tab by its 1-based position in that window,
// as AppleScript does. Every method is async unless noted; failures throw SafariError (see osa.js).
//
//   name                                   'applescript' (sync property)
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
import * as safari from './safari.js';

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

// The transport for this process. Only AppleScript exists today; SAFARI_APP_TRANSPORT is read so
// the extension transport can be chosen the same way once it lands.
export function createTransport(env = process.env) {
  const want = String(env.SAFARI_APP_TRANSPORT || 'applescript').toLowerCase();
  if (want !== 'applescript') throw new Error(`Unknown SAFARI_APP_TRANSPORT "${env.SAFARI_APP_TRANSPORT}". Use "applescript".`);
  return new AppleScriptTransport();
}
