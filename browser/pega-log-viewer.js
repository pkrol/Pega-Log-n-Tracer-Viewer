// Pega Log Viewer (PLV) - standalone, no LLM, no install. Read-only.
// Runs inside a logged-in Pega tab (Dev Studio or any portal of an operator who may open
// Configure > System > Operations > Logs). It posts the same form as the classic Log Viewer
// (pyStream=LogViewer) on its own thread (!PTLOGS) and shows the log in a floating window with
// live tail, text/regex search, filters (level, app, category, user, time) and grouped errors.
// Load: bookmarklet (see build-bookmarklet.ps1 -> pega-log-viewer-bookmarklet.html), DevTools console
// (paste this file), or Playwright browser_evaluate. Loading it twice only re-opens the window.
(function plvMain(POP, ST) {
  // POP = running inside the pop-out window: same origin (about:blank opened by the Pega tab), Pega URL from window.opener.
  // ST = control values carried over by pop-out / dock (see snap()).
  const LOC = POP ? opener.location : location;
  if (window.PLV && document.getElementById('plv-root')) { document.getElementById('plv-root').style.display = 'flex'; return 'PLV shown'; }

  // ---------- fetch (same protocol as pega-logs.js / LV.get) ----------
  const thread = () => LOC.pathname.replace(/![^/]*$/, '').replace(/\/$/, '') + '/!PTLOGS';
  async function fetchLog(type, serverFilter) {
    const t = await (await fetch(`${thread()}?pyStream=LogViewer&initDisplay=true&logType=${type}`, { credentials: 'include' })).text();
    const f = new DOMParser().parseFromString(t, 'text/html').forms.LogViewer;
    if (!f) throw new Error('LogViewer form not found - no access to logs, or not a Pega tab?');
    const lines = 100000;
    const body = new URLSearchParams({ linesPerPage: lines, pagesPerChapter: 1000, filterString: serverFilter || '',
      selectedPage: 0, currentChapter: 0, prevLinesPerPage: lines, prevPagesPerChapter: 1000, logType: type,
      initDisplay: 'false', pzCTkn: f.pzCTkn ? f.pzCTkn.value : '', pzBFP: '' });
    const html = await (await fetch(f.getAttribute('action') || `${thread()}?pyStream=LogViewer`, { method: 'POST',
      credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })).text();
    const pre = new DOMParser().parseFromString(html, 'text/html').querySelector('pre');
    return pre ? pre.textContent : '';
  }

  // ---------- parse (same layout as src/pega_logs/parser.py) ----------
  const HEAD = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3}) \[([^\]]*)\] \[([^\]]*)\] \[([^\]]*)\] \[([^\]]*)\] \(([^)]*)\) ([A-Z]+)\s+(.*)$/;
  const REQ = /\b[A-Z0-9]{34}\b/g;
  const EXC = /^(?:Caused by: )?([\w$.]+(?:Exception|Error|Throwable))(?::\s*(.*))?/;
  // Other files: ALERT / ALERTSECURITY = '*'-separated alert record; DATAFLOW etc. = short head without [..] blocks;
  // SECURITYEVENT = one JSON object per line.
  const HEAD2 = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3}) \(([^)]*)\) ([A-Z]+)\s+(?:- )?(.*)$/;
  const ALRT = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3}) GMT\*/;
  const nv = s => s && s !== 'NA' && s !== 'null' ? s : '';
  function alertEntry(line) {
    const f = line.split('*'), id = f[2], txt = f.slice(20).filter(x => / /.test(x) && !/^Rule-/.test(x)).sort((a, b) => b.length - a.length)[0] || '';
    const rule = f.find(x => /^Rule-[\w-]+:/.test(x)) || '';
    return { ts: f[0].slice(0, 23), thread: nv(f[17]), app: nv(f[11]), cat: id, level: 'ALERT', ctx: [nv(f[8]), nv(f[15])].filter(Boolean).join(' '),
      msg: `${id}${+f[4] ? ` ${f[3]} / ${f[4]} (KPI / threshold)` : ''}${rule ? ' ' + rule : ''}${txt ? ' - ' + (txt.length > 220 ? txt.slice(0, 220) + ' …' : txt) : ''}`,
      requestor: nv(f[8]), user: nv(f[9]),
      extra: txt.replace(/<CR>/g, '\n').split('\n').concat(['--- alert fields ---'], f.map((v, i) => i + ': ' + (v.length > 200 ? v.slice(0, 200) + '…' : v)).filter(x => !/: (NA)?$/.test(x))) };
  }
  function jsonEntry(line) {
    let o; try { o = JSON.parse(line.trim()); } catch (e) { return null; }
    const d = new Date(+o.uid || Date.parse(o.timeStamp) || 0).toISOString();
    return { ts: d.slice(0, 10) + ' ' + d.slice(11, 19) + ',' + d.slice(20, 23), thread: '', app: o.appName || '', cat: o.eventCategory || 'event',
      level: o.outcome === 'Failure' ? 'WARN' : 'INFO', ctx: '', msg: [o.outcome, o.eventType, o.actionName, o.className, o.accessControlPolicyCondition].filter(Boolean).join(' | '),
      requestor: o.requestorIdentity || '', user: o.operatorID || o.userName || '', extra: JSON.stringify(o, null, 1).split('\n') };
  }
  function parse(text) {
    const out = []; let cur = null;
    for (const line of text.replace(/\r/g, '').split('\n')) {
      const m = HEAD.exec(line);
      if (!m) {
        let e = null, m2;
        if (ALRT.test(line)) e = alertEntry(line);
        else if ((m2 = HEAD2.exec(line))) e = { ts: m2[1], thread: '', app: '', cat: m2[2].trim(), level: m2[3], ctx: '', msg: m2[4].trim(), requestor: '', user: '', extra: [] };
        else if (line[0] === '{') e = jsonEntry(line);
        if (e) { out.push(e); cur = e; continue; }
      }
      if (m) {
        const rest = m[8], i = rest.indexOf(' - ');
        const ctx = i >= 0 ? rest.slice(0, i).trim() : '', msg = i >= 0 ? rest.slice(i + 3).trim() : rest.trim();
        const reqs = ctx.match(REQ) || [], tail = ctx.split(/\s+/).pop() || '';
        cur = { ts: m[1], thread: m[2].trim(), app: m[5].trim(), cat: m[6].trim(), level: m[7], ctx, msg,
          requestor: reqs.length ? reqs[reqs.length - 1] : '',
          user: tail && !/^[A-Z0-9]{34}$/.test(tail) && !tail.includes('|') ? tail : '', extra: [] };
        out.push(cur);
      } else if (cur && line.trim()) cur.extra.push(line);
    }
    return out;
  }
  function rootCause(e) {
    let f = '';
    for (const l of e.extra) { const m = EXC.exec(l.trim()); if (m) f = m[1] + (m[2] ? ': ' + m[2].slice(0, 160) : ''); }
    return f;
  }
  const sig = e => e.cat + ' | ' + e.msg.slice(0, 300).replace(REQ, '<REQ>').replace(/\b[0-9a-fA-F]{16,}\b/g, '<HEX>')
    .replace(/'[^']{0,80}'|"[^"]{0,80}"/g, "'<V>'").replace(/\d+/g, '#');

  // ---------- state ----------
  const S = { type: 'PEGA', entries: [], live: false, timer: null, view: 'lines', open: new Set(), lastMs: 0, lastAt: '', newFrom: -1 };
  const LEVELS = ['FATAL', 'ERROR', 'WARN', 'ALERT', 'INFO', 'DEBUG', 'TRACE'];
  const COLORS = { FATAL: '#ff4d6d', ERROR: '#ff6b6b', WARN: '#ffb84d', ALERT: '#ff9f43', INFO: '#9fb3c8', DEBUG: '#7f8c8d', TRACE: '#6c757d' };

  // ---------- UI ----------
  const css = `
#plv-root{position:fixed;top:40px;left:40px;width:min(1400px,92vw);height:80vh;z-index:2147483647;display:flex;flex-direction:column;
 background:#14181f;color:#d7dee8;font:12px/1.4 Consolas,Menlo,monospace;border:1px solid #3a4556;border-radius:8px;box-shadow:0 10px 40px #000a;resize:both;overflow:hidden}
#plv-root *{box-sizing:border-box;font:inherit}
#plv-head{cursor:move;display:flex;align-items:center;gap:8px;padding:4px 8px;background:#15161a;color:#8fc1ff;font:600 12px Segoe UI,Arial;user-select:none}
#plv-head span{flex:1;font:inherit}#plv-head button{background:none;border:0;color:#ccc;cursor:pointer;font-size:14px;padding:0 4px}
#plv-head button:hover{color:#fff}
#plv-root.plv-pop{top:0!important;left:0!important;width:100vw!important;height:100vh!important;border:0;border-radius:0;resize:none}
#plv-root.plv-pop #plv-head{cursor:default}#plv-root.plv-pop #plv-min,#plv-root.plv-pop #plv-max,#plv-root.plv-pop #plv-pop{display:none}
#plv-root:not(.plv-pop) #plv-dock{display:none}
#plv-root.plv-min{height:auto!important;width:320px!important;resize:none}#plv-root.plv-min>:not(#plv-head):not(style){display:none!important}
#plv-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;background:#1d2430;border-bottom:1px solid #3a4556}
#plv-bar input,#plv-bar select,#plv-bar button{background:#0f1319;color:#d7dee8;border:1px solid #3a4556;border-radius:4px;padding:3px 6px;cursor:auto}
#plv-bar button{cursor:pointer}#plv-bar button:hover{background:#2a3446}
#plv-bar label{display:inline-flex;align-items:center;gap:2px;cursor:pointer}
#plv-bar .plv-pill{font-weight:700;border-radius:14px;padding:3px 10px;border:1px solid;width:150px;text-align:center;white-space:nowrap;font-family:Segoe UI,Arial}
#plv-bar .plv-pill::before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:7px;vertical-align:1px;background:#8a909c}
#plv-bar .plv-pill.off{background:#3a3e48;color:#cfd3dc;border-color:#5a606c}
#plv-bar .plv-pill.on{background:#c62828;color:#fff;border-color:#ff6b6b;animation:plvpulse 1.6s infinite}#plv-bar .plv-pill.on::before{background:#fff}
@keyframes plvpulse{0%,100%{box-shadow:0 0 0 0 rgba(255,80,80,.6)}50%{box-shadow:0 0 0 6px rgba(255,80,80,0)}}
#plv-title{font-weight:bold;color:#7cc4ff;margin-right:6px}
#plv-q{width:260px}#plv-cat{width:120px}#plv-user{width:170px}
#plv-body{flex:1;overflow:auto;padding:4px 0}
.plv-e{padding:1px 8px;white-space:pre-wrap;word-break:break-word;border-left:3px solid transparent;cursor:pointer}
.plv-e:hover{background:#1f2633}.plv-new{background:#1f4228}
.plv-ts{color:#6f8aa6}.plv-cat{color:#b39ddb}.plv-app{color:#80cbc4}.plv-usr{color:#ffd54f}
.plv-stk{color:#aab4c0;margin:2px 0 4px 24px;border-left:1px dashed #3a4556;padding-left:8px}
.plv-root{color:#ff8a80}mark{background:#ffe066;color:#000;border-radius:2px}
#plv-st{padding:3px 8px;background:#1d2430;border-top:1px solid #3a4556;color:#9fb3c8;display:flex;gap:16px}
#plv-body table{border-collapse:collapse;width:100%}#plv-body td,#plv-body th{border-bottom:1px solid #2a3446;padding:3px 6px;text-align:left;vertical-align:top}
#plv-body tr.plv-g:hover{background:#1f2633;cursor:pointer}`;
  const root = document.createElement('div');
  root.id = 'plv-root';
  root.innerHTML = `<style>${css}</style>
<div id="plv-head"><span>Pega Log Viewer</span>
 <button id="plv-dock" title="Dock: back into the Pega window">⇲</button><button id="plv-pop" title="Open in a separate browser window (full window, e.g. a second monitor)">⧉</button><button id="plv-min" title="Minimize / restore">_</button><button id="plv-max" title="Maximize / restore">▢</button><button id="plv-x" title="Close (reopen with the bookmarklet)">✕</button></div>
<div id="plv-bar">
 <select id="plv-type" title="Log file">${['PEGA', 'ALERT', 'ALERTSECURITY', 'SECURITYEVENT', 'CLUSTER', 'DATAFLOW', 'BIX', 'ELASTICSEARCH', 'MOBILE', 'DDSMETRICS']
   .map(t => `<option>${t}</option>`).join('')}</select>
 <button id="plv-load" title="Fetch the log file once, now (Live does the same every N seconds)">Load</button>
 <button id="plv-pill" class="plv-pill off" title="Live tail: fetch again every N seconds and mark new entries green">LIVE OFF · Start</button><input type="checkbox" id="plv-live" hidden>
 <input id="plv-int" type="number" min="2" value="5" style="width:48px" title="Live interval in seconds">s
 <label title="Newest entries at the top"><input type="checkbox" id="plv-rev" checked>newest↑</label>
 <input id="plv-q" placeholder="search message + stack" title="Searches the message and the stack trace">
 <label title="Search text is a regular expression"><input type="checkbox" id="plv-rx">regex</label>
 <label title="Match case"><input type="checkbox" id="plv-cs">case</label>
 <label title="Invert: show entries that do NOT match the search"><input type="checkbox" id="plv-not">NOT</label>
 ${LEVELS.map(l => `<label style="color:${COLORS[l]}"><input type="checkbox" class="plv-lv" value="${l}" ${l === 'DEBUG' || l === 'TRACE' ? '' : 'checked'}>${l}</label>`).join('')}
 <select id="plv-app" title="Application"><option value="">all apps</option></select>
 <input id="plv-cat" placeholder="logger regex" title="Regex on the logger / category in ( ), e.g. Stream|QPAuto">
 <input id="plv-user" placeholder="operator / requestor ID" title="Contains-filter on the operator and the requestor ID of the entry">
 <select id="plv-since" title="Time window, counted back from the newest entry"><option value="">whole file</option><option value="5">last 5 min</option><option value="15">last 15 min</option><option value="60">last 1 h</option><option value="240">last 4 h</option></select>
 <select id="plv-view" title="View"><option value="lines">lines</option><option value="groups">grouped errors</option><option value="apps">per app</option></select>
 <button id="plv-dl" title="Download the filtered entries as .log">Save</button>
</div>
<div id="plv-body"></div>
<div id="plv-st"><span id="plv-s1">Click Load</span><span id="plv-s2"></span><span id="plv-s3"></span><span id="plv-s4"></span></div>`;
  if (POP) { root.classList.add('plv-pop'); document.title = 'Pega Log Viewer'; }
  document.body.appendChild(root);
  const $ = id => root.querySelector('#' + id);
  // Pega portals listen to keys, input and change events on the whole document (typing in a foreign input
  // reloaded Dev Studio). Keep every event inside the window; own handlers run before this, on inner elements.
  ['keydown', 'keyup', 'keypress', 'input', 'change', 'focusin', 'focusout', 'click', 'dblclick', 'mousedown', 'mouseup',
    'submit', 'paste', 'cut', 'copy', 'contextmenu', 'beforeinput', 'compositionstart', 'compositionend']
    .forEach(ev => root.addEventListener(ev, e => e.stopPropagation()));

  // drag by the title bar; minimize docks the window at the bottom, a second click restores it
  (() => { let dx, dy, drag = false; const head = $('plv-head');
    head.addEventListener('mousedown', e => { if (e.target.tagName === 'BUTTON') return; drag = true; dx = e.clientX - root.offsetLeft; dy = e.clientY - root.offsetTop; e.preventDefault(); });
    document.addEventListener('mousemove', e => { if (drag) { root.style.left = (e.clientX - dx) + 'px'; root.style.top = Math.max(0, e.clientY - dy) + 'px'; } });
    document.addEventListener('mouseup', () => { drag = false; }, true);
    let pos = null, max = null;
    $('plv-min').onclick = () => {
      if (pos) { root.classList.remove('plv-min'); Object.assign(root.style, pos); pos = null; return; }
      pos = { top: root.style.top, left: root.style.left }; root.classList.add('plv-min');
      Object.assign(root.style, { top: (innerHeight - root.offsetHeight - 4) + 'px', left: '340px' });
    };
    $('plv-max').onclick = () => {
      if (pos) $('plv-min').onclick();
      if (max) { root.style.cssText = max; max = null; } else { max = root.style.cssText; Object.assign(root.style, { top: '0', left: '0', width: '100vw', height: '100vh' }); }
    }; })();

  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  function searchRx() {
    const q = $('plv-q').value; if (!q) return null;
    const flags = $('plv-cs').checked ? 'g' : 'gi';
    try { $('plv-q').style.borderColor = ''; return new RegExp($('plv-rx').checked ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags); }
    catch (e) { $('plv-q').style.borderColor = '#ff6b6b'; return null; }
  }
  function sinceTs() {
    const m = +$('plv-since').value; if (!m || !S.entries.length) return '';
    const last = S.entries[S.entries.length - 1].ts.replace(',', '.').replace(' ', 'T') + 'Z';
    return new Date(new Date(last).getTime() - m * 60000).toISOString().replace('T', ' ').slice(0, 19);
  }
  function filtered() {
    const lv = new Set([...root.querySelectorAll('.plv-lv:checked')].map(x => x.value));
    const app = $('plv-app').value, rx = searchRx(), not = $('plv-not').checked, since = sinceTs();
    let cat = null, usr = $('plv-user').value.trim().toLowerCase();
    try { cat = $('plv-cat').value ? new RegExp($('plv-cat').value, 'i') : null; $('plv-cat').style.borderColor = ''; } catch (e) { $('plv-cat').style.borderColor = '#ff6b6b'; }
    return S.entries.filter(e => {
      if (lv.size && !lv.has(e.level)) return false;
      if (app && e.app !== app) return false;
      if (since && e.ts < since) return false;
      if (cat && !cat.test(e.cat)) return false;
      if (usr && !(e.user + ' ' + e.requestor + ' ' + e.ctx).toLowerCase().includes(usr)) return false;
      if (rx) { rx.lastIndex = 0; const hit = rx.test(e.msg + '\n' + e.extra.join('\n')); if (hit === not) return false; }
      return true;
    });
  }
  function hl(s, rx) { const t = esc(s); if (!rx || $('plv-not').checked) return t;
    const r = new RegExp(rx.source.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), rx.flags);
    try { return t.replace(r, m => m ? `<mark>${m}</mark>` : m); } catch (e) { return t; } }

  // DOM cap: only the newest MAX matching entries become DOM rows; the full file stays as parsed objects.
  const MAX = 3000;
  function render() {
    const r0 = performance.now();
    const body = $('plv-body'), list = filtered(), rx = searchRx(), view = $('plv-view').value, rev = $('plv-rev').checked;
    const atEdge = rev ? body.scrollTop < 30 : body.scrollTop + body.clientHeight >= body.scrollHeight - 30;
    if (view === 'lines') {
      const shown = list.slice(-MAX); if (rev) shown.reverse();
      const more = list.length > MAX ? `<div class="plv-e" style="color:#ffb84d">… ${list.length - MAX} older matches hidden - narrow the filter</div>` : '';
      body.innerHTML = (rev ? '' : more) +
        shown.map(e => {
          const i = e.i, open = S.open.has(i), rc = e.extra.length ? rootCause(e) : '';
          return `<div class="plv-e${S.newFrom >= 0 && i >= S.newFrom ? ' plv-new' : ''}" data-i="${i}" style="border-left-color:${COLORS[e.level] || '#555'}">` +
            `<span class="plv-ts">${e.ts.slice(11)}</span> <b style="color:${COLORS[e.level] || '#ccc'}">${e.level.padEnd(5)}</b> ` +
            `<span class="plv-app">${esc(e.app.split(':')[0])}</span> <span class="plv-cat">(${esc(e.cat)})</span> ` +
            (e.user ? `<span class="plv-usr">${esc(e.user)}</span> ` : '') + hl(e.msg, rx) +
            (e.extra.length ? ` <span style="color:#6f8aa6">[${open ? '−' : '+'}${e.extra.length}]</span>` : '') +
            (rc && !open ? `<div class="plv-root">  ↳ ${esc(rc)}</div>` : '') +
            (open ? `<div class="plv-stk">${e.ctx ? 'ctx: ' + esc(e.ctx) + '\n' : ''}${hl(e.extra.join('\n'), rx)}</div>` : '') + '</div>';
        }).join('') + (rev ? more : '');
      if (S.forceBottom) body.scrollTop = rev ? 0 : body.scrollHeight;
      else if (atEdge) body.scrollTop = rev ? 0 : body.scrollHeight;
      S.forceBottom = false;
    } else if (view === 'groups') {
      const g = new Map();
      for (const e of list) { if (!/ERROR|FATAL|WARN|ALERT/.test(e.level)) continue; const rc = e.extra.length ? rootCause(e) : '';
        const k = e.level + ' | ' + sig(e) + (rc ? ' -> ' + rc.slice(0, 80) : ''); const v = g.get(k) || { n: 0, first: e.ts, last: e.ts, e };
        v.n++; v.last = e.ts; v.e = e; g.set(k, v); }
      const rows = [...g.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 300);
      body.innerHTML = `<table><tr><th>count</th><th>first</th><th>last</th><th>level</th><th>category</th><th>message (masked) → root cause</th></tr>` +
        rows.map(([k, v]) => { const [lvl, cat, ...rest] = k.split(' | ');
          return `<tr class="plv-g" data-q="${esc(v.e.msg.slice(0, 60))}"><td>${v.n}</td><td>${v.first.slice(11, 19)}</td><td>${v.last.slice(11, 19)}</td>` +
            `<td style="color:${COLORS[lvl]}">${lvl}</td><td class="plv-cat">${esc(cat)}</td><td>${esc(rest.join(' | '))}</td></tr>`; }).join('') +
        `</table>${rows.length ? '<div style="padding:6px;color:#6f8aa6">Click a row to see its entries.</div>' : '<div style="padding:6px">No ERROR/WARN in the filter.</div>'}`;
    } else {
      const g = new Map();
      for (const e of list) { const k = e.app || '(none = platform)'; const v = g.get(k) || { n: 0, err: 0, warn: 0, p: new Map() };
        v.n++; if (/ERROR|FATAL/.test(e.level)) v.err++; if (e.level === 'WARN') v.warn++;
        if (/ERROR|FATAL|WARN|ALERT/.test(e.level)) { const s = sig(e); v.p.set(s, (v.p.get(s) || 0) + 1); } g.set(k, v); }
      body.innerHTML = `<table><tr><th>application</th><th>entries</th><th>share</th><th>ERROR</th><th>WARN</th><th>top problems</th></tr>` +
        [...g.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `<tr><td class="plv-app">${esc(k)}</td><td>${v.n}</td><td>${Math.round(100 * v.n / list.length)}%</td>` +
          `<td style="color:${COLORS.ERROR}">${v.err}</td><td style="color:${COLORS.WARN}">${v.warn}</td><td>${[...v.p.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
            .map(([s, n]) => `${n} × ${esc(s.slice(0, 140))}`).join('<br>') || '-'}</td></tr>`).join('') + '</table>';
    }
    const lv = {}; list.forEach(e => { lv[e.level] = (lv[e.level] || 0) + 1; });
    $('plv-s1').textContent = `${S.type}: ${S.entries.length} entries${S.entries.length ? ' (' + S.entries[0].ts.slice(11, 19) + ' .. ' + S.entries[S.entries.length - 1].ts.slice(11, 19) + ' GMT)' : ''}`;
    $('plv-s2').textContent = `filter: ${list.length}  ` + Object.entries(lv).map(([k, v]) => k + ' ' + v).join(', ');
    S.renderMs = Math.round(performance.now() - r0);
    $('plv-s4').textContent = `render ${S.renderMs} ms, ${body.childElementCount} DOM rows`;
  }

  let busy = false;
  async function load(incremental) {
    if (busy) return; busy = true;
    const t0 = performance.now();
    try {
      const fresh = parse(await fetchLog(S.type, ''));
      fresh.forEach((e, i) => { e.i = i; });
      const old = S.entries;
      // Same file grown: keep the old entries, mark the rest as new. Otherwise (rollover, other type) replace.
      if (incremental && old.length && fresh.length >= old.length && fresh[old.length - 1].ts === old[old.length - 1].ts) {
        S.newFrom = fresh.length > old.length ? old.length : S.newFrom;
        if (fresh.length > old.length) S.lastNew = fresh.length - old.length;
      } else { S.newFrom = -1; S.open.clear(); S.forceBottom = true; }
      S.entries = fresh;
      const apps = [...new Set(fresh.map(e => e.app).filter(Boolean))].sort(), sel = $('plv-app').value;
      $('plv-app').innerHTML = '<option value="">all apps</option>' + apps.map(a => `<option${a === sel ? ' selected' : ''}>${esc(a)}</option>`).join('');
      S.lastMs = Math.round(performance.now() - t0);
      $('plv-s3').textContent = `fetched ${new Date().toLocaleTimeString()} in ${S.lastMs} ms${S.live ? ' | live' : ''}${S.newFrom >= 0 ? ' | new: ' + (S.entries.length - S.newFrom) : ''}`;
      render();
    } catch (e) { $('plv-s3').textContent = 'ERROR: ' + e.message; }
    finally { busy = false; }
  }
  function setLive(on) {
    S.live = on; clearInterval(S.timer); $('plv-live').checked = on;
    $('plv-pill').className = 'plv-pill ' + (on ? 'on' : 'off'); $('plv-pill').textContent = on ? 'LIVE · Stop' : 'LIVE OFF · Start';
    if (POP) document.title = (on ? '🔴 LIVE - ' : '') + 'Pega Log Viewer';
    if (on) S.timer = setInterval(() => load(true), Math.max(2, +$('plv-int').value || 5) * 1000);
  }

  $('plv-load').onclick = () => load(false);
  $('plv-type').onchange = e => { S.type = e.target.value; load(false); };
  $('plv-live').onchange = e => setLive(e.target.checked);
  $('plv-pill').onclick = () => { setLive(!S.live); if (S.live) load(true); };
  $('plv-int').onchange = () => setLive(S.live);
  let deb; $('plv-q').oninput = () => { clearTimeout(deb); deb = setTimeout(render, 250); };
  ['plv-rx', 'plv-cs', 'plv-not', 'plv-app', 'plv-since', 'plv-view'].forEach(id => { $(id).onchange = render; });
  $('plv-rev').onchange = () => { S.forceBottom = true; render(); };
  ['plv-cat', 'plv-user'].forEach(id => { $(id).oninput = () => { clearTimeout(deb); deb = setTimeout(render, 250); }; });
  root.querySelectorAll('.plv-lv').forEach(x => { x.onchange = render; });
  $('plv-x').onclick = () => { setLive(false); $('plv-live').checked = false; if (POP) window.close(); else root.style.display = 'none'; };
  // Pop-out: write an empty page into a same-origin popup and run this same function there.
  const snap = () => [...root.querySelectorAll('#plv-bar input:not(#plv-live), #plv-bar select')].map(e => e.type === 'checkbox' ? e.checked : e.value);
  const self = () => '(' + plvMain.toString() + ')';
  $('plv-pop').onclick = () => {
    const w = window.open('', 'PegaLogViewer', 'popup,width=' + Math.round(screen.availWidth * .85) + ',height=' + Math.round(screen.availHeight * .85));
    if (!w) { alert('Popup blocked - allow popups for this site.'); return; }
    const src = (self() + '(true,' + JSON.stringify(snap()) + ');').replace(/<\/script/gi, '<\\/script');
    w.document.open(); w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Pega Log Viewer</title></head>' +
      '<body style="margin:0;background:#14181f"><script>' + src + '<\/script></body></html>'); w.document.close(); w.focus();
    setLive(false); $('plv-live').checked = false; root.remove(); delete window.PLV;
  };
  $('plv-body').addEventListener('click', ev => {
    const row = ev.target.closest('.plv-e[data-i]');
    if (row && !window.getSelection().toString()) { const i = +row.dataset.i; S.open.has(i) ? S.open.delete(i) : S.open.add(i); render(); return; }
    const g = ev.target.closest('tr.plv-g');
    if (g) { $('plv-q').value = g.dataset.q.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      $('plv-rx').checked = false; $('plv-view').value = 'lines'; S.forceBottom = true; render(); }
  });
  $('plv-dl').onclick = () => {
    const list = filtered(); if (!list.length) return;
    const txt = list.map(e => `${e.ts} [${e.thread}] [${e.app}] (${e.cat}) ${e.level} ${e.ctx} - ${e.msg}` + (e.extra.length ? '\n' + e.extra.join('\n') : '')).join('\r\n');
    const hm = e => e.ts.slice(11, 16).replace(':', '');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
    // e.g. PEGA_2026-12-10_1023-1047_GMT_412entries.log
    a.download = `${S.type}_${list[0].ts.slice(0, 10)}_${hm(list[0])}-${hm(list[list.length - 1])}_GMT_${list.length}entries.log`;
    document.body.appendChild(a); a.click(); a.remove();
  };

  // Dock (pop-out only): start the embedded window again in the Pega tab with the same settings, then close the pop-out.
  $('plv-dock').onclick = () => {
    if (!opener || opener.closed) { alert('The Pega tab is closed - open the Log Viewer from Pega again.'); return; }
    setLive(false);
    const s = opener.document.createElement('script');
    s.textContent = self() + '(false,' + JSON.stringify(snap()) + ');';
    opener.document.head.appendChild(s); s.remove(); opener.focus(); window.close();
  };
  if (Array.isArray(ST)) {
    root.querySelectorAll('#plv-bar input:not(#plv-live), #plv-bar select').forEach((e, i) => {
      if (i >= ST.length) return;
      if (e.type === 'checkbox') e.checked = ST[i];
      else if (e.id === 'plv-app' && ST[i]) e.innerHTML = `<option value="">all apps</option><option selected>${esc(ST[i])}</option>`;
      else e.value = ST[i];
    });
    S.type = $('plv-type').value;
  }

  window.PLV = { load, render, state: S, fetchLog, parse };
  load(false);
  return 'PLV loaded on ' + LOC.host;
})();
