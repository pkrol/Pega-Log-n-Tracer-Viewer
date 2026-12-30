// Remote Tracer for Pega 25.1 - runs inside a logged-in Pega tab
// Load: Playwright MCP browser_run_code_unsafe filename=<this file>. Then call window.PT.* with browser_evaluate.
// Read-only: it only attaches the Tracer to a requestor, reads events and detaches.
// Agent flow:
//   1. PT.list()                       -> APP/BROWSER requestors, newest first
//   2. PT.attach(id, {rulesets:[...]}) -> connect + TraceApp + settings + drain old events
//   3. trigger the rule (Infinity Authoring MCP run-data-page / create-case ...)
//   4. PT.poll(id)                     -> compact event rows
//   5. PT.detach(id)                   -> ALWAYS; an abandoned session locks the requestor ~1 h
// Large traces (thousands of events): PT.start(id,{batch:2000}) -> trigger -> repeat PT.drain() into
//   chunk-NNN.json (browser_evaluate filename) while PT.status().buffered > 0 -> PT.stop(id) (last chunk, detaches).
async (page) => page.evaluate(() => {
window.PT = (() => {
  const B = '/prweb/app/' + location.pathname.split('/')[3] + '/';
  const get = s => fetch(B + s, { credentials: 'include' }).then(r => r.text());
  const ok = t => !/CmdStatus>error/.test(t);

  function node() {
    if (window.PT_NODE) return window.PT_NODE;
    let m = null;
    try { m = [0, window.pega.desktop.support.desktopWindow.systemNodeID]; } catch (e) {}
    if (!m || !m[1]) m = document.documentElement.innerHTML.match(/NodeID=([0-9a-f]{32})/);
    if (m && m[1]) return (window.PT_NODE = m[1]);
    throw new Error('NodeID unknown - set window.PT_NODE first');
  }

  async function list(types = ['APP', 'BROWSER']) {
    const d = new DOMParser().parseFromString(await get(`?pzDebugRequest=GetConnectionList&pzXmlOnly=true&pzNodeID=${node()}`), 'text/xml');
    return [...d.getElementsByTagName('rowdata')]
      .map(r => Object.fromEntries([...r.children].map(c => [c.tagName, c.textContent])))
      .filter(r => types.includes(r.RequestorType))
      .sort((a, b) => b.LastInputAt.localeCompare(a.LastInputAt))
      .map(r => ({ id: r.Name, type: r.RequestorType, last: r.LastInputAt, user: r.UserIdentifier }));
  }

  function settingsBody(id, o) {
    const Y = b => (b ? 'Y' : 'N');
    const p = {
      pzDebugRequest: 'settings', pzSetCmd: 'SetOptions', pzAgentSettingsID: '', pzDoNotPersistSettingsToSession: '',
      pzOptTraceClassLoad: 'N', pzOptTraceException: 'Y', pzOptTraceJContextBegin: 'N',
      pzOptTraceActivityBegin: 'Y', pzOptTraceActivityEnd: 'Y',
      pzOptTraceStepBegin: Y(o.steps !== false), pzOptTraceStepEnd: Y(o.steps !== false),
      pzOptTraceWhenBegin: Y(o.whens !== false), pzOptTraceWhenEnd: Y(o.whens !== false),
      pzOptTraceInputEditBegin: 'N', pzOptTraceInputEditEnd: 'N', pzOptTraceModelBegin: 'Y', pzOptTraceModelEnd: 'Y',
      pzOptExceptionBreak: 'N', pzOptStatusFailBreak: 'N', pzOptStatusWarnBreak: 'N', pzOptTraceAccessDenied: '',
      pzOptExpandJavaPage: 'Y', pzOptAbbreviateEvents: 'N', pzOptCollectLocalVars: '',
      pzOptTraceActionBegin: 'Y', pzOptTraceActionEnd: 'Y',
      pzTraceAllRulesets: o.rulesets && o.rulesets.length ? 'false' : 'true',
    };
    const parts = Object.entries(p).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
    // Verified event type names: "Data Pages", "Queue Processing". Others: check Tracer Settings UI.
    (o.eventTypes || ['Data Pages']).forEach((e, i) => parts.push(`eventType${i + 1}=${encodeURIComponent(e)}`));
    (o.rulesets || []).forEach((r, i) => parts.push(`ruleSet${i + 1}=${encodeURIComponent(r)}`));
    parts.push('pzOptSetPageNames=', 'pySessionType=STANDARD', `pzDebugConnection=${id}`, `pzNodeID=${node()}`);
    return parts.join('&');
  }

  async function attach(id, o = {}) {
    const n = node();
    const r = { session: ok(await get('?pzDebugSession=true')) };
    r.connect = /connected/.test(await get(`?pzDebugRequest=connect&pzCommandSession=${id}&pzDebugConnection=${id}&pySessionType=STANDARD&pzNodeID=${n}&pyIsNodeLevelTracing=`));
    // pzForceDisconnect=Y takes the target over from another Tracer without asking. Send it only with {force:true}.
    r.traceApp = /keepalive/.test(await get(`?pzDebugRequest=TraceApp&pzMaxEvents=200${o.force ? '&pzForceDisconnect=Y' : ''}&pzCommandSession=${id}&pzDebugConnection=${id}&pySessionType=STANDARD&pzNodeID=${n}`));
    r.settings = ok(await fetch(B + '?pzDebugSession=true', { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: settingsBody(id, o) }).then(x => x.text()));
    r.drained = (await poll(id, { maxPolls: 40, emptyPolls: 1 })).length;
    return r;
  }

  // One Trace request. The server queue is destructive: each event is returned only once.
  async function fetchBatch(id, max = 500) {
    const t = await get(`?pzDebugRequest=Trace&pzMaxEvents=${max}&pzCommandSession=&pzDebugConnection=${id}&pzXmlOnly=true&pzNodeID=${node()}&pySessionType=STANDARD`);
    return [...new DOMParser().parseFromString(t.replace(/^\uFEFF/, ''), 'text/xml').getElementsByTagName('TraceEventHeader')].map(e => {
      const g = k => (e.getElementsByTagName(k)[0] || {}).textContent || '';
      return { seq: +g('Sequence'), type: g('EventType'), rule: e.getAttribute('keyname') || g('ActivityName'),
        rs: e.getAttribute('rsname') || '', step: g('StepNumber'), method: g('StepMethod'), status: g('mStepStatus'),
        info: g('mStepStatusInfo').slice(0, 300), ms: g('Elapsed'), page: g('PrimaryPageName'), thread: g('ThreadName') };
    });
  }

  async function poll(id, o = {}) {
    const rows = []; let empty = 0;
    for (let i = 0; i < (o.maxPolls || 60) && empty < (o.emptyPolls || 3); i++) {
      const ev = await fetchBatch(id, o.batch || 500);
      if (!ev.length) { empty++; await new Promise(r => setTimeout(r, o.waitMs || 400)); continue; }
      empty = 0; rows.push(...ev);
    }
    if (o.details) await addDetails(id, rows, o);
    return rows;
  }

  // Streaming mode for large traces: a background loop reads as fast as the server gives events
  // (no pause while batches are non-empty) into PT.buf. The agent saves PT.drain() to chunk files.
  const S = { buf: [], run: false, loop: null, total: 0, polls: 0, errors: 0, startedAt: 0 };
  function start(id, o = {}) {
    if (S.run) throw new Error('stream already running');
    Object.assign(S, { buf: [], run: true, total: 0, polls: 0, errors: 0, startedAt: Date.now() });
    S.loop = (async () => {
      while (S.run) {
        try {
          const ev = await fetchBatch(id, o.batch || 2000); S.polls++;
          if (o.details && ev.length) await addDetails(id, ev, o);
          S.buf.push(...ev); S.total += ev.length;
          if (!ev.length) await new Promise(r => setTimeout(r, o.idleMs || 150));
        } catch (e) { S.errors++; await new Promise(r => setTimeout(r, 500)); }
      }
    })();
    return 'stream started';
  }
  const drain = () => S.buf.splice(0, S.buf.length);
  const status = () => ({ running: S.run, buffered: S.buf.length, total: S.total, polls: S.polls, errors: S.errors, sec: (Date.now() - S.startedAt) / 1000 });
  // Stop: one last read until the queue is empty, then detach. Returns the remaining rows.
  async function stop(id) {
    S.run = false; await S.loop;
    for (let i = 0; i < 50; i++) { const ev = await fetchBatch(id, 2000); if (!ev.length) break; S.buf.push(...ev); S.total += ev.length; }
    await detach(id);
    return drain();
  }

  // Flatten <pagedata> into {"a.b": "value"}; long values are cut to keep output small.
  function flat(el, pre = '', out = {}, max = 400) {
    if (!el) return out;
    for (const c of el.children) {
      const k = pre ? pre + '.' + c.tagName : c.tagName;
      if (c.children.length) flat(c, k, out, max);
      else out[k] = c.textContent.length > max ? c.textContent.slice(0, max) + '...(' + c.textContent.length + ')' : c.textContent;
    }
    return out;
  }

  // getEvent returns ParameterPageContent / PrimaryPageContent of one event. Call before detach.
  async function addDetails(id, rows, o) {
    const want = new RegExp(o.detailTypes || 'End$|Data Pages|Exception', 'i');
    const todo = rows.filter(r => want.test(r.type));
    const one = async r => {
      const t = await get(`?pzDebugRequest=getEvent&pzCommandSession=${id}&pzDebugConnection=${id}&pzEvent=${r.seq}&pzNodeID=${node()}&pzTraceEventNodeID=${node()}&pySessionType=STANDARD`);
      const d = new DOMParser().parseFromString(t.replace(/^\uFEFF/, ''), 'text/xml');
      const pick = tag => d.getElementsByTagName(tag)[0];
      const page = tag => { const n = pick(tag); return n ? n.getElementsByTagName('pagedata')[0] : null; };
      r.params = flat(page('ParameterPageContent'));
      if (o.primary !== false) r.primary = flat(page('PrimaryPageContent'));
      r.primaryClass = (pick('PrimaryPageClass') || {}).textContent || '';
    };
    // Parallel getEvent calls, o.concurrency (default 6) at a time.
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(o.concurrency || 6, todo.length) }, async () => {
      while (i < todo.length) await one(todo[i++]).catch(() => {});
    }));
  }

  const detach = id => get(`?pzDebugRequest=disconnect&pzForceDisconnect=Y&pzDebugConnection=${id}&pzXmlOnly=true&pzNodeID=${node()}&pySessionType=STANDARD&pzDestroyQueue=true`);

  return { list, attach, poll, detach, settingsBody, start, drain, status, stop };
})();
return 'PT loaded on ' + location.host;
})

