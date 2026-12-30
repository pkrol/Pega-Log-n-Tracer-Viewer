// Offline tests: no Pega server. Uses the installed Edge (no browser download).
// Lab tests (real Tracer / logs) are manual: see INSTALL.md and the skill.
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'test/e2e',
  timeout: 30000,
  reporter: [['list']],
  use: { channel: process.env.PW_CHANNEL || 'msedge', headless: true, viewport: { width: 1400, height: 900 } },
});
