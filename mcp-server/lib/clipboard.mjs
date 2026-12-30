// JavaScript port of src/pega_clipboard (parser.py + __main__.py). Same arguments, same output.
// Input = JSON from browser/pega-clipboard.js: CB.dump(...) or CB.page(...) (or a list of them).
// Secrets are masked by default (keys like password / token / secret, pages AccessTokenPage, D_pzSSOAttributes).
import { cmp, cpCut, cpLen, parseArgs, pyStr, readText, rx, truthy } from './common.mjs';
import { Masker } from './mask.mjs';

const MAX_VALUE = 400;
let M = new Masker(); // reset by main (reads PEGA_DIAG_MASK* env)
const NOISE_PAGE = /^D_ThreadList$/;
const NOISE_PATH = /^pxClientExchange$/;
const get = (o, k) => (o && o[k] !== undefined ? o[k] : null);
const or = (...v) => v.find(truthy) ?? v[v.length - 1];

export function load(file) {
  const d = JSON.parse(readText(file));
  const items = Array.isArray(d) ? d : [d];
  let pages = [], meta = {};
  for (const it of items) {
    if ('pages' in it) {
      meta = {}; for (const [k, v] of Object.entries(it)) if (k !== 'pages') meta[k] = v;
      pages = pages.concat(it.pages);
    } else if ('data' in it || 'error' in it) {
      meta = {}; for (const k of ['requestor', 'thread', 'node', 'at', 'ms']) meta[k] = get(it, k);
      const data = get(it, 'data');
      pages.push({ name: or(get(it, 'asked'), get(it, 'name')), page: get(it, 'name'), data, error: get(it, 'error'), bytes: get(it, 'bytes'),
        cls: get(or(data, {}), 'pxObjClass') ?? '' });
    }
  }
  for (const p of pages) p.label = or(get(p, 'params'), get(p, 'name'), get(p, 'page'), '?');
  return [meta, pages];
}

// [path, value] for scalars. Lists: key(1), key(2) ... (1-based like Pega).
export function* flatten(obj, prefix = '') {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) yield* flatten(v, prefix ? `${prefix}.${k}` : k);
  } else if (Array.isArray(obj)) {
    if (!obj.length) yield [prefix, '[]'];
    for (let i = 0; i < obj.length; i++) yield* flatten(obj[i], `${prefix}(${i + 1})`);
  } else yield [prefix, obj === null || obj === undefined ? '' : pyStr(obj)];
}

export const mask = (page, p, value) => M.prop(page.name, p, value);

export function* lines(page, unmask = false) {
  for (const [p, v] of flatten(or(page.data, {}))) yield [p, unmask ? v : mask(page, p, v)];
}

export function cut(v) {
  v = v === null || v === undefined ? '' : v.replace(/\n/g, '\\n');
  return cpLen(v) <= MAX_VALUE ? v : cpCut(v, MAX_VALUE) + `… (${cpLen(v)} chars)`;
}

export const where = p => (p.group || '') + (p.level ? '/' + p.level : '');

export function find(pages, prop = null, value = null, text = null, unmask = false) {
  const out = [];
  for (const p of pages) {
    if (text && !prop && !value && (text.test(p.label) || text.test(p.cls || ''))) out.push([p, '(page)', p.cls || '']);
    for (const [k, v] of lines(p, unmask)) {
      if (prop && !prop.test(k)) continue;
      if (value && !value.test(v)) continue;
      if (text && !(text.test(k) || text.test(v))) continue;
      out.push([p, k, v]);
    }
  }
  return out;
}

function index(pages, unmask) {
  const m = new Map();
  for (const p of pages) if (!p.error && !NOISE_PAGE.test(p.name || '')) m.set(p.page || p.label, [p, new Map(lines(p, unmask))]);
  return m;
}

// {added, removed, changed: [page, path, old, new]}. ignore = regex on paths to skip. Always skipped: D_ThreadList, pxClientExchange.
export function diff(oldPages, newPages, unmask = false, ignore = null) {
  const a = index(oldPages, unmask), b = index(newPages, unmask);
  const res = { added: [...b.keys()].filter(k => !a.has(k)).map(k => b.get(k)[0]), removed: [...a.keys()].filter(k => !b.has(k)).map(k => a.get(k)[0]), changed: [] };
  for (const [k, [pb, y]] of b) {
    if (!a.has(k)) continue;
    const x = a.get(k)[1];
    for (const p of [...new Set([...x.keys(), ...y.keys()])].sort(cmp)) {
      if (NOISE_PATH.test(p) || (ignore && ignore.test(p))) continue;
      const o = x.has(p) ? x.get(p) : null, n = y.has(p) ? y.get(p) : null;
      if (o !== n) res.changed.push([pb, p, o, n]);
    }
  }
  return res;
}

const metaStr = (meta, k) => (k in meta ? pyStr(meta[k]) : '?');
export function summary(meta, pages) {
  const groups = new Map();
  for (const p of pages) { const g = where(p) || '?'; const [n, b] = groups.get(g) || [0, 0]; groups.set(g, [n + 1, b + (p.bytes || 0)]); }
  const out = [`Requestor ${metaStr(meta, 'requestor')} | thread ${metaStr(meta, 'thread')} | ${pages.length} pages | ` +
    `${pages.reduce((s, p) => s + (p.bytes || 0), 0)} bytes | ${metaStr(meta, 'ms')} ms | ${'at' in meta ? pyStr(meta.at) : ''}`, '',
  '| Group | Pages | Bytes |', '|---|---|---|'];
  for (const [g, [n, b]] of [...groups].sort((x, y) => cmp(x[0], y[0]))) out.push(`| ${g} | ${n} | ${b} |`);
  const errs = pages.filter(p => p.error);
  if (errs.length) out.push('', `Not readable: ${errs.length} - ` + errs.slice(0, 10).map(p => `${p.label} (${cpCut(p.error, 60)})`).join(', '));
  return out.join('\n');
}

export function pageTable(pages) {
  const out = ['| Page | Class | Where | Props | Bytes |', '|---|---|---|---|---|'];
  for (const p of pages) {
    const n = truthy(p.data) ? [...flatten(p.data)].length : 0;
    out.push(`| ${p.label} | ${p.cls || ''} | ${where(p)} | ${n} | ${p.bytes || ''} |`);
  }
  return out.join('\n');
}

const SPEC = [
  { flag: '--dump', required: true }, { flag: '--where' }, { flag: '--pages', kind: 'opt' }, { flag: '--page' }, { flag: '--find' },
  { flag: '--prop' }, { flag: '--value' }, { flag: '--diff' }, { flag: '--ignore' }, { flag: '--unmask', kind: 'bool' },
  { flag: '--max', kind: 'int', def: 200 }, { flag: '--format', choices: ['md', 'json'], def: 'md' },
];

export function main(argv) {
  const a = parseArgs(argv, SPEC, 'pega_clipboard');
  M = new Masker();
  a.unmask = M.allowUnmask(a.unmask);
  let [meta, pages] = load(a.dump);
  if (a.where) { const w = rx(a.where); pages = pages.filter(p => w.test(where(p))); }
  const out = [];
  const emit = s => out.push(s);
  const json = x => JSON.stringify(x, null, 1) + '\n';
  const fmtOld = v => (v !== null ? cut(v) : '(none)');

  if (a.diff) {
    let [, old] = load(a.diff);
    if (a.where) old = old.filter(p => rx(a.where).test(where(p)));
    const d = diff(old, pages, a.unmask, rx(a.ignore));
    if (a.format === 'json') return json({ added: d.added.map(p => p.label), removed: d.removed.map(p => p.label),
      changed: d.changed.map(([p, k, o, n]) => ({ page: p.label, path: k, old: o, new: n })) });
    emit(`Diff: +${d.added.length} pages, -${d.removed.length} pages, ${d.changed.length} values changed`);
    for (const p of d.added) emit(`+ PAGE ${p.label} (${p.cls || ''}, ${where(p)})`);
    for (const p of d.removed) emit(`- PAGE ${p.label} (${p.cls || ''}, ${where(p)})`);
    for (const [p, k, o, n] of d.changed) emit(`~ ${p.label} .${k}: ${fmtOld(o)} -> ${fmtOld(n)}`);
  } else if (a.find || a.prop || a.value) {
    const hits = find(pages, rx(a.prop), rx(a.value), rx(a.find), a.unmask);
    if (a.format === 'json') return json(hits.slice(0, a.max).map(([p, k, v]) => ({ page: p.label, where: where(p), path: k, value: v })));
    emit(`${hits.length} hits in ${new Set(hits.map(h => h[0])).size} pages (of ${pages.length})`);
    for (const [p, k, v] of hits) emit(k !== '(page)' ? `${p.label} [${where(p)}] .${k} = ${cut(v)}` : `${p.label} [${where(p)}] (page, class ${v})`);
  } else if (a.page) {
    const r = rx(a.page);
    const sel = pages.filter(p => r.test(p.label) || r.test(p.page || ''));
    if (a.format === 'json') return json(sel.map(p => ({ page: p.label, where: where(p), data: Object.fromEntries(lines(p, a.unmask)) })));
    emit(`${sel.length} pages match`);
    for (const p of sel) {
      emit(`## ${p.label} (${p.cls || ''}, ${where(p)}, page ${p.page || p.label})`);
      if (p.error) emit('  ' + p.error);
      for (const [k, v] of lines(p, a.unmask)) emit(`  .${k} = ${cut(v)}`);
    }
  } else if (a.pages !== null) {
    const r = rx(a.pages);
    emit(pageTable(pages.filter(p => !r || r.test([p.label, p.cls, p.page].filter(Boolean).join(' ')))));
  } else {
    emit(summary(meta, pages));
    emit('');
    emit('Next: --pages [REGEX], --page REGEX, --find REGEX, --prop / --value REGEX, --diff OLD.json');
  }
  const res = out.length > a.max ? [...out.slice(0, a.max), `… ${out.length - a.max} more lines (narrow the query or use --max)`] : out;
  return res.join('\n') + '\n';
}
