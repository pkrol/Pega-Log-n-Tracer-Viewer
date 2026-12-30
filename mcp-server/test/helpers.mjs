// Synthetic test data shared by cli.test.mjs and parity.test.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Synthetic dump in the CB.dump format (same as test/test_clipboard.py; no lab or client data).
export function dump(status = 'Open', extra = false) {
  const pages = [
    { name: 'D_AcmeCustomer', page: 'D_AcmeCustomer_pa123pz', cls: 'Acme-Data-Customer', group: 'dp', level: 'requestor',
      params: 'D_AcmeCustomer[ID:"C-1"]', bytes: 200,
      data: { pxObjClass: 'Acme-Data-Customer', ID: 'C-1', Name: 'Synthetic Ltd', Orders: [{ No: 'O-1' }, { No: 'MOCK500' }] } },
    { name: 'pyWorkPage', page: 'pyWorkPage', cls: 'Acme-Work-Claim', group: 'user', bytes: 120,
      data: { pxObjClass: 'Acme-Work-Claim', pyStatusWork: status, Customer: { ID: 'C-1' } } },
    { name: 'AccessTokenPage', page: 'AccessTokenPage', cls: 'Data-Admin-Security-OAuth2-AccessToken', group: 'user',
      data: { pyAccessToken: 'abc', pxObjClass: 'Data-Admin-Security-OAuth2-AccessToken' } },
    { name: 'Cfg', page: 'Cfg', cls: 'Acme-Cfg', group: 'user', data: { ClientSecret: 's3cr3t', Url: 'https://x' } },
  ];
  if (extra) pages.push({ name: 'NewPage', page: 'NewPage', cls: 'Acme-Tmp', group: 'user', data: { A: '1' } });
  return { requestor: 'HSYNTHETIC', thread: 'STANDARD', ms: 10, pages };
}
export function dumpFiles() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pega-diag-cli-'));
  const a = path.join(dir, 'a.json'), b = path.join(dir, 'b.json');
  fs.writeFileSync(a, JSON.stringify(dump()));
  fs.writeFileSync(b, JSON.stringify(dump('Resolved-Completed', true)));
  return { dir, a, b };
}
