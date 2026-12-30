#!/usr/bin/env node
// pega-diag MCP server: read-only Pega Tracer, logs and Clipboard for AI agents.
// It drives a logged-in Pega browser tab (own Edge profile, or an existing browser over CDP), injects
// browser/remote-tracer.js (PT), browser/pega-logs.js (LV) and browser/pega-clipboard.js (CB), saves raw data to files
// and returns only short summaries made by the analysis modules in lib/ (tracer, logs, clipboard; in-process, Node only).
// Nothing is changed in Pega.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { chromium } from 'playwright-core';
import * as tracerCli from './lib/tracer.mjs';
import * as logsCli from './lib/logs.mjs';
import * as clipboardCli from './lib/clipboard.mjs';
import { runCli } from './lib/common.mjs';
import { CONFIG_TEMPLATE, Masker, configPath, loadConfig } from './lib/mask.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const env = process.env;
const CFG = {
  url: env.PEGA_URL || '',
  cdp: env.PEGA_DIAG_CDP || '',
  channel: env.PEGA_DIAG_CHANNEL || 'msedge',
  profile: env.PEGA_DIAG_PROFILE || path.join(os.homedir(), '.pega-diag', 'profile'),
  out: env.PEGA_DIAG_OUT || path.join(os.homedir(), '.pega-diag', 'data'),
  js: env.PEGA_DIAG_JS || path.join(REPO, 'browser'),
  maxChars: +(env.PEGA_DIAG_MAX_CHARS || 12000),
};
fs.mkdirSync(CFG.out, { recursive: true });

// ---------- browser ----------
let ctx = null;
async function context() {
  if (ctx) return ctx;
  if (CFG.cdp) {
    const b = await chromium.connectOverCDP(CFG.cdp);
    ctx = b.contexts()[0] || await b.newContext();
    b.on('disconnected', () => { ctx = null; });
  } else {
    ctx = await chromium.launchPersistentContext(CFG.profile, { channel: CFG.channel, headless: env.PEGA_DIAG_HEADLESS === '1', viewport: null });
    ctx.on('close', () => { ctx = null; });
  }
  return ctx;
}
const isPega = u => /\/prweb\//.test(u);
let CUR = null; // tab selected by the last pega_open; other tools use it, so several systems can be open
async function pegaPage(url) {
  if (!url && CUR && !CUR.isClosed()) return CUR;
  const c = await context();
  const want = url || CFG.url;
  const host = want ? new URL(want).host : '';
  let p = c.pages().find(x => isPega(x.url()) && (!host || x.url().includes(host)));
  if (!p) {
    if (!want) throw new Error('No Pega tab. Call pega_open with the Pega URL, or set PEGA_URL.');
    p = c.pages().find(x => x.url() === 'about:blank') || await c.newPage();
    await p.goto(want, { waitUntil: 'domcontentloaded' });
  }
  return p;
}
// The JS files are Playwright snippets ("async (page) => page.evaluate(() => { window.X = ... })") or plain browser
// scripts (pega-clipboard.js). Plain scripts run through CDP evaluate, so a page CSP cannot block them.
async function inject(p, file, name) {
  if (await p.evaluate(n => !!window[n], name)) return;
  const src = fs.readFileSync(path.join(CFG.js, file), 'utf8');
  if (/^\s*async \(page\)/m.test(src.replace(/^\s*\/\/.*$/gm, ''))) { const fn = (0, eval)(src); await fn(p); }
  else await p.evaluate(src);
}
// Ready = Dev Studio is loaded and knows the node ID (the Tracer protocol needs it). Waits up to `ms`.
async function ready(p, ms = 45000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const n = await p.evaluate(() => {
      try { const s = window.pega.desktop.support.desktopWindow.systemNodeID; if (s) return s; } catch (e) {}
      return (document.documentElement.innerHTML.match(/NodeID=([0-9a-f]{32})/) || [])[1] || '';
    }).catch(() => '');
    if (n) return n;
    await p.waitForTimeout(1000);
  }
  return '';
}

// ---------- helpers ----------
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const cut = s => (s.length > CFG.maxChars ? s.slice(0, CFG.maxChars) + `\n… (cut at ${CFG.maxChars} chars, narrow the query)` : s);
const text = s => ({ content: [{ type: 'text', text: cut(String(s)) }] });
// Analysis in-process; same arguments and output as the Python CLIs in ../src (kept for the skill / live CDP mode).
const CLI = { pega_tracer: tracerCli.main, pega_logs: logsCli.main, pega_clipboard: clipboardCli.main };
const py = (module, args) => runCli(CLI[module], args);
// Settings: ~/.pega-diag/config.json (created from CONFIG_TEMPLATE if missing) + env PEGA_DIAG_MASK*, PEGA_DIAG_NO_UNMASK,
// PEGA_DIAG_CLEANUP. Read again at every call, so a change in the file works without a restart.
try { if (!fs.existsSync(configPath())) { fs.mkdirSync(path.dirname(configPath()), { recursive: true }); fs.writeFileSync(configPath(), JSON.stringify(CONFIG_TEMPLATE, null, 2) + '\n'); } } catch (e) { /* read-only home */ }
const settings = () => { try { return loadConfig(); } catch (e) { return { error: e.message }; } };
const unmaskNote = u => { if (!u) return ''; let m; try { m = new Masker(); } catch (e) { return ''; } return m.allowUnmask(u) ? '' : '\n\n(unmask ignored: noUnmask in the settings file or PEGA_DIAG_NO_UNMASK=1)'; };
const cleanupOnExit = () => env.PEGA_DIAG_CLEANUP === '1' || settings().cleanupOnExit === true;
// Raw files are NOT masked. FILES = written in this session; deleted by pega_diag_cleanup, on exit (cleanupOnExit) or
// at start when older than maxAgeDays.
const FILES = new Set();
const writeRaw = (f, data) => { fs.writeFileSync(f, JSON.stringify(data)); FILES.add(f); return f; };
const RAW_NAME = /^(trace|log|clip)-.*\.json$|^\.pega_logs_state\.json$/;
function cleanup(all) {
  const list = all ? fs.readdirSync(CFG.out).filter(n => RAW_NAME.test(n)).map(n => path.join(CFG.out, n)) : [...FILES, path.join(CFG.out, '.pega_logs_state.json')];
  let n = 0;
  for (const f of list) { try { fs.unlinkSync(f); n++; } catch (e) { /* already gone */ } FILES.delete(f); }
  return n;
}
function cleanupOld() {
  const days = +settings().maxAgeDays;
  if (!(days > 0)) return 0;
  const limit = Date.now() - days * 864e5;
  let n = 0;
  for (const name of fs.readdirSync(CFG.out)) {
    if (!RAW_NAME.test(name)) continue;
    const f = path.join(CFG.out, name);
    try { if (fs.statSync(f).mtimeMs < limit) { fs.unlinkSync(f); n++; } } catch (e) { /* gone or locked */ }
  }
  return n;
}
const OLD_DELETED = cleanupOld();
const flag = (a, k, v) => { if (v !== undefined && v !== null && v !== '' && v !== false) a.push(k, ...(v === true ? [] : [String(v)])); };

// ---------- state ----------
const T = { id: null, rows: [], file: null, startedAt: 0, last: null };
const LOGS = {}; // type -> last saved file

async function stopTrace(p) {
  if (!T.id) return [];
  const id = T.id; T.id = null;
  const rest = await p.evaluate(i => window.PT.stop(i), id);
  T.rows.push(...rest);
  return rest;
}

const server = new McpServer({ name: 'pega-diag', version: '0.1.0' });

server.registerTool('pega_open', {
  description: 'Open (or find) the Pega tab in the pega-diag browser. The first time the user must log in in that window. Returns whether the session is ready.',
  inputSchema: { url: z.string().optional().describe('Pega URL, e.g. https://host/prweb/app/myapp/ (default PEGA_URL)') },
}, async ({ url }) => {
  const p = await pegaPage(url || (CUR && !CUR.isClosed() ? CUR.url() : undefined));
  CUR = p;
  await p.waitForLoadState('domcontentloaded').catch(() => {});
  const node = await ready(p);
  return text(`${node ? 'READY node ' + node : 'NOT READY - log in in the opened browser window (Dev Studio), then call pega_open again'} | ${p.url().replace(/\?.*/, '')}`);
});

server.registerTool('tracer_list_requestors', {
  description: 'List requestors on this node that the Tracer can attach to (newest activity first). BROWSER = a user in a browser, APP = REST / DX API / MCP calls, BATCH = queue processors, job schedulers.',
  inputSchema: { types: z.array(z.enum(['BROWSER', 'APP', 'BATCH', 'PORTAL'])).optional(), operator: z.string().optional().describe('Regex on the operator ID') },
}, async ({ types, operator }) => {
  const p = await pegaPage(); await inject(p, 'remote-tracer.js', 'PT');
  let rows = await p.evaluate(t => window.PT.list(t), types || ['BROWSER', 'APP']);
  if (operator) rows = rows.filter(r => new RegExp(operator, 'i').test(r.user || ''));
  return text(rows.slice(0, 40).map(r => `${r.id} | ${r.type} | ${r.user} | last ${r.last}`).join('\n') || 'no requestors');
});

server.registerTool('tracer_attach', {
  description: 'Attach the Tracer to one requestor and start capturing in the background. Then let the user click or run the rule (e.g. Infinity Authoring MCP run-data-page), then call tracer_detach. Without force: it fails if another Tracer is attached.',
  inputSchema: {
    requestor: z.string().describe('Requestor ID from tracer_list_requestors'),
    rulesets: z.array(z.string()).optional().describe('Trace only these rulesets (server-side, faster). Empty = all'),
    eventTypes: z.array(z.string()).optional().describe('Extra event types, default ["Data Pages"]'),
    values: z.boolean().optional().describe('Also read parameter and primary page values (slower). Default false'),
    force: z.boolean().optional().describe('Take over from another Tracer. Only when the user asks'),
  },
}, async ({ requestor, rulesets, eventTypes, values, force }) => {
  const p = await pegaPage(); await inject(p, 'remote-tracer.js', 'PT');
  if (T.id) await stopTrace(p);
  const r = await p.evaluate(([id, o]) => window.PT.attach(id, o), [requestor, { rulesets, eventTypes, force }]);
  if (!r.connect || !r.traceApp) {
    await p.evaluate(id => window.PT.detach(id), requestor).catch(() => {});
    return text(`ATTACH FAILED ${JSON.stringify(r)} - another Tracer may be attached, or the requestor is on another node`);
  }
  await p.evaluate(([id, o]) => window.PT.start(id, o), [requestor, { details: !!values }]);
  Object.assign(T, { id: requestor, rows: [], file: null, startedAt: Date.now() });
  return text(`TRACING ${requestor}${rulesets && rulesets.length ? ' rulesets ' + rulesets.join(',') : ' all rulesets'}${values ? ' + page values' : ''}. Call tracer_detach when done.`);
});

server.registerTool('tracer_poll', {
  description: 'While tracing: move captured events from the browser into memory and report counts (FAIL / exceptions so far). Use it for long traces every 10-30 s.',
  inputSchema: {},
}, async () => {
  if (!T.id) return text('not tracing');
  const p = await pegaPage();
  const ev = await p.evaluate(() => window.PT.drain());
  T.rows.push(...ev);
  const st = await p.evaluate(() => window.PT.status());
  const bad = T.rows.filter(r => /FAIL|Exception/i.test(r.status + r.type)).length;
  return text(`events ${T.rows.length} (+${ev.length}), FAIL/exception ${bad}, ${Math.round((Date.now() - T.startedAt) / 1000)} s, polls ${st.polls}, errors ${st.errors}`);
});

server.registerTool('tracer_detach', {
  description: 'Stop tracing, ALWAYS detach, save all events to a JSON file and return a short summary (call chain, errors, slowest). Ask more questions later with tracer_query.',
  inputSchema: { format: z.enum(['md', 'lines']).optional(), unmask: z.boolean().optional().describe('Show secrets. Only when the user asks') },
}, async ({ format, unmask }) => {
  if (!T.id && !T.rows.length) return text('not tracing');
  const p = await pegaPage();
  await stopTrace(p);
  T.file = writeRaw(path.join(CFG.out, `trace-${stamp()}.json`), T.rows);
  T.last = T.file;
  return text(`DETACHED. ${T.rows.length} events -> ${T.file}\n\n` + py('pega_tracer', ['--rows', T.file, '--format', format || 'md', ...(unmask ? ['--unmask'] : [])]) + unmaskNote(unmask));
});

server.registerTool('tracer_query', {
  description: 'Query a saved trace (last one by default, or a JSON / classic Tracer XML file) without new clicking. Examples: count per rule, only FAIL, slow steps, how a property changed.',
  inputSchema: {
    file: z.string().optional().describe('Saved trace JSON or classic Tracer "Save" XML'),
    type: z.string().optional().describe('Regex on event type, e.g. "Data Transform|Activity"'),
    rule: z.string().optional(), text: z.string().optional(), status: z.string().optional().describe('e.g. FAIL,WARN'),
    minMs: z.number().optional(), prop: z.string().optional().describe('Property regex: timeline of its values (needs values)'),
    count: z.string().optional().describe('Aggregate by: rule, ruleset, type, ...'),
    format: z.enum(['md', 'lines', 'json']).optional(), unmask: z.boolean().optional().describe('Show secrets. Only when the user asks'),
  },
}, async (a) => {
  const f = a.file || T.last;
  if (!f) return text('No trace yet. Use tracer_attach / tracer_detach, or pass file.');
  const args = [/\.xml$/i.test(f) ? '--file' : '--rows', f];
  flag(args, '--type', a.type); flag(args, '--rule', a.rule); flag(args, '--text', a.text); flag(args, '--status', a.status);
  flag(args, '--min-ms', a.minMs); flag(args, '--prop', a.prop); flag(args, '--count', a.count); flag(args, '--format', a.format || 'md'); flag(args, '--unmask', a.unmask);
  return text(py('pega_tracer', args) + unmaskNote(a.unmask));
});

server.registerTool('logs_fetch', {
  description: 'Read a Pega log file (same as Log Viewer) into a local file and return grouped ERROR / WARN problems with root cause. Needs the operator right to view logs.',
  inputSchema: {
    type: z.string().optional().describe('PEGA (default), ALERT, ALERTSECURITY, SECURITYEVENT, DATAFLOW, ...'),
    filter: z.string().optional().describe('Server-side text filter (faster for big logs)'),
    lines: z.number().optional(), unmask: z.boolean().optional().describe('Show secrets. Only when the user asks'),
  },
}, async ({ type, filter, lines, unmask }) => {
  const p = await pegaPage(); await inject(p, 'pega-logs.js', 'LV');
  const t = (type || 'PEGA').toUpperCase();
  const r = await p.evaluate(o => window.LV.get(o), { type: t, filter, lines });
  const f = path.join(CFG.out, `log-${t}-${stamp()}.json`);
  writeRaw(f, r);
  LOGS[t] = f;
  return text(`${t}: ${r.bytes} bytes in ${r.ms} ms -> ${f}\n\n` + py('pega_logs', ['--log', f, '--level', 'ERROR|WARN', '--top', '10', '--format', 'md', ...(unmask ? ['--unmask'] : [])]) + unmaskNote(unmask));
});

server.registerTool('logs_search', {
  description: 'Search / aggregate the last fetched log (or a file) without a new fetch: level, category, text regex, operator, app, time window, "only new since last call", overview per app / category / user.',
  inputSchema: {
    type: z.string().optional().describe('Which fetched log, default PEGA'), file: z.string().optional(),
    level: z.string().optional(), cat: z.string().optional(), text: z.string().optional(), user: z.string().optional(),
    requestor: z.string().optional(), app: z.string().optional(), since: z.string().optional().describe("'15m', '2h', 'HH:MM'"),
    until: z.string().optional(), onlyNew: z.boolean().optional(), by: z.string().optional().describe('app, cat, user, thread'),
    count: z.string().optional(), rows: z.number().optional(), stack: z.number().optional(), top: z.number().optional(), unmask: z.boolean().optional().describe('Show secrets. Only when the user asks'),
  },
}, async (a) => {
  const f = a.file || LOGS[(a.type || 'PEGA').toUpperCase()];
  if (!f) return text('No log fetched yet. Call logs_fetch first, or pass file.');
  const args = ['--log', f, '--format', 'md'];
  for (const [k, v] of Object.entries({ level: a.level, cat: a.cat, text: a.text, user: a.user, requestor: a.requestor, app: a.app,
    since: a.since, until: a.until, by: a.by, count: a.count, rows: a.rows, stack: a.stack, top: a.top })) flag(args, '--' + k, v);
  flag(args, '--new', a.onlyNew); flag(args, '--unmask', a.unmask);
  return text(py('pega_logs', args) + unmaskNote(a.unmask));
});

// ---------- clipboard (read-only, browser/pega-clipboard.js = CB) ----------
const SNAP = { list: [] }; // snapshots: {label, file}
const groupsFor = where => (where && !/user|system|linked/i.test(where) && /dp|thread|requestor|node/i.test(where) ? ['dp'] : undefined);
async function cb(fn, arg) {
  const p = await pegaPage(); await inject(p, 'pega-clipboard.js', 'CB');
  return p.evaluate(([f, a]) => window.CB[f](...a), [fn, arg]);
}
const save = (kind, data) => writeRaw(path.join(CFG.out, `clip-${kind}-${stamp()}-${Math.random().toString(36).slice(2, 6)}.json`), data);
const who = o => `requestor ${o.requestor || '(own pega-diag session)'} | thread ${o.thread || 'STANDARD'}`;
const reqDesc = 'Requestor ID (tracer_list_requestors). Empty = the own pega-diag browser session. A user who clicks in another browser has another BROWSER requestor';
const threadDesc = 'Thread, default STANDARD. Constellation portal pages: OpenPortal_<portal>. clipboard_pages lists the threads';

server.registerTool('clipboard_pages', {
  description: 'List the clipboard pages of a requestor: user pages, data pages per level (thread / requestor / node, with parameters), system pages. Read-only, ~1 s. Note: Constellation (DX API) case pages are NOT kept on the clipboard after a request - use tracer_attach with values for them.',
  inputSchema: { requestor: z.string().optional().describe(reqDesc), thread: z.string().optional().describe(threadDesc),
    filter: z.string().optional().describe('Regex on page name / class / params'), where: z.string().optional().describe('Regex on group/level: user, dp/thread, dp/requestor, dp/node, system') },
}, async ({ requestor, thread, filter, where }) => {
  const o = { requestor, thread, filter, groups: groupsFor(where) };
  const threads = await cb('threads', [requestor || '']);
  const r = await cb('pages', [o]);
  let list = r.pages;
  if (where) list = list.filter(x => new RegExp(where, 'i').test(x.group + (x.level ? '/' + x.level : '')));
  const rows = list.map(x => `| ${x.params || x.name} | ${x.cls || ''} | ${x.group}${x.level ? '/' + x.level : ''} |`);
  return text(`${who(o)} | threads: ${threads.join(', ')} | ${list.length} pages | ${r.ms} ms\n\n| Page | Class | Where |\n|---|---|---|\n${rows.join('\n')}`);
});

server.registerTool('clipboard_page', {
  description: 'Read one clipboard page with all values (flattened "path = value"). Name = page name, embedded path (pxRequestor.pxSecuritySnapshot) or a data page with params exactly as listed, e.g. D_Customer[ID:"C-1"]. Secrets are masked. Full JSON goes to a file.',
  inputSchema: { name: z.string(), requestor: z.string().optional().describe(reqDesc), thread: z.string().optional().describe(threadDesc),
    prop: z.string().optional().describe('Only properties whose path matches this regex'), unmask: z.boolean().optional().describe('Show secrets. Only when the user asks') },
}, async ({ name, requestor, thread, prop, unmask }) => {
  const r = await cb('page', [name, { requestor, thread }]);
  if (r.error) return text(`${name}: ${r.error} (${who({ requestor, thread })}). Use clipboard_pages to see the names.`);
  const f = save('page', r);
  const args = ['--dump', f, prop ? '--prop' : '--page', prop || '.'];
  if (unmask) args.push('--unmask');
  return text(`${who({ requestor, thread })} | ${r.name} | ${r.bytes} bytes | ${r.ms} ms -> ${f}\n\n` + py('pega_clipboard', args) + unmaskNote(unmask));
});

server.registerTool('clipboard_search', {
  description: 'Search ALL clipboard pages of a requestor at once (no clicking): where is a value (e.g. an ID), which page has a property, which data pages are loaded with which params. Reads every page (~3 s for ~100 pages), saves the dump to a file, returns "page [where] .path = value" lines. Like the Dev Studio Clipboard, reading a data page applies its refresh strategy (a stale DP can reload).',
  inputSchema: { query: z.string().optional().describe('Regex on property path OR value (and page names)'), prop: z.string().optional().describe('Regex on property path only'),
    value: z.string().optional().describe('Regex on value only'), pages: z.string().optional().describe('Limit to pages: regex on name / class / params (faster)'),
    where: z.string().optional().describe('Regex on group/level: user, dp/thread, dp/requestor, dp/node, system'),
    requestor: z.string().optional().describe(reqDesc), thread: z.string().optional().describe(threadDesc),
    unmask: z.boolean().optional(), max: z.number().optional().describe('Max result lines, default 100') },
}, async (a) => {
  if (!a.query && !a.prop && !a.value) return text('Give query, prop or value.');
  const d = await cb('dump', [{ requestor: a.requestor, thread: a.thread, filter: a.pages, groups: groupsFor(a.where) }]);
  const f = save('dump', d);
  const args = ['--dump', f, '--max', String(a.max || 100)];
  flag(args, '--find', a.query); flag(args, '--prop', a.prop); flag(args, '--value', a.value); flag(args, '--where', a.where); flag(args, '--unmask', a.unmask);
  return text(`${who(a)} | ${d.pages.length} pages, ${d.bytes} bytes, ${d.ms} ms${d.truncated ? ' (page limit reached - narrow with pages/where)' : ''} -> ${f}\n\n` + py('pega_clipboard', args) + unmaskNote(a.unmask));
});

server.registerTool('clipboard_snapshot', {
  description: 'Save a snapshot of the clipboard of a requestor (all pages, or a subset). Take one before and one after a click / rule run, then clipboard_diff.',
  inputSchema: { label: z.string().optional(), requestor: z.string().optional().describe(reqDesc), thread: z.string().optional().describe(threadDesc),
    pages: z.string().optional().describe('Regex on name / class / params'), where: z.string().optional() },
}, async (a) => {
  const d = await cb('dump', [{ requestor: a.requestor, thread: a.thread, filter: a.pages, groups: groupsFor(a.where) }]);
  const label = a.label || `snap${SNAP.list.length + 1}`;
  const f = save('snap-' + label.replace(/\W+/g, '_'), d);
  SNAP.list.push({ label, file: f, opts: a });
  return text(`SNAPSHOT ${label}: ${d.pages.length} pages, ${d.bytes} bytes, ${d.ms} ms -> ${f}\nSnapshots: ${SNAP.list.map(s => s.label).join(', ')}`);
});

server.registerTool('clipboard_diff', {
  description: 'What changed on the clipboard: pages added / removed and values changed (old -> new). Default: last snapshot vs. a new snapshot taken now with the same options.',
  inputSchema: { before: z.string().optional().describe('Snapshot label or file (default: last snapshot)'), after: z.string().optional().describe('Snapshot label or file (default: take a new one now)'),
    where: z.string().optional(), ignore: z.string().optional().describe('Regex on paths to skip. Default pzLoadTime$ (reading a data page applies its refresh strategy, so thread data pages often reload). "" = show all'), unmask: z.boolean().optional() },
}, async (a) => {
  const find = l => (l ? SNAP.list.find(s => s.label === l) || (fs.existsSync(l) ? { label: l, file: l } : null) : null);
  const before = a.before ? find(a.before) : SNAP.list[SNAP.list.length - 1];
  if (!before) return text('No snapshot. Call clipboard_snapshot first (before the click / rule run).');
  let after = find(a.after);
  if (!after) {
    const o = before.opts || {};
    const d = await cb('dump', [{ requestor: o.requestor, thread: o.thread, filter: o.pages, groups: groupsFor(o.where) }]);
    after = { label: `snap${SNAP.list.length + 1}`, file: save('snap-after', d), opts: o };
    SNAP.list.push(after);
  }
  const args = ['--dump', after.file, '--diff', before.file];
  flag(args, '--where', a.where); flag(args, '--ignore', a.ignore === undefined ? 'pzLoadTime$' : a.ignore); flag(args, '--unmask', a.unmask);
  return text(`DIFF ${before.label} -> ${after.label}\n\n` + py('pega_clipboard', args) + unmaskNote(a.unmask));
});

server.registerTool('pega_diag_status', {
  description: 'Show pega-diag state: browser, Pega tab, tracing, saved files, and the settings (file ~/.pega-diag/config.json: own mask lists, noUnmask, cleanupOnExit, maxAgeDays). To change a setting, edit that file; it is read at every call.',
  inputSchema: {},
}, async () => {
  const pages = ctx ? ctx.pages().map(p => p.url()).filter(isPega) : [];
  return text(JSON.stringify({ browser: ctx ? (CFG.cdp ? 'cdp ' + CFG.cdp : 'own profile ' + CFG.profile) : 'not started',
    pegaTabs: pages, tracing: T.id, events: T.rows.length, lastTrace: T.last, logs: LOGS, snapshots: SNAP.list.map(s => s.label + ' ' + s.file), out: CFG.out, rawFilesThisSession: FILES.size,
    settingsFile: configPath(), settings: settings(), oldFilesDeletedAtStart: OLD_DELETED,
    env: { PEGA_DIAG_MASK: env.PEGA_DIAG_MASK || '', PEGA_DIAG_MASK_PAGES: env.PEGA_DIAG_MASK_PAGES || '', PEGA_DIAG_MASK_VALUES: env.PEGA_DIAG_MASK_VALUES || '',
      PEGA_DIAG_NO_UNMASK: env.PEGA_DIAG_NO_UNMASK || '', PEGA_DIAG_CLEANUP: env.PEGA_DIAG_CLEANUP || '' },
    effective: (() => { try { const m = new Masker(); return { unmaskAllowed: !m.noUnmask, cleanupOnExit: cleanupOnExit() }; } catch (e) { return { error: e.message }; } })() }, null, 1));
});

server.registerTool('pega_diag_cleanup', {
  description: 'Delete the raw data files of pega-diag (saved traces, logs, clipboard dumps and snapshots). Raw files are NOT masked. Default: files of this session; all=true: every pega-diag file in the data folder.',
  inputSchema: { all: z.boolean().optional().describe('Delete all pega-diag files in the data folder, also from earlier sessions') },
}, async ({ all }) => {
  const n = cleanup(!!all);
  T.last = null; T.file = null; for (const k of Object.keys(LOGS)) delete LOGS[k]; SNAP.list.length = 0;
  return text(`DELETED ${n} files in ${CFG.out}${all ? ' (all pega-diag files)' : ' (this session)'}. Saved traces, logs and snapshots are gone; tracing state in memory is kept.`);
});

// Always detach on exit: an abandoned Tracer session locks the requestor for about an hour.
async function shutdown() {
  try { if (T.id && ctx) { const p = await pegaPage(); await stopTrace(p); } } catch (e) {}
  try { if (ctx && !CFG.cdp) await ctx.close(); } catch (e) {}
  if (cleanupOnExit()) cleanup(false);
  process.exit(0);
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown); process.stdin.on('close', shutdown);

await server.connect(new StdioServerTransport());
