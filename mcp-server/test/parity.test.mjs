// Parity check: the Node modules must print exactly what the Python CLIs (../src) print. Skipped without Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as tracer from '../lib/tracer.mjs';
import * as logs from '../lib/logs.mjs';
import * as clipboard from '../lib/clipboard.mjs';
import { dumpFiles } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', '..', 'src');
const FIX = path.join(HERE, '..', '..', 'test', 'fixtures');
const PY = process.env.PEGA_DIAG_PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
const hasPy = !spawnSync(PY, ['--version']).error && fs.existsSync(path.join(SRC, 'pega_tracer'));
const py = (mod, args) => {
  const r = spawnSync(PY, ['-m', mod, ...args], { cwd: SRC, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  return r.stdout.replace(/\r\n/g, '\n');
};

const XML = path.join(FIX, 'classic-trace.xml'), ROWS = path.join(FIX, 'trace-rows.json'), LOG = path.join(FIX, 'sample-pega.log');
// Tests never read the real settings file of the user.
process.env.PEGA_DIAG_CONFIG = path.join(os.tmpdir(), `pega-diag-test-no-config-${process.pid}.json`);
const SLOG = path.join(FIX, 'secrets.log'), SROWS = path.join(FIX, 'trace-secrets.json');
const CCFG = path.join(FIX, 'custom-config.json'), CLOG = path.join(FIX, 'custom-names.log'), CROWS = path.join(FIX, 'trace-custom.json');

test('parity with the Python CLIs', { skip: !hasPy && 'Python not found' }, () => {
  const { dir, a, b } = dumpFiles();
  const cases = [
    ['pega_tracer', tracer, ['--file', XML]],
    ['pega_tracer', tracer, ['--file', XML, '--format', 'json']],
    ['pega_tracer', tracer, ['--file', XML, '--text', 'C-1001', '--format', 'md']],
    ['pega_tracer', tracer, ['--file', XML, '--count', 'type']],
    ['pega_tracer', tracer, ['--file', XML, '--prop', 'Claim|Status']],
    ['pega_tracer', tracer, ['--rows', ROWS]],
    ['pega_tracer', tracer, ['--rows', ROWS, '--format', 'json', '--show-noise']],
    ['pega_tracer', tracer, ['--rows', ROWS, '--params', 'changed']],
    ['pega_tracer', tracer, ['--rows', ROWS, '--params', 'full', '--no-summary']],
    ['pega_tracer', tracer, ['--rows', ROWS, '--count', 'rule']],
    ['pega_tracer', tracer, ['--rows', ROWS, '--count', 'method:^(\\S+)']],
    ['pega_tracer', tracer, ['--rows', ROWS, '--status', 'FAIL,WARN', '--min-ms', '5', '--type', 'step|connect']],
    ['pega_tracer', tracer, ['--rows', ROWS, '--prop', 'city', '--rule', 'Set']],
    ['pega_logs', logs, ['--log', LOG]],
    ['pega_logs', logs, ['--log', LOG, '--level', 'ERROR|WARN', '--top', '10', '--format', 'md']],
    ['pega_logs', logs, ['--log', LOG, '--by', 'app']],
    ['pega_logs', logs, ['--log', LOG, '--by', 'cat', '--per', '1', '--top', '2']],
    ['pega_logs', logs, ['--log', LOG, '--count', 'sig']],
    ['pega_logs', logs, ['--log', LOG, '--count', 'root', '--top', '1']],
    ['pega_logs', logs, ['--log', LOG, '--count', 'cat:\\.(\\w+)$']],
    ['pega_logs', logs, ['--log', LOG, '--text', 'synthetic', '--rows', '3', '--stack', '2']],
    ['pega_logs', logs, ['--log', LOG, '--user', 'op1', '--requestor', 'HABCDEFGHIJKLMNOPQRSTUVWXYZ0123456', '--since', '2026-12-10 10:00:01']],
    ['pega_logs', logs, ['--log', LOG, '--app', 'Policy', '--format', 'json']],
    ['pega_logs', logs, ['--log', LOG, '--format', 'json', '--rows', '2']],
    ['pega_clipboard', clipboard, ['--dump', a]],
    ['pega_clipboard', clipboard, ['--dump', a, '--pages']],
    ['pega_clipboard', clipboard, ['--dump', a, '--pages', 'acme']],
    ['pega_clipboard', clipboard, ['--dump', a, '--page', '.']],
    ['pega_clipboard', clipboard, ['--dump', a, '--page', 'Cfg', '--unmask', '--format', 'json']],
    ['pega_clipboard', clipboard, ['--dump', a, '--find', 'c-1']],
    ['pega_clipboard', clipboard, ['--dump', a, '--prop', 'ID$', '--format', 'json']],
    ['pega_clipboard', clipboard, ['--dump', a, '--value', 'synthetic', '--max', '1']],
    ['pega_clipboard', clipboard, ['--dump', b, '--diff', a]],
    ['pega_clipboard', clipboard, ['--dump', b, '--diff', a, '--format', 'json', '--ignore', 'Status']],
    ['pega_clipboard', clipboard, ['--dump', b, '--diff', a, '--where', 'user']],
    ['pega_logs', logs, ['--log', SLOG, '--rows', '5', '--stack', '3']],
    ['pega_logs', logs, ['--log', SLOG, '--rows', '5', '--stack', '3', '--unmask']],
    ['pega_logs', logs, ['--log', SLOG, '--format', 'json']],
    ['pega_tracer', tracer, ['--rows', SROWS, '--prop', '.']],
    ['pega_tracer', tracer, ['--rows', SROWS, '--format', 'json']],
    ['pega_tracer', tracer, ['--rows', SROWS, '--params', 'full', '--unmask']],
  ];
  // same cases again with extra mask lists and NO_UNMASK from env
  const ENV = { PEGA_DIAG_MASK: '^user$|^Name$', PEGA_DIAG_MASK_VALUES: '[A-Z]{2}\\d{20}|\\S+@\\S+\\.invalid|MOCK\\d+', PEGA_DIAG_MASK_PAGES: '^pyWorkPage$', PEGA_DIAG_NO_UNMASK: '1' };
  const masked = cases.filter(c => c[2].includes(SLOG) || c[2].includes(SROWS) || c[2].includes(a) || c[2].includes(b));
  try {
    for (const [mod, js, args] of cases) assert.equal(js.main(args), py(mod, args), `${mod} ${args.join(' ')}`);
    Object.assign(process.env, ENV);
    try { for (const [mod, js, args] of masked) assert.equal(js.main(args), py(mod, args), `env ${mod} ${args.join(' ')}`); }
    finally { for (const k of Object.keys(ENV)) delete process.env[k]; }
    // own mask lists from a settings file (nonstandard names)
    const keep = process.env.PEGA_DIAG_CONFIG; process.env.PEGA_DIAG_CONFIG = CCFG;
    try {
      for (const [mod, js, args] of [...masked, ['pega_logs', logs, ['--log', CLOG, '--rows', '5', '--stack', '5', '--unmask']], ['pega_tracer', tracer, ['--rows', CROWS, '--prop', '.']], ['pega_tracer', tracer, ['--rows', CROWS, '--format', 'json']]])
        assert.equal(js.main(args), py(mod, args), `config ${mod} ${args.join(' ')}`);
    } finally { process.env.PEGA_DIAG_CONFIG = keep; }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});