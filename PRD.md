# Savanna Pane: product requirements

**Goal:** Claude in Safari, as close to Claude in Chrome as Safari allows.
**Status:** draft, 2026-12-29. Feeds the roadmap (#7).

## The product

The product is the **side panel in Safari**. You click a button in the toolbar, Claude docks beside the
page, and it can read the page and act on it in your own Safari with your own logins. Everything else
exists to make that panel work, and people shouldn't have to think about it:

- the menu bar app, which runs the engine
- the setup page
- the MCP server for Claude Code

**Who it's for:** Mac users who live in Safari, have a Claude plan (Pro or Max) or an API key, and want
what Chrome users get from Claude in Chrome without switching browsers.

**Positioning:** keep "Claude in a side panel in Safari". It says what the product is in the words people
search for. The alternative from the brand concept, "Open-Source AI Guide for Safari", is vaguer and hides
the one thing people want to know, which is that it's Claude. Open source stays a supporting point, as it
is now ("free and open source", the MIT badge). The independence note stays as is: Savanna Pane is not
made or endorsed by Anthropic or Apple.

## How it works, and why that matters

| Piece | What it does | Limit it brings |
| --- | --- | --- |
| Safari Web Extension (MV2, persistent background page) | Injects the panel; runs page tools in all frames; tabs; screenshots; load-time network status | Safari has no `sidePanel`, `debugger`, `tabGroups` or `downloads` API (the app covers downloads) |
| Menu bar app (Swift) | Starts the engine; relays the extension to it; real key presses (`CGEvent`) | Unsigned for now (#4) |
| Engine (bundled Node) | Runs Claude through Claude Code with the user's sign-in; serves the panel; MCP tools | ~45 MB of the 50 MB download; sessions are local to this Mac |

The extension pulls work from the app through a long poll. The other direction, the app pushing to the
extension (`SFSafariApplication.dispatchMessage`), is unreliable.

## Parity with Claude in Chrome

Status: **Have** (shipped), **Can** (possible in Safari, not built), **Partly** (possible with a weaker
version), **Can't** (Safari or our setup rules it out).

### The panel

| Claude in Chrome | Savanna Pane | Why |
| --- | --- | --- |
| Side panel that stays while you browse | **Have** | Injected into the page, since Safari has no side panel API. It docks by narrowing the page; right-to-left pages are handled. |
| Panel everywhere, including new tabs | **Partly** | Injection can't reach the Start Page, blank tabs or Safari's own pages, so it opens as a popup there. Fixed headers on some sites can reach under the panel. |
| Reads the current tab | **Have** | |
| Past conversations | **Have** | Kept on this Mac |
| Sessions sync across devices (web, desktop, mobile) | **Can't** | Our sessions are local Claude Code sessions, not claude.ai Cowork sessions. There's no public API to make them part of the user's account history. |
| Pick a model | **Can** | The engine already accepts `--model`; the panel has no picker. |
| Skills: `/` to run saved instructions | **Can** | The engine is Claude Code, which already loads the user's skills. The panel needs `/` suggestions. |
| Record a workflow for Claude to repeat | **Partly** | A content script can record clicks and typing on pages. It can't record across Safari's own UI. |
| Scheduled tasks | **Can** | The menu bar app can run a saved prompt on a timer while the Mac is awake. |
| Notifications when Claude finishes or needs you | **Can** | Through the app (macOS notifications), not the extension |
| Capture a screen region or upload an image to point at something | **Partly** | We can screenshot the visible tab; picking a region needs UI in the panel. |

### Acting in the browser

| Claude in Chrome | Savanna Pane | Why |
| --- | --- | --- |
| Click, type, navigate, fill forms | **Have** | Clicks are script events. Most sites accept them; sites that check `isTrusted` don't. |
| Real input (Chrome uses the debugger API) | **Partly** | Real key presses through the app (optional, needs Accessibility). Real clicks would move the user's pointer and bring Safari forward, so they stay opt-in. |
| Screenshots | **Have** | `captureVisibleTab` covers the visible tab only; other windows fall back to `screencapture`. |
| Its own colored tab group | **Can't** | Safari extensions can't create or manage Tab Groups. Claude's tabs open in your window instead. |
| Work across several tabs at once | **Have** | Through the tab tools, without the group |
| Keeps working while you switch tabs | **Have** | |
| Console, network requests, DOM | **Have** | Plus status codes for requests made while a page loads |
| iframes | **Have** | Frame-aware refs |
| Download files | **Can** | Safari has no `downloads` API, but the app can write files itself: files Claude writes (a Playwright Page Object Model, say), and files fetched in the page with your sign-in (#51). |
| Upload files to a form | **Have** | `file_upload` |
| Sign in with 1Password, approved by biometrics | **Can't** | Needs 1Password's partnership. Users sign in themselves. |

### Safety and control

| Claude in Chrome | Savanna Pane | Why |
| --- | --- | --- |
| Approve sites one at a time | **Have** | The panel asks for each new site: this chat, always, or no. Safari also asks the first time on each site. |
| "Automatically approve" mode | **Can** | A panel setting that skips our per-site question. Safari's own per-site question remains. |
| Asks before purchases, sending, irreversible actions | **Partly** | Relies on Claude's own judgment. We don't have a separate check. |
| Separate check of risky actions against your request (prompt-injection defense) | **Can** | A second model call before form submits, sends and other one-way actions. It costs tokens and time. |
| High-risk site warnings, blocked categories | **Partly** | Allow and block lists exist as environment variables (`SAFARI_APP_ALLOWED_DOMAINS`, `SAFARI_APP_BLOCKED_DOMAINS`), not in the panel; no built-in category list. |
| Admin allow and block lists | **Can't (for now)** | No organization accounts. Managed Macs can already hide unsigned extensions through MDM. |

### Getting it

| Claude in Chrome | Savanna Pane | Why |
| --- | --- | --- |
| One-click install from the Web Store | **Partly** | DMG from GitHub, Open Anyway, and "Allow unsigned extensions" after every Safari restart. Signing (#4) removes both of those steps. The Mac App Store would remove all of them, but needs review and sandboxing of the engine. |
| Works on organization-managed computers | **Partly** | Managed Macs may hide unsigned extensions until it's signed. |
| Claude Code integration | **Have** | Same tool names as Claude in Chrome, plus Add to Claude Code in the menu |
| Mobile | **Can't** | Safari on iOS runs web extensions, but the engine (Node and Claude Code) can't run there. |

## Requirements

Priorities: **P0** is needed to call it a 1.0, **P1** for parity people will notice, **P2** is nice to have.

### P0

1. **Signing and notarization** (#4). It's the biggest setup hurdle: Safari forgets the unsigned
   extension at every restart, and managed Macs hide it. It's deferred until there's traction; this PRD
   makes it the first thing to do once there is.
2. **A setup that recovers by itself.** When Safari or a macOS update drops the extension, the app
   re-registers it and the setup page says what to do.
3. **Sensitive-action confirmation.** Before Claude submits a form that buys, sends, deletes or shares
   personal data, the panel asks, whatever Claude thinks.

### P1

4. **Skills and slash commands** in the panel input.
5. **Model picker** in the panel.
6. **Notifications** when a task finishes or needs approval while Safari isn't in front.
7. **"Automatically approve" mode**, off by default, with the safety check from item 3 still on.
8. **Copy** under each reply (the whole reply as Markdown, and code blocks on their own).
9. **Save and download files** (#51). Claude saves files it writes, such as a Page Object Model for
   Playwright tests, and downloads files from the page with your sign-in. The app writes them to
   Downloads, so Safari's missing `downloads` API doesn't matter.

### P2

10. **Cite:** a link on a claim takes you to the passage on the page (a text fragment link, `#:~:text=`).
11. **Separate prompt-injection check** for one-way actions.
12. **Scheduled tasks** from the menu bar app.
13. **Record a workflow** on pages, saved as a skill.
14. **Region capture** to point Claude at part of the page.
15. **A smaller download:** a slimmer Node, or an engine without Node.

### Decided against

- **Regroup** (from the brand concept: sorting your tabs into groups). Safari doesn't let extensions
  manage Tab Groups, and a version that only reorders tabs isn't worth a button.
- **Cross-device sessions** and **1Password sign-in.** They can't be built from outside Anthropic and
  1Password.

## How we'll know it works

- A new user goes from download to a first answer in the panel in under 5 minutes, without help.
  Tested on a Mac that isn't managed by an organization.
- The Safari test suite passes on every release, and tasks from the panel succeed on the sites we test.
- Adoption decides when to do signing (#4): GitHub stars, downloads per release, and issues from people
  other than the author.

## Open questions

1. App Store or direct download once signed? The App Store means one-click install and trust, but the
   Node engine has to run sandboxed, and the app goes through review.
2. Should the panel's safety check (P0 item 3) use the same model as the chat, or a smaller, cheaper one?
3. Does an "Automatically approve" mode fit the project's "you decide where it goes" message, or should
   it only ever apply to sites you've already allowed?
