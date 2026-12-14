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

  // =========================================================
  // Part 2: Popup Blacklist List Dialog (#blkListDialog)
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

  // Enable blacklist toggle to reveal sub-settings & list button
  await popup.evalJs(`(() => {
    const toggle = document.getElementById('blkEnabledToggle');
    if (toggle && !toggle.checked) {
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return Boolean(toggle?.checked);
  })()`);
  await sleep(150);

  // Test empty state open -> close lifecycle
  const emptyOpen = await popup.evalJs(`(() => {
    const btn = document.getElementById('blkViewListBtn');
    const dlg = document.getElementById('blkListDialog');
    btn?.click();
    return {
      open: Boolean(dlg?.open),
      countText: document.getElementById('blkDialogCount')?.textContent?.trim(),
      emptyText: document.querySelector('#blkDialogBody .bb-blk-empty')?.textContent?.trim() || '',
      searchHidden: Boolean(document.getElementById('blkDialogSearchWrap')?.hidden)
    };
  })()`);
  assert(emptyOpen.open === true, 'Clicking 黑名單列表 opens #blkListDialog');
  assert(emptyOpen.countText === '0', 'Empty dialog shows count 0');
  assert(emptyOpen.emptyText.includes('尚未偵測到'), 'Empty dialog renders friendly empty state');
  assert(emptyOpen.searchHidden === true, 'Search bar is hidden when list is empty');

  // Close empty dialog and sample post-close
  await popup.evalJs(`document.getElementById('blkDialogCloseBtn')?.click()`);
  await sleep(50);
  await sleep(150);
  const closedAfterEmpty = await popup.evalJs(`Boolean(document.getElementById('blkListDialog')?.open)`);
  assert(closedAfterEmpty === false, 'Close button cleanly closes #blkListDialog');

  // Seed realistic blocked cache entries (one with full metadata + one legacy entry + one ok entry)
  await popup.evalJs(`new Promise((resolve) => {
    const now = Date.now();
    chrome.storage.local.set({
      bb_blacklist_cache: {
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
  await sleep(200);

  // Open populated dialog and verify rendered details
  const populated = await popup.evalJs(`(() => {
    const btn = document.getElementById('blkViewListBtn');
    const btnText = btn?.textContent?.trim();
    btn?.click();
    const dlg = document.getElementById('blkListDialog');
    const items = Array.from(document.querySelectorAll('#blkDialogBody .bb-blk-item'));
    return {
      btnText,
      open: Boolean(dlg?.open),
      countText: document.getElementById('blkDialogCount')?.textContent?.trim(),
      searchHidden: Boolean(document.getElementById('blkDialogSearchWrap')?.hidden),
      itemCount: items.length,
      firstUid: items[0]?.querySelector('.bb-blk-item-uid')?.textContent?.trim(),
      firstNick: items[0]?.querySelector('.bb-blk-item-nick')?.textContent?.trim(),
      firstProfileHref: items[0]?.querySelector('.bb-blk-item-uid')?.getAttribute('href'),
      firstBoard: items[0]?.querySelector('.bb-blk-item-board')?.textContent?.trim(),
      firstLoc: items[0]?.querySelector('.bb-blk-item-loc')?.textContent?.trim(),
      firstSourceHref: items[0]?.querySelector('.bb-blk-item-link')?.getAttribute('href'),
      secondUid: items[1]?.querySelector('.bb-blk-item-uid')?.textContent?.trim(),
      secondLegacyText: items[1]?.querySelector('.bb-blk-item-legacy')?.textContent?.trim() || ''
    };
  })()`);

  assert(populated.btnText === '黑名單列表 (2)', `List button shows detected count (${populated.btnText})`);
  assert(populated.open === true && populated.itemCount === 2, 'Populated dialog lists only the 2 blocked users');
  assert(populated.searchHidden === false, 'Search input is visible when blocked entries exist');
  assert(
    populated.firstUid === 'AlessiaFan' && populated.firstNick === '測試黑單用戶',
    'Newest blocked user appears first with nickname and UID'
  );
  assert(
    populated.firstProfileHref === 'https://home.gamer.com.tw/AlessiaFan',
    'UID links to user Bahamut home page'
  );
  assert(
    populated.firstBoard === '場外休憩區' && populated.firstLoc === '784419 樓',
    'Board and floor location are displayed'
  );
  assert(
    populated.firstSourceHref?.includes('snA=5170434') && populated.firstSourceHref?.includes('#post_110499699'),
    'Source link points to exact detected post anchor'
  );
  assert(
    populated.secondUid === 'legacy_user' && populated.secondLegacyText.includes('舊版快取'),
    'Legacy blocked entry without location shows graceful fallback note'
  );

  await sleep(150);
  await popup.screenshot('harness/.artifacts/blk_list_dialog.png');

  // Test search filter
  const searchResult = await popup.evalJs(`(() => {
    const input = document.getElementById('blkDialogSearch');
    input.value = '股票串';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const matched = document.querySelectorAll('#blkDialogBody .bb-blk-item').length;
    input.value = '不存在的關鍵字';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const noMatchText = document.querySelector('#blkDialogBody .bb-blk-empty')?.textContent?.trim() || '';
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const restored = document.querySelectorAll('#blkDialogBody .bb-blk-item').length;
    return { matched, noMatchText, restored };
  })()`);
  assert(searchResult.matched === 1, 'Search filter narrows list by article title');
  assert(searchResult.noMatchText.includes('找不到符合'), 'Non-matching search shows no-match empty state');
  assert(searchResult.restored === 2, 'Clearing search restores full list');

  // Close via footer Done button and sample post-close
  await popup.evalJs(`document.getElementById('blkDialogDoneBtn')?.click()`);
  await sleep(150);
  await sleep(300);
  const finalClosed = await popup.evalJs(`Boolean(document.getElementById('blkListDialog')?.open)`);
  assert(finalClosed === false, 'Footer close button cleanly closes dialog');

  // Clean up test storage and close popup tab
  await popup.evalJs(`new Promise((resolve) => chrome.storage.local.set({ bb_blacklist_cache: {} }, () => resolve(true)))`);
  await cdp.send('Target.closeTarget', { targetId });

  return { ok: true, passedAssertions: assertions.length, assertions };
}
