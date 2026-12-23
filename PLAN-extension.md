# Plan: drive Safari through the extension instead of AppleScript

Goal: get as close as Safari allows to Claude in Chrome, which drives Chrome from its extension.
Today the engine sends JavaScript to Safari through `osascript` and `do JavaScript`. That works,
but it has limits we measured on 2026-12-22:

| Gap | Seen in testing | Cause |
| --- | --- | --- |
| Clicks are fake | A click reached the page with `isTrusted: false` | Events are made with `dispatchEvent` in page JavaScript |
| Load-time requests lack detail | Listed as `GET -`, no status code, often 0 ms | Back-filled from the performance timeline after the page loads |
| Slow calls | About 0.7 s for a click, 3.6 s for Enter plus navigation | Every call starts `osascript` |
| Top frame only | (not tested) | `do JavaScript` runs in the top document; cross-origin iframes are out of reach |
| Screenshots need Screen Recording | `doctor` failed this check | `screencapture -l<window>` captures the whole window |
| Setup friction | Needs "Allow JavaScript from Apple Events" | Safari's AppleScript rule |

## What Safari allows (and doesn't)

- **No `debugger` API.** Chrome's extension gets trusted input and full network data through the
  Chrome DevTools Protocol. Safari has nothing like it. Trusted input has to come from the Mac app
  (`CGEvent`) instead.
- **App → extension push is unreliable.** `SFSafariApplication.dispatchMessage` is marked
  unavailable in Xcode 16, according to developer reports. Extension → app (`sendNativeMessage`) works, and the panel
  already uses it. So the extension must **pull** work from the app (long-poll), not wait to be pushed.
- **`webRequest` is read-only on macOS** (no blocking) and needs a persistent background page.
- **`tabs.captureVisibleTab`** exists. It captures the viewport only, and only of the visible tab.
- **Main-world content scripts** (`world: "MAIN"`): reportedly supported from Safari 16.4 with
  `scripting.registerContentScripts`. Not confirmed by Apple; verify in the spike.
- **Host permission:** injecting on every site needs the user to allow the extension on all
  websites. Today's extension asks only for `activeTab`. This is a real setup and privacy change.

## Where it fits in the code

- Every page operation already goes through one call: `Session` → `safari.doJS()`
  ([src/session.js:221](src/session.js:221)).
- The in-page runtime is one self-contained function, `pageRuntime` in
  [src/runtime.js](src/runtime.js), built to run without `eval`. It can be injected as a content script unchanged.
- The app already runs the Node engine and a local server with a port and token in the app group
  container. The extension's native half ([app/extension/Handler.swift](app/extension/Handler.swift))
  already relays requests to that server.

So the change is a **second transport** behind the same `Session` API, not a rewrite of the tools.

## Architecture

```
Claude Code ──MCP stdio──> safari-mcp serve ──local socket──> Bridge hub (in the app's Node process)
                                                                   ▲
                                         long-poll /api/bridge/next │ results /api/bridge/result
                                                                   │
              Safari: background script ──sendNativeMessage──> Handler.swift ──HTTP──┘
                         │
                         ├─ scripting.executeScript(world: MAIN, allFrames) → pageRuntime ops
                         ├─ tabs.* (open, close, list its own tabs/window)
                         ├─ tabs.captureVisibleTab → screenshots
                         └─ webRequest (read-only) → status codes from page load on
```

- The **hub lives in the app**, because the sandboxed extension can only find the app (through the
  app group container), not an arbitrary `serve` process. `safari-mcp serve` connects to the hub
  when the app is running, and falls back to AppleScript when it isn't.
- **Trusted input** goes to the Swift app: the engine asks the app to post `CGEvent`s at screen
  coordinates worked out from the window frame and the page's viewport offset.

## Stages

### 0. Groundwork (no behaviour change)
- Add a `Transport` interface: `listTabs`, `openTab`, `closeTab`, `navigate`, `run(tab, source, frame?)`,
  `screenshot`. Move today's AppleScript code behind it as `AppleScriptTransport`.
- Fix the CLI bug found in testing: `--createIfEmpty true` is rejected; true/false flags should take a value.
- Done when: all unit and Safari tests pass unchanged.

### 1. Spike: the long-poll bridge (go / no-go)
- Background script loops `sendNativeMessage({action: 'next'})`; Handler.swift holds an HTTP
  long-poll to the hub (about 25 s); the script runs the job and posts the result back.
- Measure: median round trip per op; whether Safari suspends the background script when idle;
  whether the loop survives sleep and Safari restarts; whether `captureVisibleTab` works from the background script;
  whether `world: MAIN` injection works.
- **Go if:** median op under 100 ms, the loop survives 10 minutes idle, and MAIN-world injection works.
  If the service worker is suspended, try a persistent background page (macOS only) before giving up.
- **Results (2026-12-23): go.**
  - Opening a tab end to end (CLI → app → extension → Safari) takes 0.2–0.35 s including Node's
    startup; the op itself has not been timed separately yet.
  - The MV3 service worker was suspended after about 50 s idle, for up to 21 minutes. Safari rejects
    `persistent: true` in MV3, so the extension now uses MV2 with a persistent background page: it
    polled every 25 s with no gaps through a 10-minute idle test.
  - `browser.scripting.executeScript({ world: 'MAIN' })` works under MV2. On Wikipedia it saw the
    page's own `mw` and not the isolated world's globals (3 ms); on GitHub, with a strict CSP, it ran
    in the page's world too (81 ms). The `<script>`-tag fallback was not needed and its test was
    inconclusive.
  - Safari grants access per site. On a site not yet allowed, every injection, and even
    `tabs.get`/`permissions.contains` for that tab, waits silently instead of failing. Stage 2 must
    check access up front (with a short timeout) and fail fast with "allow SAFARI_APP on this site".
  - Not yet measured: surviving sleep and Safari restarts (unsigned extensions are switched off on
    each restart until signing), and `captureVisibleTab`.

### 2. Pages through the extension
- Register `pageRuntime` as a MAIN-world content script at `document_start` in all frames.
  Console and network capture then start before the page's own scripts.
- Make refs frame-aware (`ref_12@frame3`) so `find`, `read_page` and clicks reach iframes.
- Status codes for load-time requests from `webRequest.onCompleted`, merged into `read_network_requests`.
- Done when: the Safari test suite passes on `ExtensionTransport`, plus new tests for an iframe
  page and a page that logs and fetches during load.

### 3. Tabs and screenshots through the extension
- Tab tools use `browser.tabs`, limited to the automation window or tab group.
- Screenshots use `captureVisibleTab` (no Screen Recording needed); keep `screencapture` as the
  fallback for a window that isn't in front.
- Drop the "Allow JavaScript from Apple Events" requirement when the extension transport is active.

### 4. Trusted input from the app
- A `computer` option (or automatic fallback) that sends real mouse and keyboard events with `CGEvent`
  from the Swift app. It needs Accessibility permission and brings the Safari window forward briefly.
- Use it for: sites that check `isTrusted`, hover menus, native `<select>` popups, file pickers,
  drag and drop, and keyboard shortcuts the page handles itself.
- Keep synthetic events as the default where they work: they don't move the user's pointer.

### 5. Closer to Claude in Chrome
- Per-site permission prompts (ask before acting on a new site), building on the existing
  allowed/blocked domain settings.
- Panel: run tasks from the panel in the current tab with the same tools, now that the
  extension is the transport.
- Keep the AppleScript transport for CLI-only users without the app.

## Risks and open questions

1. Background script suspension could make the long-poll loop unreliable. Stage 1 decides this.
2. Asking for access to all websites changes the privacy story in the README. Could we inject only
   into the automation window's tabs, granting per site as Claude goes?
3. `CGEvent` input interrupts the user's pointer. It should be opt-in or clearly signalled.
4. App Store review isn't needed (the app ships notarized from GitHub), but Safari's extension
   permission dialogs still apply.
5. This fork changes upstream's design. Decide early whether to send changes upstream or keep a
   separate fork with a new name.
