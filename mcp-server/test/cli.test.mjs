// Unit tests of the Node analysis modules (lib/tracer, lib/logs, lib/clipboard). Same cases as ../test/test_*.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tracer from '../lib/tracer.mjs';
import * as logs from '../lib/logs.mjs';
import * as clipboard from '../lib/clipboard.mjs';
import { dump, dumpFiles } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, '..', '..', 'test', 'fixtures');
const XML = path.join(FIX, 'classic-trace.xml');
const ROWS = path.join(FIX, 'trace-rows.json');
const LOG = path.join(FIX, 'sample-pega.log');
// Tests never read the real settings file of the user.
process.env.PEGA_DIAG_CONFIG = path.join(os.tmpdir(), `pega-diag-test-no-config-${process.pid}.json`);
const SLOG = path.join(FIX, 'secrets.log');
const CCFG = path.join(FIX, 'custom-config.json'), CLOG = path.join(FIX, 'custom-names.log'), CROWS = path.join(FIX, 'trace-custom.json');
const CUSTOM = /custom-pw-|custom-key-|custom-name-|DE00123456780000000001/;
const SROWS = path.join(FIX, 'trace-secrets.json');
const SECRETS = /synthPass1|synth-secret-2|synth-key-3|synth-token-4|synth-bearer-5|synth-token-6|synth-scope-7|eyJhbGci/;
// Run fn with extra env vars, then restore.
function withEnv(vars, fn) {
  const old = {}; for (const k of Object.keys(vars)) { old[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return fn(); } finally { for (const k of Object.keys(vars)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; }
}

test('tracer: classic XML sorted, status, ruleset, pages', () => {
  const rows = tracer.parseEvents(fs.readFileSync(XML, 'utf8'));
  assert.deepEqual(rows.map(r => r.seq), [1, 2, 3, 4]);
  assert.equal(rows[2].status, 'FAIL');
  assert.equal(rows[2].info, 'Synthetic failure for tests');
  assert.deepEqual(new Set(rows.map(r => r.ruleset)), new Set(['AcmeClaims']));
  assert.deepEqual(rows[0].params, { ClaimID: 'C-1001' });
  assert.equal(rows[2].primary.Status, 'Open');
  assert.equal(rows[2].primary['Betrefföffentlich'], 'ja', 'non-ASCII tag names');
  assert.deepEqual(tracer.parseEvents('<tracelog><TraceEvent></tracelog>'), [], 'invalid XML -> []');
});

test('tracer: CLI status filter, rows, count, prop', () => {
  const out = JSON.parse(tracer.main(['--file', XML, '--status', 'FAIL', '--format', 'json', '--no-summary']));
  assert.deepEqual(out.map(r => r.seq).sort(), [3, 4]);
  const md = tracer.main(['--rows', ROWS, '--format', 'md']);
  assert.match(md, /Events: 9\n/, 'duplicate seq dropped, Tracer thread hidden');
  assert.match(md, /- 6 \| Connect REST \| GetPolicy \| \[FAIL HTTP 500 synthetic\] \| 250 ms/);
  assert.match(tracer.main(['--rows', ROWS, '--count', 'ruleset']), /\| AcmeClaims \| 7 \| 280 \| 40\.0 \| 265 \|/);
  assert.match(tracer.main(['--rows', ROWS, '--prop', 'Status', '--no-summary']), /Primary\.Status = Open/);
});

test('logs: grouped errors with root cause, filters, by, count', () => {
  const md = logs.main(['--log', LOG, '--level', 'ERROR|WARN', '--format', 'md']);
  assert.match(md, /\| 1 \| 2 \| 10:00:00 \| 10:00:05 \| ERROR \| rnal\.mgmt\.Executable \| Synthetic NullPointer in OpenClaim '<V>' id <HEX> \| java\.lang\.NullPointerException: synthetic again \|/);
  assert.match(logs.main(['--log', LOG, '--text', 'D_AcmeCustomer', '--rows', '5']), /WARN  \(ngine\.ClassMap\) op2 Synthetic slow data page/);
  assert.match(logs.main(['--log', LOG, '--by', 'app']), /\| AcmeClaims:01\.01\.01 \| 5 \| 62% \| 2 \| 1 \|/);
  assert.match(logs.main(['--log', LOG, '--count', 'user']), /\| op1 \| 3 \|/);
  assert.equal(logs.parse(fs.readFileSync(LOG, 'utf8'))[1].requestor, 'HABCDEFGHIJKLMNOPQRSTUVWXYZ0123456');
});

test('clipboard: flatten 1-based, find, masking, diff, where', () => {
  const { dir, a, b } = dumpFiles();
  try {
    assert.ok([...clipboard.flatten(dump().pages[0].data)].some(([k, v]) => k === 'Orders(2).No' && v === 'MOCK500'));
    assert.match(clipboard.main(['--dump', a, '--find', 'MOCK500']), /D_AcmeCustomer\[ID:"C-1"\] \[dp\/requestor\] \.Orders\(2\)\.No = MOCK500/);
    const pg = clipboard.main(['--dump', a, '--page', 'Cfg|AccessTokenPage']);
    assert.match(pg, /\.ClientSecret = \*\*\*/);
    assert.match(pg, /\.pyAccessToken = \*\*\*/);
    assert.doesNotMatch(pg, /s3cr3t/);
    assert.match(clipboard.main(['--dump', a, '--page', 'Cfg', '--unmask']), /\.ClientSecret = s3cr3t/);
    const d = clipboard.main(['--dump', b, '--diff', a]);
    assert.match(d, /\+1 pages, -0 pages, 1 values changed/);
    assert.match(d, /\+ PAGE NewPage/);
    assert.match(d, /~ pyWorkPage \.pyStatusWork: Open -> Resolved-Completed/);
    const pages = dump().pages.map(p => ({ ...p, label: p.name }));
    assert.deepEqual(clipboard.find(pages, null, /s3cr3t/i), []);
    const w = clipboard.main(['--dump', a, '--where', 'dp/', '--pages']);
    assert.match(w, /D_AcmeCustomer/);
    assert.doesNotMatch(w, /pyWorkPage/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('masking: secrets in log text and trace values, --unmask, env lists, NO_UNMASK', () => {
  const log = logs.main(['--log', SLOG, '--rows', '5', '--stack', '3']);
  assert.doesNotMatch(log, SECRETS);
  assert.match(log, /password=\*\*\*/);
  assert.match(log, /<ClientSecret>\*\*\*<\/ClientSecret><Name>visible-name<\/Name>/);
  assert.match(log, /"apiKey":"\*\*\*","user":"visible-user"/);
  assert.match(logs.main(['--log', SLOG, '--rows', '5', '--stack', '3', '--unmask']), /password=synthPass1/);
  assert.equal(logs.main(['--log', SLOG, '--text', 'synthPass1']).trim(), 'No matching entries.', 'search runs on masked text');
  const tr = tracer.main(['--rows', SROWS, '--prop', '.']) + tracer.main(['--rows', SROWS, '--format', 'json']);
  assert.doesNotMatch(tr, SECRETS);
  assert.match(tr, /Param\.Mode = visible-mode/);
  assert.match(tr, /Primary\.Scope = \*\*\*/, 'all values of a secret page');
  assert.match(tracer.main(['--rows', SROWS, '--prop', '.', '--unmask']), /Param\.Password = synthPass1/);
  withEnv({ PEGA_DIAG_MASK: '^user$', PEGA_DIAG_MASK_VALUES: '[A-Z]{2}\\d{20}|\\S+@\\S+\\.invalid', PEGA_DIAG_MASK_PAGES: '^pyWorkPage$' }, () => {
    const l = logs.main(['--log', SLOG, '--rows', '5']);
    assert.match(l, /iban=\*\*\*/); assert.match(l, /"user":"\*\*\*"/); assert.doesNotMatch(l, /example\.invalid/);
    assert.match(tracer.main(['--rows', SROWS, '--prop', 'IBAN|Status']), /Primary\.IBAN = \*\*\*\n    Primary\.Status = \*\*\*|Primary\.Status = \*\*\*\n    Primary\.IBAN = \*\*\*/);
  });
  withEnv({ PEGA_DIAG_NO_UNMASK: '1' }, () => {
    assert.doesNotMatch(tracer.main(['--rows', SROWS, '--prop', '.', '--unmask']), SECRETS);
    assert.doesNotMatch(logs.main(['--log', SLOG, '--rows', '5', '--stack', '3', '--unmask']), SECRETS);
    const { dir, a } = dumpFiles();
    try { assert.doesNotMatch(clipboard.main(['--dump', a, '--page', 'Cfg', '--unmask']), /s3cr3t/); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test('settings file: own mask lists catch nonstandard names (log, trace, clipboard), noUnmask, broken file is an error', () => {
  withEnv({ PEGA_DIAG_CONFIG: CCFG }, () => {
    const log = logs.main(['--log', CLOG, '--rows', '5', '--stack', '5', '--unmask']);
    assert.doesNotMatch(log, CUSTOM);
    assert.match(log, /UserPW=\*\*\* Kennwort: \*\*\* mode=visible-mode/);
    assert.match(log, /x-api-auth: \*\*\*/);
    assert.match(log, /<SessionKey>\*\*\*<\/SessionKey><Branch>visible-branch<\/Branch>/);
    assert.match(log, /"userPw":"\*\*\*","city":"visible-city"/);
    const tr = tracer.main(['--rows', CROWS, '--prop', '.', '--unmask']);
    assert.doesNotMatch(tr, CUSTOM);
    assert.match(tr, /Param\.Branch = visible-branch/);
    assert.match(tr, /Primary\.Name = \*\*\*/, 'all values of page D_Partner*');
    assert.match(tr, /Primary\.Payout = to \*\*\* now/);
    const { dir, a } = dumpFiles();
    try { assert.doesNotMatch(clipboard.main(['--dump', a, '--page', 'Cfg', '--unmask']), /s3cr3t/, 'noUnmask from the file'); }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  const bad = path.join(os.tmpdir(), `pega-diag-bad-config-${process.pid}.json`);
  fs.writeFileSync(bad, '{ "mask": { "keys": ["Kennwort",] } }');
  try { withEnv({ PEGA_DIAG_CONFIG: bad }, () => assert.throws(() => logs.main(['--log', CLOG]), /is not valid JSON/)); }
  finally { fs.rmSync(bad, { force: true }); }
});
