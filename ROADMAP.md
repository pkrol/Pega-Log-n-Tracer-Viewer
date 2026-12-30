# Roadmap - Pega Log'n'Tracer Viewer

Goal: read the Pega Tracer and Pega logs directly and read-only - for a person without an LLM (in-browser viewers)
and for an AI agent (helpers, CLIs, later an MCP server). Focus on the developer's own application code, not on
platform noise. Long-term: share with colleagues and the Pega community; possibly propose the Lens idea to Pega.

Status: DONE / NEXT (agreed, not started) / IDEA (discussed, needs a decision) / RISK (not verified).

## 1. Pega Log Viewer (in-browser, no LLM)

| Feature | Status |
|---|---|
| Floating window in any logged-in Pega tab, bookmarklet or console paste | DONE |
| Load once / Live every N s, new entries green, newest on top | DONE |
| Search text / regex / case / NOT with highlight; filters level, app, logger regex, operator / requestor, last N min | DONE |
| Views: lines, grouped errors (masked signature + root cause), per application | DONE |
| Click = stack trace; ALERT click = all alert fields | DONE |
| Files: PEGA, ALERT, ALERTSECURITY, SECURITYEVENT (JSON), DATAFLOW | DONE |
| Save filtered entries as `<TYPE>_<date>_<from>-<to>_GMT_<n>entries.log` | DONE |
| Title bar like the Lens: drag, minimize, maximize, close | DONE |
| Pop-out `⧉` into a separate full-size window; LIVE in the window title | DONE |
| Dock `⇲`: back from the popup to the embedded window, filters and view kept | DONE |
| Perf stats in the status bar; DOM cap 3000 rows | DONE |
| Incremental fetch (only the new tail) instead of re-reading the whole file each Live tick - needed for big prod logs | NEXT |
| Server-side filter (`filterString` of the classic viewer) for very large files | IDEA |
| Pega0xxx alert catalogue: show the meaning of PEGA0005, PEGA0001, ... with a link to the docs | IDEA |
| Jump from a log entry (requestor ID) to the Tracer Lens on the same requestor | IDEA |
| Multi-node: choose the node, merge logs of all nodes | IDEA |
| Log-Usage / PAL data (memory, DB time per requestor) | IDEA |

## 2. Tracer Lens (in-browser, no LLM)

| Feature | Status |
|---|---|
| Call tree: Begin/End pairs as one node with ms; DP Load Begin/End paired; DP lookups as leaves | DONE |
| "Only my code": rulesets regex, platform runs collapse to "... platform: N calls" stubs (expandable) | DONE |
| Colours: FAIL red, ms badges (>= 50 ms orange, >= 500 ms red) | DONE |
| Hot spots: problems, slowest in my code, slowest overall, DP loads, most frequent; click = jump to node | DONE |
| Details: Parameter / Primary page with changed (yellow) and new (green) values vs the previous event | DONE |
| Watch property timeline (how a property value changes over the trace) | DONE |
| Search regex on rule / values; `#959` = jump to event sequence 959 | DONE (`#seq` not yet tested live) |
| "Stats" checkbox: self-time pie by ruleset + top rules bar chart | DONE |
| Expand all / Collapse on the left, above the tree | DONE |
| Live: requestor list (BROWSER first, optional BATCH), server ruleset filter, Start / Stop | DONE |
| Attach without force (no silent takeover of another Tracer); always detach on Stop / close | DONE |
| Guard: auto-stop at 50 000 events; minimize keeps tracing | DONE |
| Connection pill LIVE / DISCONNECTED (red pulse, window title); live bar grouped: trace / options / clear | DONE |
| Launch icon in Dev Studio (ruleset packaging, e.g. a footer/toolbar button) | DONE (footer icons, ruleset PegaLogNTracerViewer, see 4a) |
| Pop-out `⧉`: Lens in a separate browser window (second monitor), live via `window.opener` | DONE |
| Dock `⇲`: back from the popup to the embedded Lens (fresh trace) | DONE |
| Tooltips on all options; fixed-width pill; Clear resets the counter; `×` clear buttons; "DP cache hits" filter; empty-state message | DONE |
| Responsive bars: one line per bar from ~1300 px, clean wrap below; compact counters (details in tooltip) | DONE |
| Explain "hot spots" and "Seq" in the UI (help line in the side panel) | NEXT |
| Save / load a trace as JSON + open classic Tracer "Save" XML (share with a colleague, attach to a ticket) | DONE |
| Compare two traces (success vs HTTP 400): diff of the trees and of the values | IDEA |
| **"Why this request failed" panel** (seen in a LinkedIn clone, 2026-12-22): ordered cause chain (connector HTTP 422 → DT adds message, pzStatus valid→false → activity step fails, unwinds N callers), each with "Show"; buttons Copy summary / Show call path | NEXT |
| **Story view**: narrative lines ("page message added to pyWorkPage, pzStatus valid → false", "then unwinds through 9 calling steps"), Summary / Detailed / All folding ("92 Pega rules folded") | IDEA |
| **Timeline lanes** above the tree: Your rules / Calls (connectors coloured by HTTP status) / Data, failure markers, "Zoom to failure" | IDEA |
| "Copy summary" as plain text for a ticket or an LLM prompt (same text as `pega_tracer --format md`) | IDEA |
| Connector node: show HTTP status, URL and response time on the node | IDEA |
| Rule watch for incoming REST/SOAP services and login (`pySessionType=RULEWATCH`) | IDEA |
| Open the rule from a node (Dev Studio link via the rule key) | IDEA |
| Breakpoints / watch variables (read-only display) | IDEA |
| Memory per step - not available in the Tracer; use PAL | won't do |

## 3. AI access (agent tools)

| Feature | Status |
|---|---|
| `PT` remote tracer (list, attach, poll, detach) via Playwright | DONE |
| `LV` log helper via Playwright | DONE |
| `pega_tracer` CLI: table / md / json summary from a trace JSON | DONE |
| `pega_logs` CLI: `--new`, `--by app|cat|user`, grouped errors with root cause | DONE |
| Agent skill (internal, not published) (triggers: logs, tracer, what failed, read the trace) | DONE |
| MCP server `pega-diag`: tools `logs.search`, `logs.tail`, `tracer.list_requestors`, `tracer.attach`, `tracer.poll`, `tracer.detach`, `tracer.tree`, `tracer.watch_property` - for questions like "where does the word X appear in logs or trace", "how does property Y change" | DONE v0.1 (`mcp-server/`, offline test passes, browser JS verified live on a Pega 25.1 lab; first run needs one login in its window) |
| **Clipboard tools in `pega-diag`**: read pages of a requestor (`pyWorkPage`, data pages, `pxRequestor`, thread pages) after a rule runs, so the agent checks its fix on real data. Same browser session as the Tracer; read-only; summary to the model, full page to a file. | DONE 2026-12-23 (section 3a): `CB`, `pega_clipboard` CLI, 5 MCP tools, Clipboard Lens; protocol in `references/clipboard-protocol.md` |
| Custom save-time warnings (extend `CheckForCustomWarnings`): CoE rules (naming, Commit in activity, hard-coded values) raise a warning on every rule save, also when the agent saves via the Authoring MCP, so the agent sees the error at once. Idea from ArchieFx. | IDEA |
| Authentication for the MCP without a browser (OAuth client of the Infinity MCP, or a Pega REST service) | IDEA |
| Page values only for chosen classes / rules (`detailRule` regex before `getEvent`) - faster "with values" on big traces. Pega's Tracer has no server-side class filter (rulesets + event types only). | IDEA |

### 3a. Clipboard tools - plan (recon 2026-12-23, a Pega 25.1 lab)

Goal: search the clipboard instead of clicking through it. "Where is the value MOCK500?", "which page has
`CustomerID`?", "what changed on the clipboard after my click?" - for the agent (MCP) and for people (Clipboard Lens).

Recon result (details: `references/clipboard-protocol.md`): the Dev Studio Clipboard Viewer has two usable
endpoints, both work with plain `fetch` in the session, no CSRF token:
- `pzGetClipboardPages` selects ANY requestor on the node (like the Tracer) - verified on own BROWSER, a second
  BROWSER session and an APP requestor;
- `Pega-Clipboard.pzShowPageXML&Mode=JSON` returns one whole page as JSON in 60-100 ms (user, system, thread /
  requestor / node data pages, embedded pages by path);
- the lazy tree (Data Pages, System Pages) expands with `pzgetChildNodes`; whole tree of a BROWSER requestor ~0.6 s.

Layers (same pattern as Tracer and logs):

| Layer | What | Status |
|---|---|---|
| `browser/pega-clipboard.js` -> `window.CB` (built: `requestors`, `threads`, `pages`, `page`, `dump`, `reset`) | `select(req, thread)`, `tree()` (all levels, label + class + internal DP name + params), `page(name, 'JSON'|'XML')`, `dump(filter)` (parallel, max N pages / MB), `reset()` (back to own requestor, always in `finally`) | DONE 2026-12-23, live on lab |
| `src/pega_clipboard` CLI | flatten to `path = value` lines (`.pxResults(3).Name`), `--find REGEX` on page / property / value, `--page`, `--prop`, `--class`, `--level thread|requestor|node`, `--diff A B`, `--format lines|md|json`, secret masking | DONE (`--find/--prop/--value/--page/--pages/--where/--diff/--unmask`), 6 unit tests |
| MCP tools in `pega-diag` | see table below | DONE (5 tools; offline test passes; live run needs a Copilot CLI restart) |
| Clipboard Lens (bookmarklet + Dev Studio footer icon in `PegaLogNTracerViewer`) | floating window like PLV: one search box over ALL pages (names, properties, values; regex, NOT), results as `page.path = value` with jump to the page, page tree with filter, JSON view with collapse, "Snapshot" + "Diff" (green new, red removed, yellow changed), copy path, pop-out `⧉`, requestor picker (BROWSER first) | DONE bookmarklet + launcher entry + e2e test, live on lab; footer icon live in ruleset 01-01-02; pop-out `⧉` / dock `⇲` + drag fix (window followed the mouse after release, reported on macOS Edge) 2026-12-30 - not yet in a ruleset version |
| Agent skill (internal, not published) | section "Clipboard" + typical questions -> tool | DONE |

MCP tools (all read-only, full data to a file in `~/.pega-diag/data`, short summary to the model):

| Tool | Answers | Notes |
|---|---|---|
| `clipboard_pages` | "what is on the clipboard of requestor X?" | tree per group / level with class and DP params; filter regex; default = own Dev Studio requestor |
| `clipboard_page` | "show pyWorkPage / D_X[ID:1]" | name, embedded path, or DP + params (mapped to the `_pa...pz` name); `props` regex; depth; values cut at 400 chars |
| `clipboard_search` | "where is MOCK500?", "which page has CustomerID?" | dump (limits: pages, MB) + regex on name / property / value; result `page.path = value` |
| `clipboard_snapshot` / `clipboard_diff` | "what did my click / the data page change?" | snapshot before, snapshot after, diff added / removed / changed pages and values |
| `clipboard_dp` | "is D_X loaded, with which params, when (pzLoadTime)?" | not separate: `clipboard_pages where=dp` + `clipboard_search prop=pzLoadTime` |

Agent debug loop (for the film and the forum article): `pega_open` -> `tracer_attach` -> run rule / click ->
`tracer_detach` -> `clipboard_snapshot` before/after + `clipboard_diff` -> fix rule (Authoring MCP) -> repeat.

Safety rules: never call viewer Edit, Execute Activity, Analyze; reset the viewer selection to own requestor after
every call; mask values of keys like `password|token|secret|pyPwd|Authorization|AccessToken` and pages
`AccessTokenPage`, `D_pzSSOAttributes` by default (`unmask` only on request); size caps before the model sees data.

Build order: 1) `CB` + CLI + `clipboard_pages` / `clipboard_page` / `clipboard_search` (MVP for the film),
2) snapshot / diff, 3) Clipboard Lens UI + footer icon, 4) skill + INSTALL + Pega-AI-Factory `docs/ideas.md` status.
T1 answered (Constellation case pages are not kept after a DX API request - stateless; use the Tracer with page values). T2 still open.
Found while building: reading a DP applies its refresh strategy (like the Dev Studio Clipboard) - see protocol file.
Done: Text File + launcher in ruleset 01-01-02 (see 4a). Next: re-export the product zip; demo film v2 with the Clipboard scene (`Videos\PLNTV-demo`).

## 4. Delivery and sharing

| Feature | Status |
|---|---|
| Private GitHub repo, English code and docs | DONE |
| Ruleset packaging: both viewers as static content in a Pega ruleset, icons in the Dev Studio footer | DONE on a Pega 25.1 lab (01-01-01); import test on the Pega '26 lab open (lab was down, 503) |
| Synthetic demo dataset (`prototype/demo_data.py`, fictional "Acme Claims"; no real lab data in the demo) | DONE |
| Licence (e.g. MIT) and a public release for the community | IDEA (after synthetic data) |
| Install guide for colleagues and other labs (`INSTALL.md`: ruleset, bookmarklets, Copilot CLI / Claude Code skill) | DONE |
| On-prem / client systems without an LLM: viewers only; check PDC and Admin Studio | IDEA |
| Proposal to Pega product: "Tracer Lens" call tree with "only my code" | IDEA |
| **Article on Pega Forums**: "Giving the agent eyes: Tracer, logs and Clipboard as MCP tools" - how `pega-diag` reads the Tracer and logs read-only (no Studio UI), one real debug loop (run-data-page → trace → fix → re-check), limits and safety. Write after the Clipboard tools are done. Context: community questions on Pega Forums about Tracer and Clipboard access for AI agents. | NEXT |

### 4a. Ruleset packaging (done 2026-12-10, a Pega 25.1 lab)

Ruleset **`PegaLogNTracerViewer`** 01-01-01 (name accepted), in the MyApp application stack.
Install guide: README, "Install as a Pega ruleset".

- Text Files (`webwb`, `js`, minification None): `plntv_tracerlens.js`, `plntv_logviewer.js` = the built tools.
- Launcher: override of `webwb/pyPegaSilverlight.js` (always loaded by the Dev Studio harness, py = overridable) =
  original content + `pega/plntv-launcher.js`. It adds "Tracer Lens" / "Log Viewer" before the PEGA logo in the
  footer (MutationObserver re-adds after re-render) and loads the tool with `fetch(cache:'reload')`.
  `Data-Portal pzStudioFooter` is Final - no section override possible.
- Verified: after cache clear + reload the bundle URL has a new stamp, both icons show, both tools open, no page errors.
- Delivery: product rule `PegaLogNTracerViewer 01.01.01` (in MyApp, allow unlocked versions) → product file
  `dist/PegaLogNTracerViewer_01-01-01.zip`: 5 records (ruleset, version, 3 Text Files), 0 errors.
  Export "By RuleSet" did not list the new ruleset (list cached) - use the product rule.
  Re-exported 2026-12-11 (Distribution > Export > By Product): same 5 records, 50 KB, includes Lens Open/XML + flex fix.
  Lab Text Files = repo sources (+ Pega's `static-content-hash-trigger` line). Zip is not in git (see README).
- Privilege gate: not in v1 (icons only in Dev Studio; tools use the user's own Tracer/log rights). Possible v2.

Status 2026-12-23: ruleset version **01-01-02** (01-01-01 stays locked = delivered) with Text File
`plntv_clipboardlens.js` (Clipboard Lens bundle) and a new `pyPegaSilverlight.js` override (original + launcher with
three icons). Created in Dev Studio via Playwright (Save As + Upload file + Check in); verified: reload without
injection -> footer shows Tracer Lens, Log Viewer, Clipboard Lens; Clipboard Lens opens and loads. Product rule /
zip NOT yet re-exported for 01-01-02.

Status 2026-12-11 (paused):
- Component created on lab 25: `PegaLogNTracerViewer_20261211T133031115` 01.01.01, locked (password set),
  packaged → `dist/PegaLogNTracerViewer_Component_01.01.01.zip` (not in git). Component rulesets = `PegaLogNTracerViewer:01-01-01`
  + the auto-created timestamp ruleset (Pega requires its own ruleset in the list). Install on a target is NOT tested.

Open (to do):
1. Import test on a Pega '26 lab + check that Infinity '26 Dev Studio still loads `pyPegaSilverlight.js`.
2. Test the Component install (Application Definition > Enabled components > Manage components > Install new ZIP) on a Pega '26 lab.
3. Privilege for the footer icons (gate the button in `pega/plntv-launcher.js`; new ruleset version 01-01-02 if 01-01-01 was already delivered).
4. Clean up the stray ruleset `PegaLogNTracerViewer_20261211T133031115` (or keep, it is required in the component's list).
5. Add Component + privilege steps to README / INSTALL after 1-3.
3. Risk: if a Pega update stops loading `pyPegaSilverlight.js`, the icons disappear (tools still work via bookmarklet).
   A Pega update of that file is hidden by our override - compare after upgrades.

## 5. Open risks (not verified)

- Cross-session collision: another person traces the same requestor at the same time (needs a 2nd operator).
- Tracing BATCH requestors (queue processors, job schedulers): list works, tracing untested.
- Multi-node clusters: only the node of the current session is visible.
- DP Load End has no elapsed time in our data, so the self time of a step can include DP time.
- Big production logs: Live re-reads the whole file; client security policy may forbid bookmarklets.

## 6. Next (v1.2) - plan from 2026-12-30

Public since 2026-12-30 (clean copy of this repo, Release v1.1.0 and v1.1.1). Order of work:

| # | Task | Done when |
|---|---|---|
| 1 | **Node.js only for the MCP server**: port the 3 analysis CLIs (`pega_tracer`, `pega_logs`, `pega_clipboard`) from Python to JavaScript, call them in-process from `server.mjs` | DONE 2026-12-30: `mcp-server/lib/*.mjs` + `cli.mjs`; parity test (35 synthetic cases, byte-equal to Python; also checked on real local traces / logs / dumps, 22/22) |
| 2 | **Masking**: configurable mask list (`PEGA_DIAG_MASK` regex), switch that turns off `unmask` (`PEGA_DIAG_NO_UNMASK=1`), masking for log lines and Tracer page values, option to delete raw files after a session | DONE 2026-12-30: `lib/mask.mjs` = `src/pega_mask.py`; env `PEGA_DIAG_MASK` / `_MASK_PAGES` / `_MASK_VALUES` / `_NO_UNMASK` / `_CLEANUP`, tool `pega_diag_cleanup`, `--unmask` in all CLIs; tests with synthetic secrets (`test/fixtures/secrets.log`, `trace-secrets.json`), README "Data protection". In-browser viewers unchanged. Forum feedback (nonstandard names, retention) -> settings file `~/.pega-diag/config.json` (mask lists, `noUnmask`, `cleanupOnExit`, `maxAgeDays`), tests with custom names (`test/fixtures/custom-*`) |
| 3 | **Component 01-01-03** (internal, Pega 25.1 only): Text Files with the v1.1.1 Tracer Lens fix and Clipboard Lens, new ruleset version, export as component | zip imported on a clean 25.1 lab, three footer icons work; shared internally (not on public GitHub: it contains a copy of a Pega file) |
| 4 | **Clean ruleset without the Pega file override**: only our Text Files + a one-bookmark launcher that loads the tools from the ruleset | can be published; works on 24.x / 25.1 / '26 |
| 5 | Release flow: dev -> public as one clean commit, leak scan, all tests, new Release, update the forum topic | checklist below is green |
| 6 | Optional: GitHub Pages for the offline demo (one-click link) | demo opens from a link |

Release checklist (public copy): `git archive HEAD` -> public clone; scan for lab / app / person / client names and
tokens; `npm test` (root and `mcp-server`), `npm run test:py`, `cd prototype; py build.py` gives no diff; new tools zip;
`gh release create`; links return 200 without login.
