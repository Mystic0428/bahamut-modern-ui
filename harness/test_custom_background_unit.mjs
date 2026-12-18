#!/usr/bin/env node
/**
 * Unit tests for Custom Background core logic.
 * Runs cleanly in Node.js with zero external dependencies.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../src/custom-background-core.js');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('=== Custom Background Core Unit Tests ===');

await test('normalizeSettings defaults to disabled with sane values', () => {
  assert.deepEqual(core.normalizeSettings(undefined), { enabled: false, tone: 'light', dim: 35, blur: 0, panel: 0 });
  assert.deepEqual(core.normalizeSettings('junk'), core.normalizeSettings({}));
});

await test('normalizeSettings clamps ranges and rejects unknown tones', () => {
  const s = core.normalizeSettings({ enabled: true, tone: 'neon', dim: 500, blur: -3, panel: 200 });
  assert.deepEqual(s, { enabled: true, tone: 'light', dim: 90, blur: 0, panel: 90 });
  assert.equal(core.normalizeSettings({ enabled: 'yes' }).enabled, false);
  assert.equal(core.normalizeSettings({ dim: '42.6' }).dim, 43);
  assert.equal(core.normalizeSettings({ blur: 'NaN' }).blur, 0);
  assert.equal(core.normalizeSettings({ tone: 'dark' }).tone, 'dark');
});

await test('isImageDataUrl accepts only base64 raster data URLs within the size cap', () => {
  assert.equal(core.isImageDataUrl('data:image/webp;base64,UklGRg=='), true);
  assert.equal(core.isImageDataUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
  for (const bad of [
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:text/html;base64,PGh0bWw+',
    'data:image/png;base64,abc")}body{color:red',
    'https://example.com/a.png',
    'javascript:alert(1)',
    `data:image/png;base64,${'A'.repeat(core.MAX_DATA_URL_LENGTH)}`,
    null
  ]) {
    assert.equal(core.isImageDataUrl(bad), false, String(bad).slice(0, 40));
  }
});

await test('sanitizeImageRecord drops invalid records and clamps metadata', () => {
  assert.equal(core.sanitizeImageRecord(null), null);
  assert.equal(core.sanitizeImageRecord({ dataUrl: 'https://x/a.png' }), null);
  const rec = core.sanitizeImageRecord({
    dataUrl: 'data:image/webp;base64,UklGRg==',
    name: 'x'.repeat(500),
    width: 99999,
    height: 0,
    time: 'abc'
  });
  assert.equal(rec.name.length, 200);
  assert.equal(rec.width, core.MAX_EDGE);
  assert.equal(rec.height, 1);
  assert.equal(rec.time, 0);
});

await test('fitSize keeps aspect ratio and never upscales', () => {
  assert.deepEqual(core.fitSize(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(core.fitSize(5120, 2880), { width: 2560, height: 1440 });
  assert.deepEqual(core.fitSize(1000, 4000), { width: 640, height: 2560 });
  assert.deepEqual(core.fitSize(0, 0), { width: 1, height: 1 });
});

await test('overlayColor maps tone and dim to rgba', () => {
  assert.equal(core.overlayColor({ tone: 'light', dim: 35 }), 'rgba(255, 255, 255, 0.35)');
  assert.equal(core.overlayColor({ tone: 'dark', dim: 60 }), 'rgba(0, 0, 0, 0.60)');
  assert.equal(core.overlayColor({ tone: 'dark', dim: 0 }), 'rgba(0, 0, 0, 0.00)');
});

await test('panelAlpha converts transparency percent to surface alpha', () => {
  assert.equal(core.panelAlpha({}), '1.00');
  assert.equal(core.panelAlpha({ panel: 40 }), '0.60');
  assert.equal(core.panelAlpha({ panel: 999 }), '0.10');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
