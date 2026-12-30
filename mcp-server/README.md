# pega-diag MCP server

Read-only Pega **Tracer**, **logs** and **Clipboard** as MCP tools, so an AI agent can run a rule (e.g. Infinity Authoring MCP
`run-data-page`) and immediately see what happened inside Pega. Raw data goes to files; the model gets only short
summaries made by the analysis modules in `lib/` (Node port of the Python CLIs in `../src`, same output, run in-process).

## Tools

| Tool | Does |
|---|---|
| `pega_open` | opens / finds the Pega tab, waits until Dev Studio is ready (`READY node …`) |
| `tracer_list_requestors` | BROWSER / APP / BATCH requestors on the node, newest first, optional operator regex |
| `tracer_attach` | attach (no force) + background capture; `rulesets`, `eventTypes`, `values` (page values), `force` |
| `tracer_poll` | moves events from the browser to memory, counts FAIL / exceptions |
| `tracer_detach` | stop, **always detach**, save JSON, return summary (slowest, FAIL, connectors, data pages) |
| `tracer_query` | new question on the saved trace or a classic Tracer XML: `type`, `rule`, `text`, `status`, `minMs`, `prop`, `count` |
| `logs_fetch` | reads PEGA / ALERT / … log (Log Viewer stream), returns grouped ERROR / WARN with root cause |
| `logs_search` | search the fetched log: level, category, text, operator, app, time window, `onlyNew`, `by` |
| `clipboard_pages` | page tree of a requestor / thread: user pages, data pages per level (thread / requestor / node, with params), system pages; lists the threads |
| `clipboard_page` | one page, all values as `path = value` (name, embedded path, or DP with params `D_X[ID:"1"]`); `prop` regex |
| `clipboard_search` | reads all pages (~3 s / 100 pages) and finds a value / property / page: `query`, `prop`, `value`, `pages`, `where` |
| `clipboard_snapshot` / `clipboard_diff` | before / after a click or rule run: pages added / removed, values changed (`pzLoadTime` hidden by default) |
| `pega_diag_status` | browser, tab, tracing state, saved files, snapshots, settings file and settings in use |
| `pega_diag_cleanup` | deletes the raw files (not masked) of this session, or `all` pega-diag files |

## Install
Needs Node 20+ and Edge or Chrome. No Python.

```
cd mcp-server
npm install
npm test            # offline: unit + parity with the Python CLIs (skipped without Python) + fake Pega (test/fake-pega.mjs), headless Edge
```

The same analysis on the command line (saved traces, logs, clipboard dumps):
`node cli.mjs tracer --file trace.xml --count ruleset`, `node cli.mjs logs --log PegaRULES.log --by app`,
`node cli.mjs clipboard --dump clip.json --find MOCK500` (options as in the Python CLIs).

Copilot CLI, one command (or edit `~\.copilot\mcp-config.json` as below):

```
copilot mcp add pega-diag --env PEGA_URL=https://<host>/prweb/app/<app>/ -- node C:\path\to\PegaTracer\mcp-server\server.mjs
```

No Pega-side install and no OAuth client: the server logs in through its own browser window (once) and uses the
operator's own Dev Studio rights.

Copilot CLI (`~\.copilot\mcp-config.json`):

```json
"pega-diag": {
  "type": "local",
  "command": "node",
  "args": ["C:\\path\\to\\PegaTracer\\mcp-server\\server.mjs"],
  "env": { "PEGA_URL": "https://<host>/prweb/app/<app>/" },
  "tools": ["*"]
}
```

Claude Code: `claude mcp add pega-diag -e PEGA_URL=https://<host>/prweb/app/<app>/ -- node C:\path\to\PegaTracer\mcp-server\server.mjs`

## Browser and login
- Default: own Edge window with a persistent profile `~/.pega-diag/profile`. The browser starts at the first tool call.
  **First time: log in in that window** (`pega_open` says `NOT READY` until Dev Studio is loaded). Later the
  session or SSO cookie in the profile is reused.
- `PEGA_DIAG_CDP=http://127.0.0.1:9222`: use a browser you started with `--remote-debugging-port=9222`
  (for example the same browser as the Playwright MCP with `--cdp-endpoint`). No second login.

| Env | Default |
|---|---|
| `PEGA_URL` | – (or pass `url` to `pega_open`) |
| `PEGA_DIAG_CDP` | – (own browser) |
| `PEGA_DIAG_CHANNEL` | `msedge` (`chrome`) |
| `PEGA_DIAG_PROFILE` | `~/.pega-diag/profile` |
| `PEGA_DIAG_OUT` | `~/.pega-diag/data` (traces, logs) |
| `PEGA_DIAG_HEADLESS` | – (`1` = no window, only after the first login) |
| `PEGA_DIAG_MAX_CHARS` | `12000` per tool answer |
| `PEGA_DIAG_MASK` | – extra regex on property / key names to mask |
| `PEGA_DIAG_MASK_PAGES` | – extra regex on page names: all values masked |
| `PEGA_DIAG_MASK_VALUES` | – extra regex on values / log text, each match becomes `***` |
| `PEGA_DIAG_NO_UNMASK` | – (`1` = `unmask` is ignored) |
| `PEGA_DIAG_CLEANUP` | – (`1` = delete the raw files of the session when the server stops) |
| `PEGA_DIAG_CONFIG` | `~/.pega-diag/config.json` (settings file) |

**Settings file (simpler than env):** `~/.pega-diag/config.json` - created empty at the first start, read at every call
(no restart). Own mask lists (`mask.keys`, `mask.pages`, `mask.values`), `noUnmask`, `cleanupOnExit`, `maxAgeDays`.
Example and table: root README, section "Data protection". The env variables above add to the file.
Details: root README, section "Data protection".

## Safety
Read-only. Attach without force (fails if another Tracer is attached), always detach (also on server exit),
uses the operator's own Tracer and log rights. Traces and logs stay on the local disk (raw, not masked -
`pega_diag_cleanup` or `PEGA_DIAG_CLEANUP=1` deletes them). Answers to the model are masked: secrets in log lines,
Tracer page values and clipboard values (own lists via `PEGA_DIAG_MASK*`, `unmask` can be switched off).
Clipboard: same requests as the Dev Studio Clipboard Viewer (no Edit / Execute Activity), own thread `!PTCLIP`,
selection reset to the own requestor after every call, secrets masked unless `unmask`. Constellation (DX API) case
pages are not kept on the clipboard after a request - use `tracer_attach` with `values` for them.
