// Clipboard Lens - search the Pega clipboard instead of clicking through it. Read-only, no LLM, no install.
// Needs window.CB (browser/pega-clipboard.js); the bookmarklet / footer bundle contains both (prototype/build.py).
// One search box over ALL pages of a requestor (page names, property paths, values), page list per group
// (user, data pages thread / requestor / node, system), page view as "path = value", Snapshot + Diff.
// Secrets (password / token / secret keys, AccessTokenPage, D_pzSSOAttributes) are masked unless "unmask" is on.
(function cblMain(POP, ST) {
  // POP = running in the pop-out window (same-origin about:blank opened by the Pega tab): it uses opener.CB, so all
  // requests still run in the Pega session. ST = state carried over by pop-out / dock (JSON: controls, pages, snapshot).
  if (POP && !window.CB) { try { window.CB = opener.CB; } catch (e) { /* opener closed */ } }
  if (!window.CB) { alert('Clipboard Lens: CB (pega-clipboard.js) is not loaded'); return; }
  const old = document.getElementById('cbl-root');
  if (old && !POP) { old.style.display = 'flex'; return 'Clipboard Lens shown'; }

  const SECRET_KEY = /(passw|pwd|secret|credential|apikey|api_key|privatekey|authorization|cookie|token$)/i;
  const SECRET_PAGE = /^(AccessTokenPage|D_pzSSOAttributes)$/;
  const WHERE = ['user', 'dp/thread', 'dp/requestor', 'dp/node', 'system', 'linked'];
  const S = { dump: null, snap: null, diff: null, cur: null, hit: null, busy: false };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const where = p => p.group + (p.level ? '/' + p.level : '');
  const label = p => p.params || p.name;
  function flatten(o, pre, out) {
    if (Array.isArray(o)) { if (!o.length) out.push([pre, '[]']); o.forEach((v, i) => flatten(v, `${pre}(${i + 1})`, out)); }
    else if (o && typeof o === 'object') for (const k of Object.keys(o)) flatten(o[k], pre ? pre + '.' + k : k, out);
    else out.push([pre, o == null ? '' : String(o)]);
    return out;
  }
  const masked = (p, path, v) => v && (SECRET_PAGE.test(p.name || '') || SECRET_KEY.test(path.split('.').pop().replace(/\(\d+\)$/, ''))) ? '***' : v;
  const linesOf = p => (p._lines = p._lines || flatten(p.data || {}, '', []));
  const val = (p, path, v) => ($('unmask').checked ? v : masked(p, path, v));

  // ---------- UI ----------
  const css = `
#cbl-root{position:fixed;top:50px;left:60px;width:min(1350px,92vw);height:80vh;z-index:2147483646;display:flex;flex-direction:column;
 background:#14181f;color:#d7dee8;font:12px/1.45 Consolas,Menlo,monospace;border:1px solid #3a4556;border-radius:8px;box-shadow:0 10px 40px #000a;resize:both;overflow:hidden}
#cbl-root *{box-sizing:border-box;font:inherit}
#cbl-head{cursor:move;display:flex;align-items:center;gap:8px;padding:4px 8px;background:#15161a;color:#8fe3c1;font:600 12px Segoe UI,Arial;user-select:none}
#cbl-head span{flex:1}#cbl-head button{background:none;border:0;color:#ccc;cursor:pointer;font-size:14px;padding:0 4px}#cbl-head button:hover{color:#fff}
#cbl-root.cbl-min{height:auto!important;width:320px!important;resize:none}#cbl-root.cbl-min>:not(#cbl-head):not(style){display:none!important}
#cbl-root.cbl-max{top:0!important;left:0!important;width:100vw!important;height:100vh!important;border-radius:0}
#cbl-root.cbl-pop{top:0!important;left:0!important;width:100vw!important;height:100vh!important;border:0;border-radius:0;resize:none}
#cbl-root.cbl-pop #cbl-head{cursor:default}#cbl-root:not(.cbl-pop) #cbl-dock,#cbl-root.cbl-pop #cbl-pop,#cbl-root.cbl-pop #cbl-minb,#cbl-root.cbl-pop #cbl-maxb{display:none}
.cbl-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:5px 8px;background:#1d2430;border-bottom:1px solid #3a4556}
.cbl-bar input,.cbl-bar select,.cbl-bar button{background:#0f1319;color:#d7dee8;border:1px solid #3a4556;border-radius:4px;padding:3px 6px}
.cbl-bar button{cursor:pointer}.cbl-bar button:hover{background:#2a3446}.cbl-bar button.cbl-pri{background:#1f6f54;border-color:#2fa37a}
.cbl-bar label{display:inline-flex;align-items:center;gap:2px;cursor:pointer}
#cbl-q{width:340px}#cbl-req{max-width:330px}
#cbl-body{flex:1;display:flex;min-height:0}
#cbl-list{width:340px;overflow:auto;border-right:1px solid #3a4556;padding:4px 0}
#cbl-main{flex:1;overflow:auto;padding:4px 0}
.cbl-g{color:#7cc4ff;padding:4px 8px 2px;font-weight:bold}
.cbl-p{padding:1px 8px 1px 16px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cbl-p:hover,.cbl-l:hover{background:#1f2633}.cbl-p.on{background:#24405e}
.cbl-p small,.cbl-l small{color:#6f8aa6}.cbl-n{color:#ffd54f;float:right}
.cbl-l{padding:1px 8px;white-space:pre-wrap;word-break:break-all;cursor:pointer}
.cbl-l.on{background:#3b3413}.cbl-k{color:#b39ddb}.cbl-v{color:#d7dee8}.cbl-pg{color:#80cbc4}
.cbl-add{color:#7ee787}.cbl-del{color:#ff7b72}.cbl-chg{color:#ffb84d}
mark{background:#ffe066;color:#000;border-radius:2px}
#cbl-st{padding:3px 8px;background:#1d2430;border-top:1px solid #3a4556;color:#9fb3c8;display:flex;gap:14px}
.cbl-hint{padding:14px;color:#9fb3c8;font-family:Segoe UI,Arial;font-size:13px;line-height:1.6}`;
  const root = document.createElement('div');
  root.id = 'cbl-root';
  root.innerHTML = `<style>${css}</style>
<div id="cbl-head"><span>Clipboard Lens</span><button id="cbl-dock" title="Dock: back into the Pega window">?</button><button id="cbl-pop" title="Open in a separate browser window (e.g. a second monitor)">?</button><button id="cbl-minb" title="Minimize / restore">_</button><button id="cbl-maxb" title="Maximize / restore">▢</button><button id="cbl-x" title="Close (reopen with the bookmarklet / footer icon)">✕</button></div>
<div class="cbl-bar">
 <select id="cbl-req" title="Requestor: own session or another user / browser on this node"><option value="">(own session)</option></select>
 <button id="cbl-rr" title="Refresh the requestor list and the thread list (e.g. after you opened a portal)">↻</button>
 <select id="cbl-th" title="Thread (Constellation portal: OpenPortal_&lt;portal&gt;)"><option>STANDARD</option></select>
 <button id="cbl-load" class="cbl-pri" title="Read all pages of the selected requestor / thread (~3 s for 100 pages)">Load</button>
 <button id="cbl-snap" title="Keep the loaded pages as the 'before' state">Snapshot</button>
 <button id="cbl-diff" title="Load again and compare with the snapshot: added / removed pages, changed values">Diff</button>
 <label title="Show secret values (passwords, tokens)"><input type="checkbox" id="unmask">unmask</label>
 <label title="Diff: also show pzLoadTime changes. Reading a data page applies its refresh strategy (same as the Dev Studio Clipboard), so thread data pages often reload"><input type="checkbox" id="cbl-lt">load times</label>
</div>
<div class="cbl-bar">
 <input id="cbl-q" placeholder="search page names, property paths and values (e.g. MOCK500, CustomerID, D_Customer)">
 <select id="cbl-scope" title="Where to search"><option value="all">all</option><option value="names">page names</option><option value="props">property paths</option><option value="values">values</option></select>
 <label title="Search text is a regular expression"><input type="checkbox" id="cbl-rx">regex</label>
 <label title="Match case"><input type="checkbox" id="cbl-cs">case</label>
 ${WHERE.map(w => `<label><input type="checkbox" class="cbl-w" value="${w}" checked>${w}</label>`).join('')}
</div>
<div id="cbl-body"><div id="cbl-list"></div><div id="cbl-main"><div class="cbl-hint">
 <b>Load</b> reads every page of the selected requestor (read-only, same requests as the Dev Studio Clipboard).<br>
 Then type in the search box: a value (an ID, an error text), a property (CustomerID) or a page (D_Customer).<br>
 <b>Snapshot</b> before a click, <b>Diff</b> after it: what was added, removed or changed.<br>
 Constellation: case pages exist only during a DX API request - they are not on the clipboard afterwards. Use the Tracer Lens with page values for them. Data page caches (thread / requestor / node) stay and are shown here.</div></div></div>
<div id="cbl-st"><span id="cbl-s1">not loaded</span><span id="cbl-s2"></span><span id="cbl-s3"></span></div>`;
  document.body.appendChild(root);
  const $ = id => root.querySelector('#' + id);
  // Pega portals react to key / input events on the whole document (typing in a foreign input can reload Dev Studio).
  for (const t of ['keydown', 'keyup', 'keypress', 'input', 'change', 'click', 'dblclick', 'mousedown', 'mouseup', 'focusin', 'focusout', 'paste', 'copy', 'submit'])
    root.addEventListener(t, e => e.stopPropagation());

  // window: drag, minimize, maximize, close, pop-out, dock
  if (POP) { root.classList.add('cbl-pop'); document.title = 'Clipboard Lens'; }
  (() => {
    // Pointer capture on the title bar: the drag always ends on release, also when the release is not seen by the
    // page (the root stops mouseup propagation for Pega; macOS trackpads, release outside the browser window).
    const h = $('cbl-head'); let drag = null;
    const end = () => { if (!drag) return; try { h.releasePointerCapture(drag.id); } catch (e) { /* already released */ } drag = null; };
    h.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button') || POP || root.classList.contains('cbl-max')) return;
      drag = { id: e.pointerId, x: e.clientX - root.offsetLeft, y: e.clientY - root.offsetTop };
      try { h.setPointerCapture(e.pointerId); } catch (x) { /* old browser */ }
      e.preventDefault();
    });
    h.addEventListener('pointermove', e => {
      if (!drag) return;
      if (!(e.buttons & 1)) { end(); return; }
      root.style.left = Math.min(Math.max(0, e.clientX - drag.x), Math.max(0, innerWidth - 120)) + 'px';
      root.style.top = Math.min(Math.max(0, e.clientY - drag.y), Math.max(0, innerHeight - 30)) + 'px';
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) h.addEventListener(t, end);
    window.addEventListener('blur', end);
    $('cbl-minb').onclick = () => root.classList.toggle('cbl-min');
    $('cbl-maxb').onclick = () => root.classList.toggle('cbl-max');
    $('cbl-x').onclick = () => (POP ? window.close() : root.remove());
  })();

  const status = (a, b, c) => { if (a != null) $('cbl-s1').textContent = a; if (b != null) $('cbl-s2').textContent = b; if (c != null) $('cbl-s3').textContent = c; };
  const busy = async (msg, fn) => {
    if (S.busy) return; S.busy = true; status(msg + ' …', '', '');
    for (const b of root.querySelectorAll('.cbl-bar button')) b.disabled = true;
    try { return await fn(); } catch (e) { status('ERROR: ' + (e && e.message || e), '', ''); }
    finally { S.busy = false; for (const b of root.querySelectorAll('.cbl-bar button')) b.disabled = false; }
  };
  const opts = () => ({ requestor: $('cbl-req').value, thread: $('cbl-th').value || 'STANDARD' });

  async function loadRequestors() {
    const sel = $('cbl-req'), keep = sel.value;
    const list = await CB.requestors(['BROWSER', 'APP']).catch(() => []);
    sel.innerHTML = '<option value="">(own session)</option>' + list.map(r =>
      `<option value="${esc(r.id)}">${esc(r.type)} ${esc(r.user || '-')} ${esc(r.id.slice(0, 8))}… ${esc((r.last || '').slice(9, 15))}</option>`).join('');
    sel.value = keep;
  }
  async function loadThreads() {
    const keep = $('cbl-th').value;
    const th = await CB.threads($('cbl-req').value).catch(() => ['STANDARD']);
    const sel = th.includes(keep) ? keep : 'STANDARD';
    $('cbl-th').innerHTML = th.map(t => `<option${t === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');
  }
  async function load() {
    const d = await CB.dump(opts());
    S.dump = d; S.diff = null;
    if (!S.cur || !d.pages.some(p => p.page === S.cur.page)) S.cur = null;
    else S.cur = d.pages.find(p => p.page === S.cur.page);
    status(`${d.pages.length} pages · ${(d.bytes / 1024).toFixed(0)} KB · ${d.ms} ms`, `${d.requestor} / ${d.thread}`, `loaded ${new Date(d.at).toLocaleTimeString()}${d.truncated ? ' · page limit reached' : ''}`);
    render();
    return d;
  }

  // ---------- search ----------
  function matcher() {
    const q = $('cbl-q').value;
    if (!q) return null;
    const flags = $('cbl-cs').checked ? 'g' : 'gi';
    try { return new RegExp($('cbl-rx').checked ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags); } catch (e) { return null; }
  }
  const test = (rx, s) => { rx.lastIndex = 0; return rx.test(s); };
  const hl = (s, rx) => { const t = esc(s); if (!rx) return t; rx.lastIndex = 0; return t.replace(new RegExp(rx.source.replace(/&/g, '&amp;'), rx.flags), m => `<mark>${m}</mark>`); };
  const visible = () => { const w = new Set([...root.querySelectorAll('.cbl-w:checked')].map(x => x.value)); return (S.dump ? S.dump.pages : []).filter(p => w.has(where(p))); };
  function hits(rx) {
    const scope = $('cbl-scope').value, out = [];
    for (const p of visible()) {
      if ((scope === 'all' || scope === 'names') && (test(rx, label(p)) || test(rx, p.cls || '') || test(rx, p.page || ''))) out.push({ p, path: null });
      if (scope === 'names') continue;
      for (const [path, v0] of linesOf(p)) {
        const v = val(p, path, v0);
        if ((scope !== 'values' && test(rx, path)) || (scope !== 'props' && test(rx, v))) out.push({ p, path, v });
      }
    }
    return out;
  }

  // ---------- render ----------
  function render() {
    const rx = matcher();
    const H = rx && S.dump ? hits(rx) : null;
    const count = new Map();
    if (H) for (const h of H) count.set(h.p, (count.get(h.p) || 0) + 1);
    // left: pages per group
    const pages = visible().filter(p => !H || count.has(p));
    let html = '';
    for (const w of WHERE) {
      const g = pages.filter(p => where(p) === w);
      if (!g.length) continue;
      html += `<div class="cbl-g">${w} (${g.length})</div>` + g.map(p => `<div class="cbl-p${p === S.cur ? ' on' : ''}" data-i="${S.dump.pages.indexOf(p)}" title="${esc(label(p) + ' (' + (p.cls || '') + ')' + (p.page !== p.name ? ' = ' + p.page : ''))}">` +
        `${count.has(p) ? `<span class="cbl-n">${count.get(p)}</span>` : ''}${hl(label(p), rx)} <small>${esc(p.cls || '')}${p.error ? ' ⚠' : ''}</small></div>`).join('');
    }
    $('cbl-list').innerHTML = html || (S.dump ? '<div class="cbl-hint">no pages match</div>' : '');
    // right: diff, search hits or one page
    const M = $('cbl-main');
    if (S.diff) M.innerHTML = renderDiff(rx);
    else if (H && !S.cur) M.innerHTML = `<div class="cbl-g">${H.length} hits in ${count.size} pages${H.length > 3000 ? ' (first 3000 shown)' : ''}</div>` +
      H.slice(0, 3000).map((h, i) => `<div class="cbl-l" data-h="${i}"><span class="cbl-pg">${esc(label(h.p))}</span> <small>[${where(h.p)}]</small> ` +
        (h.path ? `<span class="cbl-k">.${hl(h.path, rx)}</span> = <span class="cbl-v">${hl(cut(h.v), rx)}</span>` : `<small>(page ${esc(h.p.cls || '')})</small>`) + '</div>').join('');
    else if (S.cur) M.innerHTML = renderPage(S.cur, rx);
    else if (S.dump) M.innerHTML = '<div class="cbl-hint">Pick a page on the left or type in the search box.</div>';
    S.hits = H;
    if (S.hit) { const el = M.querySelector(`.cbl-l[data-path="${CSS.escape(S.hit)}"]`); if (el) { el.classList.add('on'); el.scrollIntoView({ block: 'center' }); } S.hit = null; }
    if (H) status(null, null, `${H.length} hits`);
  }
  const cut = v => (v && v.length > 2000 ? v.slice(0, 2000) + ` … (${v.length} chars)` : v);
  function renderPage(p, rx) {
    const head = `<div class="cbl-g">${esc(label(p))} <small>${esc(p.cls || '')} · ${where(p)} · page ${esc(p.page || p.name)} · ${p.bytes || 0} bytes</small>` +
      ` <a href="#" id="cbl-back" style="color:#8fc1ff;font-weight:normal">${S.hits ? '← back to hits' : ''}</a></div>`;
    if (p.error) return head + `<div class="cbl-hint">${esc(p.error)}</div>`;
    return head + linesOf(p).map(([k, v0]) => { const v = val(p, k, v0); return `<div class="cbl-l" data-path="${esc(k)}" title="click = copy path">` +
      `<span class="cbl-k">.${hl(k, rx)}</span> = <span class="cbl-v">${hl(cut(v), rx)}</span></div>`; }).join('');
  }
  function renderDiff(rx) {
    const d = S.diff, keep = s => !rx || test(rx, s);
    const rows = [
      ...d.added.filter(p => keep(label(p))).map(p => `<div class="cbl-l cbl-add">+ PAGE ${esc(label(p))} <small>${esc(p.cls || '')} [${where(p)}]</small></div>`),
      ...d.removed.filter(p => keep(label(p))).map(p => `<div class="cbl-l cbl-del">- PAGE ${esc(label(p))} <small>${esc(p.cls || '')} [${where(p)}]</small></div>`),
      ...d.changed.filter(c => keep(label(c.p) + ' ' + c.path + ' ' + c.a + ' ' + c.b)).map(c => `<div class="cbl-l cbl-chg">~ <span class="cbl-pg">${esc(label(c.p))}</span> .${esc(c.path)}: ` +
        `<span class="cbl-del">${c.a == null ? '(none)' : esc(cut(c.a))}</span> → <span class="cbl-add">${c.b == null ? '(none)' : esc(cut(c.b))}</span></div>`)];
    return `<div class="cbl-g">Diff snapshot → now: +${d.added.length} pages, -${d.removed.length} pages, ${d.changed.length} values changed ` +
      `<a href="#" id="cbl-nodiff" style="color:#8fc1ff;font-weight:normal">close diff</a></div>` + (rows.join('') || '<div class="cbl-hint">no changes</div>');
  }
  function diff(a, b) {
    // Noise caused by every request / by this tool itself: pxClientExchange, D_ThreadList (CB.threads reloads it)
    const noisePage = p => /^D_ThreadList$/.test(p.name || ''), noisePath = k => /^pxClientExchange$/.test(k) || (!$('cbl-lt').checked && /(^|\.)pzLoadTime$/.test(k));
    const key = p => p.page || label(p);
    const A = new Map(a.pages.filter(p => !p.error && !noisePage(p)).map(p => [key(p), p])), B = new Map(b.pages.filter(p => !p.error && !noisePage(p)).map(p => [key(p), p]));
    const out = { added: [...B.keys()].filter(k => !A.has(k)).map(k => B.get(k)), removed: [...A.keys()].filter(k => !B.has(k)).map(k => A.get(k)), changed: [] };
    for (const [k, pb] of B) {
      const pa = A.get(k); if (!pa) continue;
      const x = new Map(linesOf(pa)), y = new Map(linesOf(pb));
      for (const path of new Set([...x.keys(), ...y.keys()])) if (!noisePath(path) && x.get(path) !== y.get(path))
        out.changed.push({ p: pb, path, a: x.has(path) ? val(pa, path, x.get(path)) : null, b: y.has(path) ? val(pb, path, y.get(path)) : null });
    }
    return out;
  }

  // ---------- events ----------
  $('cbl-rr').onclick = () => busy('requestors + threads', async () => { await loadRequestors(); await loadThreads(); });
  $('cbl-req').onchange = () => busy('threads', loadThreads);
  $('cbl-load').onclick = () => busy('loading pages', load);
  $('cbl-snap').onclick = () => { if (!S.dump) return status('Load first, then Snapshot', '', ''); S.snap = S.dump; status(null, null, `snapshot ${new Date(S.snap.at).toLocaleTimeString()} (${S.snap.pages.length} pages)`); };
  $('cbl-diff').onclick = () => busy('loading for diff', async () => {
    if (!S.snap) { status('Take a Snapshot first (before the click), then Diff', '', ''); return; }
    const snap = S.snap; await load(); S.diff = diff(snap, S.dump); render();
  });
  let tmr = null;
  const rerender = () => { clearTimeout(tmr); tmr = setTimeout(() => { S.cur = null; render(); }, 200); };
  $('cbl-q').addEventListener('input', rerender);
  for (const id of ['cbl-scope', 'cbl-rx', 'cbl-cs', 'unmask']) $(id).addEventListener('change', () => render());
  for (const c of root.querySelectorAll('.cbl-w')) c.addEventListener('change', () => render());
  $('cbl-list').addEventListener('click', e => { const el = e.target.closest('.cbl-p'); if (!el) return; S.cur = S.dump.pages[+el.dataset.i]; S.diff = null; render(); });
  $('cbl-main').addEventListener('click', e => {
    if (e.target.id === 'cbl-back') { e.preventDefault(); S.cur = null; render(); return; }
    if (e.target.id === 'cbl-nodiff') { e.preventDefault(); S.diff = null; render(); return; }
    const el = e.target.closest('.cbl-l'); if (!el) return;
    if (el.dataset.h != null) { const h = S.hits[+el.dataset.h]; S.cur = h.p; S.hit = h.path; render(); return; }
    if (el.dataset.path && S.cur) {
      const ref = (S.cur.page || S.cur.name) + '.' + el.dataset.path;
      (navigator.clipboard ? navigator.clipboard.writeText(ref) : Promise.reject()).then(() => status(null, null, 'copied: ' + ref), () => status(null, null, ref));
    }
  });
  $('cbl-q').addEventListener('keydown', e => { if (e.key === 'Enter' && !S.dump) busy('loading pages', load); });

  // ---------- pop-out / dock: same function in the other window, state as JSON (no objects across windows) ----------
  const self = () => '(' + cblMain.toString() + ')';
  const state = () => JSON.stringify({ ctl: [...root.querySelectorAll('.cbl-bar input, .cbl-bar select')].map(e => (e.type === 'checkbox' ? e.checked : e.value)),
    dump: S.dump, snap: S.snap, cur: S.cur ? S.cur.page : null }, (k, v) => (k === '_lines' ? undefined : v));
  $('cbl-pop').onclick = () => {
    const w = window.open('', 'PegaClipboardLens', 'popup,width=' + Math.round(screen.availWidth * 0.85) + ',height=' + Math.round(screen.availHeight * 0.85));
    if (!w) { alert('Popup blocked - allow popups for this site.'); return; }
    window.__CBL_ST = state();
    const src = (self() + '(true, opener.__CBL_ST);').replace(/<\/script/gi, '<\\/script');
    w.document.open();
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Clipboard Lens</title></head><body style="margin:0;background:#14181f"><script>' + src + '<\/script></body></html>');
    w.document.close(); w.focus();
    root.remove();
  };
  $('cbl-dock').onclick = () => {
    if (!opener || opener.closed) { alert('The Pega tab is closed - open the Clipboard Lens from Pega again.'); return; }
    opener.__CBL_ST = state();
    const sc = opener.document.createElement('script');
    sc.textContent = self() + '(false, window.__CBL_ST);';
    opener.document.head.appendChild(sc); sc.remove(); opener.focus(); window.close();
  };
  let restored = false;
  if (typeof ST === 'string') {
    try {
      const st = JSON.parse(ST);
      try { (POP ? opener : window).__CBL_ST = null; } catch (e) { /* opener closed */ }
      root.querySelectorAll('.cbl-bar input, .cbl-bar select').forEach((e, i) => {
        const v = st.ctl[i];
        if (v === undefined) return;
        if (e.type === 'checkbox') e.checked = v;
        else if (e.tagName === 'SELECT' && v && ![...e.options].some(o => o.value === v)) e.insertAdjacentHTML('beforeend', `<option value="${esc(v)}">${esc(v)}</option>`);
        if (e.type !== 'checkbox') e.value = v;
      });
      S.dump = st.dump; S.snap = st.snap;
      S.cur = S.dump && st.cur ? S.dump.pages.find(p => p.page === st.cur) || null : null;
      restored = !!S.dump;
      render();
    } catch (e) { status('could not restore the state: ' + e.message, '', ''); }
  }
  busy('requestors', async () => {
    await loadRequestors(); await loadThreads();
    if (restored) status(`${S.dump.pages.length} pages (loaded ${new Date(S.dump.at).toLocaleTimeString()})`, `${S.dump.requestor} / ${S.dump.thread}`, S.snap ? 'snapshot kept' : '');
    else status('not loaded - press Load', '', '');
  });
  return 'Clipboard Lens opened';
})();
