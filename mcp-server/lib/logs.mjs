// JavaScript port of src/pega_logs (parser.py + __main__.py). Same arguments, same output.
// Input = JSON saved from browser/pega-logs.js (LV.get) or a raw PegaRULES .log / .txt file.
import fs from 'node:fs';
import path from 'node:path';
import { cpCut, globFiles, parseArgs, pyFixed, pyStr, readText, rx } from './common.mjs';
import { Masker } from './mask.mjs';

const HEAD = /^(?<ts>\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3}) \[(?<thread>[^\]]*)\] \[(?<tab>[^\]]*)\] \[(?<ui>[^\]]*)\] \[(?<app>[^\]]*)\] \((?<cat>[^)]*)\) (?<level>[A-Z]+)\s+(?<rest>.*)$/;
const REQ_ALL = /\b[A-Z0-9]{34}\b/g;
const REQ_FULL = /^[A-Z0-9]{34}$/;
const EXC = /^(?:Caused by: )?([\w$.]+(?:Exception|Error|Throwable))(?::\s*(.*))?/;
const BAD = new Set(['ERROR', 'FATAL', 'WARN', 'ALERT']);
const splitN = (s, sep, n) => { const out = []; let rest = s; while (out.length < n) { const i = rest.indexOf(sep); if (i < 0) break; out.push(rest.slice(0, i)); rest = rest.slice(i + sep.length); } out.push(rest); return out; };

export function parse(text) {
  const entries = []; let cur = null;
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const m = HEAD.exec(line);
    if (m) {
      const g = m.groups;
      const d = { ts: g.ts.trim(), thread: g.thread.trim(), tab: g.tab.trim(), ui: g.ui.trim(), app: g.app.trim(), cat: g.cat.trim(), level: g.level.trim() };
      const rest = g.rest.trim();
      const i = rest.indexOf(' - ');
      let ctx = rest, msg = '';
      if (i >= 0) { ctx = rest.slice(0, i); msg = rest.slice(i + 3); } else { ctx = ''; msg = rest; }
      d.ctx = ctx.trim(); d.msg = msg.trim();
      const r = ctx.match(REQ_ALL);
      d.requestor = r ? r[r.length - 1] : '';
      const tail = ctx.split(/\s+/).filter(Boolean);
      const last = tail[tail.length - 1];
      d.user = tail.length && !REQ_FULL.test(last) && !last.includes('|') ? last : '';
      d.extra = [];
      cur = d; entries.push(d);
    } else if (cur && line.trim()) cur.extra.push(line.trimEnd());
  }
  return entries;
}

export function rootCause(e) {
  let found = null;
  for (const line of e.extra) {
    const m = EXC.exec(line.trim());
    if (m) found = m[1] + (m[2] ? ': ' + cpCut(m[2], 160) : '');
  }
  return found || '';
}

export function signature(e) {
  let s = cpCut(e.msg, 300);
  s = s.replace(REQ_ALL, '<REQ>');
  s = s.replace(/\b[0-9a-fA-F]{16,}\b/g, '<HEX>');
  s = s.replace(/'[^']{0,80}'|"[^"]{0,80}"/g, "'<V>'");
  s = s.replace(/\d+/g, '#');
  return `${e.level} | ${e.cat} | ${s}`;
}

export function match(e, f) {
  if (f.level && !f.level.test(e.level)) return false;
  if (f.cat && !f.cat.test(e.cat)) return false;
  if (f.user && !f.user.test(e.user + ' ' + e.ctx)) return false;
  if (f.requestor && !e.ctx.includes(f.requestor)) return false;
  if (f.app && !f.app.test(e.app)) return false;
  if (f.since && e.ts < f.since) return false;
  if (f.until && e.ts > f.until) return false;
  if (f.text && !f.text.test(e.msg + '\n' + e.extra.join('\n'))) return false;
  return true;
}

export function fmt(e, stack = 0) {
  let s = `${e.ts.slice(11)} ${e.level.padEnd(5)} (${e.cat}) ${e.user ? e.user + ' ' : ''}${cpCut(e.msg, 300)}`;
  const rc = rootCause(e);
  if (rc) s += '\n    root: ' + rc;
  if (stack) s += e.extra.slice(0, stack).map(x => '\n    ' + cpCut(x, 200)).join('');
  return s;
}

const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const byCountDesc = (a, b) => b[1] - a[1];

export function summarize(entries, top = 20) {
  if (!entries.length) return 'No matching entries.';
  const lv = new Map();
  for (const e of entries) inc(lv, e.level);
  const out = [`${entries.length} entries, ${entries[0].ts} .. ${entries[entries.length - 1].ts} | ${[...lv].sort(byCountDesc).map(([k, v]) => `${k} ${v}`).join(', ')}`];
  const groups = new Map();
  for (const e of entries) if (BAD.has(e.level)) { const s = signature(e); if (!groups.has(s)) groups.set(s, []); groups.get(s).push(e); }
  if (groups.size) {
    out.push('', '| # | count | first | last | level | category | message (masked) | root cause |', '|---|---:|---|---|---|---|---|---|');
    [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, top).forEach(([sig, es], i) => {
      const [lvl, cat, msg] = splitN(sig, ' | ', 2);
      out.push(`| ${i + 1} | ${es.length} | ${es[0].ts.slice(11, 19)} | ${es[es.length - 1].ts.slice(11, 19)} | ${lvl} | ${cat} | ${cpCut(msg, 140).replace(/\|/g, '/')} | ${cpCut(rootCause(es[es.length - 1]), 120).replace(/\|/g, '/')} |`);
    });
    if (groups.size > top) out.push(`... ${groups.size - top} more error/warn groups`);
  }
  return out.join('\n');
}

export function countTable(entries, spec, top = 0) {
  const c = spec.indexOf(':');
  const field = c < 0 ? spec : spec.slice(0, c);
  const re = c < 0 ? null : rx(spec.slice(c + 1));
  const agg = new Map();
  for (const e of entries) {
    let val = field === 'sig' ? signature(e) : field === 'root' ? rootCause(e) : (field in e ? (typeof e[field] === 'string' ? e[field] : pyStr(e[field])) : '');
    if (re) {
      const m = re.exec(val);
      if (!m) continue;
      val = m.length > 1 ? m[1] : m[0];
    }
    inc(agg, val || '(empty)');
  }
  const out = [`| ${field} | count |`, '|---|---:|'];
  const rows = [...agg].sort(byCountDesc);
  out.push(...(top ? rows.slice(0, top) : rows).map(([k, v]) => `| ${cpCut(k, 160).replace(/\|/g, '/')} | ${v} |`));
  if (top && rows.length > top) out.push(`... ${rows.length - top} more`);
  return out.join('\n');
}

export function byReport(entries, field = 'app', top = 20, per = 3) {
  if (!entries.length) return 'No matching entries.';
  const groups = new Map();
  for (const e of entries) { const k = e[field] || '(none)'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  const total = entries.length;
  const out = [`${total} entries, ${entries[0].ts} .. ${entries[total - 1].ts}, ${groups.size} x ${field}`, '',
    `| ${field} | entries | share | ERROR | WARN | top problems (count x masked message) |`, '|---|---:|---:|---:|---:|---|'];
  const rows = [...groups].sort((a, b) => b[1].length - a[1].length);
  for (const [key, es] of rows.slice(0, top)) {
    const lv = new Map(); const sig = new Map();
    for (const e of es) {
      inc(lv, e.level);
      if (BAD.has(e.level)) { const rc = rootCause(e); const s = signature(e); inc(sig, s.slice(s.indexOf(' | ') + 3) + (rc ? ' -> ' + cpCut(rc, 70) : '')); }
    }
    const probs = [...sig].sort(byCountDesc).slice(0, per).map(([s, n]) => `${n} x ${cpCut(s, 180).replace(/\|/g, '/')}`).join('<br>');
    out.push(`| ${cpCut(String(key), 40).replace(/\|/g, '/')} | ${es.length} | ${pyFixed(100 * es.length / total, 0)}% | ${(lv.get('ERROR') || 0) + (lv.get('FATAL') || 0)} | ${lv.get('WARN') || 0} | ${probs || '-'} |`);
  }
  if (rows.length > top) out.push(`... ${rows.length - top} more`);
  return out.join('\n');
}

const STATE_NAME = '.pega_logs_state.json'; // kept next to the first --log file
const fmtTs = d => d.toISOString().slice(0, 19).replace('T', ' ');
// '15m', '2h' (relative to now, UTC) or 'HH:MM' (today) or a full timestamp.
export function sinceValue(s) {
  if (!s) return null;
  let m = /^(\d+)([mh])$/.exec(s);
  if (m) return fmtTs(new Date(Date.now() - +m[1] * (m[2] === 'm' ? 60e3 : 3600e3)));
  if (/^\d\d:\d\d(:\d\d)?$/.test(s)) return fmtTs(new Date()).slice(0, 11) + s;
  return s;
}

const SPEC = [
  { flag: '--log', required: true }, { flag: '--level' }, { flag: '--cat' }, { flag: '--text' }, { flag: '--user' }, { flag: '--requestor' },
  { flag: '--app' }, { flag: '--since' }, { flag: '--until' }, { flag: '--new', kind: 'bool' }, { flag: '--by' }, { flag: '--per', kind: 'int', def: 3 },
  { flag: '--count' }, { flag: '--rows', kind: 'int', def: 0 }, { flag: '--stack', kind: 'int', def: 0 }, { flag: '--top', kind: 'int', def: 20 },
  { flag: '--format', choices: ['md', 'json'], def: 'md' }, { flag: '--unmask', kind: 'bool' },
];

export function main(argv) {
  const a = parseArgs(argv, SPEC, 'pega_logs');
  let entries = [], ltype = 'file', first = null;
  for (const pat of a.log.split(','))
    for (const fn of globFiles(pat)) {
      first = first || fn;
      let raw = readText(fn);
      if (fn.endsWith('.json')) { const d = JSON.parse(raw); ltype = 'type' in d ? d.type : ltype; raw = 'text' in d ? d.text : ''; }
      else raw = raw.replace(/\r\n?/g, '\n');
      entries = entries.concat(parse(raw));
    }
  entries.sort((x, y) => (x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : 0));
  const mk = new Masker();
  if (!mk.allowUnmask(a.unmask)) for (const e of entries) { e.msg = mk.text(e.msg); e.extra = e.extra.map(x => mk.text(x)); }

  const flt = { level: rx(a.level), cat: rx(a.cat), text: rx(a.text), user: rx(a.user), app: rx(a.app),
    requestor: a.requestor, since: sinceValue(a.since), until: sinceValue(a.until) };
  const STATE = path.join(path.dirname(path.resolve(first || '.')), STATE_NAME);
  let state = {};
  if (a.new) {
    try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { state = {}; }
    const last = state[ltype];
    if (last && (!flt.since || last > flt.since)) flt.since = last + '\x00';
  }
  const hits = entries.filter(e => match(e, flt));
  if (a.new && entries.length) {
    state[ltype] = entries[entries.length - 1].ts;
    fs.mkdirSync(path.dirname(STATE), { recursive: true });
    fs.writeFileSync(STATE, JSON.stringify(state));
  }
  if (a.format === 'json') return JSON.stringify(hits.slice(-(a.rows || hits.length)), null, 1) + '\n';
  const out = [a.by ? byReport(hits, a.by, a.top, a.per) : a.count ? countTable(hits, a.count, a.top) : summarize(hits, a.top)];
  if (a.rows) { out.push(''); for (const e of hits.slice(-a.rows)) out.push(fmt(e, a.stack)); }
  return out.join('\n') + '\n';
}
