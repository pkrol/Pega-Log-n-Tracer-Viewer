// Pega Clipboard reader (CB) for Pega 25.1 - plain browser script, runs inside a logged-in Dev Studio tab.
// Read-only. It uses the same requests as the Dev Studio Clipboard Viewer (see references/clipboard-protocol.md):
//   pzGetClipboardPages (select requestor + thread), pzgetChildNodes (expand tree), pzGetMenu (internal page name),
//   Pega-Clipboard.pzShowPageXML (one page as JSON / XML).
// The requestor selection is server state of the own requestor, so every public call ends with reset() (own
// requestor, STANDARD thread) and calls are serialized. Never calls Edit / Execute Activity / Analyze.
// Load: Playwright  page.addScriptTag({path})  or paste in DevTools. Then e.g.
//   await CB.pages({requestor: 'H3UF...', thread: 'STANDARD'})   await CB.page('pxRequestor')
//   await CB.dump({filter: 'D_Customer', groups: ['dp']})            await CB.threads('H3UF...')
(function () {
  const VERSION = 1;
  if (window.CB && window.CB.version === VERSION) return;
  const LOC = () => (window.__CB_LOC || location);
  // Own thread: the user's open Clipboard Viewer (STANDARD thread) keeps its tree state.
  const TH = () => LOC().pathname.replace(/![^/]*$/, '').replace(/\/$/, '') + '/!PTCLIP';
  const url = q => TH() + '?pyActivity=@baseclass.pzProcessURLInWindow&target=popup&' + q;
  const TA = document.createElement('textarea');
  const dec = s => { TA.innerHTML = s; return TA.value; };
  const node = () => {
    try { const n = window.pega.desktop.support.desktopWindow.systemNodeID; if (n) return n; } catch (e) { /* not Dev Studio */ }
    try { const n = window.opener && window.opener.pega.desktop.support.desktopWindow.systemNodeID; if (n) return n; } catch (e) { /* no opener */ }
    return window.PT_NODE || (document.documentElement.innerHTML.match(/NodeID=([0-9a-f]{32})/) || [])[1] || '';
  };
  async function get(q) {
    const r = await fetch(url(q), { credentials: 'include' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.text();
  }
  async function post(q, body) {
    const r = await fetch(TH() + '?' + q, { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.text();
  }

  // ---------- serialize (the selection is shared server state) ----------
  let chain = Promise.resolve();
  const locked = fn => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  // ---------- tree rows ----------
  const GROUPS = { 'User Pages': 'user', 'Data Pages': 'dp', 'Declared Pages': 'dp', 'Linked Property Pages': 'linked', 'System Pages': 'system' };
  const LEVELS = { Thread: 'thread', Requestor: 'requestor', Node: 'node' };
  const refOf = id => 'ClipboardPages' + id.replace(/^\$PClipboardPages/, '').replace(/\$p(\w+?)\$l(\d+)/g, '.$1($2)');
  function rows(html) {
    const d = new DOMParser().parseFromString(html, 'text/html'), out = [];
    for (const li of d.querySelectorAll('li.gridRow[id^="$PClipboardPages"]')) {
      const ul = li.querySelector(':scope > ul'), sp = ul && ul.querySelector('span[title]');
      if (!sp) continue;
      const title = dec(dec(sp.getAttribute('title') || '')).trim(), text = dec(dec(sp.textContent || '')).trim();
      const a = ul.querySelector('a.expandNode, a.collapseNode');
      const r = { ref: refOf(li.id), kids: !!a, label: title };
      let m;
      if ((m = /^params = (.*)$/.exec(title))) {
        r.params = m[1];
        r.name = m[1].replace(/\[.*$/, '');
        r.cls = ((/\(([^()]*)\)\s*$/.exec(text)) || [])[1] || '';
      } else if ((m = /^(\S+?)(\[.*\])?\s+\(([^()]*)\)$/.exec(title))) {
        r.name = m[1]; r.cls = m[3];
        if (m[2]) r.params = m[1] + m[2];
      } else r.name = title;
      out.push(r);
    }
    return out;
  }

  // ---------- low level (call only inside locked) ----------
  let S = null; // { req, thread, tx, hid }
  async function sel(req, thread) {
    const n = req ? node() : '';
    if (req && !n) throw new Error('NodeID unknown - open Dev Studio or set window.PT_NODE');
    const h = await get(`pyPreActivity=pzGetClipboardPages&showingAdvance=false&fromChange=true&selectedThread=${encodeURIComponent(thread || 'STANDARD')}` +
      `&selectedThreadLabel=&nodeId=${n}&requestorId=${req || ''}&launchClipboardViewer=true`);
    const tx = (h.match(/pzTransactionId[^0-9a-f]{0,10}([0-9a-f]{32})/) || [])[1];
    const hid = (h.match(/pzHarnessID[^A-Z0-9]{0,10}(HID[0-9A-F]+)/) || [])[1];
    if (!tx || !hid) throw new Error('Clipboard Viewer did not open - no Dev Studio rights, or requestor not found on this node');
    S = { req: req || '', thread: thread || 'STANDARD', tx, hid };
    return rows(h);
  }
  const reset = () => sel('', 'STANDARD').then(() => { S = null; }, () => { S = null; });
  const TXQ = () => `pzTransactionId=${S.tx}&pzFromFrame=ClipboardPages&pzPrimaryPageName=ClipboardPages&AJAXTrackID=2`;
  async function expand(ref) {
    return rows(await post(TXQ(), { pyActivity: 'pzRunActionWrapper', pzThreadName: 'STANDARD', TreeGridClientVal: 'true',
      StreamName: 'pzClipboardLeft', ReadOnly: 'false', BaseReference: '', pyChildPropRef: 'ClipboardPages.pzClipboardPage',
      layoutIndex: '2', pyPropRef: ref, pyCustomActivity: 'pzGetPageDetails',
      pyGridFilterCriteriaPage: 'pyFilterCriteria_ClipboardPages_pzClipboardPage_pzClipboardLeft_2', pzKeepPageMessages: 'false',
      UITemplatingStatus: 'N', inStandardsMode: 'true', pzHarnessID: S.hid, eventSrcSection: 'Pega-Clipboard.pzClipboardLeft',
      pzActivity: 'pzgetChildNodes', skipReturnResponse: 'true', pySubAction: 'runAct' }));
  }
  // Internal clipboard name of a tree row (parameterized data pages: D_X_pa123pz).
  async function resolve(r) {
    if (!r.params) return r.name;
    const m = await post(`pzTransactionId=${S.tx}&pzFromFrame=ClipboardPages&pzPrimaryPageName=${encodeURIComponent(r.ref)}&AJAXTrackID=2`,
      { pyActivity: 'pzGetMenu', navName: 'pzClipboardActionsRight', pzKeepPageMessages: 'true', removePage: 'true', ContextPage: r.ref,
        showmenucall: 'true', navPageName: 'pyNavigationCB', pzHarnessID: S.hid, UITemplatingStatus: 'N', inStandardsMode: 'true' });
    const n = (m.match(/ThePageName=([^"&\\]+)/) || [])[1];
    return n ? decodeURIComponent(n) : r.name;
  }
  async function read(name, mode) {
    const t0 = performance.now();
    const raw = dec(await get(`pyPreActivity=Pega-Clipboard.pzShowPageXML&Mode=${mode || 'JSON'}&ThePageName=${encodeURIComponent(name)}`));
    const ms = Math.round(performance.now() - t0);
    if ((mode || 'JSON') === 'XML') return /^\s*<\?xml/.test(raw) ? { name, ms, bytes: raw.length, xml: raw } : { name, ms, error: errText(raw) };
    try { return { name, ms, bytes: raw.length, data: JSON.parse(raw) }; } catch (e) { return { name, ms, error: errText(raw) }; }
  }
  const errText = raw => /<html/i.test(raw) ? 'not a page on this clipboard (or Value List / missing)'
    : raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

  // Full tree: top rows + groups + DP levels (thread / requestor / node).
  async function tree(o) {
    const want = new Set(o.groups || ['user', 'dp', 'system', 'linked']);
    const top = await sel(o.requestor, o.thread);
    const all = [...top], seen = new Set(top.map(r => r.ref));
    const add = list => { for (const r of list) if (!seen.has(r.ref)) { seen.add(r.ref); all.push(r); } };
    for (const g of top.filter(r => /^ClipboardPages\.pzClipboardPage\(\d+\)$/.test(r.ref))) {
      const grp = GROUPS[g.name];
      if (!grp || !want.has(grp) || grp === 'user') continue;
      const kids = await expand(g.ref); add(kids);
      if (grp === 'dp') for (const lv of kids.filter(k => LEVELS[k.name] && k.ref.split('.').length === 3)) add(await expand(lv.ref));
    }
    // tag rows with group / level / parent
    const byRef = Object.fromEntries(all.map(r => [r.ref, r]));
    for (const r of all) {
      const parts = r.ref.split('.');
      const g = byRef[parts.slice(0, 2).join('.')], lv = parts.length > 3 ? byRef[parts.slice(0, 3).join('.')] : null;
      r.group = g ? GROUPS[g.name] || g.name : '';
      if (r.group === 'dp' && lv) r.level = LEVELS[lv.name] || lv.name;
      r.depth = parts.length - 2;
    }
    // pages = rows that are real clipboard pages (have a class or are DP instances), not placeholders
    return all.filter(r => r.depth > 0 && want.has(r.group) && (r.cls || r.params) && !(r.group === 'dp' && r.depth < 2));
  }
  const match = (r, rx) => !rx || rx.test([r.name, r.cls, r.params, r.group, r.level].filter(Boolean).join(' '));
  const RX = s => (s ? (s instanceof RegExp ? s : new RegExp(s, 'i')) : null);

  async function pool(items, n, fn) {
    const out = new Array(items.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
    return out;
  }

  // ---------- public API (each call: select -> work -> reset) ----------
  const run = (o, fn) => locked(async () => { try { return await fn(o || {}); } finally { await reset(); } });
  const meta = (o, t0, extra) => Object.assign({ requestor: o.requestor || '(own)', thread: o.thread || 'STANDARD', node: node(),
    at: new Date().toISOString(), ms: Math.round(performance.now() - t0) }, extra);

  window.CB = {
    version: VERSION,
    // Threads of a requestor (D_ThreadList on the selected clipboard).
    threads: requestor => run({ requestor }, async o => {
      await sel(o.requestor, 'STANDARD');
      const r = await read('D_ThreadList');
      // PTCLIP / PTLOGS = threads of these tools, not of the application
      return r.data ? (r.data.pxResults || []).map(x => x.pyID).filter(t => !/^PT(CLIP|LOGS)$/.test(t)) : ['STANDARD'];
    }),
    // Tree of pages: [{name, cls, group: user|dp|system|linked, level: thread|requestor|node, params, ref}]
    pages: o => run(o, async o => {
      const t0 = performance.now(), rx = RX(o.filter);
      const list = (await tree(o)).filter(r => match(r, rx)).map(({ ref, name, cls, group, level, params }) => ({ name, cls, group, level, params, ref }));
      return meta(o, t0, { pages: list });
    }),
    // One page. name = clipboard name, embedded path (pxRequestor.pxSecuritySnapshot) or DP with params 'D_X[A:"1"]'.
    page: (name, o) => run(o, async o => {
      const t0 = performance.now();
      let n = name;
      if (/\[/.test(name)) {
        const want = name.replace(/\s+/g, '');
        const r = (await tree({ ...o, groups: ['dp', 'user'] })).find(x => x.params && x.params.replace(/\s+/g, '') === want);
        if (!r) return meta(o, t0, { name, error: 'data page instance not found: ' + name });
        n = await resolve(r);
      } else await sel(o.requestor, o.thread);
      const p = await read(n, o.mode);
      return meta(o, t0, Object.assign({ asked: name }, p));
    }),
    // Many pages at once (for search / snapshot). Limits: max pages, maxBytes total.
    dump: o => run(o, async o => {
      const t0 = performance.now(), rx = RX(o.filter), max = o.max || 400, maxBytes = o.maxBytes || 30e6;
      const list = (await tree(o)).filter(r => match(r, rx)).slice(0, max);
      await pool(list, o.parallel || 4, async r => { r.page = await resolve(r); });
      let bytes = 0, skipped = 0;
      const pages = await pool(list, o.parallel || 4, async r => {
        if (bytes > maxBytes) { skipped++; return { ...pick(r), skipped: 'maxBytes' }; }
        const p = await read(r.page);
        bytes += p.bytes || 0;
        return Object.assign(pick(r), p.data ? { bytes: p.bytes, data: p.data } : { error: p.error });
      });
      return meta(o, t0, { pages, bytes, skipped, truncated: list.length >= max });
    }),
    // Requestors on this node (same list as the Tracer), newest first. Does not change the selection.
    requestors: async (types = ['BROWSER', 'APP']) => {
      const app = LOC().pathname.split('/')[3];
      const t = await (await fetch(`/prweb/app/${app}/?pzDebugRequest=GetConnectionList&pzXmlOnly=true&pzNodeID=${node()}`, { credentials: 'include' })).text();
      return [...new DOMParser().parseFromString(t, 'text/xml').getElementsByTagName('rowdata')]
        .map(r => Object.fromEntries([...r.children].map(c => [c.tagName, c.textContent])))
        .filter(r => types.includes(r.RequestorType)).sort((a, b) => (b.LastInputAt || '').localeCompare(a.LastInputAt || ''))
        .map(r => ({ id: r.Name, type: r.RequestorType, last: r.LastInputAt, user: r.UserIdentifier }));
    },
    reset: () => locked(reset),
    _rows: rows, _refOf: refOf,
  };
  const pick = r => ({ name: r.name, page: r.page, cls: r.cls, group: r.group, level: r.level, params: r.params });
})();
'CB loaded on ' + location.host;
