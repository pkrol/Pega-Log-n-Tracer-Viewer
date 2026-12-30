// Tracer Lens offline demo (synthetic data): render, details, Open / Save, My rulesets memory.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..', '..');
const DEMO = 'file:///' + path.join(ROOT, 'prototype', 'tracer-lens-demo.html').replace(/\\/g, '/');
const XML = path.join(ROOT, 'test', 'fixtures', 'classic-trace.xml');

let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(DEMO);
  await expect(page.locator('#tree .n').first()).toBeVisible();
});
test.afterEach(() => expect(errors).toEqual([]));

test('demo has only synthetic datasets and each one renders a tree', async ({ page }) => {
  const names = await page.locator('#ds option').allInnerTexts();
  expect(names.length).toBe(3);
  for (const n of names) {
    expect(n).toContain('synthetic');
    await page.selectOption('#ds', { label: n });
    await expect(page.locator('#stats')).toContainText(/\d+ ev . \d+ nodes . \d+ mine/);
  }
  const html = fs.readFileSync(path.join(ROOT, 'prototype', 'tracer-lens-demo.html'), 'utf8');
  expect(html).not.toMatch(/lab-\d{5}|pegalabs\.io/i);
  // Extra private words to check (comma-separated), e.g. your app or project names
  for (const w of (process.env.PLNTV_FORBIDDEN || '').split(',').filter(Boolean)) expect(html).not.toContain(w);
});

test('FAIL step is marked and Problems only keeps it', async ({ page }) => {
  await page.selectOption('#ds', { label: 'Same Data Page with FAIL on step 2 (synthetic)' });
  await expect(page.locator('#tree .FAIL')).toHaveCount(1);
  await page.locator('#prob').check();
  await expect(page.locator('#tree .FAIL')).toHaveCount(1);
});

test('details panel shows parameter page and primary page', async ({ page }) => {
  await page.selectOption('#ds', { label: 'D_AcmePolicyByID with page values (synthetic)' });
  await page.locator('#tree .n.mine').last().click();
  await expect(page.locator('#side')).toContainText(/parameter page/i);
  await expect(page.locator('#side')).toContainText('PolicyID');
  await expect(page.locator('#side')).toContainText(/primary page/i);
});

test('Save downloads JSON and Open loads it back', async ({ page }, info) => {
  await page.selectOption('#ds', { label: 'D_AcmePolicyByID with page values (synthetic)' });
  const before = await page.locator('#stats').innerText();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
  expect(dl.suggestedFilename()).toMatch(/_\d{8}-\d{4}\.json$/);
  const file = info.outputPath('saved.json');
  await dl.saveAs(file);
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).length).toBe(15);
  await page.selectOption('#ds', { index: 0 });
  await page.locator('#fileIn').setInputFiles(file);
  await expect(page.locator('#stats')).toHaveText(before);
});

test('Open reads a classic Tracer XML file and suggests My rulesets', async ({ page }) => {
  await page.locator('#fileIn').setInputFiles(XML);
  await expect(page.locator('#stats')).toContainText('4 ev');
  await expect(page.locator('#tree .FAIL').first()).toBeVisible();
  await expect(page.locator('#mine')).toHaveValue(/AcmeClaims/);
  await page.locator('#tree .n').first().click();
  await expect(page.locator('#side')).toContainText('C-1001');
});

test('My rulesets typed by the user is remembered after reload', async ({ page }) => {
  await page.locator('#mine').fill('^MyApp|_Branch_');
  await page.locator('#mine').dispatchEvent('change');
  await page.reload();
  await expect(page.locator('#mine')).toHaveValue('^MyApp|_Branch_');
});
test('no own code in the trace: hint, clear platform button, Expand all shows platform calls', async ({ page }) => {
  await page.locator('#mine').fill('NoSuchRuleset'); await page.locator('#mine').press('Tab');
  const hint = page.locator('#tree .hint');
  await expect(hint).toContainText('No steps from My rulesets');
  await expect(page.locator('#tree .stub').first()).toContainText(/Show \d+ platform call/);
  await page.locator('#exp').click();
  await expect(page.locator('#tree .stub')).toHaveCount(0);
  await expect(page.locator('#tree .n').first()).toBeVisible();
  await page.locator('#col').click();
  await expect(page.locator('#tree .stub').first()).toBeVisible();
  await hint.getByText('Show all calls').click();
  await expect(page.locator('#tree .stub')).toHaveCount(0);
  await page.locator('#col').click();
  await page.locator('#tree .hint').getByText('Use the rulesets of this trace').click();
  await expect(page.locator('#tree .hint')).toHaveCount(0);
  await expect(page.locator('#tree .n.mine').first()).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('ptl.mine'));
});
