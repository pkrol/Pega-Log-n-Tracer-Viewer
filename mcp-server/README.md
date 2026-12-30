# pega-diag MCP server

Read-only Pega **Tracer**, **logs** and **Clipboard** as MCP tools, so an AI agent can run a rule (e.g. Infinity Authoring MCP
`run-data-page`) and immediately see what happened inside Pega. Raw data goes to files; the model gets only short
summaries made by the Python CLIs (`../src`).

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
| `pega_diag_status` | browser, tab, tracing state, saved files, snapshots |

## Install
Needs Node 18+, Python 3 with `../requirements.txt`, Edge or Chrome.

```
cd mcp-server
npm install
npm test            # offline: fake Pega (test/fake-pega.mjs), headless Edge
```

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
| `PEGA_DIAG_PYTHON` | `py` on Windows, else `python3` |
| `PEGA_DIAG_MAX_CHARS` | `12000` per tool answer |

## Safety
Read-only. Attach without force (fails if another Tracer is attached), always detach (also on server exit),
uses the operator's own Tracer and log rights. Traces and logs stay on the local disk.
Clipboard: same requests as the Dev Studio Clipboard Viewer (no Edit / Execute Activity), own thread `!PTCLIP`,
selection reset to the own requestor after every call, secrets masked unless `unmask`. Constellation (DX API) case
pages are not kept on the clipboard after a request - use `tracer_attach` with `values` for them.
