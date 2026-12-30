// Dev Studio footer launcher + Log Viewer on a mocked Pega server (no lab needed).
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const APP = 'http://pega.test/prweb/app/acme/AbC123*/';

const LOG = [
  '2026-12-10 10:00:00,100 [http-nio-8080-exec-1] [TABTHREAD1] [  ] [AcmeClaims:01.01.01] (rnal.mgmt.Executable) ERROR  op1 - Synthetic NullPointer in OpenClaim',
  'java.lang.NullPointerException: synthetic',
  '2026-12-10 10:00:01,200 [http-nio-8080-exec-2] [TABTHREAD1] [  ] [AcmeClaims:01.01.01] (ngine.ClassMap) WARN   op1 - Synthetic slow data page D_AcmeCustomer',
  '2026-12-10 10:00:02,300 [http-nio-8080-exec-3] [STANDARD] [  ] [AcmeClaims:01.01.01] (ervices.Rest) INFO   op1 - Synthetic info line',
].join('\n');

const DEV_STUDIO = `<!doctype html><html><head><title>Dev Studio (mock)</title></head><body>
<div node_name="pzStudioFooter"><div class="footer-layout"><span>Tracer</span><span>Clipboard</span><div class="pega-logo">pega</div></div></div>
<script src="${APP}webwb/pyPegaSilverlight.js"></script></body></html>`;

// Synthetic clipboard in the shapes of the Pega 25.1 Clipboard Viewer (see references/clipboard-protocol.md)
const CLIP = () => ({
  pyWorkPage: { pxObjClass: 'Acme-Work-Claim', pyStatusWork: STATUS, ClaimID: 'C-1001' },
  Cfg: { pxObjClass: 'Acme-Data', ClientSecret: 'synthetic-secret' },
  D_AcmeCustomer_pa123pz: { pxObjClass: 'Acme-Data', ID: 'C-1', Orders: [{ No: 'O-1' }, { No: 'MOCK500' }] },
  pxRequestor: { pxObjClass: 'Code-Pega-Requestor', pxClientConnection: 'HOWN' },
  D_ThreadList: { pxResults: [{ pyID: 'STANDARD' }] },
});
let STATUS = 'Open';
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const rid = ref => ref.replace(/^ClipboardPages/, '$PClipboardPages').replace(/\.(\w+)\((\d+)\)/g, '$p$1$l$2');
const row = (ref, title, kids, inner = '', txt = title) => `<li class='gridRow ' id='${rid(ref)}'><ul><li>${kids ? '<a class="expandNode"></a>' : ''}</li>` +
  `<li><span title="${esc(title)}">${esc(txt)}</span></li></ul>${inner ? `<UL id='gridNode'>${inner}</UL>` : ''}</li>`;
const P = 'ClipboardPages.pzClipboardPage', DPI = `${P}(2).pzClipboardPage(2).pzClipboardPage(1).pzClipboardPage(1)`;
const HARNESS = `<script>var x="pzTransactionId=0123456789abcdef0123456789abcdef&pzHarnessID=HIDABC123"</script><ul>` +
  row(`${P}(1)`, 'User Pages', true, row(`${P}(1).pzClipboardPage(1)`, 'pyWorkPage (Acme-Work-Claim)') + row(`${P}(1).pzClipboardPage(2)`, 'Cfg (Acme-Data)')) +
  row(`${P}(2)`, 'Data Pages', true) + row(`${P}(4)`, 'System Pages', true) + '</ul>';
const KIDS = {
  [`${P}(2)`]: row(`${P}(2).pzClipboardPage(1)`, 'Thread', true) + row(`${P}(2).pzClipboardPage(2)`, 'Requestor', true) + row(`${P}(2).pzClipboardPage(3)`, 'Node', true),
  [`${P}(2).pzClipboardPage(2)`]: row(`${P}(2).pzClipboardPage(2).pzClipboardPage(1)`, 'D_AcmeCustomer', true,
    row(DPI, ' params = D_AcmeCustomer[ID:"C-1"]', false, '', 'D_AcmeCustomer[ID:"C-1"] (Acme-Data)')),
  [`${P}(4)`]: row(`${P}(4).pzClipboardPage(1)`, 'pxRequestor (Code-Pega-Requestor)'),
};
function clipboard(u, req, body) {
  const q = u.searchParams, f = new URLSearchParams(req.postData() || '');
  if (q.get('pyPreActivity') === 'pzGetClipboardPages') return body('text/html', HARNESS);
  if (q.get('pyPreActivity') === 'Pega-Clipboard.pzShowPageXML') {
    const pg = CLIP()[q.get('ThePageName')];
    return body('text/html', pg ? esc(JSON.stringify(pg)) : '<html class="status-page"></html>');
  }
  if (f.get('pyActivity') === 'pzRunActionWrapper') return body('text/html', `<UL>${KIDS[f.get('pyPropRef')] || ''}</UL>`);
  if (f.get('pyActivity') === 'pzGetMenu') return body('application/json', `{"x":"ThePageName=${f.get('ContextPage') === DPI ? 'D_AcmeCustomer_pa123pz' : 'x'}\\""}`);
  return body('text/plain', '');
}

let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('http://pega.test/**', route => {
    const u = new URL(route.request().url());
    const body = (type, text) => route.fulfill({ status: 200, contentType: type, body: text });
    if (u.pathname.endsWith('/webwb/pyPegaSilverlight.js')) return body('text/javascript', read('pega/plntv-launcher.js'));
    if (u.pathname.endsWith('/webwb/plntv_tracerlens.js')) return body('text/javascript', read('prototype/pega-tracer-lens.js'));
    if (u.pathname.endsWith('/webwb/plntv_logviewer.js')) return body('text/javascript', read('browser/pega-log-viewer.js'));
    if (u.pathname.endsWith('/webwb/plntv_clipboardlens.js')) return body('text/javascript', read('browser/pega-clipboard-lens-bundle.js'));
    if (u.pathname.endsWith('/!PTCLIP')) return clipboard(u, route.request(), body);
    if (u.searchParams.get('pzDebugRequest') === 'GetConnectionList')
      return body('text/xml', '<pagedata><rowdata><Name>HOTHER</Name><RequestorType>BROWSER</RequestorType><LastInputAt>20261210T100000</LastInputAt><UserIdentifier>op2</UserIdentifier></rowdata></pagedata>');
    if (u.pathname.endsWith('/!PTLOGS') && route.request().method() === 'GET')
      return body('text/html', `<form name="LogViewer" action="${u.pathname}?pyStream=LogViewer"><input name="pzCTkn" value="t1"></form>`);
    if (u.pathname.endsWith('/!PTLOGS')) return body('text/html', `<html><body><pre>${LOG}</pre></body></html>`);
    if (u.pathname.endsWith('!STANDARD')) return body('text/html', DEV_STUDIO);
    return body('text/plain', '');
  });
  await page.goto(APP + '!STANDARD');
});
test.afterEach(() => expect(errors).toEqual([]));

const footer = (page, label) => page.locator('div[node_name=pzStudioFooter]').getByText(label);

test('footer shows the icons before the Pega logo', async ({ page }) => {
  await expect(footer(page, 'Tracer Lens')).toBeVisible();
  await expect(footer(page, 'Log Viewer')).toBeVisible();
  await expect(footer(page, 'Clipboard Lens')).toBeVisible();
  const order = await page.locator('.footer-layout > *').evaluateAll(n => n.map(e => e.id || e.className));
  expect(order.slice(-4)).toEqual(['plntv-tracerlens', 'plntv-logviewer', 'plntv-clipboardlens', 'pega-logo']);
});

test('Clipboard Lens: load, search a value in a parameterized data page, secrets masked, snapshot + diff', async ({ page }) => {
  STATUS = 'Open';
  await footer(page, 'Clipboard Lens').click();
  const L = page.locator('#cbl-root');
  await expect(L.locator('#cbl-req')).toContainText('op2');
  await L.locator('#cbl-load').click();
  await expect(L.locator('#cbl-s1')).toContainText('4 pages');
  await L.locator('#cbl-q').fill('MOCK500');
  await expect(L.locator('#cbl-main')).toContainText('D_AcmeCustomer[ID:"C-1"] [dp/requestor] .Orders(2).No = MOCK500');
  await L.locator('#cbl-q').fill('ClientSecret');
  await expect(L.locator('#cbl-main')).toContainText('.ClientSecret = ***');
  await expect(L.locator('#cbl-main')).not.toContainText('synthetic-secret');
  await L.locator('#cbl-q').fill('');
  await L.locator('#cbl-snap').click();
  STATUS = 'Resolved-Completed';
  await L.locator('#cbl-diff').click();
  await expect(L.locator('#cbl-main')).toContainText('0 pages, 1 values changed');
  await expect(L.locator('#cbl-main')).toContainText('pyWorkPage .pyStatusWork: Open → Resolved-Completed');
});

test('Clipboard Lens: title bar drag ends on release - the window does not follow the mouse afterwards', async ({ page }) => {
  await footer(page, 'Clipboard Lens').click();
  const L = page.locator('#cbl-root');
  await expect(L.locator('#cbl-req')).toContainText('op2');
  const b0 = await L.boundingBox();
  await page.mouse.move(b0.x + 40, b0.y + 8);
  await page.mouse.down();
  await page.mouse.move(b0.x + 140, b0.y + 88, { steps: 5 });
  await page.mouse.up();
  const b1 = await L.boundingBox();
  expect(Math.round(b1.x - b0.x)).toBe(100);
  expect(Math.round(b1.y - b0.y)).toBe(80);
  await page.mouse.move(b0.x + 400, b0.y + 300, { steps: 5 });
  expect(await L.boundingBox()).toEqual(b1);
});

test('Clipboard Lens: pop-out keeps the loaded pages and the search, dock brings the window back', async ({ page, context }) => {
  STATUS = 'Open';
  await footer(page, 'Clipboard Lens').click();
  const L = page.locator('#cbl-root');
  await expect(L.locator('#cbl-req')).toContainText('op2');
  await expect(L.locator('#cbl-dock')).toBeHidden();
  await L.locator('#cbl-load').click();
  await expect(L.locator('#cbl-s1')).toContainText('4 pages');
  await L.locator('#cbl-q').fill('MOCK500');
  const [pop] = await Promise.all([context.waitForEvent('page'), L.locator('#cbl-pop').click()]);
  pop.on('pageerror', e => errors.push('popup: ' + e.message));
  await expect(page.locator('#cbl-root')).toHaveCount(0);
  const P = pop.locator('#cbl-root');
  await expect(P.locator('#cbl-q')).toHaveValue('MOCK500');
  await expect(P.locator('#cbl-main')).toContainText('.Orders(2).No = MOCK500');
  await expect(P.locator('#cbl-pop')).toBeHidden();
  await P.locator('#cbl-load').click();
  await expect(P.locator('#cbl-s1')).toContainText('4 pages ·');
  await Promise.all([pop.waitForEvent('close'), P.locator('#cbl-dock').click()]);
  await expect(L.locator('#cbl-q')).toHaveValue('MOCK500');
  await expect(L.locator('#cbl-main')).toContainText('.Orders(2).No = MOCK500');
});

test('Tracer Lens opens full height, also when reopened after hide (150 px regression)', async ({ page }) => {
  await footer(page, 'Tracer Lens').click();
  const frame = page.locator('#ptl-root iframe');
  await expect(frame).toBeVisible();
  expect((await frame.boundingBox()).height).toBeGreaterThan(400);
  await page.evaluate(() => { document.getElementById('ptl-root').style.display = 'none'; });
  await footer(page, 'Tracer Lens').click();
  await expect(frame).toBeVisible();
  expect((await frame.boundingBox()).height).toBeGreaterThan(400);
  await page.locator('#ptl-x').click();
  await expect(page.locator('#ptl-root')).toHaveCount(0);
});

test('Log Viewer loads the log, groups by level and filters by text', async ({ page }) => {
  await footer(page, 'Log Viewer').click();
  await expect(page.locator('#plv-root')).toBeVisible();
  await page.locator('#plv-load').click();
  const body = page.locator('#plv-body');
  await expect(body).toContainText('Synthetic NullPointer in OpenClaim');
  await expect(body).toContainText('Synthetic slow data page');
  await page.locator('#plv-q').fill('D_AcmeCustomer');
  await expect(body).toContainText('Synthetic slow data page');
  await expect(body).not.toContainText('Synthetic NullPointer');
});
