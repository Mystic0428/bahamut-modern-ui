/**
 * v0.9.3 E2E Verification Script for B.php (https://forum.gamer.com.tw/B.php?bsn=60030):
 * 1. Requirement 2: Verifies B.php CLS space reservations (.global-container flow-root,
 *    #BH-menu-path 40px, #BH-slave Now! chatroom slot without double spacing) + RWD check.
 * 2. Requirement 1: Pre-writes custom bb_unread_wall_pill_pos_v1 to chrome.storage.local,
 *    reloads B.php with an early document_start watcher sampling MutationObserver + rAF +
 *    50ms / 150ms / 400ms / 1500ms intervals to prove the floating notification pill NEVER
 *    flashes visible at default top:96px right:20px and appears directly at saved coords.
 * 3. Requirement 3: Verifies NO injection into .BH-menu-forumA-right.dropList.
 */

class TabSessionClient {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.nextId = 1;
    this.pending = new Map();
    this._onMessage = (params) => {
      if (params.sessionId !== this.sessionId) return;
      const msg = JSON.parse(params.message);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      }
    };
    cdp.on('Target.receivedMessageFromTarget', this._onMessage);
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
}

export async function run(ctx) {
  const { cdp, extensionId, evalJs, screenshot, sleep } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  // -------------------------------------------------------
  // 1. Verify B.php CLS reservations & exact native geometry
  // -------------------------------------------------------
  const layoutInfo = await evalJs(`(() => {
    const gc = document.querySelector('.global-container');
    const bodyRect = document.body.getBoundingClientRect();
    const navRect = document.querySelector('nav.main-nav')?.getBoundingClientRect();
    const menuPath = document.getElementById('BH-menu-path');
    const menuRect = menuPath?.getBoundingClientRect();
    const mainRowRect = document.querySelector('main.main-container__row')?.getBoundingClientRect();
    const nowTitle = document.querySelector('#BH-slave .now-b-title');
    const nowChat = document.querySelector('#BH-slave .now_chatroom-container');
    const qaBox = document.querySelector('#BH-slave .BH-rbox.BH-qabox1');
    const shifts = window.__bbHarness?.shifts || [];
    const cls = Number((window.__bbHarness?.cls || 0).toFixed(5));
    return {
      cls,
      shiftNodes: shifts.flatMap((s) => (s.sources || []).map((src) => src.node)),
      gcDisplay: gc ? getComputedStyle(gc).display : null,
      bodyY: Math.round(bodyRect.y),
      navH: navRect ? Math.round(navRect.height) : 0,
      menuY: menuRect ? Math.round(menuRect.y) : -1,
      menuH: menuRect ? Math.round(menuRect.height) : 0,
      mainRowY: mainRowRect ? Math.round(mainRowRect.y) : -1,
      nowTitleH: nowTitle ? Math.round(nowTitle.getBoundingClientRect().height) : -1,
      nowChatH: nowChat ? Math.round(nowChat.getBoundingClientRect().height) : 0,
      qaBoxY: qaBox ? Math.round(qaBox.getBoundingClientRect().y) : -1,
      injectedMenuItems: document.querySelectorAll('.BH-menu-forumA-right.dropList [data-bimg-history]').length
    };
  })()`);

  assert(layoutInfo.cls < 0.01, `B.php CLS is strictly below 0.01 (got ${layoutInfo.cls})`);
  assert(
    !layoutInfo.shiftNodes.includes('BODY') && !layoutInfo.shiftNodes.includes('MAIN.main-container__row'),
    `B.php eliminated BODY and MAIN.main-container__row shifts (shiftNodes=${JSON.stringify(layoutInfo.shiftNodes)})`
  );
  assert(layoutInfo.gcDisplay === 'flow-root', `.global-container uses display: flow-root (${layoutInfo.gcDisplay})`);
  assert(layoutInfo.bodyY === 0 && layoutInfo.navH === 44, `body pinned at y=0 under 44px nav (bodyY=${layoutInfo.bodyY}, navH=${layoutInfo.navH})`);
  assert(layoutInfo.menuY === 44 && layoutInfo.menuH === 40 && layoutInfo.mainRowY === 84, `Exact native header geometry preserved (menuY=${layoutInfo.menuY}, menuH=${layoutInfo.menuH}, mainRowY=${layoutInfo.mainRowY})`);
  if (layoutInfo.nowChatH > 0) {
    assert(layoutInfo.nowTitleH === 0, `No double spacing once .now_chatroom-container mounts (nowTitleH=${layoutInfo.nowTitleH}, nowChatH=${layoutInfo.nowChatH})`);
  }
  assert(layoutInfo.injectedMenuItems === 0, 'No image uploader entry injected into .BH-menu-forumA-right.dropList');

  // Quick RWD check at 700px width (confirm our bpage.css keeps header stacking intact without double spacing)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(180);
  const rwdInfo = await evalJs(`({
    bodyY: Math.round(document.body.getBoundingClientRect().y),
    menuY: Math.round(document.getElementById('BH-menu-path')?.getBoundingClientRect()?.y ?? -1),
    menuH: Math.round(document.getElementById('BH-menu-path')?.getBoundingClientRect()?.height ?? 0),
    mainRowY: Math.round(document.querySelector('main.main-container__row')?.getBoundingClientRect()?.y ?? -1)
  })`);
  assert(
    rwdInfo.bodyY === 0 && rwdInfo.menuY === 44 && rwdInfo.menuH >= 40 && rwdInfo.mainRowY >= 84,
    `B.php RWD 700px preserves header & nav stacking without collapse (${JSON.stringify(rwdInfo)})`
  );
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(150);

  // -------------------------------------------------------
  // 2. Requirement 1: Pre-write custom pill position & verify ZERO default-position flash on reload
  // -------------------------------------------------------
  const savedTargetPos = { anchorX: 'left', offsetX: 320, top: 240 };

  const { targetId: popupTargetId } = await cdp.send('Target.createTarget', {
    url: `chrome-extension://${extensionId}/src/popup.html`
  });
  const { sessionId: popupSessionId } = await cdp.send('Target.attachToTarget', {
    targetId: popupTargetId,
    flatten: false
  });
  const popupTab = new TabSessionClient(cdp, popupSessionId);
  await popupTab.send('Runtime.enable');
  await sleep(300);
  await popupTab.evalJs(`new Promise((resolve) => {
    chrome.storage.local.set({ bb_unread_wall_pill_pos_v1: ${JSON.stringify(savedTargetPos)} }, () => resolve(true));
  })`);
  await cdp.send('Target.closeTarget', { targetId: popupTargetId });

  // Install an early document_start observer BEFORE reload that:
  // (a) mounts an unread badge immediately when .main-nav appears (maximizing race pressure!),
  // (b) records every single visible observation of .bb-unread-wall-pill via MutationObserver + rAF + timed snapshots.
  const EARLY_PILL_WATCHER = `
    (() => {
      const log = [];
      let badgeInjected = false;
      window.__bbPillFlashWatch = { log, violations: [] };

      function sample(source) {
        const pill = document.querySelector('.bb-unread-wall-pill');
        if (!pill) return;
        const cs = getComputedStyle(pill);
        const r = pill.getBoundingClientRect();
        const isVisible = pill.classList.contains('bb-visible') || (cs.visibility === 'visible' && parseFloat(cs.opacity) > 0.01);
        const entry = {
          t: Math.round(performance.now()),
          source,
          hasVisibleClass: pill.classList.contains('bb-visible'),
          opacity: Number(parseFloat(cs.opacity).toFixed(3)),
          visibility: cs.visibility,
          left: Math.round(r.left),
          top: Math.round(r.top),
          w: Math.round(r.width),
          h: Math.round(r.height),
          isVisible
        };
        log.push(entry);
        // Violation if visible near default top-right (left > 900 or top < 140) instead of saved (320, 240)
        if (isVisible && (Math.abs(entry.left - 320) > 12 || Math.abs(entry.top - 240) > 12)) {
          window.__bbPillFlashWatch.violations.push(entry);
        }
      }

      function ensureUnreadBadge() {
        const nav = document.querySelector('.main-nav');
        if (!nav) return;
        let badge = nav.querySelector('.tool__icon.icon-notice ~ .notification-badge');
        if (!badge) {
          const btn = document.createElement('button');
          btn.className = 'main-nav__btn bb-test-notice-btn';
          btn.type = 'button';
          btn.innerHTML = '<div class="tool__icon icon-notice"></div><data style="display:inline-block;" class="notification-badge nav-notification-badge" value="7">7</data>';
          nav.appendChild(btn);
          badge = btn.querySelector('.notification-badge');
        }
        const li = badge.closest('li.main-nav__item');
        if (li && li.style.display === 'none') li.style.display = '';
        if (badge.textContent !== '7') badge.textContent = '7';
        if (badge.getAttribute('value') !== '7') badge.setAttribute('value', '7');
        if (badge.style.display !== 'inline-block') badge.style.display = 'inline-block';
      }

      const docObs = new MutationObserver(() => {
        ensureUnreadBadge();
        const pill = document.querySelector('.bb-unread-wall-pill');
        if (pill && !pill.__bbWatched) {
          pill.__bbWatched = true;
          sample('pill-mounted');
          new MutationObserver(() => sample('pill-mutated')).observe(pill, {
            attributes: true,
            attributeFilter: ['class', 'style']
          });
        }
      });
      docObs.observe(document, { childList: true, subtree: true });
      document.addEventListener('DOMContentLoaded', () => {
        ensureUnreadBadge();
        sample('dcl');
      });

      let rafCount = 0;
      function rafTick() {
        sample('raf-' + rafCount);
        if (++rafCount < 90) requestAnimationFrame(rafTick);
      }
      requestAnimationFrame(rafTick);
      for (const ms of [50, 150, 400, 1500]) {
        setTimeout(() => sample('t-' + ms + 'ms'), ms);
      }
    })();
  `;

  const { identifier: watcherId } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: EARLY_PILL_WATCHER
  });

  const reloadDone = new Promise((resolve) => {
    const timer = setTimeout(resolve, 20000);
    cdp.on('Page.loadEventFired', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  await cdp.send('Page.reload');
  await reloadDone;
  await sleep(1650);

  await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: watcherId });

  const pillCheck = await evalJs(`(() => {
    const pill = document.querySelector('.bb-unread-wall-pill');
    const r = pill?.getBoundingClientRect();
    const cs = pill ? getComputedStyle(pill) : null;
    const navBottom = document.querySelector('.main-nav')?.getBoundingClientRect()?.bottom || 0;
    const menuBottom = document.getElementById('BH-menu-path')?.getBoundingClientRect()?.bottom || 0;
    const watch = window.__bbPillFlashWatch || { log: [], violations: [] };
    return {
      exists: Boolean(pill),
      visibleClass: Boolean(pill?.classList.contains('bb-visible')),
      opacity: cs ? parseFloat(cs.opacity) : 0,
      visibility: cs?.visibility || '',
      text: pill?.querySelector('.bb-unread-wall-pill-text')?.textContent?.trim() || '',
      rect: r ? { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null,
      obstacleBottom: Math.round(Math.max(navBottom, menuBottom)),
      totalSamples: watch.log.length,
      visibleSamples: watch.log.filter((x) => x.isVisible).length,
      violations: watch.violations
    };
  })()`);

  assert(
    pillCheck.exists && pillCheck.visibleClass && pillCheck.opacity === 1 && pillCheck.visibility === 'visible',
    `Notification pill became visible after loading saved position (${JSON.stringify(pillCheck.rect)}, text="${pillCheck.text}")`
  );
  assert(
    pillCheck.violations.length === 0,
    `Pill NEVER flashed visible at default top-right position across ${pillCheck.totalSamples} samples (${pillCheck.visibleSamples} visible samples, violations=${JSON.stringify(pillCheck.violations)})`
  );
  assert(
    Math.abs(pillCheck.rect.left - 320) <= 3 && Math.abs(pillCheck.rect.top - 240) <= 3,
    `Pill landed directly at saved coordinates (320, 240), got (${pillCheck.rect.left}, ${pillCheck.rect.top})`
  );
  assert(
    pillCheck.rect.top >= pillCheck.obstacleBottom + 8,
    `Pill does not overlap .main-nav / #BH-menu-path (top=${pillCheck.rect.top} >= ${pillCheck.obstacleBottom + 8})`
  );

  await screenshot('harness/.artifacts/v093-pill-positioned-light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  await screenshot('harness/.artifacts/v093-pill-positioned-dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  return { ok: true, assertionsCount: assertions.length, layoutInfo, pillCheck };
}
