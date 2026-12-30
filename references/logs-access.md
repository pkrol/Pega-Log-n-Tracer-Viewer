# Pega logs - access methods and line format (verified on Pega 25.1)

## Methods checked
| Method | Result | Use |
|---|---|---|
| Log Viewer stream: `<thread>?pyStream=LogViewer` (Dev Studio > Configure > System > Operations > Logs > log name) | Works in the normal operator session. One POST with a large `linesPerPage` returns the whole current file. Lab: 2475 entries, 1.4 MB, ~0.27 s | **Primary** (`scripts/pega-logs.js`, `LV.get`) |
| `/prweb/DiagnosticData?logType=X&format=text\|zip` (the "Text" / "Zip" download links) | 401 Basic `realm PegaRULES` - app-server user with role `PegaDiagnosticUser`, not an operator password; ~47 s | Not used. Do not hunt for the password |
| Admin Studio > Resources (Requestors, Log categories) | Requestor list and log levels, no log content | Requestor source; changing log levels needs the user's approval |
| PDC | Alerts (PEGA0xxx) and exceptions, not the raw PegaRULES.log; not connected on the lab | Not verified |
| Log streaming to Kibana / OpenSearch / Splunk (Pega Cloud, on-prem ELK) | Outside Pega; not available on the lab | Not verified |

## Log Viewer protocol (LV.get)
1. GET `<thread>?pyStream=LogViewer&initDisplay=true&logType=<TYPE>` -> HTML form `LogViewer` with hidden `pzCTkn`.
2. POST to the form action (`<thread>?pyStream=LogViewer`), form-encoded fields:
   `linesPerPage` (e.g. 100000), `pagesPerChapter=1000`, `filterString` (server-side plain substring filter),
   `selectedPage`, `currentChapter`, `prevLinesPerPage`, `prevPagesPerChapter`, `logType`, `initDisplay=false`,
   `pzCTkn`, `pzBFP`.
3. The log text is inside `<pre>`.
- `LV` uses its own thread name (`!PTLOGS`) so the user's portal thread is not touched.
- Thread base path: `/prweb/app/<alias>/<session-hash>*/!<THREAD>`. Build it from the portal URL, not with
  `location.pathname.replace(...)` (gave 404).

## Log types (LogFileDownload list)
PEGA (PegaRULES.log), ALERT, ALERTSECURITY, SECURITYEVENT, USAGEMETRICS (PegaUSAGE.json.log), CLUSTER, DATAFLOW,
BIX, ELASTICSEARCH, MOBILE, MOBILEBUILD, DDSMETRICS.

## PegaRULES line format
`YYYY-MM-DD HH:MM:SS,mmm [thread] [tab] [ui] [app] (category) LEVEL  context - message`
- context: `host|ip|Rest|...|REQID REQID operator`.
- Lines without a timestamp belong to the previous entry (stack trace, continuation). Lines end with `\r`.
- Time is GMT on Pega Cloud.
- Lab noise: platform errors (DM_Snapshot, Kafka, stream) - use `--app <App>` or `--cat` to cut them.

## Parser fields (`pega_logs`)
`ts, thread, app, cat, level, ctx, user, requestor, msg, stack[]`, derived `sig` (message with ids, numbers,
quoted values masked - used for grouping) and `root` (last `Caused by` / exception line of the stack).
