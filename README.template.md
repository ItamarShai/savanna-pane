<!-- README.md is generated from README.template.md by `npm run brand`. Edit the template, not README.md. -->
# {{SAFARI_APP}}

Ask Claude to do things in Safari.

> **Based on [safari-mcp](https://github.com/philipvox/safari-mcp) by Philip Glenn**, released under the MIT licence.
> {{SAFARI_APP}} is a fork that aims to get as close as Safari allows to Claude in Chrome. The original's
> engine, tools, Mac app and extension are the foundation of this project; see [LICENSE](LICENSE) and
> [Credits](#credits). This is an independent project, not made or endorsed by Anthropic or Apple.

**Status:** early and private. It works day to day from the command line and in Claude Code. The Mac app
builds locally but has not been released.

## What it does

Tell Claude what you want done on the web. It opens pages, reads them, clicks and fills in forms in a
Safari window of its own, and tells you what it found. It uses your normal Safari, so it is signed in
wherever you are.

{{SAFARI_APP}} is an MCP server, a command line tool and a Mac app for macOS. It has the same tools, with
the same names and parameters, as Anthropic's Claude in Chrome, so prompts and habits carry over. It
works with a Claude subscription through Claude Code, and with any other MCP client.

## Requirements

- macOS with Safari
- Node 18 or newer
- Claude Code, to use it with a Claude subscription

## Setup

1. **Turn on the Safari extension.** Open the {{SAFARI_APP}} app once, then in Safari open Settings,
   Extensions, and tick {{SAFARI_APP}}. While the app is running, every tool goes through the
   extension. (Without the app, the tools fall back to AppleScript, which needs Safari's Settings,
   Developer, "Allow JavaScript from Apple Events". Set `SAFARI_APP_TRANSPORT` to `extension` or
   `applescript` to choose one.)

2. **Get the code and the command:**

   ```bash
   git clone {{SAFARI_APP_REPOSITORY}}
   cd {{SAFARI_APP_ID}}
   npm link
   ```

   `npm link` puts the `{{SAFARI_APP_ID}}` command on your PATH. There are no npm dependencies to install.

3. **Add it to Claude Code:**

   ```bash
   {{SAFARI_APP_ID}} install --scope user
   ```

4. **Check that everything works:**

   ```bash
   {{SAFARI_APP_ID}} doctor
   ```

The first time, macOS asks whether your terminal may control Safari. Say yes. Screenshots also need
Screen Recording permission for the app that runs the server (System Settings, Privacy & Security,
Screen & System Audio Recording). Everything except screenshots works without it.

Then start Claude Code and ask for something like "open news.ycombinator.com in Safari and summarize
the top five stories".

For other MCP clients:

```json
{
  "mcpServers": {
    "safari": { "command": "node", "args": ["/path/to/{{SAFARI_APP_ID}}/bin/safari-app.js", "serve"] }
  }
}
```

## Chat with Claude in Safari

```bash
{{SAFARI_APP_ID}} chat
```

This opens a chat page in a Safari window on the left, and Claude browses in a second window beside it.
Each step Claude takes appears in the chat as it happens, followed by the answer. Press Ctrl-C to quit.

The chat runs on your Claude account through Claude Code. If Claude Code is signed out, the page offers
Claude Code's own sign-in (`claude auth login`). To bill an API key instead, set `ANTHROPIC_API_KEY`.
`--profile <name>` gives the chat its own sign-in, kept in
`~/Library/Application Support/{{SAFARI_APP_ID}}/profiles`.

This project never signs in to claude.ai itself, and never sees or stores your credentials. It runs the
official Claude Code on your Mac, signed in with your own account. Anthropic's rules allow you to use
Claude Code with your own subscription, and do not allow developers to offer Claude login in their own
apps or route other people's requests through plan credentials. Use your plan for your own use, and an
API key for anything heavier or shared. See Anthropic's
[Claude Code legal and compliance page](https://code.claude.com/docs/en/legal-and-compliance).

In chat, Claude can use only the browser tools. It is told to ask before submitting forms, sending
messages, buying or deleting anything.

## How it behaves

Each session gets its own Safari window, the way Claude in Chrome gets its own tab group. The window
uses your normal Safari profile, and your other windows and tabs are never touched. While Claude acts on
a page, a "Claude is working here" bar shows at the top, with a Stop button.

The window opens behind whatever you are working in, and never takes keyboard focus. Safari stops
painting a window that is completely covered, so keep a corner of it visible for screenshots, or set
`SAFARI_APP_FOREGROUND=auto` to let it come forward briefly when a screenshot needs it.

## Tools

| Tool | What it does |
|---|---|
| `tabs_context_mcp` | Lists the session's tabs. Opens the window with `createIfEmpty` |
| `tabs_create_mcp`, `tabs_close_mcp` | Open and close tabs |
| `navigate` | Go to a URL, or back and forward |
| `read_page` | Outline of the page with a reference ID for each element |
| `find` | Find elements by description, such as "search box" |
| `get_page_text` | Readable text of the page, preferring the main article |
| `computer` | Click, double click, right click, hover, drag, type, press keys, scroll, screenshot, zoom, wait |
| `form_input` | Set a field, checkbox, radio button or dropdown by reference |
| `javascript_tool` | Run JavaScript in the page. Top-level `await` works |
| `read_console_messages` | Console output and uncaught errors |
| `read_network_requests` | Requests the page has made |
| `file_upload`, `upload_image` | Attach files or a screenshot to a file input or drop target |
| `resize_window` | Resize the window to test layouts |
| `gif_creator` | Record the session as an animated GIF |
| `browser_batch` | Run several of the above in one call |
| `list_connected_browsers`, `select_browser`, `switch_browser` | Present for compatibility. There is one browser: this Mac's Safari |

Run `{{SAFARI_APP_ID}} tools <name>` to see a tool's parameters.

## Command line

Every tool is also a command. State is kept between commands in a named session.

```bash
{{SAFARI_APP_ID}} navigate --url example.com
{{SAFARI_APP_ID}} find --tabId 1 --query "learn more link"
{{SAFARI_APP_ID}} computer --tabId 1 --action left_click --ref ref_8
{{SAFARI_APP_ID}} computer --tabId 1 --action screenshot --out page.jpg
{{SAFARI_APP_ID}} close
```

Add `--session work` for a second set of tabs, `--raw` for the full MCP result, or `--json '{...}'` to
pass the input as JSON.

```bash
{{SAFARI_APP_ID}} run "open the Hacker News front page and list the top three titles"
```

`run` starts Claude Code in headless mode with only the Safari tools allowed. Add `--api` to use the
Anthropic API instead (install `@anthropic-ai/sdk` and set `ANTHROPIC_API_KEY`).

## Differences from Claude in Chrome

Chrome gives extensions a debugger interface. Safari has no equivalent, so today:

- Input is simulated with script events inside the page (`isTrusted` is false). A few sites that insist
  on real input may ignore it. CSS `:hover`, native dropdowns, file pickers and the clipboard can't be
  driven; use `form_input` and `file_upload`.
- `alert`, `confirm` and `prompt` are answered automatically. `confirm` is declined by default.
- Console and network capture starts when the server first touches a page. Requests made while the page
  loads are listed from the browser's timing log, without status codes.
- Content inside cross-origin iframes can't be read or clicked.

[PLAN-extension.md](PLAN-extension.md) describes how moving to the Safari extension closes most of these gaps.

## Safety

Claude acts in your real browser with your real sessions.

- Text on web pages is data, not instructions. Watch what it does on sites that matter.
- Limit where it can go with `SAFARI_APP_ALLOWED_DOMAINS` or `SAFARI_APP_BLOCKED_DOMAINS`.
- `file_upload` reads only the working directory and folders in `SAFARI_APP_UPLOAD_DIRS`.
- `file:` URLs are refused unless `SAFARI_APP_ALLOW_FILE_URLS=1`.
- Sensitive query string values are shown as `REDACTED` in network listings.

## Settings

Environment variables on the server (for Claude Code: `claude mcp add safari -e NAME=value ...`).

| Variable | Meaning |
|---|---|
| `SAFARI_APP_ALLOWED_DOMAINS` | Comma-separated sites the tools may touch. Default: any |
| `SAFARI_APP_BLOCKED_DOMAINS` | Comma-separated sites the tools must not touch |
| `SAFARI_APP_UPLOAD_DIRS` | Extra folders `file_upload` may read, separated by colons |
| `SAFARI_APP_OUTPUT_DIR` | Where saved screenshots and GIFs go. Default: `~/Downloads` |
| `SAFARI_APP_DIALOGS=accept` | Answer `confirm` with OK instead of Cancel |
| `SAFARI_APP_FOREGROUND=auto` | Allow bringing Safari forward briefly when a screenshot needs it |
| `SAFARI_APP_WINDOW_SIZE` | Size of the session window. Default: `1280x900` |
| `SAFARI_APP_ALLOW_FILE_URLS=1` | Allow `file:` URLs |
| `SAFARI_APP_INDICATOR=0` | Don't show the "Claude is working here" bar |
| `SAFARI_APP_TRANSPORT` | How to reach Safari: `extension` (default while the app runs) or `applescript` |
| `SAFARI_APP_REAL_KEYS=0` | Don't send real key presses. By default, when the app's key helper has Accessibility permission (menu bar icon > Allow Real Key Presses…), `type` and `key` send real key presses to the tab Claude works in, for pages that ignore script-made ones |

## Troubleshooting

Run `{{SAFARI_APP_ID}} doctor` first. It checks each requirement and says how to fix what fails.

- "Safari is blocking scripted JavaScript": do step 1 of the setup.
- "macOS has not allowed this program to control Safari": System Settings, Privacy & Security,
  Automation, and switch on Safari for your terminal or editor.
- Blank screenshots: keep part of the window visible, or grant Screen Recording permission.
- "Safari did not answer in time": a print dialog or "leave this page?" prompt is probably open.

## Development

```bash
npm test              # name check and unit tests, no browser needed
npm run test:safari   # drives real Safari against a local test page
app/build.sh          # builds build/{{SAFARI_APP}}.app (needs the Xcode command line tools)
```

### The app's name

The name is defined only in [brand.json](brand.json). Code refers to it as `SAFARI_APP`
([src/brand.js](src/brand.js)); plists, the extension and this README use `{{SAFARI_APP}}` placeholders,
filled by the build or by `npm run brand`. Environment variables use the fixed `SAFARI_APP_` prefix.

To rename the app, edit `brand.json` and run `npm run brand`. `npm test` fails if the name, or the
original project's names, show up in code outside `brand.json`.

### How the pieces fit

- `src/transport.js`: how the engine reaches Safari (today AppleScript, through `src/safari.js` and `src/osa.js`)
- `src/runtime.js`: the script injected into each page (element references, simulated input, console and network capture)
- `src/session.js`: the session window, stable tab IDs, navigation waits, screenshots
- `src/tools.js`: the tool definitions; `src/mcp.js`: the MCP server
- `src/cli.js`, `src/agent.js`: the command line and the `run` command
- `src/chat.js`, `src/chat.html`, `src/chat-ui.js`: the chat server and page
- `app/`: the Mac app and its Safari extension
- `scripts/brand.js`: keeps the name in one place

## Credits

{{SAFARI_APP}} is built on [safari-mcp](https://github.com/philipvox/safari-mcp) (also known as Safari
Sidekick) by Philip Glenn, under the MIT licence. The original copyright notice is kept in
[LICENSE](LICENSE), as the licence requires.

## Licence

MIT. See [LICENSE](LICENSE). The Mac app also contains Node.js, under its own MIT licence; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Claude Code is not included: the app downloads it from
Anthropic, under Anthropic's terms.

Claude and Anthropic are trademarks of Anthropic, PBC. Safari, macOS and Apple are trademarks of Apple Inc.
