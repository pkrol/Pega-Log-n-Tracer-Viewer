/* PegaLogNTracerViewer launcher - appended to the py override of webwb/pyPegaSilverlight.js.
   Adds "Tracer Lens" and "Log Viewer" to the Dev Studio footer; a click loads the tool from webwb. */
(function () {
  if (window.top !== window || window.__plntvLauncher) return;
  window.__plntvLauncher = true;

  var TOOLS = [
    { id: 'plntv-tracerlens', label: 'Tracer Lens', icon: 'pi pi-search', file: 'plntv_tracerlens.js' },
    { id: 'plntv-logviewer', label: 'Log Viewer', icon: 'pi pi-document-doc', file: 'plntv_logviewer.js' },
    { id: 'plntv-clipboardlens', label: 'Clipboard Lens', icon: 'pi pi-clipboard', file: 'plntv_clipboardlens.js' }
  ];

  function base() {
    return location.pathname.replace(/![^/]*$/, '').replace(/\/$/, '') + '/webwb/';
  }

  function run(tool) {
    fetch(base() + tool.file + '?v=' + Date.now(), { cache: 'reload', credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (code) {
        var s = document.createElement('script');
        s.textContent = code + '\n//# sourceURL=' + tool.file;
        document.head.appendChild(s);
        s.remove();
      })
      .catch(function (e) { alert('PegaLogNTracerViewer: cannot load ' + tool.file + ' (' + e.message + ')'); });
  }

  function item(tool) {
    var d = document.createElement('div');
    d.className = 'content-item content-field remove-top-spacing remove-bottom-spacing flex flex-row with-icon plntv-item';
    d.id = tool.id;
    var a = document.createElement('a');
    a.href = '#';
    a.className = 'Footer_nav';
    a.title = tool.label + ' (PegaLogNTracerViewer)';
    a.innerHTML = '<i aria-hidden="true" class="' + tool.icon + '"></i> ' + tool.label;
    a.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); run(tool); }, true);
    d.appendChild(a);
    return d;
  }

  function inject() {
    var bar = document.querySelector('div[node_name=pzStudioFooter] .footer-layout');
    if (!bar) return;
    var logo = bar.querySelector(':scope > .pega-logo');
    TOOLS.forEach(function (t) { if (!document.getElementById(t.id)) bar.insertBefore(item(t), logo); });
  }

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; inject(); }, 250);
  }

  function start() {
    inject();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  }

  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
