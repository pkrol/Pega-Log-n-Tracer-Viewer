// JavaScript port of src/pega_tracer (parser.py + __main__.py, offline modes --rows / --file). Same arguments, same output.
// Live modes (--base / --cdp) stay in Python; the MCP server reads the Tracer through the browser (browser/remote-tracer.js).
import { Masker } from './mask.mjs';
import { CliError, cpCut, cpLen, globFiles, jsonAscii, parseArgs, pyFixed, pyStr, readText, rx } from './common.mjs';

const FIELDS = [
  ['seq', 'Sequence'], ['thread', 'ThreadName'], ['requestor', 'RequestorID'],
  ['type', 'EventType'], ['activity', 'ActivityName'], ['step', 'StepNumber'],
  ['method', 'StepMethod'], ['status', 'mStepStatus'], ['info', 'mStepStatusInfo'],
  ['elapsed', 'Elapsed'], ['page', 'PrimaryPageName'], ['when', 'WhenStatus'],
  ['messages', 'PrimaryPageMessages'],
];

// ---------- minimal XML reader (no dependencies): elements, attributes, text, source offsets ----------
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function decode(s) {
  return s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);?/g, (m, e) => {
    if (!m.endsWith(';')) throw new Error('bad entity');
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    if (!(e in ENT)) throw new Error('undefined entity ' + e);
    return ENT[e];
  });
}
// Returns the root element { tag, attrs, children, text, start, end } or throws on invalid XML.
export function parseXml(src) {
  const NAME = /[^\s/>="'<!?]+/y;
  const ATTR = /\s*([^\s/>="'<]+)\s*=\s*("([^"]*)"|'([^']*)')/y;
  let i = 0, root = null; const stack = [];
  const text = s => {
    if (!stack.length) { if (s.trim()) throw new Error('text outside the root element'); return; }
    const el = stack[stack.length - 1];
    if (!el.children.length) el.text += s;
  };
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { text(decode(src.slice(i))); break; }
    if (lt > i) text(decode(src.slice(i, lt)));
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); if (e < 0) throw new Error('open comment'); i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt); if (e < 0) throw new Error('open CDATA'); text(src.slice(lt + 9, e)); i = e + 3; continue; }
    if (src.startsWith('<?', lt)) { const e = src.indexOf('?>', lt); if (e < 0) throw new Error('open PI'); i = e + 2; continue; }
    if (src.startsWith('<!', lt)) { const e = src.indexOf('>', lt); if (e < 0) throw new Error('open declaration'); i = e + 1; continue; }
    if (src[lt + 1] === '/') {
      NAME.lastIndex = lt + 2; const m = NAME.exec(src);
      const gt = src.indexOf('>', lt);
      const el = stack.pop();
      if (!m || !el || el.tag !== m[0] || gt < 0 || src.slice(lt + 2 + m[0].length, gt).trim()) throw new Error('mismatched tag');
      el.end = gt + 1; i = gt + 1; continue;
    }
    NAME.lastIndex = lt + 1; const m = NAME.exec(src);
    if (!m) throw new Error('not well-formed');
    if (!stack.length && root) throw new Error('junk after document element');
    const el = { tag: m[0], attrs: {}, children: [], text: '', start: lt, end: -1 };
    let j = NAME.lastIndex;
    for (;;) {
      ATTR.lastIndex = j; const a = ATTR.exec(src);
      if (!a) break;
      el.attrs[a[1]] = decode((a[3] !== undefined ? a[3] : a[4]).replace(/[\t\r\n]/g, ' ')); j = ATTR.lastIndex;
    }
    while (/\s/.test(src[j] || '')) j++;
    if (stack.length) stack[stack.length - 1].children.push(el); else root = el;
    if (src.startsWith('/>', j)) { el.end = j + 2; i = j + 2; continue; }
    if (src[j] !== '>') throw new Error('not well-formed at ' + j);
    stack.push(el); i = j + 1;
  }
  if (stack.length || !root) throw new Error('no element found');
  return root;
}
const child = (el, tag) => el.children.find(c => c.tag === tag) || null;
const findPath = (el, p) => p.split('/').reduce((e, t) => (e ? child(e, t) : null), el);
function* iter(el) { yield el; for (const c of el.children) yield* iter(c); }

function flat(el, pre = '', out = {}, maxLen = 400) {
  if (!el) return out;
  for (const c of el.children) {
    const k = pre ? pre + '.' + c.tag : c.tag;
    if (c.children.length) flat(c, k, out, maxLen);
    else { const v = c.text || ''; out[k] = cpLen(v) > maxLen ? cpCut(v, maxLen) + `...(${cpLen(v)})` : v; }
  }
  return out;
}
const toInt = v => (/^-?\d+$/.test(v) ? parseInt(v, 10) : null);

// Live Trace response (<TraceEventHeader>) and classic Tracer "Save" file (<tracelog><TraceEvent>). [] if invalid.
export function parseEvents(xmlText) {
  xmlText = xmlText.replace(/^\ufeff+/, '').trim();
  if (!xmlText.startsWith('<')) return [];
  let root;
  try { root = parseXml(xmlText); } catch (e) { return []; }
  const events = [];
  for (const el of iter(root)) {
    if (el.tag !== 'TraceEventHeader' && el.tag !== 'TraceEvent') continue;
    const ev = {};
    for (const [key, tag] of FIELDS) { const c = child(el, tag); ev[key] = c ? (c.text || '').trim() : ''; }
    ev.rule = el.attrs.keyname || '';
    ev.ruleset = el.attrs.rsname || '';
    const sql = child(el, 'DBTSQL');
    if (!ev.info && sql) ev.info = (sql.text || '').trim();
    if (el.tag === 'TraceEvent') {
      ev.status = ev.status || el.attrs.stepStatus || '';
      ev.params = flat(findPath(el, 'ParameterPageContent/pagedata'));
      ev.primary = flat(findPath(el, 'PrimaryPageContent/pagedata'));
      ev.raw = [...el.children.filter(c => c.tag !== 'JavaStackTrace').map(c => xmlText.slice(c.start, c.end)), ...Object.values(el.attrs)].join(' ');
    } else ev.raw = xmlText.slice(el.start, el.end);
    for (const k of ['seq', 'elapsed']) ev[k] = toInt(ev[k]);
    events.push(ev);
  }
  events.sort((a, b) => (a.seq || 0) - (b.seq || 0));
  return events;
}

// Compact rows from browser/remote-tracer.js (PT.poll) -> event dicts.
export function loadRows(rows) {
  return rows.map(r => {
    const ev = {};
    for (const [key] of FIELDS) ev[key] = '';
    const g = (k, d) => (k in r ? r[k] : d);
    Object.assign(ev, { seq: g('seq', null), type: g('type', ''), rule: g('rule', ''), ruleset: g('rs', ''), step: g('step', ''), method: g('method', ''),
      status: g('status', ''), info: g('info', ''), page: g('page', ''), thread: g('thread', '') });
    ev.elapsed = toInt(pyStr(g('ms', '')));
    ev.raw = Object.values(r).map(pyStr).join(' ');
    ev.params = g('params', null);
    ev.primary = g('primary', null);
    return ev;
  });
}

const BOILERPLATE = new Set(['pxObjClass', 'pyDefinitionKey', 'pyClassName', 'pyPageName', 'pyRuleSet', 'pyPageStructure']);

export function fmtParams(ev, prev = null, full = false, prop = null) {
  if (prop) {
    const out = [];
    for (const [src, page] of [['Param', ev.params || {}], ['Primary', ev.primary || {}]])
      for (const [k, v] of Object.entries(page)) if (prop.test(`${src}.${k}`) || prop.test(pyStr(v))) out.push(`    ${src}.${k} = ${pyStr(v)}`);
    return out;
  }
  const params = ev.params;
  if (!params || !Object.keys(params).length) return [];
  prev = prev || {};
  const out = [];
  for (const [k, v] of Object.entries(params)) {
    if (BOILERPLATE.has(k) && !full) continue;
    if (full || prev[k] !== v) out.push(`    Param.${k} = ${pyStr(v)}`);
  }
  return out;
}

export class Filter {
  constructor(types, rule, text, status, minMs, requestor, hideNoise = true) {
    this.types = rx(types); this.rule = rx(rule); this.text = rx(text);
    this.status = status ? new Set(status.split(',').map(s => s.trim().toUpperCase())) : null;
    this.minMs = minMs; this.requestor = requestor;
    this.noise = hideNoise ? /^(Tracer|TraceApp)$/ : null;
  }
  match(ev) {
    if (this.noise && this.noise.test(ev.thread || '')) return false;
    if (this.requestor && ev.requestor !== this.requestor) return false;
    if (this.types && !this.types.test(ev.type)) return false;
    if (this.rule && !this.rule.test(ev.rule + ' ' + ev.activity)) return false;
    if (this.status && !this.status.has(String(ev.status).toUpperCase())) return false;
    if (this.minMs !== null && this.minMs !== undefined && (ev.elapsed || 0) < this.minMs) return false;
    if (this.text && !this.text.test(ev.raw)) return false;
    return true;
  }
}

export function fmtLine(ev) {
  const parts = [pyStr(ev.seq), ev.type, ev.rule || ev.activity];
  if (ev.step) parts.push('step ' + ev.step);
  if (ev.method) parts.push(ev.method);
  if (ev.status && String(ev.status).toUpperCase() !== 'GOOD') parts.push(`[${ev.status} ${cpCut(String(ev.info), 120)}]`);
  if (ev.elapsed !== null && ev.elapsed !== undefined) parts.push(`${ev.elapsed} ms`);
  return parts.filter(p => p).join(' | ');
}

export function summarize(events, top = 10) {
  const ends = events.filter(e => e.elapsed !== null && e.elapsed !== undefined);
  const slow = [...ends].sort((a, b) => b.elapsed - a.elapsed).slice(0, top);
  const bad = events.filter(e => e.status && String(e.status).toUpperCase() !== 'GOOD');
  const conn = events.filter(e => /connect|service/i.test(e.type));
  const dps = events.filter(e => e.type === 'Data Pages');
  const counts = new Map();
  for (const e of events) counts.set(e.type, (counts.get(e.type) || 0) + 1);
  const out = ['# Trace summary', '', `Events: ${events.length}`, ''];
  out.push('Types: ' + [...counts].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(', '));
  for (const [title, items] of [['Slowest steps', slow], ['Failed / warning steps', bad.slice(0, top)],
    ['Connector / service calls', conn.slice(0, top)], ['Data Page events', dps.slice(0, top)]]) {
    out.push('', `## ${title} (${items.length})`);
    out.push(...(items.length ? items.map(e => '- ' + fmtLine(e)) : ['- none']));
  }
  return out.join('\n');
}

export function countTable(events, spec) {
  const c = spec.indexOf(':');
  const field = c < 0 ? spec : spec.slice(0, c);
  const re = c < 0 ? null : rx(spec.slice(c + 1));
  const agg = new Map();
  for (const ev of events) {
    let val = ev[field] === undefined || ev[field] === null || ev[field] === '' || ev[field] === 0 ? '' : pyStr(ev[field]);
    if (re) {
      const m = re.exec(val);
      if (!m) continue;
      val = m.length > 1 ? m[1] : m[0];
    }
    const k = val || '(empty)';
    if (!agg.has(k)) agg.set(k, []);
    agg.get(k).push(ev.elapsed || 0);
  }
  const sum = v => v.reduce((a, b) => a + b, 0);
  const out = [`| ${field} | count | total ms | avg ms | max ms |`, '|---|---:|---:|---:|---:|'];
  for (const [k, v] of [...agg].sort((a, b) => (b[1].length - a[1].length) || (sum(b[1]) - sum(a[1]))))
    out.push(`| ${k} | ${v.length} | ${sum(v)} | ${pyFixed(sum(v) / v.length, 1)} | ${Math.max(...v)} |`);
  const all = [...agg.values()];
  out.push(`| **total** | ${all.reduce((a, v) => a + v.length, 0)} | ${all.reduce((a, v) => a + sum(v), 0)} | | |`);
  return out.join('\n');
}

const SPEC = [
  { flag: '--base' }, { flag: '--conn' }, { flag: '--node' }, { flag: '--file' }, { flag: '--cdp', kind: 'int' }, { flag: '--rows' },
  { flag: '--type' }, { flag: '--rule' }, { flag: '--text' }, { flag: '--status' }, { flag: '--min-ms', kind: 'int' }, { flag: '--requestor' },
  { flag: '--show-noise', kind: 'bool' }, { flag: '--duration', kind: 'float' }, { flag: '--interval', kind: 'float', def: 1.0 },
  { flag: '--format', choices: ['md', 'json', 'lines'], def: 'lines' }, { flag: '--raw' }, { flag: '--no-summary', kind: 'bool' },
  { flag: '--prop' }, { flag: '--params', choices: ['changed', 'full'] }, { flag: '--count' }, { flag: '--unmask', kind: 'bool' },
];

// CLI main: argv like `py -m pega_tracer ...`; returns stdout text.
export function main(argv) {
  const a = parseArgs(argv, SPEC, 'pega_tracer');
  const flt = new Filter(a.type, a.rule, a.text, a.status, a.min_ms, a.requestor, !a.show_noise);
  const mk = new Masker();
  const unmask = mk.allowUnmask(a.unmask);
  const masked = evs => (unmask ? evs : evs.map(ev => {
    for (const k of ['info', 'messages', 'raw']) ev[k] = mk.text(ev[k] || '');
    if ('params' in ev) { ev.params = mk.page('', ev.params); ev.primary = mk.page(ev.page || '', ev.primary); }
    return ev;
  }));
  const events = []; const out = [];
  const print = s => out.push(s);
  const propRx = rx(a.prop);
  let lastParams = {};
  const emit = ev => {
    events.push(ev);
    if (a.format === 'lines' && !a.count) {
      print(fmtLine(ev));
      if (a.prop) fmtParams(ev, null, false, propRx).forEach(print);
      else if (a.params && ev.params && Object.keys(ev.params).length) {
        fmtParams(ev, lastParams, a.params === 'full').forEach(print);
        lastParams = { ...ev.params };
      }
    }
  };
  if (a.rows) {
    const rows = []; const seen = new Set();
    for (const pat of a.rows.split(','))
      for (const fn of globFiles(pat))
        for (const r of JSON.parse(readText(fn))) {
          const k = r.seq === undefined ? null : r.seq;
          if (!seen.has(k)) { seen.add(k); rows.push(r); }
        }
    rows.sort((x, y) => (x.seq || 0) - (y.seq || 0));
    for (const ev of masked(loadRows(rows))) if (flt.match(ev)) emit(ev);
  } else if (a.file) {
    for (const ev of masked(parseEvents(readText(a.file)))) if (flt.match(ev)) emit(ev);
  } else throw new CliError('pega_tracer: error: the Node version reads saved traces only: give --rows or --file (live mode: Python CLI)');

  if (a.count) { print(countTable(events, a.count)); return out.join('\n') + '\n'; }
  if (a.format === 'json') print(jsonAscii(events.map(e => { const { raw, ...rest } = e; return rest; })));
  else if (!a.no_summary) print('\n' + summarize(events));
  return out.length ? out.join('\n') + '\n' : '';
}
