# Tracer protocol (observed on Pega 25.1)

Observed with Playwright network capture. No decompiled code used.

## Open the Tracer (UI)
- Footer link "Tracer" opens a popup: `?pyActivity=@baseclass.pzProcessURLInWindow&pyPreActivity=RedirectAndRun&ThreadName=Tracer&Location=pyActivity=Data-TRACERSettings.pzStartTracerSession&ConnectionID=<requestorId>&NodeID=<nodeId>&sessionType=STANDARD`.
- Only ONE Tracer per requestor. A second open shows "Tracer Launch Error".
- "Remote Tracer" in the Tracer UI traces another requestor (not yet explored).

## Requests the UI sends (in order)
1. `GET !Tracer?pyStream=TraceMain&pzPrimaryPageName=D_pzTracerSettingsForRequestor_...` - UI shell.
2. `GET ?pzDebugSession=true&_=<ms>`
3. `GET ?pzDebugRequest=connect&pzCommandSession=<connId>&pzDebugConnection=<connId>&pySessionType=STANDARD&pzNodeID=<nodeId>...`
4. `GET ?pzDebugRequest=TraceApp&pzMaxEvents=200&pzForceDisconnect=Y&pzCommandSession=<connId>&pzDebugConnection=<connId>...`
5. `POST ?pzDebugSession=true` body `pzDebugRequest=settings&pzSetCmd=SetOptions&pzOptTraceActivityBegin=Y&...` (per-Tracer settings: events, rulesets).
6. Loop: `GET ?pzDebugRequest=Trace&pzMaxEvents=200&pzCommandSession=&pzDebugConnection=<connId>&pzXmlOnly=true&pzNodeID=<nodeId>&pySessionType=STANDARD`

Base path: `https://<lab>/prweb/app/<app>/` (no thread/CSRF token needed for step 6; session cookies only).

## Event poll response (step 6)
- HTTP 200, `text/xml`, `<pagedata queueType="header">` with up to 200 `<TraceEventHeader>` children. Returns at once.
- The queue is drained by the reader. Two readers share the events.
- Attributes: `inskey`, `keyname` (rule), `rsname`, `rsvers`.
- Children: Sequence, ThreadName, RequestorID, CorrelationID, NodeID, NodeName, ActivityNumber, ActivityName, EventKey, EventName, EventType, Interaction, StepNumber, StepMethod, PrimaryPageName, PrimaryPageMessages, mStepStatus, mStepStatusInfo, Elapsed (End events), WhenStatus.
- EventType values seen: Step Begin/End, When Begin/End, Activity Begin/End, Action Begin/End, Data Transform Begin/End, Data Pages, Stream Rules.
- Events of the Tracer's own thread (`ThreadName` = Tracer) are noise.

## Authentication
- Cookies `Pega-AAT` (JWT, about 15 min), `Pega-RULES`, `JSESSIONID`. The browser refreshes them.
- A fetch inside the logged-in page works. A fetch from the page to `127.0.0.1` is blocked (CSP). `page.request.get` hangs. Playwright MCP code cannot `spawn`/`require`.
- Do not print cookies. Playwright error logs can print the `cookie` header.

## Remote Tracer (open item)
- Docs: the Remote Tracer lists every requestor on the node. Select one to trace it instead of your own session.
- Plan: (1) run the rule through the Authoring MCP (`run-data-page`, DX API = separate requestor), (2) attach the Tracer to that requestor, (3) read events with `pega_tracer`.
- One Tracer per requestor. Message: "Cannot Launch Multiple Tracer Sessions for a requestor ... wait 01:00:00". A closed popup does not free the slot at once. Do not poll own session if you want the slot back.
- `pzDebugRequest` values are an enum. Unknown values return `CmdStatus=error ... No enum constant ...`. `connect`, `settings`, `TraceApp`, `Trace`, `disconnect` are valid. `requestors`, `list`, `remote` are not.
- Next: when the slot is free, open the Tracer, click Remote Tracer, capture the network calls (which `pzCommandSession` value selects the target requestor), then write the attach call in `cdp.py`.

## Decision
Robust access method: Python connects to Edge CDP (`--remote-debugging-port`) and runs the fetch in the logged-in page (`Runtime.evaluate`). No cookie leaves the browser. Fallback: env `PEGA_COOKIE`, or `--file`.

## Remote Tracer attach (verified live 2026-12-09, Pega 25.1)

The Remote Tracer is the same 4-call sequence as a normal session, with the TARGET requestor ID
in both `pzCommandSession` and `pzDebugConnection`. Any logged-in Dev Studio tab can send it; no Tracer UI is needed.

1. `GET ?pzDebugRequest=GetConnectionList&pzXmlOnly=true&pzNodeID=<node>` - all requestors on the node (`rowdata`: Name, RequestorType, LastInputAt, UserIdentifier).
2. `GET ?pzDebugSession=true`
3. `GET ?pzDebugRequest=connect&pzCommandSession=<T>&pzDebugConnection=<T>&pySessionType=STANDARD&pzNodeID=<node>&pyIsNodeLevelTracing=` -> `<connected/>`
4. `GET ?pzDebugRequest=TraceApp&pzMaxEvents=200&pzCommandSession=<T>&pzDebugConnection=<T>&pySessionType=STANDARD&pzNodeID=<node>` -> `<keepalive/>` (the Tracer UI also sends `pzForceDisconnect=Y` = take over; we omit it by default)
5. `POST ?pzDebugSession=true` body `pzDebugRequest=settings&pzSetCmd=SetOptions&...&pzTraceAllRulesets=false&eventType1=Data Pages&ruleSet1=<rs>...&pzDebugConnection=<T>&pzNodeID=<node>`
6. Poll `?pzDebugRequest=Trace&pzMaxEvents=500&pzCommandSession=&pzDebugConnection=<T>&pzXmlOnly=true&...` (destructive queue).
7. `?pzDebugRequest=disconnect&pzForceDisconnect=Y&pzDebugConnection=<T>&...&pzDestroyQueue=true` -> `<disconnected/>`. Always call it.

Findings:
- Infinity Authoring MCP calls (DX API) run in an `APP` requestor that is reused between calls (here `APF5...`).
  Another `APP` requestor updates itself every ~3 min (background), so "newest APP" is NOT a safe pick.
  Safe pick: list, make one cheap MCP call, list again, take the requestor whose `LastInputAt` changed.
- With all rulesets traced, one MCP `run-data-page` call produced >3000 framework events (D_Application,
  pzGetCurrentAppRulesetList) before the app rules. Always restrict `ruleSetN` to the app rulesets
  (branch rulesets by full name, e.g. `MyApp_Branch_Mock`). Then the same call gives ~15 events.
- `eventType1=Data Pages` adds Data Page Load Begin/End events (with parameters in `keyname`).
- After `pzDestroyQueue=true` the sequence numbers restart at 0.
- Implementation: `browser/remote-tracer.js` (`window.PT.list/attach/poll/detach`).
- Collision test (2026-12-10, same browser session, target = MCP requestor): `connect` + `TraceApp` twice, with
  `pzForceDisconnect=Y`, without it and with `=N`, all returned `<connected/>` / `<keepalive/>`. `GetConnectionList`
  has no "being traced" column. So the client cannot detect another Tracer on the target. A test from a second
  login session was not done (no second operator). `PT.attach` now omits `pzForceDisconnect` unless `{force:true}`.
- Requestor types on the lab node: about 205 BATCH (some with `UserName` = `Queue processor(<name>)`), about 20 APP,
  1 BROWSER per logged-in user. `PT.list(['BATCH'])` lists batch requestors.

## Event details (verified)
`GET ?pzDebugRequest=getEvent&pzCommandSession=<T>&pzDebugConnection=<T>&pzEvent=<seq>&pzNodeID=<node>&pzTraceEventNodeID=<node>&pySessionType=STANDARD`
returns `<TraceEvent>` with `PrimaryPageName/Class/Content`, `ParameterPageName/Content` (both `<pagedata>`),
`FirstInput`, `LastStep`, `CorrelationID`, `Interaction`. Works only while the session is attached.
Other Tracer client requests seen in the UI JS: `GetSource`, `GetNamedPage`, `downloadSession` (Save as XML), `autocontinue`, `continue`, `step`.

## Event type names (for `PT.attach(id, {eventTypes: [...]})` -> settings `eventTypeN`)
Source: public Pega tool pegasystems/pega-tracerviewer (Apache-2.0), enum of names it recognises in saved trace files.
Only "Data Pages" and "Queue Processing" are verified on a Pega 25.1 lab; the rest are names to try.
- Always on by pzOpt* flags: Activity, Step, Data Transform, Action, When, Exception.
- Optional: Access Denied, Alert, Asynchronous Activity, Async DP Load, ADP Load, AutoPopulate Properties, CaseType,
  Data Flow, Data Pages, DataSync, DB Cache, DB Query, Debug, Decision Data, Decision Parameters,
  Declare Collection, Declare Constraint, Declare DecisionMap, Declare DecisionTable, Declare DecisionTree,
  Declare Expression, Declare Index, Declare OnChange, Declare Pages, Declare Trigger, Flow, Interaction,
  Linked Page Hit, Linked Page Miss, Locking, Log Messages, Named Transactions, Parse Rules, Push Notifications,
  Query Resolution, Queue Processing, Rule Coverage, Service Mapping, Services, SOAP Messages, Stream Rules,
  Unit Test Case, View Rules, Automation, GenAI.
- For services add `Services`, `Service Mapping` (and `SOAP Messages` for SOAP). For SQL add `DB Query`.
- Saved trace files (Save as XML / downloadSession) are a list of <TraceEvent> elements with <EventType>;
  values may contain raw `&lt;`/`&gt;` that break strict XML parsers - parse event by event.
