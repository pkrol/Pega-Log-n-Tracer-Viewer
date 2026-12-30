# Clipboard protocol (Pega 25.1) - recon 2026-12-23

Same access method as the Tracer and the logs: `fetch` inside a logged-in Dev Studio tab (same origin, session
cookies). No CSRF token (`pzCTkn`) was needed for any call below. All calls are read-only.

Base: `<location.pathname>?pyActivity=@baseclass.pzProcessURLInWindow&target=popup&<query>`

## 1. Select the requestor (and thread) to read
`pyPreActivity=pzGetClipboardPages&showingAdvance=false&fromChange=true&selectedThread=<THREAD>&selectedThreadLabel=&nodeId=<NODE>&requestorId=<REQ>&launchClipboardViewer=true`

- Empty `nodeId` + `requestorId` = own requestor. `NODE` = `pega.desktop.support.desktopWindow.systemNodeID`.
- Response: Clipboard Viewer harness HTML (~100 KB, 130-260 ms). It contains `pzTransactionId` (32 hex) and
  `pzHarnessID` (`HID...`) needed for step 3, and the first tree level (`span[title]`: "Name (Class)").
- The selection is SERVER STATE of my requestor: after this call `pzShowPageXML` reads the pages of `REQ`.
  Always reset to own requestor at the end (call again with empty IDs), so the user's own Clipboard window is not
  left on a foreign requestor.
- Verified: own BROWSER, other BROWSER of the same user (`pxRequestor.pxClientConnection` = selected ID),
  APP requestor (`AKMS...`, access group `PegaAESRemote`, only `pyDeclarativeContext` + empty DP levels).

## 2. Read one page as JSON or XML
`pyPreActivity=Pega-Clipboard.pzShowPageXML&Mode=JSON|XML&ThePageName=<PAGE>`

- Response is `text/html`, body = JSON (or `<pagedata>` XML) with HTML entities (`&quot;`). Decode entities, then
  `JSON.parse`. 60-100 ms per page (21 KB `D_ManagerWorkGroups`: 77 ms).
- Works: user pages, system pages (`pxRequestor`, `pxThread`, `OperatorID`, `AccessGroup`, `Application`),
  data pages on all levels (thread / requestor / node), `Declare_*` pages, embedded pages by path
  (`pxRequestor.pxSecuritySnapshot`).
- Parameterized data pages: use the INTERNAL name from the tree (`D_pxOperatorDetails_pa54465787885007pz`),
  not `D_X[Param:"v"]` (that returns the "Status Page" HTML).
- Not a page (Value List, missing page) -> "Status Page" HTML or a one-line error text, not JSON.
- Own requestor only: `ThePageName=ClipboardPages` returns the whole viewer tree as JSON (`pzClipboardPage`
  nested, `pyPageName`, `pyClassName`, `pyLabel`, `pyStyle=Placeholder` for groups). For a foreign requestor this
  page does not exist on its clipboard -> use step 3.
- Thread list: `ThePageName=D_ThreadList` (`pxResults[].pyID`). Dev Studio has only `STANDARD`.

## 3. Expand lazy tree nodes (Data Pages, System Pages, Linked Property Pages)
POST `<pathname>?pzTransactionId=<TX>&pzFromFrame=ClipboardPages&pzPrimaryPageName=ClipboardPages&AJAXTrackID=2`
form body:
```
pyActivity=pzRunActionWrapper  pzThreadName=STANDARD  TreeGridClientVal=true  StreamName=pzClipboardLeft
ReadOnly=false  BaseReference=  pyChildPropRef=ClipboardPages.pzClipboardPage   (always this, also for deeper levels)
layoutIndex=2  pyPropRef=<node path>  pyCustomActivity=pzGetPageDetails
pyGridFilterCriteriaPage=pyFilterCriteria_ClipboardPages_pzClipboardPage_pzClipboardLeft_2
pzKeepPageMessages=false  UITemplatingStatus=N  inStandardsMode=true  pzHarnessID=<HID>
eventSrcSection=Pega-Clipboard.pzClipboardLeft  pzActivity=pzgetChildNodes  skipReturnResponse=true  pySubAction=runAct
```
Node paths (top level order: 1 User Pages, 2 Data Pages, 3 Linked Property Pages, 4 System Pages):
- `ClipboardPages.pzClipboardPage(2)` -> Thread, Requestor, Node
- `ClipboardPages.pzClipboardPage(2).pzClipboardPage(1|2|3)` -> data pages of that level, with
  `params = D_X[Key:"value"]` labels for parameterized instances
- `ClipboardPages.pzClipboardPage(4)` -> system pages
Response: grid HTML, names in `span[title]`. Whole tree (5 calls) for a foreign BROWSER requestor: ~580 ms.
Mapping label -> internal `_pa...pz` name for a foreign requestor: `pzGetMenu` (see "Implementation notes").

## Not used (writes / side effects)
Viewer menu "Edit", "Execute Activity", Tools "Analyze" / "Collect Details" - do not call from the tool.

## Implementation notes (browser/pega-clipboard.js, 2026-12-23)
- Runs on its own thread `!PTCLIP` (base path `.../!PTCLIP`), so the user's open Clipboard window (STANDARD) keeps
  its tree. For the own requestor always pass `selectedThread=STANDARD` (the tool thread has no app pages).
  `D_ThreadList` then also lists `PTCLIP` / `PTLOGS` - CB.threads() hides them.
- Internal name of a parameterized DP (also for a foreign requestor): `pzGetMenu` POST with
  `navName=pzClipboardActionsRight`, `ContextPage=<row ref>`, `pzPrimaryPageName=<row ref>` -> the "Show JSON" link
  contains `ThePageName=D_X_pa<hash>pz` (hash differs per requestor). No CSRF token needed.
- Row ref from the row id: `$PClipboardPages$ppzClipboardPage$l2$ppzClipboardPage$l1` -> `ClipboardPages.pzClipboardPage(2).pzClipboardPage(1)`.
- Timing on a Pega 25.1 lab: tree ~0.7 s, full dump of 92 pages (406 KB) 2.6-2.9 s with 4 parallel reads.
- **Side effect (verified):** reading a data page applies its refresh strategy, same as clicking it in the Dev Studio
  Clipboard. On an idle requestor (no input for 30 min) thread DPs got a new `pzLoadTime` on reads 8 s apart; node
  DPs did not. So a stale DP can run its loader again. Diffs hide `pzLoadTime` by default.

## Answers to the open questions (2026-12-23)
| # | Answer |
|---|---|
| T1 | Constellation portal launched from Dev Studio runs in the SAME BROWSER requestor (DX API with cookies, no Authorization header), thread `OpenPortal_<portal>` (`OpenPortal_WebPortal`). The portal thread holds portal / theme / localization DPs. **Case and assignment pages (opened assignment B-7, B-9) are NOT on the clipboard after the DX API request** - DX API v2 is stateless; also list DPs called through `data_views` (`D_pyMyWorkList`) are not kept. For case data during a request use the Tracer with page values. |
| T2 | Not tested with the Authoring MCP (it pointed to another system). The APP requestors that moved at the same time as the portal were background requestors (`PRPC:Administrators`, empty clipboard). An APP requestor of a REST call is expected to be stateless like DX API. |
| T5 | `selectedThread` works (STANDARD vs. OpenPortal_WebPortal give different user pages / thread DPs). Other node: not tested (one node on the lab). |

## Open (not verified)
| # | Question |
|---|---|
| T1 | Constellation case: which thread / page holds the case (`pyWorkPage` vs DX API context pages)? |
| T2 | MCP (APP) requestor right after `run-data-page`: are requestor-level DPs still there, or is the APP clipboard emptied after each call? (Authoring MCP pointed to another system during recon.) |
| T3 | Large pages (pxResults with 1000+ rows): time and size of `pzShowPageXML` |
| T4 | Operator without Dev Studio access (privilege of `pzShowPageXML` / `pzGetClipboardPages`) |
| T5 | `selectedThread` for a requestor with several threads; requestor on another node (`nodeId`) |
