// Minimal fake Pega for pega-diag tests: Dev Studio page, Tracer debug protocol, Log Viewer stream. Synthetic data.
import http from 'node:http';

const NODE = '0123456789abcdef0123456789abcdef';
const REQ = 'HTESTBROWSER00000000000000000000AA';
const LOG = [
  '2026-12-10 10:00:00,100 [http-nio-8080-exec-1] [TABTHREAD1] [  ] [AcmeClaims:01.01.01] (rnal.mgmt.Executable) ERROR  op1 - Synthetic NullPointer in OpenClaim',
  'java.lang.NullPointerException: synthetic',
  '2026-12-10 10:00:01,200 [http-nio-8080-exec-2] [TABTHREAD1] [  ] [AcmeClaims:01.01.01] (ngine.ClassMap) WARN   op1 - Synthetic slow data page D_AcmeCustomer',
  '2026-12-10 10:00:02,300 [http-nio-8080-exec-3] [TABTHREAD1] [  ] [AcmeClaims:01.01.01] (ect.Connect.REST) ERROR  op1 - Synthetic login failed password=synthPass1 Kennwort=custom-pw-9',
].join('\n');
const ev = (seq, type, rule, extra = '') => `<TraceEventHeader keyname="${rule}" rsname="AcmeClaims"><Sequence>${seq}</Sequence>` +
  `<EventType>${type}</EventType><ThreadName>STANDARD</ThreadName><Elapsed>${seq}</Elapsed>${extra}</TraceEventHeader>`;
const EVENTS = [ev(1, 'Activity Begin', 'OpenClaim'), ev(2, 'Activity End', 'OpenClaim'),
  ev(3, 'Activity Begin', 'ValidateClaim'), ev(4, 'Activity End', 'ValidateClaim', '<mStepStatus>FAIL</mStepStatus><mStepStatusInfo>Synthetic failure</mStepStatusInfo>')];

export function start(port = 0) {
  const state = { attached: false, queue: [], detached: 0, log: [], sel: '' };
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => handle(req, res, new URLSearchParams(body)));
  });
  function handle(req, res, form) {
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams; const send = (type, body) => { res.writeHead(200, { 'Content-Type': type }); res.end(body); };
    state.log.push(req.method + ' ' + u.search);
    const pre = q.get('pyPreActivity');
    if (pre === 'pzGetClipboardPages') { state.sel = q.get('requestorId') || ''; return send('text/html', clipHarness()); }
    if (pre === 'Pega-Clipboard.pzShowPageXML') {
      const pg = (CLIP[state.sel] || CLIP[''])[q.get('ThePageName')];
      return send('text/html', pg ? esc(JSON.stringify(pg, null, 1)) : '<!doctype html><html class="status-page"><title>Status Page</title></html>');
    }
    if (form.get('pyActivity') === 'pzRunActionWrapper') return send('text/html', clipChildren(form.get('pyPropRef')));
    if (form.get('pyActivity') === 'pzGetMenu') {
      const n = form.get('ContextPage') === DP_INST ? `D_AcmeCustomer_pa${state.sel ? '777' : '123'}pz` : 'x';
      return send('application/json', `{"nodes":[{"pyCaption":"Show JSON","data-click":[["openUrlInWindow",["/prweb/x?pyActivity=@baseclass.pzProcessURLInWindow&pyPreActivity=Pega-Clipboard.pzShowPageXML&ThePageName=${n}"]]]}]}`);
    }
    if (u.pathname.endsWith('/!PTLOGS')) {
      if (req.method === 'GET') return send('text/html', `<form name="LogViewer" action="${u.pathname}?pyStream=LogViewer"><input name="pzCTkn" value="t"></form>`);
      return send('text/html', `<html><body><pre>${LOG}</pre></body></html>`);
    }
    const d = q.get('pzDebugRequest');
    if (d === 'GetConnectionList') return send('text/xml', `<pagedata><rowdata><Name>${REQ}</Name><RequestorType>BROWSER</RequestorType><LastInputAt>20261210T100000</LastInputAt><UserIdentifier>op1</UserIdentifier></rowdata></pagedata>`);
    if (d === 'connect') return send('text/xml', '<x>connected</x>');
    if (d === 'TraceApp') { state.attached = true; state.queue = []; setTimeout(() => state.queue.push(...EVENTS), 300); return send('text/xml', '<x>keepalive</x>'); }
    if (d === 'Trace') { const out = state.queue.splice(0, +q.get('pzMaxEvents') || 500); return send('text/xml', `<pagedata queueType="header">${out.join('')}</pagedata>`); }
    if (d === 'disconnect') { state.attached = false; state.detached++; return send('text/xml', '<x>ok</x>'); }
    if (req.method === 'POST' || q.get('pzDebugSession')) return send('text/xml', '<x>ok</x>');
    // Dev Studio page
    return send('text/html', `<!doctype html><title>Dev Studio (fake)</title><script>window.pega={desktop:{support:{desktopWindow:{systemNodeID:'${NODE}'}}}}</script><p>fake</p>`);
  }
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ srv, state, url: `http://127.0.0.1:${srv.address().port}/prweb/app/acme/AbC*/!STANDARD`, REQ })));
}

// ---------- synthetic clipboard (same HTML / JSON shapes as Pega 25.1 Clipboard Viewer) ----------
const DP_INST = 'ClipboardPages.pzClipboardPage(2).pzClipboardPage(2).pzClipboardPage(1).pzClipboardPage(1)';
const page = (o) => ({ pxObjClass: 'Acme-Data', ...o });
export const CLIP = {
  '': { pyWorkPage: page({ pxObjClass: 'Acme-Work-Claim', pyStatusWork: 'Open', ClaimID: 'C-1001' }),
    Cfg: page({ ClientSecret: 'synthetic-secret', Url: 'https://example.invalid' }),
    D_AcmeCustomer_pa123pz: page({ ID: 'C-1', Name: 'Synthetic Ltd', Orders: [{ No: 'O-1' }, { No: 'MOCK500' }] }),
    pxRequestor: page({ pxObjClass: 'Code-Pega-Requestor', pxClientConnection: 'HOWN' }),
    D_ThreadList: { pxResults: [{ pyID: 'STANDARD' }, { pyID: 'PTCLIP' }] } },
  [REQ]: { pyWorkPage: page({ pxObjClass: 'Acme-Work-Claim', pyStatusWork: 'Pending', ClaimID: 'C-2002' }),
    Cfg: page({ ClientSecret: 'synthetic-secret', Url: 'https://example.invalid' }),
    D_AcmeCustomer_pa777pz: page({ ID: 'C-2', Name: 'Other Ltd', Orders: [] }),
    pxRequestor: page({ pxObjClass: 'Code-Pega-Requestor', pxClientConnection: REQ }),
    D_ThreadList: { pxResults: [{ pyID: 'OpenPortal_WebPortal' }, { pyID: 'STANDARD' }] } },
};
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const rid = ref => ref.replace(/^ClipboardPages/, '$PClipboardPages').replace(/\.(\w+)\((\d+)\)/g, '$p$1$l$2');
const row = (ref, title, kids = false, inner = '', txt = title) => `<li class='gridRow ' id='${rid(ref)}'><ul class='rowContent'><li>${kids ? '<a href="#" class="expandNode">&nbsp;</a>' : ''}</li>` +
  `<li><span title="${esc(title)}">${esc(txt)}</span></li></ul>${inner ? `<UL id='gridNode'>${inner}</UL>` : ''}</li>`;
const P = 'ClipboardPages.pzClipboardPage';
function clipHarness() {
  return `<html><script>var x="pzTransactionId=0123456789abcdef0123456789abcdef&pzHarnessID=HIDFAKE01"</script><body><ul>` +
    row(`${P}(1)`, 'User Pages', true, row(`${P}(1).pzClipboardPage(1)`, 'pyWorkPage (Acme-Work-Claim)') + row(`${P}(1).pzClipboardPage(2)`, 'Cfg (Acme-Data)')) +
    row(`${P}(2)`, 'Data Pages', true) + row(`${P}(3)`, 'Linked Property Pages', true) + row(`${P}(4)`, 'System Pages', true) + '</ul></body></html>';
}
function clipChildren(ref) {
  const R = {
    [`${P}(2)`]: row(`${P}(2).pzClipboardPage(1)`, 'Thread', true) + row(`${P}(2).pzClipboardPage(2)`, 'Requestor', true) + row(`${P}(2).pzClipboardPage(3)`, 'Node', true),
    [`${P}(2).pzClipboardPage(2)`]: row(`${P}(2).pzClipboardPage(2).pzClipboardPage(1)`, 'D_AcmeCustomer', true,
      row(DP_INST, ' params = D_AcmeCustomer[ID:"C-1"]', false, '', 'D_AcmeCustomer[ID:"C-1"] (Acme-Data)')),
    [`${P}(4)`]: row(`${P}(4).pzClipboardPage(1)`, 'pxRequestor (Code-Pega-Requestor)'),
  };
  return `<script src="x.js"></script><UL id='gridNode'>${R[ref] || ''}</UL>||PEGA||GRID||<table></table>`;
}
