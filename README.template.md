<!-- README.md is generated from README.template.md by `npm run brand`. Edit the template, not README.md. -->
<p align="center"><img src="docs/icon.png" width="128" alt=""></p>

# {{SAFARI_APP}}

Claude in a side panel in Safari. Ask about the page you're on, or ask Claude to do something on the web
for you: it reads pages, clicks, types and fills in forms in your own Safari, signed in wherever you are.

{{SAFARI_APP}} aims to get as close to Claude in Chrome as Safari allows. It is an independent project,
not made or endorsed by Anthropic or Apple, built on [safari-mcp](https://github.com/philipvox/safari-mcp)
by Philip Glenn (see [Credits](#credits)).

**Status:** early and private. It works day to day on the author's Mac. There is no signed release yet,
so you build it yourself and Safari needs "Allow unsigned extensions".

## What you get

- **A side panel in every Safari window.** Click the {{SAFARI_APP}} button in the toolbar. The panel docks
  on the right, you can drag its edge to resize it, and it stays put as you browse. On Safari's Start
  Page and blank tabs, where Safari doesn't allow panels, the button shows the chat in a popup instead.
- **Claude works where you are.** It can use the page you're on ("Add this page"), or open its own tabs in
  your window, and the panel goes with them. A "Claude is working here" bar shows on any page it acts on,
  with a Stop button.
- **You decide where it goes.** The first time Claude wants to act on a site, the panel asks: allow for
  this chat, always allow, or don't allow. Safari also asks you to let the extension onto each site.
- **Past chats,** kept on your Mac and listed in the panel.
- **A menu bar app, no Dock icon, no windows.** The app only runs Claude and talks to Safari. Clicking the
  toolbar button starts it if it isn't running.
- **The same tools as Claude in Chrome,** with the same names and parameters, also available to Claude
  Code and any other MCP client, and as a command line.

## Requirements

- A Mac with Safari (macOS 13 or newer)
- A Claude account (Pro or Max) or an Anthropic API key
- To build it: the Xcode command line tools and Node 18 or newer

## Install

1. **Build the app:**

   ```bash
   git clone {{SAFARI_APP_REPOSITORY}}
   cd {{SAFARI_APP_ID}}
   BUILD_DIR=~/Library/Caches/{{SAFARI_APP_ID}}-build app/build.sh
   open ~/Library/Caches/{{SAFARI_APP_ID}}-build/"{{SAFARI_APP}}.app"
   ```

   Build outside iCloud-synced folders such as Desktop or Documents: they tag the app and code signing
   refuses it. The app appears in the menu bar.

2. **Turn on the extension.** In Safari Settings › Advanced, tick "Show features for web developers".
   Then in Settings › Developer, tick "Allow unsigned extensions" (Safari forgets this when it quits,
   until the app is signed). Finally, in Settings › Extensions, tick {{SAFARI_APP}}.

3. **Open the panel** with the {{SAFARI_APP}} button in the toolbar and follow it: it installs Claude Code
   if needed and signs you in with your Claude account. To use an API key instead, choose "Use an API
   Key…" in the menu bar menu. The key is kept in your Keychain.

Optional, from the menu bar menu:

- **Allow Real Key Presses…** lets typing reach pages as real key presses (see below). It asks for
  Accessibility permission for the small "{{SAFARI_APP}} Keys" helper.
- **Allow Screenshots…** for the few screenshots Safari can't take itself.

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
  signed and notarized.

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
  Settings › Extensions.
- **Claude says it isn't allowed on a site:** click the {{SAFARI_APP}} button on that page, or allow the
  site in Safari Settings › Websites › {{SAFARI_APP}}.
- **"Safari did not answer":** a print dialog or "leave this page?" prompt may be open in Safari.
- **Typing isn't real key presses:** use Allow Real Key Presses… in the menu bar menu and turn on
  "{{SAFARI_APP}} Keys" in Accessibility.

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
