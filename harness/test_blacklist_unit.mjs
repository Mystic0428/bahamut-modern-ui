#!/usr/bin/env node
/**
 * Unit tests for Better Baha Blacklist Detector core logic.
 * Runs cleanly in Node.js with zero external dependencies.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../src/blacklist-core.js');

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

console.log('=== Blacklist Core Unit Tests ===');

await test('parseShopResponse detects blocked when AR-myar6 account differs (case-insensitive)', () => {
  const html = '<div class="AR-myar6">帳號：OtherUser99</div>';
  assert.deepEqual(
    core.parseShopResponse(html, 'https://avatar1.gamer.com.tw/shop.php?reciver=target1&settype=2', 'target1'),
    { s: 'blocked' }
  );
});

await test('parseShopResponse detects ok when AR-myar6 account matches ignoring case', () => {
  const html = '<div class="AR-myar6">  帳號：TargetUser_1</div>';
  assert.deepEqual(
    core.parseShopResponse(html, 'https://avatar1.gamer.com.tw/shop.php?reciver=targetuser_1&settype=2', 'targetuser_1'),
    { s: 'ok' }
  );
});

await test('parseShopResponse detects unknown when redirected to login.php', () => {
  const html = '<html><body>Please login</body></html>';
  assert.deepEqual(
    core.parseShopResponse(html, 'https://user.gamer.com.tw/login.php?ref=shop', 'target1'),
    { s: 'unknown', reason: 'logged_out' }
  );
});

await test('parseShopResponse detects unknown when HTML contains login form', () => {
  const html = '<form method="post" action="https://user.gamer.com.tw/login.php"><input name="userid"></form>';
  assert.deepEqual(
    core.parseShopResponse(html, 'https://avatar1.gamer.com.tw/shop.php?reciver=target1&settype=2', 'target1'),
    { s: 'unknown', reason: 'logged_out' }
  );
});

await test('buildCacheEntry preserves first blocked timestamp f across expired re-checks', () => {
  const t1 = Date.UTC(2026, 9, 1, 10, 0, 0);
  const t2 = Date.UTC(2026, 9, 3, 12, 30, 0);
  const first = core.buildCacheEntry('blocked', null, t1);
  assert.deepEqual(first, { s: 'blocked', t: t1, f: t1 });

  const rechecked = core.buildCacheEntry('blocked', first, t2);
  assert.deepEqual(rechecked, { s: 'blocked', t: t2, f: t1 });

  const unblocked = core.buildCacheEntry('ok', rechecked, t2 + 1000);
  assert.deepEqual(unblocked, { s: 'ok', t: t2 + 1000 });
  assert.equal('f' in unblocked, false);
});

await test('isCacheValid respects cacheHours TTL', () => {
  const now = 1_700_000_000_000;
  const entry = { s: 'blocked', t: now - 23 * 3600 * 1000, f: now - 48 * 3600 * 1000 };
  assert.equal(core.isCacheValid(entry, 24, now), true);
  assert.equal(core.isCacheValid(entry, 12, now), false);
  assert.equal(core.isCacheValid({ s: 'unknown', t: now }, 24, now), false);
});

await test('normalizeSettings enforces defaults (enabled=false) and numeric whitelists', () => {
  const def = core.normalizeSettings(undefined);
  assert.deepEqual(def, {
    enabled: false,
    hideBlockedContent: true,
    autoBlockBack: true,
    cacheHours: 24,
    requestInterval: 1500,
    debug: false
  });

  const custom = core.normalizeSettings({
    enabled: true,
    hideBlockedContent: false,
    autoBlockBack: false,
    cacheHours: 999, // invalid -> fallback 24
    requestInterval: 100, // invalid -> fallback 1500
    debug: true
  });
  assert.deepEqual(custom, {
    enabled: true,
    hideBlockedContent: false,
    autoBlockBack: false,
    cacheHours: 24,
    requestInterval: 1500,
    debug: true
  });

  const validChoices = core.normalizeSettings({ cacheHours: '168', requestInterval: '5000' });
  assert.equal(validChoices.cacheHours, 168);
  assert.equal(validChoices.requestInterval, 5000);
});

await test('mergeCacheEntries merges legacy Tampermonkey cache preserving newest t and earliest f', () => {
  const existing = {
    alice: { s: 'blocked', t: 2000, f: 1800 },
    bob: { s: 'ok', t: 3000 }
  };
  const legacy = {
    Alice: { s: 'blocked', t: 1500, f: 1000 },
    Bob: { s: 'blocked', t: 2500, f: 2000 },
    Charlie: { s: 'blocked', t: 4000 },
    Invalid: { s: 'unknown', t: 5000 }
  };

  const merged = core.mergeCacheEntries(existing, legacy);
  assert.deepEqual(merged, {
    alice: { s: 'blocked', t: 2000, f: 1000 },
    bob: { s: 'ok', t: 3000 },
    charlie: { s: 'blocked', t: 4000, f: 4000 }
  });
});

await test('uidFromHref extracts user ID and ignores profile/invalid URLs', () => {
  assert.equal(core.uidFromHref('https://home.gamer.com.tw/ude_yubi'), 'ude_yubi');
  assert.equal(core.uidFromHref('https://home.gamer.com.tw/profile/index.php'), null);
  assert.equal(core.uidFromHref('https://user.gamer.com.tw/login.php'), null);
});

await test('formatBadgeText and formatBadgeTitle match v1.0.8 format', () => {
  const fMs = new Date(2026, 9, 2, 23, 28, 0).getTime();
  const tMs = new Date(2026, 9, 4, 8, 5, 0).getTime();
  const entry = { s: 'blocked', f: fMs, t: tMs };
  assert.equal(core.formatBadgeText(entry), '已偵測到將你黑單 · 2026/10/02 23:28');
  assert.equal(
    core.formatBadgeTitle(entry),
    '此使用者已將你加入黑名單\n首次偵測：2026/10/02 23:28\n最後確認：2026/10/04 08:05'
  );
});

await test('createSerialQueue enforces strict concurrency=1, deduplicates UIDs, and throttles interval', async () => {
  let virtualNow = 10000;
  const sleeps = [];
  let active = 0;
  let maxActive = 0;
  const order = [];

  const queue = core.createSerialQueue({
    getIntervalMs: () => 1500,
    now: () => virtualNow,
    sleep: async (ms) => {
      sleeps.push(ms);
      virtualNow += ms;
    }
  });

  const worker = async (uid) => {
    active++;
    maxActive = Math.max(maxActive, active);
    order.push(uid.toLowerCase());
    await new Promise((r) => setTimeout(r, 15));
    virtualNow += 50;
    active--;
    return { s: 'ok', uid };
  };

  const results = await Promise.all([
    queue.enqueue('UserA', worker),
    queue.enqueue('usera', worker), // deduped with UserA
    queue.enqueue('UserB', worker),
    queue.enqueue('UserC', worker)
  ]);

  assert.equal(maxActive, 1);
  assert.deepEqual(order, ['usera', 'userb', 'userc']);
  assert.equal(results[0], results[1]);
  assert.deepEqual(sleeps, [1500, 1500]);
});

if (process.exitCode) {
  console.error('\nUNIT TESTS FAILED');
  process.exit(1);
} else {
  console.log(`\nALL ${passed} UNIT TESTS PASSED`);
}
