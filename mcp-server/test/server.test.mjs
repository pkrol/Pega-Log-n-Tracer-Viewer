// End-to-end test of the pega-diag MCP server over stdio against the fake Pega (headless Edge, temp profile).
// Run: cd mcp-server; npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { start, CLIP } from './fake-pega.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('pega-diag: open, list, attach, detach (always), query, logs', { timeout: 120000 }, async () => {
  const pega = await start();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pega-diag-test-'));
  // settings file: own mask name + delete raw files older than 1 day at start
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ mask: { keys: ['Kennwort'] }, maxAgeDays: 1 }));
  fs.mkdirSync(path.join(tmp, 'out'));
  const old = path.join(tmp, 'out', 'trace-20200101-000000.json');
  fs.writeFileSync(old, '[]'); fs.utimesSync(old, new Date(2020, 0, 1), new Date(2020, 0, 1));
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(HERE, '..', 'server.mjs')],
    env: { ...process.env, PEGA_URL: pega.url, PEGA_DIAG_HEADLESS: '1', PEGA_DIAG_PROFILE: path.join(tmp, 'profile'), PEGA_DIAG_OUT: path.join(tmp, 'out'), PEGA_DIAG_NO_UNMASK: '1', PEGA_DIAG_CONFIG: path.join(tmp, 'config.json') } }));
  const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;
  try {
    const tools = (await client.listTools()).tools.map(t => t.name);
    for (const t of ['pega_open', 'tracer_list_requestors', 'tracer_attach', 'tracer_poll', 'tracer_detach', 'tracer_query', 'logs_fetch', 'logs_search',
      'clipboard_pages', 'clipboard_page', 'clipboard_search', 'clipboard_snapshot', 'clipboard_diff', 'pega_diag_cleanup'])
      assert.ok(tools.includes(t), t);

    assert.match(await call('pega_open'), /^READY/);
    assert.match(await call('tracer_list_requestors'), new RegExp(pega.REQ + ' \\| BROWSER \\| op1'));
    assert.match(await call('tracer_attach', { requestor: pega.REQ, rulesets: ['AcmeClaims'] }), /^TRACING/);
    await new Promise(r => setTimeout(r, 1500));
    assert.match(await call('tracer_poll'), /events 4/);
    const det = await call('tracer_detach');
    assert.match(det, /DETACHED\. 4 events/);
    assert.match(det, /Events: 4/);
    assert.match(det, /Synthetic failure/);
    assert.equal(pega.state.detached, 1, 'detach must be sent');
    assert.ok(!pega.state.log.some(l => /ForceDisconnect=Y&pzCommandSession/.test(l)), 'attach must not force');
    assert.match(await call('tracer_query', { count: 'rule' }), /ValidateClaim/);

    const logs = await call('logs_fetch');
    assert.match(logs, /Synthetic NullPointer/);
    assert.match(await call('logs_search', { text: 'D_AcmeCustomer', rows: 5 }), /Synthetic slow data page/);
    assert.doesNotMatch(logs, /synthPass1/, 'log secrets masked');
    assert.doesNotMatch(logs, /custom-pw-9/, 'own mask name from the settings file');
    assert.match(await call('pega_diag_status'), /"oldFilesDeletedAtStart": 1/);
    assert.ok(!fs.existsSync(old), 'old raw file deleted (maxAgeDays)');
    const um = await call('logs_search', { text: 'login', rows: 5, unmask: true });
    assert.match(um, /password=\*\*\*/);
    assert.match(um, /unmask ignored: noUnmask in the settings file or PEGA_DIAG_NO_UNMASK=1/);

    // clipboard: tree, one page (DP with params -> internal name), search over all pages, masking, other requestor, diff
    const pages = await call('clipboard_pages');
    assert.match(pages, /threads: STANDARD \|/, 'own tool thread PTCLIP is hidden');
    assert.match(pages, /\| D_AcmeCustomer\[ID:"C-1"\] \| Acme-Data \| dp\/requestor \|/);
    assert.match(pages, /\| pxRequestor \| Code-Pega-Requestor \| system \|/);
    assert.match(await call('clipboard_page', { name: 'D_AcmeCustomer[ID:"C-1"]' }), /\.Orders\(2\)\.No = MOCK500/);
    const s = await call('clipboard_search', { query: 'MOCK500|synthetic-secret' });
    assert.match(s, /D_AcmeCustomer\[ID:"C-1"\] \[dp\/requestor\] \.Orders\(2\)\.No = MOCK500/);
    assert.doesNotMatch(s, /synthetic-secret/, 'secrets masked');
    assert.match(await call('clipboard_page', { name: 'pyWorkPage', requestor: pega.REQ }), /pyStatusWork = Pending/);
    assert.equal(pega.state.sel, '', 'selection reset to own requestor after every call');
    assert.match(await call('clipboard_snapshot', { label: 'before' }), /SNAPSHOT before: 4 pages/);
    CLIP[''].pyWorkPage.pyStatusWork = 'Resolved-Completed';
    assert.match(await call('clipboard_diff'), /~ pyWorkPage \.pyStatusWork: Open -> Resolved-Completed/);
    const out = path.join(tmp, 'out');
    assert.ok(fs.readdirSync(out).length >= 5, 'raw files written');
    assert.match(await call('pega_diag_cleanup'), /^DELETED \d+ files/);
    assert.deepEqual(fs.readdirSync(out), [], 'raw files deleted');
  } finally {
    await client.close();
    pega.srv.close();
  }
});
