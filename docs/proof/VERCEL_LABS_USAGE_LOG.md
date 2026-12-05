# How Vercel Labs (`agent-desktop` + `agent-browser`) Was Used in Verification

Every CLI command below was executed against a live X11 desktop (`Xvfb :99` + `openbox` + `AT-SPI` D-Bus) running Chrome for Testing with our real unpacked MV3 extension (`chrome-extension://fioglgihpbgbcekmkhidnhjoelpiaaic`):

## Step 1: `agent-desktop` — Verify installed Vercel Labs agent-desktop native Rust binary
- **Timestamp (UTC):** `2026-12-05T14:52:48.238085+00:00` | **Exit Code:** `0` | **Duration:** `14.3 ms`
- **Command:** `agent-desktop version`
```text
{"version":"2.7","ok":true,"command":"version","data":{"os":"linux","target":"x86_64","version":"1.4.0"}}
```

## Step 2: `agent-desktop` — Load Vercel Labs Linux AT-SPI platform rules
- **Timestamp (UTC):** `2026-12-05T14:52:48.263228+00:00` | **Exit Code:** `0` | **Duration:** `24.9 ms`
- **Command:** `agent-desktop skills get platform`
```text
{"version":"2.7","ok":true,"command":"skills","data":{"content":"---\nname: agent-desktop-linux\ntags: linux-automation, accessibility, at-spi, ai-agent, gui-automation, cli\nrequirements:\n  - agent-desktop\ndescription: >\n  Linux setup and troubleshooting for agent-desktop: the AT-SPI bus, toolkit\n  identity, X11 versus Wayland, capture consent, and headless refusals.\n---\n\n# agent-desktop on Linux\n\nUse the core skill's headless observe, act, verify workflow. A platform capability\nnever authorizes `--headed`; only the user's explicit request does.\n\n## Setup and permissions\n\nUse an `at-spi2-core` bridge with fix `dc0dc33` before observing applications.\nUbuntu 22.04's older bridge can abort the target on `Action.GetActions`; a reachable bus does not prove it is safe.\n\nRun `agent-desktop status` as the target's user in the same desktop session.\nIt probes the AT-SPI registry through the session's accessibility bus:\n`permissions.accessibility` is `granted` when the registry answers, even if\n`list-apps` is empty. `denied` with no `supported_surfaces` means the bus is\nunavailable, not an empty desktop. Follow the reported setup suggestion.\n`automation` is `not_required`. `screen_recording` is `not_required` when the\nX11 capture probe answers and `unknown` on Wayland or an unproven display.\n\nThere is no accessibility permission dialog. The target must share the bus,\nincluding through a sandbox. Restart an app that predates the bus only after\npreserving its work. Never restart another user's or a shared host's live bus;\nuse a private session and runtime directory for isolated work.\n\n## Platform behavior\n\n- Semantic AT-SPI observation and actions work on X11 and Wayland. A reachable\n  accessibility bus does not establish pointer, window-control, capture, shell,\n  notification, or tray capability.\n- GTK refs can retain native element addresses and ancestry.\n  Chromium, Qt, and unknown-toolkit refs must be unique in the window or inside\n  their nearest unique ancestor. Take fresh refs after list changes; a narrower\n  drill does not disambiguate identical twins.\n- A table reports `row_count` and `column_count`, and a large sheet is read by its cells\n  in view. While a window shows a sheet read this way, a ref that carries no native element\n  address is refused: a twin could sit among the cells that were not read. A cell's text is\n  its `value`. Where a spreadsheet names a cell by its\n  address, get it with `find --role cell --name B7 --root '<table ref>'`. `set-value` on an editable\n  cell takes a number; text has no background route and is refused. `click` and `select`\n  on a table cell select it where the table supports that; a GTK3 tree view does not.\n- GTK4 list-backed dropdowns stay in the window tree. Use `wait -
```

## Step 3: `agent-desktop` — Inspect Linux X11 + AT-SPI accessibility bus permissions and surfaces
- **Timestamp (UTC):** `2026-12-05T14:52:48.312998+00:00` | **Exit Code:** `0` | **Duration:** `49.5 ms`
- **Command:** `agent-desktop status`
```text
{"version":"2.7","ok":true,"command":"status","data":{"permissions":{"accessibility":{"state":"granted"},"automation":{"state":"not_required"},"screen_recording":{"state":"not_required"}},"platform":"linux","ref_count":137,"session_id":null,"snapshot_id":"s1fazgcidlq7xk","state_root":"/root/.agent-desktop","state_root_privacy":{"ok":true},"supported_surfaces":["window","sheet","alert","menu"],"tracing":false,"version":"1.4.0"}}
```

## Step 4: `agent-desktop` — Capture OS-level Linux AT-SPI accessibility tree of live X11 Chrome window
- **Timestamp (UTC):** `2026-12-05T14:52:50.141069+00:00` | **Exit Code:** `0` | **Duration:** `1827.8 ms`
- **Command:** `agent-desktop snapshot -i --compact`
```text
{"version":"2.7","ok":true,"command":"snapshot","data":{"app":"chrome","complete":true,"ref_count":121,"snapshot_id":"sovs59w6gmu41","tree":{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"name":"Minimize","ref_id":"@sovs59w6gmu41:e1","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Maximize","ref_id":"@sovs59w6gmu41:e2","role":"button"},{"available_actions":["Click","RightClick"],"name":"Restore","ref_id":"@sovs59w6gmu41:e3","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Close","ref_id":"@sovs59w6gmu41:e4","role":"button"},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","Select"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","SetFocus"],"children":[{"available_actions":["RightClick","Select"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["Click","RightClick"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"description":"Click to go back, hold to see history","name":"Back","ref_id":"@sovs59w6gmu41:e8","role":"button","states":["disabled"],"subrole":"button"}],"name":"Click to go back, hold to see history","ref_id":"@sovs59w6gmu41:e7","role":"group"}],"role":"group"},{"available_actions":["RightClick"],"children":[{"available_actions":["Click","RightClick"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"description":"Click to go forward, hold to see history","name":"Forward","ref_id":"@sovs59w6gmu41:e10","role":"button","states":["disabled"],"subrole":"button"}],"name":"Click to go forward, hold to see history","ref_id":"@sovs59w6gmu41:e9","role":"group"}],"role":"group"},{"available_actions":["RightClick"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"description":"Reload this page","name":"Reload","ref_id":"@sovs59w6gmu41:e11","role":"button","subrole":"button"}],"role":"group"}],"ref_id":"@sovs59w6gmu41:e6","role":"toolbar","subrole":"toolbar"}],"role":"group","states":["focused"]}],"role":"group"},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"ref_id":"@sovs59w6gmu41:e12","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Not secure","ref_id":"@sovs59w6gmu41:e13","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Address and search bar","placeholder":"Search Google or type a URL","ref_id":"@sovs59w6gmu41:e14","role":"textfield","value":"https://chatgpt.com/g/g-p-6b0e7781-mega-
```

## Step 5: `agent-browser` — Verify installed Vercel Labs agent-browser CLI version
- **Timestamp (UTC):** `2026-12-05T14:52:50.144233+00:00` | **Exit Code:** `0` | **Duration:** `2.9 ms`
- **Command:** `agent-browser --version`
```text
agent-browser 0.45.0
```

## Step 6: `agent-browser` — Load Vercel Labs agent-browser core ref workflow
- **Timestamp (UTC):** `2026-12-05T14:52:50.147050+00:00` | **Exit Code:** `0` | **Duration:** `2.7 ms`
- **Command:** `agent-browser skills get core`
```text
---
name: core
description: Core agent-browser usage guide. Read this before running any agent-browser commands. Covers the snapshot-and-ref workflow, navigating pages, interacting with elements (click, fill, type, select), extracting text and data, taking screenshots, managing tabs, handling forms and auth, waiting for content, running multiple browser sessions in parallel, and troubleshooting common failures. Use when the user asks to interact with a website, fill a form, click something, extract data, take a screenshot, log into a site, test a web app, or automate any browser task.
allowed-tools: Bash(agent-browser:*), Bash(npx agent-browser:*)
---

# agent-browser core

agent-browser drives Chrome over CDP or Firefox over WebDriver BiDi from the command line. A snapshot returns the page's accessibility tree with a compact `@eN` ref for each element, and you act on those refs. This guide covers the loop and the common web tasks. Detailed flags, edge cases, and specialized workflows live in references and other skills; [Load more when you need it](#load-more-when-you-need-it) says which one to load for what.

Pass `--engine firefox` when opening a session to use Firefox 150 or newer. See the [Firefox engine guide](https://agent-browser.dev/engines/firefox).

## Always use your own session

Before your first command, get a session name for the task. It is stable for the worktree, so running it again prints the same name:

```bash
agent-browser session id --scope worktree --prefix task   # prints a name such as task-be5442ae6b6b
```

Pass that name with `--session <name>` on every command. Many agent harnesses run each command in a new shell, so an `export AGENT_BROWSER_SESSION=...` is gone by the next command, which then runs in the default session. Export the variable only when every command runs in the same shell.

The default unnamed session is one browser shared with every other agent on the machine, and it persists across conversations. Working in it can take over another agent's page or navigate away from something the human left open. Examples below omit `--session` for brevity; add it to each command.

## The core loop

```bash
agent-browser open <url>        # 1. Open a page
agent-browser snapshot -i       # 2. See what's on it (interactive elements only)
agent-browser click @e3         # 3. Act on refs from the snapshot
agent-browser snapshot -i       # 4. Re-snapshot after any page change
```

Refs stay valid for elements that survive a same-document update. A ref used after the page navigated to a new document, including a navigation caused by a click, fails with a "no longer loaded" error. Take a fresh snapshot after navigation or to observe page changes.

Prefer snapshots. Take a screenshot only when the user asks for one, or for somet
```

## Step 7: `agent-browser` — Snapshot live ChatGPT Project page accessibility tree (@eN refs) via CDP
- **Timestamp (UTC):** `2026-12-05T14:52:50.188973+00:00` | **Exit Code:** `0` | **Duration:** `41.8 ms`
- **Command:** `agent-browser --cdp 9222 snapshot -i`
```text
- navigation "Chat history" [ref=e115]
  - button "New chat" [ref=e116]
  - button "Library" [ref=e117]
  - region "Pinned" [ref=e118]
    - heading "Pinned" [level=2, ref=e124]
    - link "Python zip upgrade success" [ref=e125]
  - region "Projects" [ref=e119]
    - heading "Projects" [level=2, ref=e126]
    - button "Add new project" [ref=e127]
    - link "Mega-doc-exporter" [ref=e128]
    - button "Project actions for Mega-doc-exporter" [ref=e129]
    - link "Extension Activation Design" [ref=e130]
    - link "Documentation status update" [ref=e131]
  - region "Recents" [ref=e120]
    - heading "Recents" [level=2, ref=e132]
    - link "Documentation status update" [ref=e133]
- heading "Mega-doc-exporter" [level=1, ref=e121]
- link "JS Extension Activation Design keep on correcting and working Dec 4" [ref=e122]
- link "JS Documentation status update there is no trust between us Dec 4" [ref=e123]
```

## Step 8: `agent-desktop` — OS AT-SPI snapshot of live chrome-extension:// popup.html with ChatGPT & Gemini tabs selected
- **Timestamp (UTC):** `2026-12-05T14:52:58.943529+00:00` | **Exit Code:** `0` | **Duration:** `2967.9 ms`
- **Command:** `agent-desktop snapshot -i --compact`
```text
{"version":"2.7","ok":true,"command":"snapshot","data":{"app":"chrome","complete":false,"identity_unproven":true,"identity_unproven_reason":"the whole-window read was cut short","nodes_observed":257,"ref_count":104,"snapshot_id":"smtwmxddl03m5","tree":{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"name":"Minimize","ref_id":"@smtwmxddl03m5:e1","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Maximize","ref_id":"@smtwmxddl03m5:e2","role":"button"},{"available_actions":["Click","RightClick"],"name":"Restore","ref_id":"@smtwmxddl03m5:e3","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Close","ref_id":"@smtwmxddl03m5:e4","role":"button"},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","Select"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"description":"Press to go back, context menu to see history","name":"Back","ref_id":"@smtwmxddl03m5:e6","role":"button"},{"available_actions":["RightClick","Click"],"description":"Press to go forward, context menu to see history","name":"Forward","ref_id":"@smtwmxddl03m5:e7","role":"button","states":["disabled"]},{"available_actions":["Click","RightClick","SetFocus"],"description":"Reload this page, hold to see more options","name":"Reload","ref_id":"@smtwmxddl03m5:e8","role":"button"},{"available_actions":["Click","RightClick"],"description":"Open the home page","name":"Home","ref_id":"@smtwmxddl03m5:e9","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick"],"name":"Open tab in split view","ref_id":"@smtwmxddl03m5:e10","role":"button","states":["hidden"]},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"ref_id":"@smtwmxddl03m5:e11","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Doc Stream Exporter","ref_id":"@smtwmxddl03m5:e12","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Address and search bar","placeholder":"Ask Google or type a URL","ref_id":"@smtwmxddl03m5:e13","role":"textfield","value":"chrome-extension://fioglgihpbgbcekmkhidnhjoelpiaaic/popup.html"},{"available_actions":["Click","RightClick"],"ref_id":"@smtwmxddl03m5:e14","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick"],"ref_id":"@smtwmxddl03m5:e15","role":"button","states":["hidden"]},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","Click"],"ref_id":"@smtwmxddl03m5:e16","role":"button","states":["disabled","hidden
```

## Step 9: `agent-desktop` — OS AT-SPI snapshot while DSX Projects Picker modal is open on X11
- **Timestamp (UTC):** `2026-12-05T14:53:04.204670+00:00` | **Exit Code:** `0` | **Duration:** `3008.0 ms`
- **Command:** `agent-desktop snapshot -i --compact`
```text
{"version":"2.7","ok":true,"command":"snapshot","data":{"app":"chrome","complete":false,"identity_unproven":true,"identity_unproven_reason":"the whole-window read was cut short","nodes_observed":320,"ref_count":142,"snapshot_id":"syl31n6wga8m4","tree":{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"name":"Minimize","ref_id":"@syl31n6wga8m4:e1","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Maximize","ref_id":"@syl31n6wga8m4:e2","role":"button"},{"available_actions":["Click","RightClick"],"name":"Restore","ref_id":"@syl31n6wga8m4:e3","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Close","ref_id":"@syl31n6wga8m4:e4","role":"button"},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","Select"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"description":"Press to go back, context menu to see history","name":"Back","ref_id":"@syl31n6wga8m4:e6","role":"button"},{"available_actions":["RightClick","Click"],"description":"Press to go forward, context menu to see history","name":"Forward","ref_id":"@syl31n6wga8m4:e7","role":"button","states":["disabled"]},{"available_actions":["Click","RightClick","SetFocus"],"description":"Reload this page, hold to see more options","name":"Reload","ref_id":"@syl31n6wga8m4:e8","role":"menubutton","states":["haspopup"]},{"available_actions":["Click","RightClick"],"description":"Open the home page","name":"Home","ref_id":"@syl31n6wga8m4:e9","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick"],"name":"Open tab in split view","ref_id":"@syl31n6wga8m4:e10","role":"button","states":["hidden"]},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"ref_id":"@syl31n6wga8m4:e11","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Not secure","ref_id":"@syl31n6wga8m4:e12","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Address and search bar","placeholder":"Ask Google or type a URL","ref_id":"@syl31n6wga8m4:e13","role":"textfield","value":"https://chatgpt.com/g/g-p-6b0e7781-mega-doc-exporter/project"},{"available_actions":["Click","RightClick"],"ref_id":"@syl31n6wga8m4:e14","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick"],"ref_id":"@syl31n6wga8m4:e15","role":"button","states":["hidden"]},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","Click"],"ref_id":"@syl31n6wga8m4:e16","role":"button","states":["di
```

## Step 10: `agent-desktop` — OS AT-SPI snapshot of Gemini Dual-Archive Review modal on X11
- **Timestamp (UTC):** `2026-12-05T14:53:11.942025+00:00` | **Exit Code:** `0` | **Duration:** `2772.2 ms`
- **Command:** `agent-desktop snapshot -i --compact`
```text
{"version":"2.7","ok":true,"command":"snapshot","data":{"app":"chrome","complete":false,"identity_unproven":true,"identity_unproven_reason":"the whole-window read was cut short","nodes_observed":414,"ref_count":152,"snapshot_id":"s35ww3zo4frxdf","tree":{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"name":"Minimize","ref_id":"@s35ww3zo4frxdf:e1","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Maximize","ref_id":"@s35ww3zo4frxdf:e2","role":"button"},{"available_actions":["Click","RightClick"],"name":"Restore","ref_id":"@s35ww3zo4frxdf:e3","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Close","ref_id":"@s35ww3zo4frxdf:e4","role":"button"},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","Select"],"children":[{"available_actions":["Click","RightClick","SetFocus"],"description":"Press to go back, context menu to see history","name":"Back","ref_id":"@s35ww3zo4frxdf:e6","role":"button"},{"available_actions":["RightClick","Click"],"description":"Press to go forward, context menu to see history","name":"Forward","ref_id":"@s35ww3zo4frxdf:e7","role":"button","states":["disabled"]},{"available_actions":["Click","RightClick","SetFocus"],"description":"Reload this page, hold to see more options","name":"Reload","ref_id":"@s35ww3zo4frxdf:e8","role":"menubutton","states":["haspopup"]},{"available_actions":["Click","RightClick"],"description":"Open the home page","name":"Home","ref_id":"@s35ww3zo4frxdf:e9","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick"],"name":"Open tab in split view","ref_id":"@s35ww3zo4frxdf:e10","role":"button","states":["hidden"]},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick"],"ref_id":"@s35ww3zo4frxdf:e11","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick","SetFocus"],"name":"Not secure","ref_id":"@s35ww3zo4frxdf:e12","role":"button"},{"available_actions":["Click","RightClick","SetFocus"],"name":"Address and search bar","placeholder":"Ask Google or type a URL","ref_id":"@s35ww3zo4frxdf:e13","role":"textfield","value":"https://gemini.google.com/app/abcdef1234567890"},{"available_actions":["Click","RightClick"],"ref_id":"@s35ww3zo4frxdf:e14","role":"button","states":["hidden"]},{"available_actions":["Click","RightClick"],"ref_id":"@s35ww3zo4frxdf:e15","role":"button","states":["hidden"]},{"available_actions":["RightClick"],"children":[{"available_actions":["RightClick","Click"],"ref_id":"@s35ww3zo4frxdf:e16","role":"button","states":["
```
