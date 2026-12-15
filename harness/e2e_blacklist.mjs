/**
 * Dedicated E2E lifecycle verification script for Better Baha Blacklist Detector.
 * Used with: node harness/gate.mjs --url "<real C.php>" --strict --e2e-script harness/e2e_blacklist.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function evalOnTarget(cdp, sessionId, expression) {
  const res = await cdp.send('Target.sendMessageToTarget', {
    sessionId,
    message: JSON.stringify({
      id: Math.floor(Math.random() * 1e9),
      method: 'Runtime.evaluate',
      params: {
        expression: `(async () => { return (${expression}); })()`,
        awaitPromise: true,
        returnByValue: true
      }
    })
  });
  return res;
}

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
      this.cdp.send('Target.sendMessageToTarget', {
        sessionId: this.sessionId,
        message: JSON.stringify({ id, method, params })
      }).catch(reject);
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

  // 1. Verify zero shop.php requests on logged-out C.php page
  const shopRequests = await evalJs(`(() => {
    const entries = performance.getEntriesByType('resource') || [];
    return entries.filter((e) => e.name.includes('avatar1.gamer.com.tw/shop.php')).length;
  })()`);
  assert(shopRequests === 0, 'Zero shop.php requests on initial logged-out page');

  // Identify real floor author and a distinct real comment author on the live page
  const pageActors = await evalJs(`(() => {
    const sections = Array.from(document.querySelectorAll('section.c-section[id^="post_"]'));
    let floorInfo = null;
    let replyInfo = null;
    for (const s of sections) {
      const uid = s.querySelector('.c-post__header__author a.userid')?.textContent?.trim()
        || s.querySelector('.bb-x-header .bb-x-handle')?.textContent?.trim() || '';
      if (!floorInfo && uid && s.querySelector('.bb-x-header .bb-x-author-line')) {
        floorInfo = { sectionId: s.id, uid };
      }
      if (!replyInfo) {
        const replies = Array.from(s.querySelectorAll('.c-reply__item'));
        for (const r of replies) {
          const a = r.querySelector('a.reply-content__user');
          const m = (a?.href || '').match(/home\\.gamer\\.com\\.tw\\/([A-Za-z0-9_]+)/i);
          if (m && m[1] && m[1].toLowerCase() !== uid.toLowerCase()) {
            replyInfo = {
              replyId: r.id,
              parentSectionId: s.id,
              parentFloorUid: uid,
              uid: m[1]
            };
            break;
          }
        }
      }
    }
    return { floorInfo, replyInfo };
  })()`);
  assert(Boolean(pageActors?.floorInfo?.uid), `Found live floor author (${pageActors?.floorInfo?.uid})`);
  assert(Boolean(pageActors?.replyInfo?.uid), `Found distinct live commenter (${pageActors?.replyInfo?.uid})`);

  // 2. Open extension popup in a new target to verify Popup UI, settings persistence, dark/light modes, and storage sync
  const popupUrl = `chrome-extension://${extensionId}/src/popup.html`;
  const { targetId: popupTargetId } = await cdp.send('Target.createTarget', { url: popupUrl });
  const { sessionId: popupSessionId } = await cdp.send('Target.attachToTarget', {
    targetId: popupTargetId,
    flatten: false
  });
  const popup = new SessionClient(cdp, popupSessionId);
  await popup.send('Page.enable');
  await popup.send('Runtime.enable');
  await popup.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }]
  });
  await popup.send('Emulation.setDeviceMetricsOverride', {
    width: 344,
    height: 680,
    deviceScaleFactor: 2,
    mobile: false
  });
  await sleep(500);

  // Check default popup state (collapsed, enabled=false)
  const defaultPopupState = await popup.evalJs(`(() => ({
    versionText: document.getElementById('versionPill')?.textContent?.trim(),
    blkEnabled: document.getElementById('blkEnabledToggle')?.checked,
    subHidden: document.getElementById('blkSubSettings')?.hidden,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    bodyHeight: document.body.scrollHeight
  }))()`);
  assert(defaultPopupState.blkEnabled === false, 'Blacklist detector defaults to disabled (false)');
  assert(defaultPopupState.subHidden === true, 'Blacklist sub-settings are collapsed by default');
  assert(defaultPopupState.overflow === false, 'Popup has no horizontal overflow (collapsed)');

  await popup.send('Emulation.setDeviceMetricsOverride', {
    width: 344,
    height: Math.max(480, defaultPopupState.bodyHeight + 12),
    deviceScaleFactor: 2,
    mobile: false
  });
  await sleep(150);
  await popup.screenshot('harness/.artifacts/popup_light_collapsed.png');

  // Toggle blacklist enabled ON via click, verify expansion & persistence
  await popup.evalJs(`(() => {
    const el = document.getElementById('blkEnabledToggle');
    el.click();
    return true;
  })()`);
  await sleep(250);

  const expandedState = await popup.evalJs(`(() => ({
    blkEnabled: document.getElementById('blkEnabledToggle')?.checked,
    subHidden: document.getElementById('blkSubSettings')?.hidden,
    hideChecked: document.getElementById('blkHideToggle')?.checked,
    autoBlockChecked: document.getElementById('blkAutoBlockToggle')?.checked,
    cacheHours: document.getElementById('blkCacheHoursSelect')?.value,
    interval: document.getElementById('blkIntervalSelect')?.value,
    debugChecked: document.getElementById('blkDebugToggle')?.checked,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    bodyHeight: document.body.scrollHeight
  }))()`);
  assert(expandedState.blkEnabled === true, 'Blacklist toggle turns ON');
  assert(expandedState.subHidden === false, 'Blacklist sub-settings expand when enabled');
  assert(expandedState.hideChecked === true, 'hideBlockedContent defaults to true');
  assert(expandedState.autoBlockChecked === true, 'autoBlockBack defaults to true');
  assert(expandedState.cacheHours === '24', 'cacheHours defaults to 24');
  assert(expandedState.interval === '1500', 'requestInterval defaults to 1500');
  assert(expandedState.debugChecked === false, 'debug defaults to false');
  assert(expandedState.overflow === false, 'Popup has no horizontal overflow (expanded)');

  await popup.send('Emulation.setDeviceMetricsOverride', {
    width: 344,
    height: Math.max(600, expandedState.bodyHeight + 12),
    deviceScaleFactor: 2,
    mobile: false
  });
  await sleep(150);
  await popup.screenshot('harness/.artifacts/popup_light_expanded.png');

  // Dark mode screenshot of expanded popup
  await popup.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }]
  });
  await sleep(200);
  await popup.screenshot('harness/.artifacts/popup_dark_expanded.png');
  await popup.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }]
  });

  // Change select values and reload popup to verify persistence
  await popup.evalJs(`(() => {
    const ch = document.getElementById('blkCacheHoursSelect');
    ch.value = '72';
    ch.dispatchEvent(new Event('change', { bubbles: true }));
    const iv = document.getElementById('blkIntervalSelect');
    iv.value = '3000';
    iv.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(200);
  await popup.send('Page.reload');
  await sleep(450);

  const persistedState = await popup.evalJs(`(() => ({
    blkEnabled: document.getElementById('blkEnabledToggle')?.checked,
    cacheHours: document.getElementById('blkCacheHoursSelect')?.value,
    interval: document.getElementById('blkIntervalSelect')?.value
  }))()`);
  assert(persistedState.blkEnabled === true, 'Popup enabled state persisted after reload');
  assert(persistedState.cacheHours === '72', 'Popup cacheHours=72 persisted after reload');
  assert(persistedState.interval === '3000', 'Popup requestInterval=3000 persisted after reload');

  // 3. Test live reactivity on C.php page via chrome.storage.onChanged (no page reload!)
  const now = Date.now();
  const firstDetected = now - 3600 * 1000;
  const floorKey = pageActors.floorInfo.uid.toLowerCase();
  const replyKey = pageActors.replyInfo.uid.toLowerCase();

  await popup.evalJs(`(async () => {
    await chrome.storage.local.set({
      'bb_blacklist_cache:fixturea': {
        ${JSON.stringify(floorKey)}: { s: 'blocked', t: ${now}, f: ${firstDetected} },
        ${JSON.stringify(replyKey)}: { s: 'blocked', t: ${now}, f: ${firstDetected} }
      }
    });
    await chrome.storage.sync.set({
      bb_blacklist_settings: {
        enabled: true,
        hideBlockedContent: false,
        autoBlockBack: false,
        cacheHours: 24,
        requestInterval: 1500,
        debug: false
      }
    });
    return true;
  })()`);
  await sleep(350);

  await evalJs("document.cookie = 'BAHAID=FixtureA; path=/; Secure'");
  await sleep(350);
  const visibleBadgeCheck = await evalJs(`(() => {
    const floorEl = document.getElementById(${JSON.stringify(pageActors.floorInfo.sectionId)});
    const replyEl = document.getElementById(${JSON.stringify(pageActors.replyInfo.replyId)});
    const replyParentFloor = document.getElementById(${JSON.stringify(pageActors.replyInfo.parentSectionId)});
    const floorCornerBadges = floorEl ? floorEl.querySelectorAll('.bb-x-header > .bb-blk-corner') : [];
    const floorAvatarBadges = floorEl ? floorEl.querySelectorAll('.bb-x-avatar-wrap > .bb-blk-avatar-badge') : [];
    const replyAvatarBadges = replyEl ? replyEl.querySelectorAll('.bb-blk-avatar-badge') : [];
    const parentFloorOwnBadges =
      replyParentFloor && replyParentFloor.id !== floorEl?.id
        ? replyParentFloor.querySelectorAll('.bb-x-header .bb-blk-badge')
        : [];
    return {
      floorCornerCount: floorCornerBadges.length,
      floorAvatarCount: floorAvatarBadges.length,
      floorBadgeText: floorCornerBadges[0]?.textContent?.trim() || '',
      floorBadgeTooltip: floorCornerBadges[0]?.dataset?.bbBlkTooltip || '',
      floorHidden: floorEl?.classList.contains('bb-blk-hidden') ?? null,
      replyBadgeCount: replyAvatarBadges.length,
      replyBadgeTooltip: replyAvatarBadges[0]?.dataset?.bbBlkTooltip || '',
      replyHidden: replyEl?.classList.contains('bb-blk-hidden') ?? null,
      parentFloorMisbadged: parentFloorOwnBadges.length
    };
  })()`);

  assert(visibleBadgeCheck.floorCornerCount === 1, 'Floor author has exactly 1 top-right corner badge');
  assert(visibleBadgeCheck.floorAvatarCount === 1, 'Floor author avatar has exactly 1 icon badge');
  assert(
    visibleBadgeCheck.floorBadgeText === '偵測到黑單',
    `Floor corner badge text formatted properly (${visibleBadgeCheck.floorBadgeText})`
  );
  assert(
    visibleBadgeCheck.floorBadgeTooltip.includes('首次偵測：') && visibleBadgeCheck.floorBadgeTooltip.includes('最後確認：'),
    'Floor badge tooltip contains first and last confirmed timestamps'
  );
  assert(visibleBadgeCheck.floorHidden === false, 'Floor is visible when hideBlockedContent=false');
  assert(visibleBadgeCheck.replyBadgeCount === 1, 'Commenter avatar has exactly 1 icon badge');
  assert(
    visibleBadgeCheck.replyBadgeTooltip.includes('首次偵測：') && visibleBadgeCheck.replyBadgeTooltip.includes('最後確認：'),
    'Commenter avatar badge tooltip contains first and last confirmed timestamps'
  );
  assert(visibleBadgeCheck.replyHidden === false, 'Comment is visible when hideBlockedContent=false');
  assert(visibleBadgeCheck.parentFloorMisbadged === 0, 'Blocked commenter does NOT mis-badge parent floor author');

  // Capture visual audit screenshots of floor badge & comment badge in Light and Dark mode
  await evalJs(`(() => {
    document.getElementById(${JSON.stringify(pageActors.floorInfo.sectionId)})?.scrollIntoView({ behavior: 'instant', block: 'start' });
    window.scrollBy(0, -80);
    return true;
  })()`);
  await sleep(200);
  await screenshot('harness/.artifacts/article_floor_badge_light.png');

  await evalJs(`(() => {
    document.getElementById(${JSON.stringify(pageActors.replyInfo.replyId)})?.scrollIntoView({ behavior: 'instant', block: 'center' });
    return true;
  })()`);
  await sleep(200);
  await screenshot('harness/.artifacts/article_reply_badge_light.png');

  // Switch page to Bahamut dark theme for visual audit
  await evalJs(`(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.getElementById(${JSON.stringify(pageActors.floorInfo.sectionId)})?.scrollIntoView({ behavior: 'instant', block: 'start' });
    window.scrollBy(0, -80);
    return true;
  })()`);
  await sleep(200);
  await screenshot('harness/.artifacts/article_floor_badge_dark.png');
  await evalJs(`(() => { document.documentElement.removeAttribute('data-theme'); return true; })()`);

  // 4. Toggle hideBlockedContent=true -> verify reversible CSS hiding without DOM removal
  await popup.evalJs(`(async () => {
    await chrome.storage.sync.set({
      bb_blacklist_settings: {
        enabled: true,
        hideBlockedContent: true,
        autoBlockBack: false,
        cacheHours: 24,
        requestInterval: 1500,
        debug: false
      }
    });
    return true;
  })()`);
  await sleep(250);

  const hiddenCheck = await evalJs(`(() => {
    const floorEl = document.getElementById(${JSON.stringify(pageActors.floorInfo.sectionId)});
    const replyEl = document.getElementById(${JSON.stringify(pageActors.replyInfo.replyId)});
    const replyParentFloor = document.getElementById(${JSON.stringify(pageActors.replyInfo.parentSectionId)});
    return {
      floorConnected: Boolean(floorEl?.isConnected),
      floorDisplay: floorEl ? getComputedStyle(floorEl).display : null,
      replyConnected: Boolean(replyEl?.isConnected),
      replyDisplay: replyEl ? getComputedStyle(replyEl).display : null,
      parentFloorStillVisible:
        replyParentFloor && replyParentFloor.id !== floorEl?.id
          ? getComputedStyle(replyParentFloor).display !== 'none'
          : true
    };
  })()`);
  assert(hiddenCheck.floorConnected && hiddenCheck.floorDisplay === 'none', 'Blocked floor hidden via CSS without DOM removal');
  assert(hiddenCheck.replyConnected && hiddenCheck.replyDisplay === 'none', 'Blocked reply hidden via CSS without DOM removal');
  assert(hiddenCheck.parentFloorStillVisible, 'Parent floor of blocked commenter remains visible');

  // 5. Toggle hideBlockedContent=false -> verify instant restore with badges intact
  await popup.evalJs(`(async () => {
    await chrome.storage.sync.set({
      bb_blacklist_settings: {
        enabled: true,
        hideBlockedContent: false,
        autoBlockBack: false,
        cacheHours: 24,
        requestInterval: 1500,
        debug: false
      }
    });
    return true;
  })()`);
  await sleep(250);

  const restoredCheck = await evalJs(`(() => {
    const floorEl = document.getElementById(${JSON.stringify(pageActors.floorInfo.sectionId)});
    const replyEl = document.getElementById(${JSON.stringify(pageActors.replyInfo.replyId)});
    return {
      floorDisplay: floorEl ? getComputedStyle(floorEl).display : null,
      replyDisplay: replyEl ? getComputedStyle(replyEl).display : null,
      floorBadgeStillThere: Boolean(floorEl?.querySelector('.bb-x-header > .bb-blk-corner')),
      replyBadgeStillThere: Boolean(replyEl?.querySelector('.bb-blk-avatar-badge'))
    };
  })()`);
  assert(restoredCheck.floorDisplay !== 'none' && restoredCheck.floorBadgeStillThere, 'Floor restored with badge intact');
  assert(restoredCheck.replyDisplay !== 'none' && restoredCheck.replyBadgeStillThere, 'Reply restored with badge intact');

  // 6. Test Clear Cache button inside Popup -> inline feedback + immediate cleanup on page
  const clearResult = await popup.evalJs(`(async () => {
    const countBefore = document.getElementById('blkCacheCount')?.textContent;
    document.getElementById('blkClearCacheBtn').click();
    await new Promise((r) => setTimeout(r, 250));
    return {
      countBefore,
      countAfter: document.getElementById('blkCacheCount')?.textContent,
      statusText: document.getElementById('blkCacheStatus')?.textContent
    };
  })()`);
  assert(
    clearResult.countBefore === '已快取 2 人（偵測到 2 人）',
    `Cache count showed 2 total / 2 blocked before clear (${clearResult.countBefore})`
  );
  assert(
    clearResult.countAfter === '已快取 0 人（偵測到 0 人）',
    `Cache count reset to 0 after clear (${clearResult.countAfter})`
  );
  assert(clearResult.statusText === '已清除', `Inline clear feedback displayed (${clearResult.statusText})`);

  await sleep(200);
  const afterClearBadges = await evalJs(`document.querySelectorAll('.bb-blk-badge').length`);
  assert(afterClearBadges === 0, 'Clearing cache immediately removes badges on open page');

  // 7. Test master switch bb_enabled=false unregisters ALL content scripts (including blacklist)
  const masterOffResult = await popup.evalJs(`(async () => {
    await new Promise((resolve) => chrome.runtime.sendMessage({ type: 'bb:set-enabled', enabled: false }, resolve));
    const scriptsOff = await chrome.scripting.getRegisteredContentScripts();
    await new Promise((resolve) => chrome.runtime.sendMessage({ type: 'bb:set-enabled', enabled: true }, resolve));
    const scriptsOn = await chrome.scripting.getRegisteredContentScripts();
    return {
      offCount: scriptsOff.length,
      onIds: scriptsOn.map((s) => s.id)
    };
  })()`);
  assert(masterOffResult.offCount === 0, 'Disabling bb_enabled unregisters all content scripts including blacklist');
  assert(
    masterOffResult.onIds.includes('bb-blacklist-js') && masterOffResult.onIds.includes('bb-blacklist-css'),
    'Re-enabling bb_enabled registers bb-blacklist-js and bb-blacklist-css'
  );

  // Close popup target
  await cdp.send('Target.closeTarget', { targetId: popupTargetId });

  return { ok: true, passedAssertions: assertions.length, assertions };
}
