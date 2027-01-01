# Roadmap

**Status:** draft, 2027-01-01. Turns the [PRD](PRD.md) into stages (#7).

Stages 0 to 5 are in [PLAN-extension.md](PLAN-extension.md), and all of them shipped by 0.8.3: the
extension is the transport, the side panel is the product, and setup has a guide. The stages below
carry on from there. Each one is a milestone with a version, a list of work, and a test for when
it's done. Every item has an issue on the [project board](https://github.com/users/ItamarShai/projects/2), under a milestone named for the stage's version. Item numbers (P0.1 and so on) are the PRD's.

The order is deliberate:

- **Safety comes before autonomy.** The sensitive-action check ships before "Automatically approve"
  can be turned on.
- **What we can do now comes before what costs money.** Signing (#4) waits for traction, so the
  stages before 1.0 don't depend on it.

## Stage 6: safe and steady (0.9)

Make the panel safe to trust with more, and make setup mend itself.

- **Sensitive-action confirmation** (P0.3, #34). Before a click or key press would submit a form that
  buys, sends, deletes or shares personal data, the panel shows what's about to happen, and Claude
  waits for Allow or Stop. The check runs on the page: the form, its fields, the button's text, and
  payment and password fields. It doesn't rely on Claude's judgment.
- **A setup that recovers by itself** (P0.2, #35). At launch the app checks that Safari can see the
  extension, re-registers it if a Safari or macOS update dropped it (as 27.3.1 did), and opens the
  setup page at the right step if anything is still off.
- **Save and download files** (P1.9, #51). A `save_file` tool writes what Claude makes (a Playwright
  Page Object Model, for example) to Downloads, and a `download` tool fetches a file in the page with
  the user's sign-in and saves it. The app writes the files, so Safari's missing `downloads` API
  doesn't matter. This comes first in the stage: without it, code-writing tasks from the panel go
  nowhere.
- **Copy** (P1.8, #36) under each reply, plus a copy button on code blocks.

**Done when:**

- From the panel, "write a Playwright POM for this page and save it" leaves working files in
  Downloads.
- A test page with a checkout form, a send button and a delete button gets a confirmation every
  time, and an ordinary search form gets none.
- After the extension is unregistered by hand (`pluginkit -e ignore`), relaunching the app brings it
  back without Terminal.

## Stage 7: parity people notice (0.10)

The things a Claude in Chrome user misses first.

- **Model picker** (P1.5, #37) in the panel, passed to the engine as `--model`, remembered per chat.
- **Skills and slash commands** (P1.4, #38). Typing `/` lists the user's Claude Code skills and runs the
  one picked.
- **Notifications** (P1.6, #39) from the menu bar app, when a task finishes or needs an answer and Safari
  isn't in front. Clicking one brings Safari forward with the panel open.
- **"Automatically approve" mode** (P1.7, #40), off by default. It skips the panel's per-site question,
  but never the Stage 6 confirmation. The PRD's open question 3 is decided here: it either covers
  every site or only ones already allowed once. Allow All Websites (0.8.3) is the first half of it.

**Done when:**

- Each of the four works from the panel on a fresh install.
- The unit tests cover the slash list and the approve-mode rules.

## Stage 8: a trusted install (1.0)

**Starts when there's traction:** the adoption signals from the PRD (stars, downloads per release,
issues from people other than the author) show the $99 a year is worth it.

- **Signing and notarization** (P0.1, #4) with a Developer ID as an individual. Safari stops
  forgetting the extension at every restart, and managed Macs stop hiding it.
- **Setup without the workarounds** (#41). Drop Open Anyway and "Allow unsigned extensions" from the setup
  page and the README.
- **Homebrew** (#3). Homebrew is removing casks that fail Gatekeeper, so this comes after signing.
- **App Store or direct download** (PRD open question 1, #42). Decide once signing is done. Until then,
  direct download from GitHub is the plan.

**Done when:**

- The PRD's 5-minute test passes on a Mac that isn't managed by an organization.
- The extension survives a Safari restart with no steps.
- The Safari test suite passes on the signed build.

**1.0 is:** Stages 6 to 8, that is, every P0 and P1 item in the PRD.

## Stage 9: beyond the basics (1.x)

Nice to have, in the order we'd pick them up. Each one can ship on its own.

1. **Cite** (P2.10, #43). Claims in a reply link to the passage on the page with a text fragment
   (`#:~:text=`).
2. **Separate prompt-injection check** (P2.11, #44) for one-way actions: a second, smaller model call that
   compares the action with the user's request. It builds on the Stage 6 confirmation. This is where
   PRD open question 2 (which model) gets decided.
3. **Region capture** (P2.14, #45). Drag a box on the page to show Claude part of it.
4. **Scheduled tasks** (P2.12, #46). The menu bar app runs a saved prompt on a timer while the Mac is
   awake.

## Later

Bigger bets, with no stage yet:

- **Record a workflow** (P2.13, #47) on pages and save it as a skill. It's limited to the page: Safari's
  own UI can't be recorded.
- **A smaller download** (P2.15, #48). Use a slimmer Node build, or an engine that doesn't need Node. Node
  is about 45 MB of the 50 MB download.

## Not planned

These are from the PRD's "decided against" list:

- Regroup
- sessions across devices
- 1Password sign-in
- Claude's own tab group
- mobile
