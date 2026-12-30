# Install guide

Four independent parts. Take only what you need.

| Part | For | Needs |
|---|---|---|
| A. Ruleset (footer icons) - not public yet | everyone on one Pega app | Dev Studio, rights to import and to change the application rule |
| B. Bookmarklets | one person, no import | a browser with a bookmarks bar |
| C. AI agent via Playwright MCP (advanced) | Copilot CLI or Claude Code users | Python 3.10+, Playwright MCP, Edge/Chrome |
| D. MCP server `pega-diag` | any MCP client (Copilot CLI, Claude Code) - nothing to install in Pega | Node 20+, Edge/Chrome (no Python) |

Verified on Pega Infinity 25.1. Other versions are not tested yet. The tools use the
operator's own Tracer, log and Clipboard rights: an operator who cannot open the classic Tracer / Log Viewer /
Clipboard cannot use them.

## Try it first (no Pega)
Open `prototype/tracer-lens-demo.html` in a browser. It contains three **synthetic** traces (fictional app
"Acme Claims", built by `prototype/demo_data.py`): a case open with a REST data page, a data page with page values,
and the same data page with a FAIL step. No client or lab data.

## A. Ruleset `PegaLogNTracerViewer` (icons in the Dev Studio footer)
1. The product zip is not public (it contains a copy of a Pega file); a Pega component is in progress. Until then use B or D.
   Current version: **01-01-02**
   (Tracer Lens, Log Viewer, Clipboard Lens); 01-01-01 has only Tracer Lens and Log Viewer.
2. Dev Studio > Configure > Application > Distribution > Import > the zip > Next until done.
3. Application rule > Definition > Application rulesets > Add `PegaLogNTracerViewer:01-01` > Save.
4. Log off and log on (or reload with Ctrl+F5). Footer: **Tracer Lens**, **Log Viewer**, **Clipboard Lens**.

Remove: take the ruleset out of the application rule and reload. Nothing else changes.
New version: import the new zip (`01-01-02`, ...). The footer icons load the tool with no cache, so the next click
uses the new version.

## B. Bookmarklets (no import)
1. Download `PegaLogNTracerViewer-tools-<version>.zip` from the GitHub **Releases** page and open the three files in
   its `bookmarklets\` folder in the browser. (From a clone: `prototype/pega-tracer-lens-bookmarklet.html`,
   `browser/pega-log-viewer-bookmarklet.html` and `browser/pega-clipboard-lens-bookmarklet.html`.)
2. Drag the link to the bookmarks bar.
3. Open Dev Studio (logged in), click the bookmark.

The bookmarklet contains the whole tool, so after an update you drag the new link again.

## C. AI agent via Playwright MCP (advanced)
Most users want **D** (MCP server). This option is for agents that already drive a browser with the Playwright MCP.
1. Clone the repository. Python: `py -m pip install -r requirements.txt` (only `websocket-client`).
2. Playwright MCP in the agent config (Copilot CLI: `~\.copilot\mcp-config.json`, Claude Code: `claude mcp add`):
   `npx @playwright/mcp@latest --browser msedge` (or chrome). Log on to Dev Studio in that browser.
3. Tell the agent to read `README.md` (section "Tools" and "AI agent") and to load `browser/remote-tracer.js`,
   `browser/pega-logs.js` or `browser/pega-clipboard.js` into the Dev Studio tab (`PT`, `LV`, `CB`).
4. Say, for example: "get ready, trace me", "stop", "what is in the logs?".

Offline analysis without the agent (files you saved or the classic Tracer "Save" XML). Node only (after
`cd mcp-server; npm install`), same options as the Python CLIs in `src/`:

```
node mcp-server\cli.mjs tracer --file C:\path\trace.xml --count ruleset
node mcp-server\cli.mjs tracer --rows tmp\trace.json --status FAIL,WARN --format md
node mcp-server\cli.mjs logs --log C:\path\PegaRULES.log --level "ERROR|WARN" --top 15
node mcp-server\cli.mjs clipboard --dump tmp\clip.json --find MOCK500
```

Python gives the same output: `cd src; py -m pega_tracer ...`, `py -m pega_logs ...`, `py -m pega_clipboard ...`.

## D. MCP server `pega-diag`
Tracer, logs and Clipboard as MCP tools for an AI agent (Copilot CLI, Claude Code, any MCP client).
**Nothing to install in Pega** - the ruleset (A) is NOT needed for the MCP. The server does not use a Pega API or an
OAuth client: it opens its own browser window, you log in to Dev Studio once, and the tools run inside that session
with your own rights (the same requests as the Dev Studio Tracer, Log Viewer and Clipboard).

Needs: Node 20+ (no Python - the analysis runs inside the server), Edge or Chrome, an operator
with Dev Studio access (Tracer, Log Viewer and Clipboard rights). The traced / read requestor must be on the node of
your session.

1. Get the repo and install: `git clone <repo>` → `cd mcp-server` → `npm install` (optional check: `npm test`, offline).
2. Register the server (Copilot CLI, one command):
   ```
   copilot mcp add pega-diag --env PEGA_URL=https://<host>/prweb/app/<app>/ -- node C:\path\to\PegaTracer\mcp-server\server.mjs
   ```
   (or edit `~\.copilot\mcp-config.json`, see `mcp-server/README.md`; Claude Code: `claude mcp add pega-diag -e PEGA_URL=... -- node ...\server.mjs`).
3. Restart the CLI (`/restart`), check with `/mcp` that `pega-diag` is connected.
4. Ask the agent: "open Pega" (tool `pega_open`). An Edge window opens - **log in once** (SSO works). When
   `pega_open` says `READY node …`, the tools work. The profile `~/.pega-diag/profile` keeps the session for next time.
5. Try: "list requestors", "trace me while I click", "what errors are in the PEGA log?", "where is MOCK500 on my clipboard?".

Notes: `PEGA_DIAG_CDP=http://127.0.0.1:9222` reuses a browser you started with `--remote-debugging-port=9222` (no
second login). Several systems: call `pega_open` with another URL. The server's own browser session is a separate
BROWSER requestor - to trace or read **your** clicks, pick your requestor by ID (`tracer_list_requestors`).

## Open and save traces (Tracer Lens)
- **Save** downloads the trace on the screen as JSON (`<name>_<yyyyMMdd-HHmm>.json`), to share or to attach to a ticket.
- **Open…** loads such a JSON or a **classic Tracer XML** (Tracer > Save, unzipped). Measured: 25 MB / 3 213 events
  in 2.2 s. "My rulesets" is suggested from the most frequent non-Pega rulesets; you can change it, the browser remembers it.

## Safety
Read-only. Tracer attach is without force (no takeover of another Tracer) and always detaches. Traces and logs can
contain client data: do not commit them, do not send them outside the project. The MCP server masks secrets in what
the model sees and can delete its raw files - see README, section "Data protection" (settings file
`~/.pega-diag/config.json` with your own mask list, or env `PEGA_DIAG_MASK*`,
`PEGA_DIAG_NO_UNMASK=1`, `PEGA_DIAG_CLEANUP=1`, tool `pega_diag_cleanup`).
