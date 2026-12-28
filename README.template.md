<!-- README.md is generated from README.template.md by `npm run brand`. Edit the template, not README.md. -->
<div align="center">
  <img src="docs/icon.png" width="128" alt="">
  <h1>{{SAFARI_APP}}</h1>
  <p><b>Claude in a side panel in Safari.</b><br>
  Ask about the page you're on, or have Claude browse, click and fill in forms for you, in your own Safari.</p>
  <p>
    <img src="https://img.shields.io/badge/macOS-13%2B-232D37" alt="macOS 13 or newer">
    <img src="https://img.shields.io/badge/Safari-extension-C85A32" alt="Safari extension">
    <img src="https://img.shields.io/badge/licence-MIT-E69E43" alt="MIT licence">
    <a href="{{SAFARI_APP_SPONSOR}}"><img src="https://img.shields.io/badge/sponsor-%E2%99%A5-C85A32" alt="Sponsor"></a>
  </p>
  <p><a href="{{SAFARI_APP_REPOSITORY}}/releases/latest"><b>Download</b></a> ·
  <a href="#install">Install</a> · <a href="#faq">FAQ</a> · <a href="#support">Support</a></p>
</div>

<p align="center"><img src="docs/panel.png" width="900" alt="The {{SAFARI_APP}} side panel in Safari, beside a Wikipedia article, with a three-point summary of the page"></p>

{{SAFARI_APP}} brings the Claude in Chrome experience to Safari as closely as Safari allows. It is free,
open source and independent: not made or endorsed by Anthropic or Apple. It's built on
[safari-mcp](https://github.com/philipvox/safari-mcp) by Philip Glenn (see [Credits](#credits)).

> **Early days.** It works day to day on the author's Mac. It isn't signed by Apple yet, so the first
> start takes two extra clicks and Safari needs one setting (see [Why isn't it signed?](#why-isnt-it-signed)).

## Features

- **A side panel in every Safari window.** Click the {{SAFARI_APP}} button in the toolbar. The panel docks
  on the right, resizes by dragging its edge, and stays as you browse. On the Start Page and blank tabs it
  opens as a popup.
- **Claude works where you are.** Add the page you're on to a message, or let Claude open its own tabs in
  your window, with the panel beside them. A "Claude is working here" bar, with a Stop button, shows on
  every page it acts on.
- **You decide where it goes.** Before Claude acts on a new site, the panel asks: allow for this chat,
  always allow, or don't allow.
- **Real typing.** Optional real key presses for sites that ignore scripted typing.
- **Past chats,** kept on your Mac.
- **Lives in the menu bar.** No Dock icon, no windows. Clicking the toolbar button starts it if needed.
- **Works with Claude Code too.** The same tools as Claude in Chrome, with the same names, for Claude Code
  and any MCP client, plus a command line.

## Install

**Requirements:** a Mac with Apple silicon and macOS 13 or newer, Safari, and a Claude account (Pro or Max) or an Anthropic
API key.

1. **Download** the latest `.dmg` from [Releases]({{SAFARI_APP_REPOSITORY}}/releases/latest),
   open it and drag {{SAFARI_APP}} to Applications.
2. **Open it.** Because the app isn't signed yet, macOS stops it the first time. Open System Settings ›
   Privacy & Security, scroll down and click **Open Anyway** next to {{SAFARI_APP}}.
3. **Follow the setup page** that opens in Safari. It walks you through Safari's settings, ticks each step
   off as you go, and ends with the panel open. There you sign in with your Claude account.

That's it. Later, choose **Setup Guide** from the menu bar icon to see the setup page again.

Optional, from the menu bar icon:

- **Allow Real Key Presses…** lets typing reach pages as real key presses. It asks for Accessibility
  permission for the small "{{SAFARI_APP}} Keys" helper.
- **Allow Screenshots…** for the few screenshots Safari can't take itself.
- **Use an API Key…** to use an Anthropic API key instead of your Claude account. It's kept in your
  Keychain.
- **Add to Claude Code…** to use the Safari tools from Claude Code.

### Build from source

You need the Xcode command line tools and Node 18 or newer.

```bash
git clone {{SAFARI_APP_REPOSITORY}}
cd {{SAFARI_APP_ID}}
BUILD_DIR=~/Library/Caches/{{SAFARI_APP_ID}}-build app/build.sh
open ~/Library/Caches/{{SAFARI_APP_ID}}-build/"{{SAFARI_APP}}.app"
```

Build outside iCloud-synced folders such as Desktop or Documents: they tag the app and code signing refuses
it. `app/package.sh` (same `BUILD_DIR`) packs the build into a DMG.

## Use it from Claude Code or another MCP client

The same engine is an MCP server. With the app running it drives Safari through the extension.

```bash
npm link                                  # puts the {{SAFARI_APP_ID}} command on your PATH
{{SAFARI_APP_ID}} install --scope user    # adds it to Claude Code
{{SAFARI_APP_ID}} doctor                  # checks that everything works
```

Then ask Claude Code something like "open news.ycombinator.com in Safari and summarize the top five
stories". An MCP session works in a Safari window of its own, opened behind your work, and never touches
your other windows.

For other MCP clients:

```json
{
  "mcpServers": {
    "safari": { "command": "node", "args": ["/path/to/{{SAFARI_APP_ID}}/bin/safari-app.js", "serve"] }
  }
}
```

Every tool is also a command, with state kept between commands in a named session:

```bash
{{SAFARI_APP_ID}} navigate --url wikipedia.org
{{SAFARI_APP_ID}} find --tabId 1 --query "search box"
{{SAFARI_APP_ID}} computer --tabId 1 --action screenshot --out page.jpg
{{SAFARI_APP_ID}} run "open the Hacker News front page and list the top three titles"
```

Add `--session work` for a second set of tabs, `--raw` for the full MCP result, or `--json '{...}'` to
pass the input as JSON. `{{SAFARI_APP_ID}} tools <name>` shows a tool's parameters.

## Tools

| Tool | What it does |
|---|---|
| `tabs_context_mcp` | Lists the session's tabs. Opens a window with `createIfEmpty` |
| `tabs_create_mcp`, `tabs_close_mcp` | Open and close tabs |
| `navigate` | Go to a URL, or back and forward |
| `read_page` | Outline of the page with a reference ID for each element, iframes included |
| `find` | Find elements by description, such as "search box" |
| `get_page_text` | Readable text of the page, preferring the main article |
| `computer` | Click, double click, right click, hover, drag, type, press keys, scroll, screenshot, zoom, wait |
| `form_input` | Set a field, checkbox, radio button or dropdown by reference |
| `javascript_tool` | Run JavaScript in the page, with its own globals. Top-level `await` works |
| `read_console_messages` | Console output and uncaught errors |
| `read_network_requests` | Requests the page has made, with status codes, including those made while it loaded |
| `file_upload`, `upload_image` | Attach files or a screenshot to a file input or drop target |
| `resize_window` | Resize the window to test layouts |
| `gif_creator` | Record the session as an animated GIF |
| `browser_batch` | Run several of the above in one call |
| `list_connected_browsers`, `select_browser`, `switch_browser` | Present for compatibility. There is one browser: this Mac's Safari |

## How it compares with Claude in Chrome

Chrome gives extensions a debugger interface. Safari doesn't, so a few things differ:

- **Typing and key presses** are real (`isTrusted`) once you allow real key presses; otherwise they are
  simulated in the page. Clicks are simulated, which a few sites ignore. Safari's own menu shortcuts
  (⌘A, ⌘C, ⌘V) can't be sent while you are in another app, so selecting and pasting are done in the page.
- **Things outside the page** can't be driven: CSS `:hover`, native dropdown menus, file pickers and the
  clipboard. Use `form_input` and `file_upload`.
- **Dialogs** (`alert`, `confirm`, `prompt`) are answered automatically; `confirm` is declined unless
  `SAFARI_APP_DIALOGS=accept`.
- **Screenshots** show the visible tab, so the window needs to be at least partly on screen.
- **Site access** is granted by Safari per site, on top of {{SAFARI_APP}}'s own question.
- **Unsigned for now:** Safari turns off "Allow unsigned extensions" each time it quits, until the app is
  signed (see [Why isn't it signed?](#why-isnt-it-signed)).

## FAQ

### Why isn't it signed?

Signing and notarizing a Mac app takes an Apple Developer membership, $99 a year. {{SAFARI_APP}} is a free
side project, so for now it's unsigned. That's why macOS asks you to click Open Anyway the first time, and
why Safari needs "Allow unsigned extensions", which it forgets each time it quits (the setup page shows how
to turn it back on). **If {{SAFARI_APP}} gets enough people using it, I'll get it signed**, and those steps
go away. [Sponsoring](#support) helps make that happen.

### Is it made by Anthropic?

No. It's an independent open-source project. It runs the official Claude Code on your Mac, signed in with
your own account.

### Does it send my data anywhere?

Only to Anthropic, through Claude Code, as part of the chats you start. The extension talks only to the app
on your Mac; chats, site choices and settings stay in `~/Library/Application Support/{{SAFARI_APP_ID}}`.
There's no analytics or tracking.

### Why not just use Chrome?

If you live in Chrome, use Claude in Chrome. {{SAFARI_APP}} is for people who use Safari, for its battery
life, privacy or iCloud sync, and want the same help there.

### Something doesn't work

See [Troubleshooting](#troubleshooting), or use **Report a Problem…** in the menu bar menu, which opens an
issue with the details filled in.

## Your account and data

The panel runs the official Claude Code on your Mac, signed in with your own account, or with your API
key. {{SAFARI_APP}} never signs in to claude.ai itself and never sees your password. Anthropic's terms let
you use Claude Code with your own subscription; they don't allow apps to offer Claude sign-in to others or
to route other people's requests through a plan. Use your plan for yourself, and an API key for anything
heavier or shared. See Anthropic's
[Claude Code legal and compliance page](https://code.claude.com/docs/en/legal-and-compliance).

Chats, site choices and settings stay on your Mac, in
`~/Library/Application Support/{{SAFARI_APP_ID}}`. The extension talks only to the app on your Mac.

## Safety

Claude acts in your real browser, with your real sign-ins.

- Text on web pages is data, not instructions. Watch what it does on sites that matter.
- In the panel, Claude can use only the browser tools, and is told to ask before submitting forms,
  sending messages, buying or deleting anything.
- Limit where it can go with `SAFARI_APP_ALLOWED_DOMAINS` or `SAFARI_APP_BLOCKED_DOMAINS`.
- `file_upload` reads only the working directory and folders in `SAFARI_APP_UPLOAD_DIRS`.
- `file:` URLs are refused unless `SAFARI_APP_ALLOW_FILE_URLS=1`.
- Sensitive query string values are shown as `REDACTED` in network listings.

## Settings

Environment variables for the MCP server (for Claude Code: `claude mcp add safari -e NAME=value ...`).

| Variable | Meaning |
|---|---|
| `SAFARI_APP_ALLOWED_DOMAINS` | Comma-separated sites the tools may touch. Default: any |
| `SAFARI_APP_BLOCKED_DOMAINS` | Comma-separated sites the tools must not touch |
| `SAFARI_APP_UPLOAD_DIRS` | Extra folders `file_upload` may read, separated by colons |
| `SAFARI_APP_OUTPUT_DIR` | Where saved screenshots and GIFs go. Default: `~/Downloads` |
| `SAFARI_APP_DIALOGS=accept` | Answer `confirm` with OK instead of Cancel |
| `SAFARI_APP_FOREGROUND=auto` | Allow bringing Safari forward briefly when a screenshot needs it |
| `SAFARI_APP_WINDOW_SIZE` | Size of an MCP session's window. Default: `1280x900` |
| `SAFARI_APP_ALLOW_FILE_URLS=1` | Allow `file:` URLs |
| `SAFARI_APP_INDICATOR=0` | Don't show the "Claude is working here" bar |
| `SAFARI_APP_TRANSPORT` | How to reach Safari: `extension` (default while the app runs) or `applescript` (needs Safari's Develop › "Allow JavaScript from Apple Events") |
| `SAFARI_APP_REAL_KEYS=0` | Don't send real key presses, even when the key helper is allowed |

## Troubleshooting

Run `{{SAFARI_APP_ID}} doctor` first. It checks each requirement and says how to fix what fails.

- **The toolbar button does nothing, or the extension is missing:** tick "Allow unsigned extensions"
  again in Safari Settings › Developer (Safari forgets it when it quits), then turn the extension on in
  Settings › Extensions. On a Mac managed by an organization (MDM), Safari may hide extensions that
  aren't signed by Apple even when unsigned extensions are allowed; ask your IT team.
- **Claude says it isn't allowed on a site:** click the {{SAFARI_APP}} button on that page, or allow the
  site in Safari Settings › Websites › {{SAFARI_APP}}.
- **"Safari did not answer":** a print dialog or "leave this page?" prompt may be open in Safari.
- **Typing isn't real key presses:** use Allow Real Key Presses… in the menu bar menu and turn on
  "{{SAFARI_APP}} Keys" in Accessibility.

## Support

{{SAFARI_APP}} is free and always will be. If it's useful to you, you can
[sponsor it on GitHub]({{SAFARI_APP_SPONSOR}}). Sponsorships first go towards an Apple Developer membership,
so the app can be signed and installs without the extra steps.

Starring the repo, telling a friend, and [reporting bugs]({{SAFARI_APP_REPOSITORY}}/issues) help too.

## Contributing

Bug reports and pull requests are welcome. Run `npm test` before sending a change, and
`npm run test:safari` if it touches how pages are driven. See [Development](#development) for how the
pieces fit.

## Development

```bash
npm test              # name check and unit tests, no browser needed
npm run test:safari   # drives real Safari against a local test page
app/build.sh          # builds the app (BUILD_DIR, NODE_BINARY, SIGN_ID: see the top of the script)
```

### The app's name

The name is defined only in [brand.json](brand.json). Code refers to it as `SAFARI_APP`
([src/brand.js](src/brand.js)); plists, the extension and this README use `{{SAFARI_APP}}` placeholders,
filled by the build or by `npm run brand`. Environment variables use the fixed `SAFARI_APP_` prefix. To
rename the app, edit `brand.json` and run `npm run brand`. `npm test` fails if the name, or the original
project's names, show up in code outside `brand.json`.

### How the pieces fit

- `app/main.swift`: the menu bar app. It runs the engine and the chat server, and builds into one app
  with the Safari extension (`app/extension/`) and the key helper (`app/keys/`)
- `app/extension/web/`: the extension: the background page that does the work in Safari, the panel
  (`panel.js`) and its link to the app (`transport.js`)
- `src/chat.js`, `src/chat.html`, `src/chat-ui.js`: the chat server and the panel's page
- `src/bridge.js`: hands jobs from the engine to the extension
- `src/transport.js`: how the engine reaches Safari: the extension, or AppleScript (`src/safari.js`)
- `src/runtime.js`: the script injected into each page (element references, input, console and network capture)
- `src/session.js`: sessions, stable tab IDs, navigation waits, screenshots
- `src/tools.js`: the tool definitions; `src/mcp.js`: the MCP server; `src/keys.js`: real key presses
- `src/cli.js`, `src/agent.js`: the command line and the `run` command
- `scripts/brand.js`: keeps the name in one place

## Credits

{{SAFARI_APP}} is built on [safari-mcp](https://github.com/philipvox/safari-mcp) (also known as Safari
Sidekick) by Philip Glenn, under the MIT licence. Its engine, tools, Mac app and extension are the
foundation of this project. The original copyright notice is kept in [LICENSE](LICENSE), as the licence
requires.

## Licence

MIT. See [LICENSE](LICENSE). The Mac app also contains Node.js, under its own MIT licence; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Claude Code is not included: the app downloads it from
Anthropic, under Anthropic's terms.

Claude and Anthropic are trademarks of Anthropic, PBC. Safari, macOS and Apple are trademarks of Apple Inc.
