# PegaTracer - Pega runtime diagnostics (Tracer + logs + Clipboard), read-only

Direct, read-only access to the Pega **Tracer**, **logs** and **Clipboard** for people and for AI agents, without the classic
Tracer / Log Viewer / Clipboard UIs. Verified on Pega Infinity 25.1.

## Quick start (1 minute, nothing to import into Pega)
1. Download `PegaLogNTracerViewer-tools-<version>.zip` from [Releases](../../releases/latest) and unzip it.
2. Show the bookmarks bar (`Ctrl+Shift+B`). Open each file in `bookmarklets\` and drag the link to the bar.
3. Log in to Dev Studio and click **Tracer Lens**, **Log Viewer** or **Clipboard Lens**.

Try it without Pega: `demo\tracer-lens-demo.html` (synthetic data). AI agents: [MCP server](INSTALL.md#d-mcp-server-pega-diag).
All install options: [INSTALL.md](INSTALL.md).

## Tools

| Tool | For | Start |
|---|---|---|
| **Pega Log Viewer** (`browser/pega-log-viewer.js`) | people, no LLM | bookmarklet `browser/pega-log-viewer-bookmarklet.html`, or paste the .js in DevTools console of a logged-in Dev Studio tab |
| **Tracer Lens** (`prototype/pega-tracer-lens.js`) | people, no LLM | bookmarklet `prototype/pega-tracer-lens-bookmarklet.html`, or paste the .js in the console; offline demo `prototype/tracer-lens-demo.html` |
| `PT` remote tracer (`browser/remote-tracer.js`) | AI agent via Playwright | `browser_run_code_unsafe filename=browser\remote-tracer.js`, then `PT.list / attach / poll / detach` |
| `LV` log helper (`browser/pega-logs.js`) | AI agent via Playwright | same, then `LV.get('PEGA')` |
| `pega_tracer` CLI | AI agent / scripts | `node mcp-server\cli.mjs tracer --rows tmp\trace.json [--status FAIL,WARN] [--format md]` (same in Python: `cd src; py -m pega_tracer ...`) |
| `pega_logs` CLI | AI agent / scripts | `node mcp-server\cli.mjs logs --log tmp\pega.log --level "ERROR\|WARN" --top 15` (`--new`, `--by app`; Python: `py -m pega_logs`) |
| **Clipboard Lens** (`browser/pega-clipboard-lens-bundle.js`) | people, no LLM | bookmarklet `browser/pega-clipboard-lens-bookmarklet.html`, or paste the bundle in the console of a Dev Studio tab |
| `CB` clipboard reader (`browser/pega-clipboard.js`) | AI agent via Playwright | `browser_run_code_unsafe` → `page.addScriptTag({path})`, then `CB.pages / page / dump / threads / requestors` |
| `pega_clipboard` CLI | AI agent / scripts | `node mcp-server\cli.mjs clipboard --dump tmp\clip.json --find MOCK500` (`--page`, `--pages`, `--prop`, `--value`, `--diff OLD`; Python: `py -m pega_clipboard`) |
| `pega-diag` MCP server (`mcp-server/`) | AI agent | Tracer, logs and Clipboard as MCP tools, see `mcp-server/README.md` |

**Dev Studio icons (ruleset `PegaLogNTracerViewer`, not public yet - a Pega component is in progress)**: "Tracer Lens" and "Log Viewer" in the Dev Studio footer, next
to Tracer / Clipboard / Live UI. See [Install as a Pega ruleset](#install-as-a-pega-ruleset).
"Clipboard Lens" is the third icon: Text File `webwb/plntv_clipboardlens.js` (= `browser/pega-clipboard-lens-bundle.js`)
+ the launcher in the `pyPegaSilverlight.js` override, both in ruleset version **01-01-02**.

All tools run inside the user's logged-in browser session (same origin, cookies). No passwords, no tokens, nothing
is stored on disk except what the user saves.

### Pega Log Viewer
Read Pega logs in a floating window in Dev Studio, without the classic Log Viewer.

- **Load or Live:** load once, or refresh every N seconds. New entries show in green, newest on top.
- **Search:** text or regex, match case, NOT (exclude).
- **Filters:** level, application, logger (regex), operator or requestor, last N minutes.
- **Views:** lines, grouped errors, per application.
- **Save:** downloads the filtered `.log`, with the time range in the file name.
- **Files:** PEGA, ALERT / ALERTSECURITY (Pega0xxx alert records), SECURITYEVENT (JSON), DATAFLOW.

Window controls:

| Control | Does |
|---|---|
| LIVE button | grey = off, red pulsing = live (same as in the Tracer Lens) |
| `⧉` pop-out | opens a separate full-size browser window; Live keeps working |
| `⇲` dock (in the popup) | returns to the window in Dev Studio, keeps filters and view |
| title bar | drag to move, `_` minimize, `▢` maximize, `✕` close |

### Tracer Lens
The Pega Tracer as a readable, collapsible call tree.

**Tree**
- Begin / End pairs are one node with the time in ms. FAIL steps are red.
- Platform steps are collapsed: "Only my code" (rulesets regex).
- Search: regex on rule names and values. `#959` jumps to event 959.

**Side panel**
- **Hot spots:** problems, slowest in my code, slowest overall, data page loads, most frequent.
- **Details:** changed and new clipboard values ("params").
- **Watch property:** timeline of one property's values.
- **Stats:** self-time pie chart and top rules.

**Live tracing**
- Connection pill: grey `○ DISCONNECTED · Start`, red pulsing `● LIVE · Stop` (also in the window title).
- **Clear** empties the tree and the counter; Live continues.
- **Requestor:** list with BROWSER first, `+ batch` adds batch requestors.
- **Capture:** `only rulesets` is a server-side Tracer setting applied at Start - it is NOT a search. `+ page values` reads parameter and page values.
- **DP cache hits** (top bar): off hides the "instance found / is fresh" noise.
- Every option has a tooltip. `×` or Esc clears a text field.

**Safety**
- Start attaches **without force**: no silent takeover of another Tracer.
- Stop or close always detaches. Disconnect keeps the window and the captured tree.
- Requestor and ruleset inputs are locked while live.
- Auto-stop at 50 000 events.

**Windows and files**
- **Pop-out** `⧉`: moves the Lens to a separate browser window (for example a second monitor). Live keeps working, also after a Dev Studio reload. Closing the popup detaches.
- **Dock** `⇲`: returns to the window in Dev Studio and closes the popup. The Lens starts a fresh trace.
- **Save:** downloads the trace as JSON.
- **Open…:** loads such a JSON or a classic Tracer "Save" XML (25 MB in 2.2 s). `node mcp-server\cli.mjs tracer --file trace.xml` reads the same XML.

### Clipboard Lens
Search the clipboard instead of clicking through it.

**How to use**
1. Pick a requestor (your own session, or another browser / user / APP requestor on this node) and a thread.
2. Click **Load** (about 3 s for 100 pages).
3. Type in one search box over **all** pages: page names, property paths and values.
4. Click a hit to open the page with the line marked. In a page, click a line to copy `page.path`.
5. Window: drag by the title bar, `⧉` pop-out to a separate browser window (keeps the loaded pages, search and
   snapshot), `⇲` dock back into the Pega tab, `_` minimize, `▢` maximize.

**Search options**
- Text or regex.
- Scope: all, names, properties, values.
- Filter: user, data page (thread / requestor / node), system.
- Left panel: pages per group with hit counts. Right panel: hits as `page [where] .path = value`.

**Snapshot and Diff**
- **Snapshot** before a click, **Diff** after it.
- Shows pages added and removed, and values changed (old → new).

**Safety**
- Secrets are masked by default (`unmask` shows them).
- Same requests as the Dev Studio Clipboard Viewer, on its own thread `!PTCLIP`. Your open Clipboard window keeps its state.
- After every read, the selection goes back to your own requestor.

**Limits**
- **Constellation (DX API) case pages are not on the clipboard after a request** (stateless). Use the Tracer Lens with page values.
- Reading a data page applies its refresh strategy, like the Dev Studio Clipboard: a stale data page can reload. The diff hides `pzLoadTime` unless "load times" is ticked.
- Value Lists at the top level are not readable.
- Protocol details: `references/clipboard-protocol.md`.

## Use cases and options

### Tracer Lens (people, no AI)
| I want to… | Do this |
|---|---|
| trace my own clicks | footer **Tracer Lens** → requestor = `BROWSER <me>` (first in the list) → **Start** → click in the app → **Stop** |
| trace another operator / a service (MCP, REST = `APP`) | pick the requestor in the list (`+ batch` adds queue processors / job schedulers / agents) |
| see only my code, faster | `My rulesets` regex (view filter) + `capture: only rulesets` (server-side Tracer setting, set before Start) |
| see page / parameter values | tick **`+ page values`** before Start (default off). Values are read live, while tracing (6 parallel `getEvent` calls per batch, End / Data Page / Exception events, values cut at 2000 chars), shown in the details panel. Slower, so only when needed. |
| find what is slow | side panel hot spots + **Stats** (self-time pie per ruleset + top rules) |
| find errors | `Problems only` |
| hide data page cache noise | `DP cache hits` off (default) |
| follow one property | `watch` field → timeline of its values (needs `+ page values`) |
| big screen | `⧉` pop out, `⇲` dock back |

### Log Viewer (people, no AI)
Load once or **LIVE** (every N s, new entries green, newest on top) → filters (level, app, logger, operator /
requestor, last N min) → search (text / regex / case / NOT) → views lines / grouped errors / per app → Save `.log`.

### AI agent (MCP server `pega-diag`)
No skill or extra prompt needed: each MCP tool describes when and how to use it.
The agent uses the `pega-diag` MCP tools (or `PT` / `LV` through the Playwright MCP) in the logged-in browser tab and the analysis CLIs on the saved files. Only the small
CLI output goes to the model, never the whole log or trace. The Pega Infinity MCP only **runs** rules
(`run-data-page`, `create-case`, …); it does not trace.

| You say | Agent does |
|---|---|
| "get ready, trace me" | finds your `BROWSER` requestor (operator ID + latest activity), attaches with your rulesets only, starts the background stream (`PT.start`), answers "Listening - go ahead and click" with the requestor ID |
| … "with values" | same, plus page / parameter values (live `getEvent`). **Only on request** - default is without values. |
| "trace operator X" / "requestor ID …" | traces that operator / requestor instead of you (needs Remote Tracer rights, same node) |
| "stop" / "done" | stops the stream, detaches, saves `tmp/trace.json` (or `chunk-*.json`), summarises: call chain, errors, slowest steps, counts |
| more questions on the same trace | new `tracer_query` / `pega_tracer` query on the saved file (< 1 s), no new clicking: "how many times did D_X run", "only FAIL", "what set .Status" (needs values), "10 slowest steps" |
| "trace D_X through the MCP" | attaches to the MCP `APP` requestors (pool - all recently active), runs the rule via MCP, polls, detaches, counts |
| "what is in the logs?", "errors of my app" | `LV.get` whole log to file → `pega_logs` groups by signature + root cause, platform noise separated |
| "get ready for logs" … "stop" | fetch before and after, `--new` = only entries from that period |
| "refresh the logs" | new fetch; the old file is replaced |

Rules: one Tracer per requestor (close the classic Tracer on yourself first); always detach; data stays in `tmp/`
until the next trace / fetch overwrites it. Server-side filters are rulesets and event types only - Pega's Tracer has
no class filter; filter by class later in the analysis (`--rule`, `--text`, `--prop`).

## Install as a Pega ruleset
Product file `dist/PegaLogNTracerViewer_01-01-01.zip` (not published - it contains a copy of the Pega file
`webwb/pyPegaSilverlight.js`; rebuild it from the product rule). Content: ruleset `PegaLogNTracerViewer`
01-01-01 with 3 Text Files (`webwb`, `js`):

| Text File | Content |
|---|---|
| `plntv_tracerlens.js` | `prototype/pega-tracer-lens.js` |
| `plntv_logviewer.js` | `browser/pega-log-viewer.js` |
| `pyPegaSilverlight.js` | override: the original Pega file + `pega/plntv-launcher.js` appended |

1. Dev Studio > Configure > Application > Distribution > Import → the zip.
2. Application rule → Application rulesets → Add ruleset `PegaLogNTracerViewer:01-01` → Save.
3. Reload Dev Studio (clear the browser cache if the icons do not show). Footer: **Tracer Lens**, **Log Viewer**.

How it works: Dev Studio always loads the static file `webwb/pyPegaSilverlight.js` (a legacy Silverlight helper,
py = overridable). The override keeps the original code and adds the launcher. The launcher puts two items into the
footer (`Data-Portal pzStudioFooter` is Final, so no section override) and on click loads the tool from `webwb`
(no cache), so a re-import of a new version is used at the next click.
Build the delivery: product rule `PegaLogNTracerViewer 01.01.01` (in your application ruleset, "Allow unlocked ruleset
versions" on) → Create product file. Update: change the Text Files in a new ruleset version (`01-01-02`), never
overwrite a delivered one. No privilege in v1: the icons are only in Dev Studio and the tools use the user's own
Tracer / log rights.

## Build
`cd prototype; py build.py` generates the demo, `pega-tracer-lens.js`, both bookmarklets.

## Tests (offline, no Pega needed)
`npm install` once, then `npm test` (Playwright, installed Edge; `PW_CHANNEL=chrome` for Chrome) and
`npm run test:py` (Python parser). Run `py prototype\build.py` first - the tests use the built files.
MCP server and the Node CLIs: `cd mcp-server; npm test` (unit tests, parity with the Python CLIs - skipped without
Python - and an end-to-end run against a fake Pega).

| File | Checks |
|---|---|
| `test/e2e/lens-demo.spec.js` | synthetic demo only, tree per dataset, FAIL + Problems only, parameter / primary page, Save → Open JSON, Open classic XML + ruleset suggestion, My rulesets remembered |
| `test/e2e/footer-and-logviewer.spec.js` | mocked Dev Studio: footer icons, Lens full height also after reopen (150 px regression), Log Viewer load + text filter |
| `test/test_parser.py` | classic Tracer XML: order, FAIL info, params / primary page, CLI `--status` |
| `mcp-server/test/cli.test.mjs` | Node CLIs: same cases as `test/test_*.py` + logs (grouping, root cause, `--by`, `--count`) |
| `mcp-server/test/parity.test.mjs` | 35 argument sets: Node output == Python output, byte for byte |
| `mcp-server/test/server.test.mjs` | MCP over stdio against `fake-pega.mjs`: open, trace, logs, clipboard, diff |

Fixtures are synthetic (`test/fixtures/`: classic Tracer XML, trace rows, PegaRULES log). Live Tracer / logs on a lab are tested manually.

## Layout

| Path | Content |
|---|---|
| `browser/` | in-browser tools: Log Viewer, `PT`, `LV` |
| `prototype/` | Tracer Lens: template, loader, build, demo, screenshots `shot-*.png` |
| `pega/` | `plntv-launcher.js` - Dev Studio footer launcher (appended to the `pyPegaSilverlight.js` override) |
| `dist/` | Pega product zip - git-ignored |
| `src/` | Python CLIs `pega_tracer` (also live mode `--cdp`), `pega_logs`, `pega_clipboard` |
| `mcp-server/` | MCP server `pega-diag`; `lib/` = Node port of the three CLIs (used in-process), `cli.mjs` = command line |
| `references/` | `tracer-protocol.md` (Tracer HTTP protocol, collision findings), `logs-access.md` |
| `ROADMAP.md` | all features: done, next, ideas, risks |
| `tmp/` | raw traces and logs from the lab - git-ignored |

## Data protection
What the AI model sees (MCP server `pega-diag` and the CLIs `pega_tracer`, `pega_logs`, `pega_clipboard`):

- **Masked by default** (shown as `***`):
  - values of keys like `password`, `pwd`, `secret`, `credential`, `apikey`, `privatekey`, `authorization`, `cookie`, `...token`;
  - all values of the pages `AccessTokenPage` and `D_pzSSOAttributes`;
  - in free text (log messages, stack traces, Tracer step info): `key=value`, `key: value`, `"key":"value"`,
    `<Key>value</Key>` with such keys, `Bearer ...`, `Basic ...` and JWTs (`eyJ...`).
  - Where: clipboard values, Tracer parameter and primary page values, log lines. Searches (`--text`, `--find`) run on
    the masked data, so a secret is not found by its value.
- **Your own mask list: settings file `~/.pega-diag/config.json`** (Windows: `C:\Users\<you>\.pega-diag\config.json`;
  other path: env `PEGA_DIAG_CONFIG`). The MCP server creates it empty at the first start; the server and the CLIs
  read it at every call, so a change works without a restart. Each entry is a case-insensitive regex; a plain word
  matches anywhere in the name (`^Name$` = exact name). Your client's own names are not in the defaults - add them:

  ```json
  {
    "mask": {
      "keys":   ["UserPW", "Kennwort", "SessionKey", "^x-api-auth$", "^(IBAN|BirthDate|TaxID)$"],
      "pages":  ["^D_Partner"],
      "values": ["[A-Z]{2}\\d{20}", "\\S+@\\S+"]
    },
    "noUnmask": true,
    "cleanupOnExit": false,
    "maxAgeDays": 7
  }
  ```

  | Setting | Env (added to the file) | Does |
  |---|---|---|
  | `mask.keys` | `PEGA_DIAG_MASK` | masks the values of these property / key names (page values, `key=value` in logs, `<Key>` in XML) |
  | `mask.pages` | `PEGA_DIAG_MASK_PAGES` | masks all values of these pages |
  | `mask.values` | `PEGA_DIAG_MASK_VALUES` | masks each match in any value or text, e.g. IBAN or e-mail |
  | `noUnmask: true` | `PEGA_DIAG_NO_UNMASK=1` | switches off `unmask` / `--unmask` completely (the tool says that it ignored it) |
  | `cleanupOnExit: true` | `PEGA_DIAG_CLEANUP=1` | deletes the raw files of the session when the MCP server stops |
  | `maxAgeDays: N` | – | at server start deletes raw files older than N days (0 = keep) |

  A broken settings file (invalid JSON) stops the analysis with an error, so a mask list is never ignored silently.
  `pega_diag_status` shows the file path and the settings in use.

- **Raw files are NOT masked.** The server saves full traces, logs and clipboard dumps to `~/.pega-diag/data`
  (`PEGA_DIAG_OUT`) so that it can answer new questions without a new click. They stay on your disk only.
  Delete them with the tool `pega_diag_cleanup` (this session, or `all`), on exit (`cleanupOnExit`) or by age
  (`maxAgeDays`). For a team rollout, agree who may read this folder (shared PCs, backups, cloud sync) and set `maxAgeDays`.
- The in-browser viewers (Log Viewer, Tracer Lens, Clipboard Lens) show the data unmasked to the logged-in user
  (same as the classic Pega tools); only the Clipboard Lens masks secrets by default.

## Safety
- Read-only. The tools do not change rules, settings, log levels or Tracer settings of other users.
- Tracer: always detach (`pzDestroyQueue=true`); never use `pzForceDisconnect` unless explicitly asked.
- Pega portals react to document-level key/input events: injected UIs stop event propagation at their root.
- No decompiled Pega code in this repo.
- `prototype/tracer-lens-demo.html` contains only synthetic data (`prototype/demo_data.py`, fictional "Acme Claims").
  Real traces stay in `tmp/` (git-ignored).

Install for colleagues (ruleset, bookmarklets, AI skill): [INSTALL.md](INSTALL.md).

## MCP server `pega-diag`
Tracer, logs and Clipboard as MCP tools for any AI agent (`tracer_*`, `logs_*`, `clipboard_*`), read-only, always detach,
secrets masked (see [Data protection](#data-protection)). Node.js only. See [mcp-server/README.md](mcp-server/README.md).

## License
MIT, see [LICENSE](LICENSE). Not an official Pega product; not supported by Pegasystems.
