// Pega log reader for Pega 25.1 - runs inside a logged-in Pega tab (Dev Studio or any portal of an operator
// with access to Configure > System > Operations > Logs).
// Load: Playwright MCP browser_run_code_unsafe filename=<this file>. Then:
//   browser_evaluate filename=tmp/log.json  ->  () => LV.get({type:'PEGA', filter:'', lines:100000})
// Read-only. It posts the same form as the classic Log Viewer (stream LogViewer) and returns the plain text.
// The /prweb/DiagnosticData servlet is NOT used: it needs app-server Basic auth (PegaDiagnosticUser role).
async (page) => page.evaluate(() => {
window.LV = (() => {
  // Own requestor thread so the portal thread of the user is not touched.
  const thread = () => location.pathname.replace(/![^/]*$/, '') .replace(/\/$/, '') + '/!PTLOGS';
  let csrf = null;

  async function form(type) {
    const t = await (await fetch(`${thread()}?pyStream=LogViewer&initDisplay=true&logType=${type}`, { credentials: 'include' })).text();
    const d = new DOMParser().parseFromString(t, 'text/html');
    const f = d.forms.LogViewer;
    if (!f) throw new Error('LogViewer form not found - is the operator allowed to view logs?');
    csrf = f.pzCTkn ? f.pzCTkn.value : '';
    return f.getAttribute('action') || `${thread()}?pyStream=LogViewer`;
  }

  // Log types (appenders) seen on a Pega 25.1 lab: PEGA, ALERT, ALERTSECURITY, SECURITYEVENT, USAGEMETRICS, CLUSTER,
  // DATAFLOW, BIX, ELASTICSEARCH, MOBILE, MOBILEBUILD, DDSMETRICS.
  async function get(o = {}) {
    const type = o.type || 'PEGA', lines = o.lines || 100000;
    const action = await form(type);
    const body = new URLSearchParams({ linesPerPage: lines, pagesPerChapter: 1000, filterString: o.filter || '',
      selectedPage: o.page || 0, currentChapter: 0, prevLinesPerPage: lines, prevPagesPerChapter: 1000,
      logType: type, initDisplay: 'false', pzCTkn: csrf, pzBFP: '' });
    const t0 = performance.now();
    const html = await (await fetch(action, { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })).text();
    const pre = new DOMParser().parseFromString(html, 'text/html').querySelector('pre');
    return { type, filter: o.filter || '', fetchedAt: new Date().toISOString(), ms: Math.round(performance.now() - t0),
      bytes: html.length, text: pre ? pre.textContent : '' };
  }

  return { get };
})();
return 'LV loaded on ' + location.host;
})
