// Pega Tracer Lens loader - run in a logged-in Pega tab (bookmarklet, console or Playwright addScriptTag).
// Opens a floating window with the Lens in a same-origin iframe. The iframe uses the tab's session cookies.
(function ptlLoader() {
  const old = document.getElementById('ptl-root');
  // Must be 'flex', not '': '' drops the inline display:flex and the iframe falls back to its default 150 px height.
  if (old) { old.style.display = 'flex'; return; }
  const LENS_HTML = __LENS_HTML__;
  const root = document.createElement('div');
  root.id = 'ptl-root';
  root.style.cssText = 'position:fixed;top:40px;left:40px;width:85vw;height:80vh;z-index:2147483000;background:#1e1f24;border:1px solid #4a4f5a;border-radius:6px;box-shadow:0 8px 30px rgba(0,0,0,.5);display:flex;flex-direction:column;resize:both;overflow:hidden;min-width:500px;min-height:300px';
  root.innerHTML = '<div id="ptl-head" style="cursor:move;display:flex;align-items:center;gap:8px;padding:4px 8px;background:#15161a;color:#8fc1ff;font:600 12px Segoe UI,Arial;user-select:none">' +
    '<span style="flex:1">Pega Tracer Lens</span>' +
    '<button id="ptl-pop" title="Open in a separate browser window (move it to another monitor)" style="background:none;border:0;color:#ccc;cursor:pointer;font-size:14px;padding:0 4px">⧉</button>' +
    '<button id="ptl-min" title="Minimize / restore" style="background:none;border:0;color:#ccc;cursor:pointer;font-size:14px;padding:0 4px">_</button>' +
    '<button id="ptl-max" title="Maximize / restore" style="background:none;border:0;color:#ccc;cursor:pointer;font-size:14px;padding:0 4px">▢</button>' +
    '<button id="ptl-x" title="Close (stops tracing and detaches)" style="background:none;border:0;color:#ccc;cursor:pointer;font-size:14px;padding:0 4px">✕</button></div>';
  const frame = document.createElement('iframe');
  frame.style.cssText = 'flex:1;border:0;width:100%;background:#1e1f24';
  frame.srcdoc = LENS_HTML;
  root.appendChild(frame);
  document.body.appendChild(root);
  // Pega portals react to document-level events (typing can reload Dev Studio). Keep our events inside.
  ['click', 'dblclick', 'mousedown', 'mouseup', 'keydown', 'keyup', 'keypress', 'input', 'change', 'focusin', 'focusout', 'contextmenu']
    .forEach(t => root.addEventListener(t, e => e.stopPropagation()));
  const head = root.querySelector('#ptl-head');
  let drag = null;
  head.addEventListener('mousedown', e => { if (e.target.tagName === 'BUTTON') return; drag = {x: e.clientX - root.offsetLeft, y: e.clientY - root.offsetTop}; frame.style.pointerEvents = 'none'; });
  document.addEventListener('mousemove', e => { if (drag) { root.style.left = (e.clientX - drag.x) + 'px'; root.style.top = Math.max(0, e.clientY - drag.y) + 'px'; } }, true);
  document.addEventListener('mouseup', () => { drag = null; frame.style.pointerEvents = ''; }, true);
  let saved = null, mini = null;
  // Minimize hides only the iframe (tracing keeps running) and docks the title bar at the bottom left.
  root.querySelector('#ptl-min').onclick = () => {
    if (mini) { root.style.cssText = mini; frame.style.display = ''; mini = null; return; }
    mini = root.style.cssText; frame.style.display = 'none';
    Object.assign(root.style, {width: '320px', height: 'auto', minWidth: '0', minHeight: '0', resize: 'none', left: '10px', top: ''});
    root.style.top = (innerHeight - root.offsetHeight - 4) + 'px';
  };
  root.querySelector('#ptl-max').onclick = () => {
    if (mini) root.querySelector('#ptl-min').onclick();
    if (saved) { root.style.cssText = saved; saved = null; }
    else { saved = root.style.cssText; Object.assign(root.style, {top: '0', left: '0', width: '100vw', height: '100vh'}); }
  };
  // Pop-out: an about:blank popup inherits this origin, so the Lens keeps using the Pega session (live via window.opener).
  root.querySelector('#ptl-pop').onclick = () => {
    const w = window.open('', 'PegaTracerLens', 'popup,width=' + Math.round(screen.availWidth * .8) + ',height=' + Math.round(screen.availHeight * .8));
    if (!w) { alert('Popup blocked - allow popups for this site.'); return; }
    try { frame.contentWindow.LENS_STOP && frame.contentWindow.LENS_STOP(); } catch (e) {}
    w.document.open(); w.document.write(LENS_HTML); w.document.close();
    w.document.title = 'Pega Tracer Lens';
    // Dock: stop the pop-out and open the embedded window again in the Pega tab (a fresh trace).
    const b = w.document.createElement('button');
    b.textContent = '⇲ Dock'; b.title = 'Dock: back into the Pega window (starts a fresh trace)';
    b.onclick = () => {
      if (!w.opener || w.opener.closed) { w.alert('The Pega tab is closed - open the Tracer Lens from Pega again.'); return; }
      try { w.LENS_STOP && w.LENS_STOP(); } catch (e) {}
      try { ptlLoader(); } catch (e) { w.alert('The Pega tab was reloaded - open the Tracer Lens from its footer.'); return; }
      w.opener.focus(); w.close();
    };
    w.document.getElementById('bar').appendChild(b);
    w.focus();
    root.remove();
  };
  root.querySelector('#ptl-x').onclick = () => { try { frame.contentWindow.LENS_STOP && frame.contentWindow.LENS_STOP(); } catch (e) {} root.remove(); };
})();
