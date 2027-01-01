# Changelog

## 0.8.3 (beta)

- **Allow all websites:** a new option lets Claude work on any site without asking first. Turn it on from Allow All Websites in the menu bar menu, or from the link under the panel's site question.
- **Restarts no longer leave a chat stuck:** if Savanna Pane quits or restarts while Claude is working, the chat reopens with a note saying it was cut off, and a Send again button.

## 0.8.2 (beta)

- **Right-to-left sites:** on Hebrew and Arabic pages the side panel no longer covers the page. The page now sits beside the panel, as on other sites.
- **Tables:** Claude's tables now show as tables in the panel, scrolling sideways when wide, instead of a paragraph of pipes.

## 0.8.1 (beta)

- **Setup page:** the first step ("Allow unsigned extensions") no longer ticks itself off before it's done. Safari reports the extension as off even while it hides it, so on a fresh Mac the step was skipped.
- **Managed Macs:** the setup page and README now say that on a Mac managed by an organization, Safari may hide extensions that aren't signed by Apple.

## 0.8.0 (beta): the first Savanna Pane release

This project is a fork of [safari-mcp](https://github.com/philipvox/safari-mcp) by Philip Glenn. Entries below this section are the original project's history.

- **The side panel is the product.** Click the toolbar button and Claude docks on the right of the page, resizable, and stays as you browse. On the Start Page and blank tabs it opens as a popup. Past chats are listed in the panel.
- **Claude works in your window.** Pages it opens are tabs beside yours, with the panel next to them.
- **Ask before acting on a site.** The panel asks before Claude works on a new site: this chat, always, or not at all.
- **Everything goes through the Safari extension.** No more "Allow JavaScript from Apple Events". iframes, page globals, status codes for requests made while a page loads, and screenshots all work through the extension. It talks to the app directly, which is faster and no longer loses answers.
- **Real key presses** (optional): a small helper sends typing and key combos as real key presses, for sites that ignore scripted ones.
- **Menu bar app.** No Dock icon and no windows. The toolbar button starts the app if it isn't running.
- **First run in Safari.** A setup page walks through Safari's settings and ticks each step off, ending with the panel open. Setup Guide in the menu bar brings it back.
- **Add to Claude Code** from the menu bar, and a DMG package (`app/package.sh`).
- **New name and look:** Savanna Pane, with its own icon and colours. The name is defined only in `brand.json`.

## 0.7.4 (beta)

- The panel's close button works. Closing, and reading the page you are on, now go straight between the panel and the page, instead of through the part of the extension that Safari was not passing messages to.

## 0.7.3 (beta)

- The Safari panel could stay blank: its requests were dropped before reaching the app. It now talks to the app directly, shows "Connecting" while it waits, and says what is wrong if the app does not answer.
- A tidier header in the panel and the app: the plan sits under the name, and New chat and Close are matching icon buttons.
- Local builds no longer take over Safari's toolbar button from the installed app.
- Setup: if the first Safari check is slow because macOS is still asking whether Safari Sidekick may control Safari, the app now says so, and that the message can be hidden behind other windows. It used to blame a page dialog.

## 0.7.2 (beta)

- While Claude acts on a page, a "Claude is working here" bar shows at the top of it, with a glow around the page. Its Stop button stops Claude at the next step. The bar is never part of what Claude reads, clicks or screenshots, and it leaves when Claude finishes. Turn it off with `SAFARI_MCP_INDICATOR=0`.

## 0.7.1 (beta)

- The sign-in step is now "Use your Claude Code sign-in", and says plainly that you sign in to Anthropic's own Claude Code, with your own account, for your own use.
- The README and download page explain how accounts work: your own plan for ordinary personal use, and an API key for heavier or automated use, with a link to Anthropic's rules.

## 0.7.0 (beta)

- Stop now says "Stopped." instead of reporting an error.
- Errors from Claude Code, such as a rejected API key or a signed-out account, are shown once, in plain words, with what to do.
- New Allow Screenshots menu item. When a screenshot fails, Claude names the app and the menu item.
- New Report a Problem menu item, which opens a GitHub issue with the app and macOS versions filled in.
- The app tells you when a newer version is out.
- If you quit the app while a Safari panel is open, the panel no longer starts it again in the background. Hidden panels stop checking for news.
- The app now ships with Node's licence, and the repository lists third-party notices.

## 0.6.0

- A Safari panel: click the toolbar button on any page to ask about it. The page and any highlighted text go with your message.
- Claude can act in the tab the panel is on, without touching your other tabs.
- Add current page in the app's window.

## 0.5.0

- Safari toolbar button that opens the app.
- Download page and Homebrew install.

## 0.4.1

- The Mac app, renamed Safari Sidekick.

## 0.4.0

- First Mac app release, with setup inside the window: install Claude Code, sign in or use an API key, and the Safari setting.
