/**
 * E2E lifecycle verification script for v0.9.1 features:
 * 1. Related Reading ("延伸閱讀" .c-section__main.popular) restored & styled to match modern card UI
 * 2. Popup Blacklist List Dialog (#blkListDialog) — empty state, rich metadata + legacy entries,
 *    live search filter, links (profile & detected post), open/close lifecycle, and screenshots.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

class SessionClient {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.nextId = 1;
    this.pending = new Map();
    cdp.on('Target.receivedMessageFromTarget', (params) => {
      if (params.sessionId !== this.sessionId) return;
      const msg = JSON.parse(params.message);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.cdp
        .send('Target.sendMessageToTarget', {
          sessionId: this.sessionId,
          message: JSON.stringify({ id, method, params })
        })
        .catch(reject);
    });
  }
  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { return (${expression}); })()`,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  }
  async screenshot(relPath) {
    const outPath = path.resolve(ROOT, relPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const shot = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    return outPath;
  }
}

export async function run(ctx) {
  const { cdp, extensionId, evalJs, screenshot, sleep } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  // =========================================================
  // Part 1: Related Reading ("延伸閱讀") on live C.php
  // =========================================================
  if (await evalJs("location.pathname === '/C.php'")) {
    await checkRelatedReading(ctx, assert);
  }

  // =========================================================
  // Part 2: Popup Underlined Link (#blkDetectedLink) -> Page-Level Dialog (.bb-blk-list-backdrop)
  // =========================================================
  const popupUrl = `chrome-extension://${extensionId}/src/popup.html`;
  const { targetId } = await cdp.send('Target.createTarget', { url: popupUrl });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
  const popup = new SessionClient(cdp, sessionId);
  await popup.send('Page.enable');
  await popup.send('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 640,
    deviceScaleFactor: 2,
    mobile: false
  });
  await sleep(300);

  // Isolated account fixtures. These cookies do not authenticate a real session.
  const switchOwner = async id => {
    await evalJs(`document.cookie = 'BAHAID=${id}; path=/; Secure${id ? '' : '; Max-Age=0'}'`);
    await sleep(300);
  };
  await switchOwner('FixtureA');
  // On the board there is no detector, so enabling the UI cannot enqueue live queries.
  if (await evalJs("location.pathname === '/B.php'")) {
    await popup.evalJs("document.getElementById('blkEnabledToggle').click()");
  }
  // Seed owner-specific and unowned cache entries
  await popup.evalJs(`new Promise((resolve) => {
    // Test the list without initiating shop requests or blocking real authors.
    const now = Date.now();
    chrome.storage.local.set({
      bb_blacklist_cache: {
        unowned: { s: 'blocked', t: 100 },
        normal_user: { s: 'blocked', t: 100 },
        legacy_user: { s: 'blocked', t: 100, f: 50 }
      },
      'bb_blacklist_cache:fixtureb': { other: { s: 'blocked', t: now } },
      'bb_blacklist_cache:fixturea': {
        alessia_fan: {
          s: 'blocked',
          t: now,
          f: now - 3600 * 1000,
          u: 'AlessiaFan',
          n: '測試黑單用戶',
          w: {
            url: 'https://forum.gamer.com.tw/C.php?bsn=60076&snA=5170434&page=26148#post_110499699',
            title: '【討論】股票串 （不要雞動 這裡不是ptt股版',
            board: '場外休憩區',
            loc: '784419 樓'
          }
        },
        legacy_user: {
          s: 'blocked',
          t: now - 7200 * 1000,
          f: now - 86400 * 1000
        },
        normal_user: {
          s: 'ok',
          t: now
        }
      }
    }, () => resolve(true));
  })`);
  await sleep(250);

  const popupLinkCheck = await popup.evalJs(`(() => {
    const link = document.getElementById('blkDetectedLink');
    const oldBtn = document.getElementById('blkViewListBtn');
    const cs = link ? getComputedStyle(link) : null;
    link?.scrollIntoView({ behavior: 'instant', block: 'center' });
    return {
      hasOldBtn: Boolean(oldBtn),
      hasLink: Boolean(link),
      linkText: link?.textContent?.trim(),
      hasDetectedClass: Boolean(link?.classList.contains('has-detected')),
      textDecoration: cs?.textDecorationLine || cs?.textDecoration || ''
    };
  })()`);
  assert(popupLinkCheck.hasOldBtn === false, 'Extra 黑名單列表 button is removed from popup');
  assert(popupLinkCheck.hasLink && popupLinkCheck.linkText === '偵測到 2 人', `Underlined link renders (${popupLinkCheck.linkText})`);
  assert(popupLinkCheck.hasDetectedClass === true, 'Detected count link highlights when > 0');
  assert(popupLinkCheck.textDecoration.includes('underline'), `Detected link is underlined (${popupLinkCheck.textDecoration})`);

  await popup.screenshot('harness/.artifacts/popup_blk_link.png');

  // Trigger page-level dialog on the C.php tab via the exact chrome.tabs.sendMessage contract
  const sendRes = await popup.evalJs(`new Promise((resolve) => {
    chrome.tabs.query({ url: 'https://forum.gamer.com.tw/*' }, (tabs) => {
      const target = tabs?.[0];
      if (!target?.id) return resolve({ ok: false, reason: 'no-baha-tab' });
      chrome.tabs.sendMessage(target.id, { type: 'bb:open-blk-list-dialog' }, (res) => {
        resolve({ ok: Boolean(res?.ok), err: chrome.runtime.lastError?.message || null });
      });
    });
  })`);
  assert(sendRes.ok === true, 'Popup message opens page-level blacklist dialog on Bahamut tab');

  await sleep(300);

  // Verify the spacious page-level dialog rendered on C.php
  const pageDialog = await evalJs(`(() => {
    const backdrop = document.querySelector('.bb-blk-list-backdrop');
    const card = backdrop?.querySelector('.bb-blk-list-card');
    const items = Array.from(backdrop?.querySelectorAll('.bb-blk-list-item') || []);
    const rect = card ? card.getBoundingClientRect() : null;
    return {
      open: Boolean(backdrop?.classList.contains('bb-open')),
      cardW: rect ? Math.round(rect.width) : 0,
      cardH: rect ? Math.round(rect.height) : 0,
      countText: backdrop?.querySelector('.bb-blk-list-count')?.textContent?.trim(),
      itemCount: items.length,
      firstNick: items[0]?.querySelector('.bb-blk-list-nick')?.textContent?.trim(),
      firstUid: items[0]?.querySelector('.bb-blk-list-uid')?.textContent?.trim(),
      firstProfileHref: items[0]?.querySelector('.bb-blk-list-uid')?.getAttribute('href'),
      firstBoard: items[0]?.querySelector('.bb-blk-list-board')?.textContent?.trim(),
      firstLoc: items[0]?.querySelector('.bb-blk-list-loc')?.textContent?.trim(),
      firstSourceHref: items[0]?.querySelector('.bb-blk-list-link')?.getAttribute('href'),
      secondUid: items[1]?.querySelector('.bb-blk-list-uid')?.textContent?.trim(),
      secondLegacy: items[1]?.querySelector('.bb-blk-list-legacy')?.textContent?.trim() || ''
    };
  })()`);

  assert(pageDialog.open === true, 'Page-level .bb-blk-list-backdrop opens on C.php');
  assert(pageDialog.cardW >= 600, `Page-level dialog is spacious (${pageDialog.cardW}px wide)`);
  assert(pageDialog.countText === '2' && pageDialog.itemCount === 2, 'Page-level dialog lists 2 blocked users');
  assert(
    pageDialog.firstNick === '測試黑單用戶' && pageDialog.firstUid === 'AlessiaFan',
    'Page-level dialog displays nickname and UID'
  );
  assert(
    pageDialog.firstProfileHref === 'https://home.gamer.com.tw/AlessiaFan',
    'UID links to Bahamut home page'
  );
  assert(
    pageDialog.firstBoard === '場外休憩區' && !pageDialog.firstLoc,
    'Only the board is displayed alongside the thread'
  );
  assert(
    pageDialog.firstSourceHref === 'https://forum.gamer.com.tw/C.php?bsn=60076&snA=5170434',
    'Source link opens the thread without a page or anchor'
  );
  assert(
    pageDialog.secondUid === 'legacy_user' && pageDialog.secondLegacy.includes('舊版快取'),
    'Legacy blocked entry shows fallback note'
  );

  await screenshot('harness/.artifacts/page_blk_list_dialog.png');

  // Test live search filtering inside page-level dialog
  const searchResult = await evalJs(`(() => {
    const input = document.querySelector('.bb-blk-list-search');
    input.value = '股票串';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const matched = document.querySelectorAll('.bb-blk-list-item').length;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const restored = document.querySelectorAll('.bb-blk-list-item').length;
    return { matched, restored };
  })()`);
  assert(searchResult.matched === 1 && searchResult.restored === 2, 'Page-level search filter works cleanly');

  await switchOwner('FixtureB');
  assert(await evalJs("!document.querySelector('.bb-blk-list-backdrop.bb-open, .bb-blk-list-item')"),
    'Switching accounts removes the previous dialog contents');
  const count = () => popup.evalJs("document.getElementById('blkTotalCount').textContent");
  assert(await count() === '1', 'Only B cache is visible');
  const stale = await popup.evalJs("chrome.runtime.sendMessage({type:'bb:blk-clear-cache', owner:'fixturea'})");
  assert(!stale.ok, 'Stale clear requests rejected');
  const clearPoint = await popup.evalJs(`(() => {
    const btn = document.getElementById('blkClearCacheBtn');
    btn.scrollIntoView({block: 'center'});
    const r = btn.getBoundingClientRect();
    return {x: r.left + r.width / 2, y: r.top + r.height / 2};
  })()`);
  if (clearPoint.x && clearPoint.y) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await popup.send('Input.dispatchMouseEvent', {type, ...clearPoint, button: 'left', clickCount: 1});
    }
  } else {
    await popup.evalJs("document.getElementById('blkClearCacheBtn').click()");
  }
  await sleep(300);
  assert(await count() === '0', 'B cache cleared');
  await switchOwner('');
  assert(await popup.evalJs("document.getElementById('blkDetectedLink').disabled") && await count() === '0',
    'Logged out users cannot view unowned records');
  assert(await popup.evalJs('blkRecovery.hidden'), 'No recovery when logged out');
  await switchOwner('FixtureA');
  assert(await count() === '3', 'A cache survives B clear and logout');
  await popup.evalJs("chrome.tabs.query({url:'https://forum.gamer.com.tw/*'}).then(([tab]) => chrome.tabs.sendMessage(tab.id,{type:'bb:open-blk-list-dialog'}))");
  await sleep(250);
  assert(await evalJs("document.querySelectorAll('.bb-blk-list-item').length === 2"), 'A list restored');
  if (await evalJs("location.pathname === '/B.php'")) {
    const click = async id => {
      const point = await popup.evalJs(`(() => {
        const el = document.getElementById('${id}');
        el.scrollIntoView({block:'center'});
        const r = el.getBoundingClientRect();
        return r.width && r.height && r.right <= innerWidth && {x:r.x+r.width/2, y:r.y+r.height/2};
      })()`);
      assert(point, id + ' fits the popup');
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await popup.send('Input.dispatchMouseEvent', {type, ...point, button:'left', clickCount:1});
      }
    };
    const snapshot = () => popup.evalJs("chrome.storage.local.get(null)");
    const before = await snapshot();
    assert(await popup.evalJs("!blkRecovery.hidden && /3.*3/.test(blkRecoverySummary.textContent)"), 'Old counts visible');
    await click('blkReview');
    await popup.screenshot('harness/.artifacts/recovery-confirm.png');
    await click('blkCancel');
    for (const ms of [50, 100, 250, 1100]) {
      await sleep(ms);
      assert(await popup.evalJs("blkImport.hidden && !blkReview.hidden") && await count() === '3', 'Cancel leaves A unchanged');
    }
    await click('blkReview');
    await switchOwner('FixtureB');
    const sendImport = owner => popup.evalJs(`chrome.runtime.sendMessage({type:'bb:blk-import-shared',owner:'${owner}'})`);
    assert(await popup.evalJs('blkImport.hidden') && !(await sendImport('fixturea')).ok, 'Switch invalidates confirmation');
    await switchOwner('FixtureA');
    await click('blkReview');
    await click('blkImport');
    await sleep(400);
    const after = await snapshot();
    const a = after['bb_blacklist_cache:fixturea'];
    assert(await count() === '4' && a.unowned.t === 100 && a.normal_user.s === 'ok' &&
      a.legacy_user.f === 50 && a.legacy_user.t === before['bb_blacklist_cache:fixturea'].legacy_user.t,
      'Only missing records and earlier dates imported');
    assert(JSON.stringify(before.bb_blacklist_cache) === JSON.stringify(after.bb_blacklist_cache), 'Backup preserved');
    await popup.screenshot('harness/.artifacts/recovery-result.png');
    assert(!(await sendImport('fixturea')).ok, 'Repeated import rejected');
    await switchOwner('FixtureB');
    assert(await popup.evalJs('blkRecovery.hidden') && !(await sendImport('fixtureb')).ok && await count() === '0',
      'Backup cannot be reassigned to another account');
    await switchOwner('FixtureA');
    await popup.evalJs("chrome.tabs.query({url:'https://forum.gamer.com.tw/*'}).then(([tab]) => chrome.tabs.sendMessage(tab.id,{type:'bb:open-blk-list-dialog'}))");
    await sleep(250);
    assert(await evalJs("document.querySelectorAll('.bb-blk-list-item').length === 3"), 'Restored users visible');
  }
  await cdp.send('Target.closeTarget', { targetId });

  // Close page-level dialog and sample post-close
  await ctx.realClick('.bb-blk-list-close');
  await sleep(150);
  await sleep(300);
  const closed = await evalJs(`Boolean(document.querySelector('.bb-blk-list-backdrop.bb-open'))`);
  assert(closed === false, 'Closing page-level dialog removes .bb-open cleanly');

  return { ok: true, passedAssertions: assertions.length, assertions };
}

async function checkRelatedReading({ evalJs, sleep, screenshot }, assert) {
  const popularCheck = await evalJs(`(() => {
    const popular = document.querySelector('.main-container__center .c-section__main.popular');
    const postCard = document.querySelector('.main-container__center section.c-section.bb-x-card > .c-section__main.c-post');
    const bottomPager = document.querySelector('.bb-pager-bar.bb-pager-bottom');
    if (!popular || !postCard) {
      return { hasPopular: Boolean(popular), hasPostCard: Boolean(postCard) };
    }
    popular.scrollIntoView({ behavior: 'instant', block: 'center' });
    const pr = popular.getBoundingClientRect();
    const cr = postCard.getBoundingClientRect();
    const pcs = getComputedStyle(popular);
    const row = popular.querySelector('.row');
    const rowCs = row ? getComputedStyle(row) : null;
    const items = Array.from(popular.querySelectorAll('.popular__item'));
    const visibleItems = items.filter((it) => {
      const r = it.getBoundingClientRect();
      return r.width > 80 && r.height > 80;
    });
    const belowPager = bottomPager
      ? Boolean(bottomPager.compareDocumentPosition(popular) & Node.DOCUMENT_POSITION_FOLLOWING)
      : true;

    return {
      hasPopular: true,
      hasPostCard: true,
      popularW: Math.round(pr.width),
      popularH: Math.round(pr.height),
      postCardW: Math.round(cr.width),
      widthDiff: Math.abs(Math.round(pr.width) - Math.round(cr.width)),
      radius: pcs.borderRadius,
      gridDisplay: rowCs?.display || '',
      itemCount: items.length,
      visibleItemCount: visibleItems.length,
      belowPager
    };
  })()`);

  assert(popularCheck.hasPopular, 'Related reading (.c-section__main.popular) is present and visible');
  assert(popularCheck.popularH > 150, `Related reading has non-zero height (${popularCheck.popularH}px)`);
  assert(
    popularCheck.widthDiff <= 2,
    `Related reading width (${popularCheck.popularW}px) aligns with post card (${popularCheck.postCardW}px)`
  );
  assert(popularCheck.radius === '12px', `Related reading uses 12px card radius (${popularCheck.radius})`);
  assert(popularCheck.gridDisplay === 'grid', `Related reading uses CSS grid (${popularCheck.gridDisplay})`);
  assert(
    popularCheck.itemCount > 0 && popularCheck.visibleItemCount === popularCheck.itemCount,
    `All ${popularCheck.itemCount} related reading items are rendered visibly`
  );
  assert(popularCheck.belowPager, 'Related reading is positioned below the bottom auto-pager bar');

  // Wait briefly for lazyloaded thumbnails inside related reading before screenshot
  await sleep(450);
  await screenshot('harness/.artifacts/related_reading.png');
}
