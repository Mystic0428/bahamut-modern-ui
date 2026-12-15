/**
 * Comprehensive CDP E2E verification script for all 6 features/fixes on feat/notice-pill-drag-and-wall-ux:
 * 1. Floating pill megaphone SVG icon (Bahamut official toolbaricon_notice.svg, light & dark, unread & recent)
 * 2. Free drag (zero edge-snapping), click vs drag isolation (<5px click, >=5px drag), dismiss button isolation,
 *    viewport & .main-nav clamping, chrome.storage.local reload persistence & cross-tab real-time sync
 * 3. Wall card header tags distinguish new (colorful) vs old cached (neutral gray) notifications,
 *    preserving click-to-jump highlight on old gray comment tags + legacy sessionStorage fallback
 * 4. Wall Prev/Next edge switch buttons distinguish new (teal) vs old (neutral gray) target cards (light & dark)
 * 5. Sticker/emoji popover open -> wheel outside or inside overflowing popover does NOT switch cards
 * 6. Clicking overflowing sticker outside card bounds (including synchronous sticker.js hide/destroy) does NOT
 *    close wall; clicking blank backdrop / Escape while popover open closes popover first, second click/Esc closes wall
 *    (verified for both notification wall and single-floor quick-preview dialog).
 */

class TabSessionClient {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this._onMessage = (params) => {
      if (params.sessionId !== this.sessionId) return;
      const msg = JSON.parse(params.message);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    };
    cdp.on('Target.receivedMessageFromTarget', this._onMessage);
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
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
  const { evalJs, realClick, realKey, screenshot, sleep, cdp } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  async function mountAndShowBadge(count = '5') {
    await evalJs(`(() => {
      const nav = document.querySelector('.main-nav');
      let badge = document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');
      if (!badge && nav) {
        const btn = document.createElement('button');
        btn.className = 'main-nav__btn bb-test-notice-btn';
        btn.type = 'button';
        btn.innerHTML = '<div class="tool__icon icon-notice"></div><data style="display: none;" class="notification-badge nav-notification-badge" value="0">0</data>';
        nav.appendChild(btn);
        badge = btn.querySelector('.notification-badge');
      }
      if (badge) {
        badge.textContent = ${JSON.stringify(String(count))};
        badge.setAttribute('value', ${JSON.stringify(String(count))});
        badge.style.display = 'inline-block';
      }
      return Boolean(badge);
    })()`);
    await sleep(220);
  }

  async function dragMouse(fromX, fromY, toX, toY, steps = 8) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fromX, y: fromY });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: fromX,
      y: fromY,
      button: 'left',
      buttons: 1,
      clickCount: 1
    });
    let draggingSeenMidDrag = false;
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(fromX + ((toX - fromX) * i) / steps);
      const y = Math.round(fromY + ((toY - fromY) * i) / steps);
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        button: 'left',
        buttons: 1
      });
      if (i === Math.ceil(steps / 2)) {
        draggingSeenMidDrag = await evalJs(`(() => {
          const p = document.querySelector('.bb-unread-wall-pill');
          return Boolean(p && p.classList.contains('bb-dragging') && getComputedStyle(p).cursor === 'grabbing');
        })()`);
      }
      await sleep(16);
    }
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: toX,
      y: toY,
      button: 'left',
      buttons: 0,
      clickCount: 1
    });
    await sleep(120);
    return { draggingSeenMidDrag };
  }

  // Collect real floors (and a real commentId if available) from live C.php page
  const pageData = await evalJs(`(() => {
    const bsn = new URL(location.href).searchParams.get('bsn');
    const posts = Array.from(document.querySelectorAll('.main-container__center section.c-section[id^="post_"]'))
      .map((p) => {
        const sn = p.id.replace(/^post_/, '');
        const firstComment = p.querySelector('[id^="Commendcontent_"]');
        const cidMatch = firstComment?.id?.match(/^Commendcontent_(\\d+)$/);
        return {
          sn,
          commentId: cidMatch ? cidMatch[1] : null
        };
      })
      .filter((x) => /^\\d+$/.test(x.sn));
    return { bsn, posts: posts.slice(0, 6) };
  })()`);

  assert(pageData.bsn && pageData.posts.length >= 3, `Found >=3 real posts on C.php (${JSON.stringify(pageData.posts.slice(0, 3))})`);
  const bsn = pageData.bsn;
  // Pick a floor with a real comment for sn2 (so we can verify gray jump tag highlights a real comment!)
  const withComment = pageData.posts.find((p) => p.commentId) || pageData.posts[1];
  const others = pageData.posts.filter((p) => p.sn !== withComment.sn);
  const sn1 = others[0].sn;
  const sn2 = withComment.sn;
  const sn2CommentId = withComment.commentId;
  const sn3 = others[1].sn;

  // -------------------------------------------------------
  // Intercept ONLY navigation_notification.php via CDP Fetch
  // -------------------------------------------------------
  let payloadMode = 'batch1';
  let apiCalls = 0;

  const payloads = {
    batch1: {
      data: {
        list: [
          {
            new: true,
            url: sn2CommentId
              ? `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn2}#comment${sn2CommentId}`
              : `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn2}`,
            message: 'Bob 回覆了你的留言',
            date: '8 分鐘前',
            image: '',
            notificationKey: 'b1_k1',
            switch: { onoff: true, name: 'ForumCommentReply', id: 1 }
          },
          {
            new: true,
            url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn2}`,
            message: '你的文章獲得了 2 個推',
            date: '10 分鐘前',
            image: '',
            notificationKey: 'b1_k2',
            switch: { onoff: true, name: 'ForumGp', id: 2 }
          },
          {
            new: true,
            url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn3}#Commendlist_${sn3}`,
            message: '在文章中有了新的留言',
            date: '15 分鐘前',
            image: '',
            notificationKey: 'b1_k3',
            switch: { onoff: true, name: 'ForumComment', id: 3 }
          }
        ]
      }
    },
    batch2: {
      data: {
        list: [
          {
            new: true,
            url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
            message: 'Alice 在留言中提到了你',
            date: '剛剛',
            image: '',
            notificationKey: 'b2_k1',
            switch: { onoff: true, name: 'ForumCommentTag', id: 4 }
          },
          {
            new: true,
            url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
            message: 'Carol 推了您的留言',
            date: '1 分鐘前',
            image: '',
            notificationKey: 'b2_k2',
            switch: { onoff: true, name: 'ForumCommentGp', id: 5 }
          }
        ]
      }
    },
    readOnMobile: {
      data: {
        list: [
          {
            new: false,
            url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn3}`,
            message: '手機先讀過的最新單樓留言',
            date: '剛剛',
            image: '',
            notificationKey: 'm_k1',
            switch: { onoff: true, name: 'ForumComment', id: 6 }
          },
          {
            new: false,
            url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
            message: '較早的已讀推文',
            date: '5 分鐘前',
            image: '',
            notificationKey: 'm_k2',
            switch: { onoff: true, name: 'ForumGp', id: 7 }
          }
        ]
      }
    },
    otherUnreadOnly: {
      data: {
        list: [
          {
            new: true,
            url: `https://forum.gamer.com.tw/C.php?bsn=${bsn}&snA=594573`,
            message: '在討論串中有了新的回應',
            date: '剛剛',
            image: '',
            notificationKey: 'o_k1',
            switch: { onoff: true, name: 'ForumReply', id: 8 }
          },
          {
            new: true,
            url: 'https://mailbox.gamer.com.tw/',
            message: '你有一封新站內信',
            date: '1 分鐘前',
            image: '',
            notificationKey: 'o_k2',
            switch: { onoff: true, name: 'MailboxNew', id: 9 }
          }
        ]
      }
    }
  };

  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: '*navigation_notification.php*', requestStage: 'Request' }]
  });
  cdp.on('Fetch.requestPaused', async (params) => {
    apiCalls++;
    const bodyObj = payloads[payloadMode] || payloads.batch1;
    const bodyBase64 = Buffer.from(JSON.stringify(bodyObj), 'utf8').toString('base64');
    try {
      await cdp.send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/json; charset=utf-8' },
          { name: 'Access-Control-Allow-Origin', value: 'https://forum.gamer.com.tw' },
          { name: 'Access-Control-Allow-Credentials', value: 'true' }
        ],
        body: bodyBase64
      });
    } catch (_) {}
  });

  // -------------------------------------------------------
  // 1. Megaphone SVG verification (unread light + dark)
  // -------------------------------------------------------
  await mountAndShowBadge('5');

  const iconInfo = await evalJs(`(() => {
    const pill = document.querySelector('.bb-unread-wall-pill');
    const svg = pill?.querySelector('.bb-unread-wall-pill-icon svg');
    const paths = svg ? Array.from(svg.querySelectorAll('path')).map((p) => p.getAttribute('d') || '') : [];
    const sr = svg?.getBoundingClientRect();
    const tr = pill?.querySelector('.bb-unread-wall-pill-text')?.getBoundingClientRect();
    const pr = pill?.getBoundingClientRect();
    return {
      pathCount: paths.length,
      fill: svg?.getAttribute('fill'),
      hasMegaphonePath: paths.some((d) => d.startsWith('M12.6826 3.77795')),
      hasOldBellPath: paths.some((d) => d.includes('M18 8a6 6')),
      svgSize: sr ? { w: Math.round(sr.width), h: Math.round(sr.height) } : null,
      centerDeltaY: sr && tr ? Math.abs((sr.top + sr.height / 2) - (tr.top + tr.height / 2)) : 99,
      defaultRect: pr ? { top: Math.round(pr.top), rightGap: Math.round((document.documentElement.clientWidth || window.innerWidth) - pr.right), left: Math.round(pr.left), w: Math.round(pr.width), h: Math.round(pr.height) } : null
    };
  })()`);

  assert(
    iconInfo.pathCount === 3 && iconInfo.fill === 'currentColor' && iconInfo.hasMegaphonePath && !iconInfo.hasOldBellPath,
    `Pill uses Bahamut official 3-path megaphone SVG with fill="currentColor" (${JSON.stringify(iconInfo)})`
  );
  assert(iconInfo.svgSize?.w === 18 && iconInfo.svgSize?.h === 18 && iconInfo.centerDeltaY <= 2.5, `Megaphone SVG is 18x18 and vertically aligned with text (deltaY=${iconInfo.centerDeltaY})`);
  assert(Math.abs(iconInfo.defaultRect.top - 96) <= 2 && Math.abs(iconInfo.defaultRect.rightGap - 20) <= 2, `Without saved storage, pill stays at default top:96px right:20px (got ${JSON.stringify(iconInfo.defaultRect)})`);

  await screenshot('harness/.artifacts/ux_pill_megaphone_unread_light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  await screenshot('harness/.artifacts/ux_pill_megaphone_unread_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  // -------------------------------------------------------
  // 2. Free drag, click vs drag isolation, clamping, reload & cross-tab sync
  // -------------------------------------------------------
  // 2a. Micro-jitter click (<5px) must open wall normally
  const startCenter = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), left: Math.round(r.left), top: Math.round(r.top) };
  })()`);

  await dragMouse(startCenter.x, startCenter.y, startCenter.x + 2, startCenter.y + 1, 2);
  await sleep(1600); // Batch 1 loads real Co.php floors
  const openedByMicroClick = await evalJs(`document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open')`);
  assert(openedByMicroClick, 'Light click with <5px micro-movement opens notification wall normally');
  assert(apiCalls === 1, `Batch 1 fetched notification API once (got ${apiCalls})`);

  // Close wall -> pill becomes recent mode ("最近通知 (1/2)")
  await realKey('Escape');
  await sleep(250);
  await screenshot('harness/.artifacts/ux_pill_megaphone_recent_light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  await screenshot('harness/.artifacts/ux_pill_megaphone_recent_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  // 2b. Free drag (>5px) in recent mode to center-left free spot -> NO snap, NO wall open
  const beforeDrag = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  const freeTargetX = 480;
  const freeTargetY = 260;
  const dragRes = await dragMouse(beforeDrag.x, beforeDrag.y, freeTargetX, freeTargetY, 10);
  assert(dragRes.draggingSeenMidDrag, 'Pill applied .bb-dragging and grabbing cursor during drag');

  const afterFreeDrag = await evalJs(`(() => {
    const p = document.querySelector('.bb-unread-wall-pill');
    const r = p.getBoundingClientRect();
    return {
      wallOpen: document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open'),
      stillDragging: p.classList.contains('bb-dragging'),
      left: Math.round(r.left),
      top: Math.round(r.top),
      right: Math.round(r.right),
      bottom: Math.round(r.bottom),
      vw: window.innerWidth,
      vh: window.innerHeight
    };
  })()`);

  const expectedFreeLeft = beforeDrag.left + (freeTargetX - beforeDrag.x);
  const expectedFreeTop = beforeDrag.top + (freeTargetY - beforeDrag.y);
  assert(!afterFreeDrag.wallOpen, 'Dragging pill >5px did NOT accidentally open notification wall');
  assert(!afterFreeDrag.stillDragging, '.bb-dragging class cleared after pointerup');
  assert(
    Math.abs(afterFreeDrag.left - expectedFreeLeft) <= 4 && Math.abs(afterFreeDrag.top - expectedFreeTop) <= 4,
    `Pill stopped freely at exact drop coords without edge snapping (got left=${afterFreeDrag.left} top=${afterFreeDrag.top}, expected ~${expectedFreeLeft},${expectedFreeTop})`
  );
  await screenshot('harness/.artifacts/ux_pill_dragged_free.png');

  // 2c. Boundary clamping (top under .main-nav / sticky #BH-menu-path & bottom-right off-screen)
  const midForTopClamp = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    const nav = document.querySelector('.main-nav');
    const menuPath = document.querySelector('#BH-menu-path');
    const navBottom = nav ? Math.round(nav.getBoundingClientRect().bottom) : 0;
    const menuBottom = menuPath && ['fixed', 'sticky'].includes(getComputedStyle(menuPath).position)
      ? Math.round(menuPath.getBoundingClientRect().bottom)
      : 0;
    return {
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      topObstacleBottom: Math.max(navBottom, menuBottom)
    };
  })()`);
  await dragMouse(midForTopClamp.x, midForTopClamp.y, 300, 4, 8);
  const clampedTopState = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { top: Math.round(r.top), left: Math.round(r.left), wallOpen: document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open') };
  })()`);
  const minExpectedTop = Math.max(52, midForTopClamp.topObstacleBottom + 8);
  assert(!clampedTopState.wallOpen && clampedTopState.top >= minExpectedTop, `Top drag clamped safely below .main-nav & sticky #BH-menu-path (top=${clampedTopState.top} >= ${minExpectedTop})`);

  const midForBrClamp = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  await dragMouse(midForBrClamp.x, midForBrClamp.y, 1520, 980, 8);
  const clampedBrState = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return {
      right: Math.round(r.right),
      bottom: Math.round(r.bottom),
      vw: document.documentElement.clientWidth || window.innerWidth,
      vh: document.documentElement.clientHeight || window.innerHeight
    };
  })()`);
  assert(
    clampedBrState.right <= clampedBrState.vw - 7 && clampedBrState.bottom <= clampedBrState.vh - 7,
    `Bottom-right drag clamped inside viewport with 8px margin (right=${clampedBrState.right}/${clampedBrState.vw}, bottom=${clampedBrState.bottom}/${clampedBrState.vh})`
  );

  // 2d. Drag to distinctive mid-screen spot & verify cross-tab real-time sync + reload persistence
  const preSyncDrag = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  await dragMouse(preSyncDrag.x, preSyncDrag.y, 440, 230, 8);
  const savedSpot1 = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) };
  })()`);

  // Open a second tab on B.php to verify both initial load from chrome.storage.local AND live chrome.storage.onChanged sync
  const { targetId: tab2Id } = await cdp.send('Target.createTarget', {
    url: `https://forum.gamer.com.tw/B.php?bsn=${bsn}`
  });
  const { sessionId: tab2SessionId } = await cdp.send('Target.attachToTarget', {
    targetId: tab2Id,
    flatten: false
  });
  const tab2 = new TabSessionClient(cdp, tab2SessionId);
  await tab2.send('Page.enable');
  await tab2.send('Runtime.enable');
  await tab2.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // Wait for B.php tab2 pill to mount
  for (let i = 0; i < 30; i++) {
    const ready = await tab2.evalJs(`Boolean(document.querySelector('.bb-unread-wall-pill') && document.querySelector('.main-nav'))`);
    if (ready) break;
    await sleep(300);
  }
  await tab2.evalJs(`(() => {
    const nav = document.querySelector('.main-nav');
    let badge = document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');
    if (!badge && nav) {
      const btn = document.createElement('button');
      btn.className = 'main-nav__btn';
      btn.type = 'button';
      btn.innerHTML = '<div class="tool__icon icon-notice"></div><data style="display:inline-block;" class="notification-badge" value="3">3</data>';
      nav.appendChild(btn);
    } else if (badge) {
      badge.textContent = '3';
      badge.style.display = 'inline-block';
    }
  })()`);
  await sleep(350);

  const tab2InitialPos = await tab2.evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top) };
  })()`);
  assert(
    Math.abs(tab2InitialPos.left - savedSpot1.left) <= 3 && Math.abs(tab2InitialPos.top - savedSpot1.top) <= 3,
    `Second tab (B.php) restored saved pill position from chrome.storage.local (tab1=${JSON.stringify(savedSpot1)}, tab2=${JSON.stringify(tab2InitialPos)})`
  );

  // Now drag pill on Tab 1 to a new spot -> Tab 2 must update live via chrome.storage.onChanged
  await dragMouse(savedSpot1.cx, savedSpot1.cy, 620, 320, 8);
  await sleep(300);
  const tab1Spot2 = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top) };
  })()`);
  const tab2SyncedPos = await tab2.evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top) };
  })()`);
  assert(
    Math.abs(tab2SyncedPos.left - tab1Spot2.left) <= 3 && Math.abs(tab2SyncedPos.top - tab1Spot2.top) <= 3,
    `Live chrome.storage.onChanged synced dragged position to open second tab immediately (tab1=${JSON.stringify(tab1Spot2)}, tab2=${JSON.stringify(tab2SyncedPos)})`
  );
  await cdp.send('Target.closeTarget', { targetId: tab2Id });

  // 2e. Clicking .bb-unread-wall-pill-dismiss must NOT start drag and must hide pill cleanly
  await realClick('.bb-unread-wall-pill-dismiss', { scrollIntoView: false });
  await sleep(200);
  const dismissState = await evalJs(`(() => {
    const p = document.querySelector('.bb-unread-wall-pill');
    const r = p.getBoundingClientRect();
    return {
      visible: p.classList.contains('bb-visible'),
      dragging: p.classList.contains('bb-dragging'),
      left: Math.round(parseFloat(p.style.left) || r.left),
      top: Math.round(parseFloat(p.style.top) || r.top)
    };
  })()`);
  assert(!dismissState.visible && !dismissState.dragging, 'Clicking × dismissed recent pill without triggering drag');
  assert(
    Math.abs(dismissState.left - tab1Spot2.left) <= 2 && Math.abs(dismissState.top - tab1Spot2.top) <= 2,
    'Clicking × preserved pill coordinates untouched'
  );

  // 2f. Page reload persistence test (pill position via chrome.storage.local + legacy sessionStorage cache without isNew)
  await evalJs(`(() => {
    sessionStorage.setItem('bb_unread_wall_cache_v1', JSON.stringify({
      lastIndex: 0,
      items: [{
        key: '${bsn}:${sn1}',
        bsn: '${bsn}',
        sn: '${sn1}',
        fetchUrl: 'https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}',
        openUrl: 'https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}',
        events: [{
          type: 'ForumComment',
          meta: { label: '新留言', tone: 'comment' },
          message: '舊版快取留言',
          date: '1 小時前',
          image: '',
          notificationKey: 'legacy_1',
          url: 'https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}',
          commentId: null
        }],
        highlightCommentIds: [],
        hasGroupedNewComment: true,
        latestDate: '1 小時前',
        fallbackTitle: '舊版快取測試'
      }]
    }));
  })()`);
  const reloadDone = new Promise((resolve) => {
    const t = setTimeout(resolve, 15000);
    cdp.on('Page.loadEventFired', () => {
      clearTimeout(t);
      resolve();
    });
  });
  await cdp.send('Page.reload');
  await reloadDone;
  await sleep(1200);

  // Verify legacy cache loaded in recent pill at saved drag position, and renders gray old tag
  const legacyRecentCheck = await evalJs(`(() => {
    const p = document.querySelector('.bb-unread-wall-pill');
    const r = p.getBoundingClientRect();
    return {
      visible: p.classList.contains('bb-visible'),
      recentMode: p.classList.contains('bb-unread-wall-pill--recent'),
      left: Math.round(r.left),
      top: Math.round(r.top)
    };
  })()`);
  assert(legacyRecentCheck.visible && legacyRecentCheck.recentMode, 'Legacy sessionStorage cache restored recent pill after reload');
  await realClick('.bb-unread-wall-pill-text', { scrollIntoView: false });
  await sleep(600);
  const legacyTagOld = await evalJs(`Boolean(document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="0"] .bb-wall-header-tag--old'))`);
  assert(legacyTagOld, 'Legacy sessionStorage cache entry without isNew defaults to neutral gray (--old)');
  await realKey('Escape');
  await sleep(200);
  await realClick('.bb-unread-wall-pill-dismiss', { scrollIntoView: false });
  await sleep(180);

  await mountAndShowBadge('5');
  const afterReloadPos = await evalJs(`(() => {
    const r = document.querySelector('.bb-unread-wall-pill').getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top) };
  })()`);
  assert(
    Math.abs(afterReloadPos.left - tab1Spot2.left) <= 3 && Math.abs(afterReloadPos.top - tab1Spot2.top) <= 3,
    `Reloaded page restored exact saved pill position (before=${JSON.stringify(tab1Spot2)}, after=${JSON.stringify(afterReloadPos)})`
  );

  // -------------------------------------------------------
  // 3 & 4. Mixed New vs Old Notifications: Header Tags + Prev/Next Edge Buttons
  // -------------------------------------------------------
  // Load Batch 1 (sn2 + sn3) first
  payloadMode = 'batch1';
  await realClick('.bb-unread-wall-pill', { scrollIntoView: false });
  await sleep(1800);
  const batch1Check = await evalJs(`(() => {
    const c0Tags = Array.from(document.querySelectorAll('.bb-notice-wall-slot[data-bb-wall-slot="0"] .bb-wall-header-tag'));
    const nextBtn = document.querySelector('.bb-wall-edge-btn--next');
    return {
      c0AllNew: c0Tags.length === 2 && c0Tags.every((t) => !t.classList.contains('bb-wall-header-tag--old')),
      nextIsNew: nextBtn.classList.contains('bb-visible') && !nextBtn.classList.contains('bb-wall-edge-btn--old')
    };
  })()`);
  assert(batch1Check.c0AllNew && batch1Check.nextIsNew, 'Batch 1: new cards have colorful tags and teal next button');

  // Close wall, trigger new badge -> load Batch 2 (sn1 = NEW; sn2, sn3 = OLD cached!)
  await realKey('Escape');
  await sleep(250);
  payloadMode = 'batch2';
  await mountAndShowBadge('2');
  await realClick('.bb-unread-wall-pill', { scrollIntoView: false });
  await sleep(2000);

  // Inspect Card 0 (NEW) + Next button pointing to Card 1 (OLD) in Light & Dark
  const card0MixedLight = await evalJs(`(() => {
    const c0Tags = Array.from(document.querySelectorAll('.bb-notice-wall-slot[data-bb-wall-slot="0"] .bb-wall-header-tag'));
    const nextBtn = document.querySelector('.bb-wall-edge-btn--next');
    return {
      slotCount: document.querySelectorAll('.bb-notice-wall-slot').length,
      c0TagCount: c0Tags.length,
      c0TagsColorful: c0Tags.every((t) => !t.classList.contains('bb-wall-header-tag--old')),
      c0FirstBg: c0Tags[0] ? getComputedStyle(c0Tags[0]).backgroundColor : '',
      nextVisible: nextBtn.classList.contains('bb-visible'),
      nextHasOldClass: nextBtn.classList.contains('bb-wall-edge-btn--old'),
      nextBg: getComputedStyle(nextBtn).backgroundColor
    };
  })()`);
  assert(card0MixedLight.slotCount === 3, `Merged mixed wall has 3 cards (1 new + 2 old, got ${card0MixedLight.slotCount})`);
  assert(card0MixedLight.c0TagCount === 2 && card0MixedLight.c0TagsColorful, `Card 0 (new) keeps colorful tags (bg=${card0MixedLight.c0FirstBg})`);
  assert(
    card0MixedLight.nextVisible && card0MixedLight.nextHasOldClass && card0MixedLight.nextBg === 'rgb(82, 82, 91)',
    `Card 0 Next button targeting old Card 1 is neutral gray in light mode (${card0MixedLight.nextBg})`
  );
  await screenshot('harness/.artifacts/ux_wall_card0_new_next_old_light.png');

  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  const card0MixedDarkNextBg = await evalJs(`getComputedStyle(document.querySelector('.bb-wall-edge-btn--next')).backgroundColor`);
  assert(card0MixedDarkNextBg === 'rgb(63, 63, 70)', `Card 0 Next button targeting old Card 1 is neutral gray in dark mode (${card0MixedDarkNextBg})`);
  await screenshot('harness/.artifacts/ux_wall_card0_new_next_old_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  // Switch to Card 1 (OLD, prev=Card 0 NEW, next=Card 2 OLD)
  await realClick('.bb-wall-edge-btn--next', { scrollIntoView: false });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: 8 });
  await sleep(900);

  const card1MixedLight = await evalJs(`(() => {
    const c1 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-card');
    const tags = Array.from(c1.querySelectorAll('.bb-wall-header-tag'));
    const prevBtn = document.querySelector('.bb-wall-edge-btn--prev');
    const nextBtn = document.querySelector('.bb-wall-edge-btn--next');
    return {
      c1Active: c1.classList.contains('bb-wall-card--active'),
      tagCount: tags.length,
      allTagsOld: tags.every((t) => t.classList.contains('bb-wall-header-tag--old') && t.classList.contains('bb-wall-tone-read')),
      firstTagBg: tags[0] ? getComputedStyle(tags[0]).backgroundColor : '',
      hasJumpTag: Boolean(c1.querySelector('.bb-wall-header-tag--old.bb-wall-header-tag--jump')),
      prevOld: prevBtn.classList.contains('bb-wall-edge-btn--old'),
      prevBg: getComputedStyle(prevBtn).backgroundColor,
      nextOld: nextBtn.classList.contains('bb-wall-edge-btn--old'),
      nextBg: getComputedStyle(nextBtn).backgroundColor
    };
  })()`);
  assert(card1MixedLight.c1Active && card1MixedLight.tagCount === 2 && card1MixedLight.allTagsOld, `Card 1 (old) header tags rendered in neutral gray (bg=${card1MixedLight.firstTagBg})`);
  assert(card1MixedLight.firstTagBg === 'rgb(228, 228, 231)', `Light mode old tag bg is neutral gray rgb(228, 228, 231) (got ${card1MixedLight.firstTagBg})`);
  assert(!card1MixedLight.prevOld && card1MixedLight.prevBg === 'rgb(17, 126, 150)', `Prev button targeting NEW Card 0 is teal (${card1MixedLight.prevBg})`);
  assert(card1MixedLight.nextOld && card1MixedLight.nextBg === 'rgb(82, 82, 91)', `Next button targeting OLD Card 2 is neutral gray (${card1MixedLight.nextBg})`);

  // Verify clicking old gray jump tag still highlights target comment!
  if (sn2CommentId && card1MixedLight.hasJumpTag) {
    await evalJs(`(() => {
      const el = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] #Commendcontent_${sn2CommentId}');
      if (el) el.classList.remove('bb-comment-highlight');
    })()`);
    await realClick('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-header-tag--old.bb-wall-header-tag--jump', { scrollIntoView: false });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: 8 });
    await sleep(150);
    const jumpedHighlight = await evalJs(`Boolean(document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] #Commendcontent_${sn2CommentId}')?.classList.contains('bb-comment-highlight'))`);
    assert(jumpedHighlight, `Clicking old gray comment tag still scrolls to & highlights #Commendcontent_${sn2CommentId}`);
  }

  await screenshot('harness/.artifacts/ux_wall_card1_old_prev_new_next_old_light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  const card1MixedDark = await evalJs(`(() => {
    const tag = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-header-tag--old');
    const prevBtn = document.querySelector('.bb-wall-edge-btn--prev');
    const nextBtn = document.querySelector('.bb-wall-edge-btn--next');
    return {
      tagBg: tag ? getComputedStyle(tag).backgroundColor : '',
      prevBg: getComputedStyle(prevBtn).backgroundColor,
      nextBg: getComputedStyle(nextBtn).backgroundColor
    };
  })()`);
  assert(card1MixedDark.tagBg === 'rgb(58, 58, 64)', `Dark mode old tag bg is neutral gray rgb(58, 58, 64) (got ${card1MixedDark.tagBg})`);
  assert(card1MixedDark.prevBg === 'rgb(20, 150, 171)', `Dark mode Prev button (new target) is teal (${card1MixedDark.prevBg})`);
  assert(card1MixedDark.nextBg === 'rgb(63, 63, 70)', `Dark mode Next button (old target) is neutral gray (${card1MixedDark.nextBg})`);
  await screenshot('harness/.artifacts/ux_wall_card1_old_prev_new_next_old_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  // -------------------------------------------------------
  // 5 & 6. Sticker/Emoji Popover Wheel & Overflowing Click Bug Fixes (Wall on Card 1)
  // -------------------------------------------------------
  async function mountOverflowStickerPopover(backdropSelector, { destroyOnClick = false } = {}) {
    return evalJs(`(() => {
      const backdrop = document.querySelector(${JSON.stringify(backdropSelector)});
      const card = backdrop.querySelector('.bb-wall-card--active') || backdrop.querySelector('.bb-notice-dialog-card');
      const cardRect = card.getBoundingClientRect();
      backdrop.querySelectorAll('[data-tippy-root].bb-test-sticker-root').forEach((n) => n.remove());

      const root = document.createElement('div');
      root.setAttribute('data-tippy-root', '');
      root.className = 'bb-test-sticker-root';
      root.style.position = 'fixed';
      root.style.zIndex = '9999';
      // Deliberately overflow >100px past cardRect.right into the backdrop side zone!
      const left = Math.min(window.innerWidth - 220, Math.round(cardRect.right - 60));
      const top = Math.round(cardRect.top + 180);
      root.style.left = left + 'px';
      root.style.top = top + 'px';
      root.style.width = '210px';
      root.style.height = '220px';

      root.innerHTML = \`
        <div class="tippy-box" data-state="visible" style="background:#222;color:#fff;border-radius:8px;width:100%;height:100%;box-shadow:0 8px 24px rgba(0,0,0,0.45);">
          <div class="tippy-content" style="height:100%;padding:8px;box-sizing:border-box;">
            <div class="baha_gif tab-wrapper" style="height:100%;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
              <button type="button" class="bb-test-overflow-sticker" style="margin-left:auto;width:90px;height:60px;background:#1496ab;color:#fff;border:none;border-radius:6px;cursor:pointer;">貼圖</button>
              <div style="height:300px;flex-shrink:0;">scroll content</div>
            </div>
          </div>
        </div>
      \`;
      backdrop.appendChild(root);

      window.__bbStickerClickCount = window.__bbStickerClickCount || 0;
      const stickerBtn = root.querySelector('.bb-test-overflow-sticker');
      stickerBtn.addEventListener('click', () => {
        window.__bbStickerClickCount++;
        if (${JSON.stringify(destroyOnClick)}) {
          // Simulate Bahamut sticker.js synchronous hide() + destroy() removing [data-tippy-root]
          const box = root.querySelector('.tippy-box');
          if (box) box.setAttribute('data-state', 'hidden');
          root.remove();
        }
      });

      const sr = stickerBtn.getBoundingClientRect();
      return {
        cardRight: Math.round(cardRect.right),
        cardLeft: Math.round(cardRect.left),
        stickerX: Math.round(sr.left + sr.width / 2),
        stickerY: Math.round(sr.top + sr.height / 2),
        overflowsRight: sr.left + sr.width / 2 > cardRect.right
      };
    })()`);
  }

  const popoverGeo = await mountOverflowStickerPopover('.bb-notice-wall-backdrop', { destroyOnClick: false });
  assert(
    popoverGeo.overflowsRight,
    `Sticker button genuinely overflows past card right edge (stickerX=${popoverGeo.stickerX} > cardRight=${popoverGeo.cardRight})`
  );

  const leftBlankX = Math.max(12, Math.round(popoverGeo.cardLeft / 2));
  const midY = 450;

  // 5a. Wheel outside popover (on left blank backdrop) MUST NOT switch card
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: leftBlankX, y: midY, deltaX: 0, deltaY: 160 });
  await sleep(300);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: leftBlankX, y: midY, deltaX: 0, deltaY: -160 });
  await sleep(300);
  const idxAfterOutsideWheel = await evalJs(`Number(document.querySelector('.bb-wall-card--active')?.closest('.bb-notice-wall-slot')?.dataset?.bbWallSlot)`);
  assert(idxAfterOutsideWheel === 1, `Wheel on backdrop outside open sticker popover did NOT switch card (stayed at ${idxAfterOutsideWheel})`);

  // 5b. Wheel inside overflowing popover MUST scroll popover list and MUST NOT switch card
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: popoverGeo.stickerX, y: popoverGeo.stickerY, deltaX: 0, deltaY: 160 });
  await sleep(300);
  const afterInsideWheel = await evalJs(`({
    activeIdx: Number(document.querySelector('.bb-wall-card--active')?.closest('.bb-notice-wall-slot')?.dataset?.bbWallSlot),
    popoverScrollTop: document.querySelector('.bb-notice-wall-backdrop .bb-test-sticker-root .baha_gif')?.scrollTop || 0
  })`);
  assert(afterInsideWheel.activeIdx === 1 && afterInsideWheel.popoverScrollTop > 0, `Wheel inside overflowing sticker popover scrolled sticker list (scrollTop=${afterInsideWheel.popoverScrollTop}) without switching card`);

  // Reset popover scrollTop so sticker button is back in view before clicking it
  await evalJs(`(() => {
    const g = document.querySelector('.bb-notice-wall-backdrop .bb-test-sticker-root .baha_gif');
    if (g) g.scrollTop = 0;
  })()`);
  await sleep(80);

  // 6a. Real click on overflowing sticker (popover stays open) -> wall stays open, card unchanged, click received
  const clicksBefore = await evalJs(`window.__bbStickerClickCount || 0`);
  await realClick({ x: popoverGeo.stickerX, y: popoverGeo.stickerY });
  await sleep(250);
  const afterOverflowClick1 = await evalJs(`({
    wallOpen: document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open'),
    activeIdx: Number(document.querySelector('.bb-wall-card--active')?.closest('.bb-notice-wall-slot')?.dataset?.bbWallSlot),
    clicks: window.__bbStickerClickCount || 0
  })`);
  assert(
    afterOverflowClick1.wallOpen && afterOverflowClick1.activeIdx === 1 && afterOverflowClick1.clicks === clicksBefore + 1,
    `Clicking overflowing sticker kept wall open & delivered click (${JSON.stringify(afterOverflowClick1)})`
  );

  // 6b. Real click on overflowing sticker that synchronously hides & removes [data-tippy-root] (exact sticker.js behavior!)
  const popoverGeo2 = await mountOverflowStickerPopover('.bb-notice-wall-backdrop', { destroyOnClick: true });
  await realClick({ x: popoverGeo2.stickerX, y: popoverGeo2.stickerY });
  for (const delta of [50, 100, 250]) {
    await sleep(delta);
    const snap = await evalJs(`({
      wallOpen: document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open'),
      activeIdx: Number(document.querySelector('.bb-wall-card--active')?.closest('.bb-notice-wall-slot')?.dataset?.bbWallSlot),
      popoverRemoved: !document.querySelector('.bb-notice-wall-backdrop .bb-test-sticker-root')
    })`);
    assert(snap.wallOpen && snap.activeIdx === 1 && snap.popoverRemoved, `After synchronous sticker.js destroy click, wall stayed open on Card 1 (+${delta}ms sample)`);
  }

  // 6c. Popover open -> click left blank backdrop closes popover ONLY, wall stays open!
  await mountOverflowStickerPopover('.bb-notice-wall-backdrop', { destroyOnClick: false });
  await realClick({ x: leftBlankX, y: midY });
  await sleep(220);
  const afterOutsideClickWithPopover = await evalJs(`({
    wallOpen: document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open'),
    activeIdx: Number(document.querySelector('.bb-wall-card--active')?.closest('.bb-notice-wall-slot')?.dataset?.bbWallSlot),
    popoverGone: !document.querySelector('.bb-notice-wall-backdrop .bb-test-sticker-root')
  })`);
  assert(
    afterOutsideClickWithPopover.wallOpen && afterOutsideClickWithPopover.activeIdx === 1 && afterOutsideClickWithPopover.popoverGone,
    `Clicking blank backdrop while popover open closed popover ONLY and kept wall open (${JSON.stringify(afterOutsideClickWithPopover)})`
  );

  // 6d. Popover open -> Escape closes popover ONLY; second Escape closes wall!
  await mountOverflowStickerPopover('.bb-notice-wall-backdrop', { destroyOnClick: false });
  await realKey('Escape');
  await sleep(200);
  const afterFirstEsc = await evalJs(`({
    wallOpen: document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open'),
    popoverGone: !document.querySelector('.bb-notice-wall-backdrop .bb-test-sticker-root')
  })`);
  assert(afterFirstEsc.wallOpen && afterFirstEsc.popoverGone, 'First Escape closed open sticker popover without closing wall');

  // Now popover is closed -> clicking left blank backdrop MUST close wall cleanly
  await realClick({ x: leftBlankX, y: midY });
  await sleep(250);
  const closedOnSecondOutsideClick = await evalJs(`!document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open')`);
  assert(closedOnSecondOutsideClick, 'Clicking blank backdrop after popover closed cleanly closed the wall');

  // 6e. Native #notificationTab read-state transition (new -> read updates cache & tags to gray)
  await evalJs(`(() => {
    let tab = document.querySelector('#notificationTab');
    if (!tab) {
      tab = document.createElement('div');
      tab.id = 'notificationTab';
      tab.innerHTML = '<ul></ul>';
      document.querySelector('.main-nav')?.appendChild(tab);
    }
    const ul = tab.querySelector('ul') || tab.appendChild(document.createElement('ul'));
    ul.innerHTML = \`
      <li class="member-service__item new-message">
        <div class="member-service__toolbar"><button data-notification-name="ForumComment" type="button"></button></div>
        <a href="https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}" class="member-service__content">
          <div class="member-service__inner"><p class="member-service__msg">原生未讀留言</p><time class="member-service__time">1 分前</time></div>
        </a>
      </li>
      <li class="member-service__item">
        <div class="member-service__toolbar"><button data-notification-name="ForumGp" type="button"></button></div>
        <a href="https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn2}" class="member-service__content">
          <div class="member-service__inner"><p class="member-service__msg">原生已讀推文</p><time class="member-service__time">10 分前</time></div>
        </a>
      </li>
    \`;
  })()`);
  await sleep(200);
  // Now mark first item as read (remove .new-message in-place) -> must sync to cache as old!
  await evalJs(`(() => {
    const firstLi = document.querySelector('#notificationTab ul > li.member-service__item');
    if (firstLi) firstLi.classList.remove('new-message');
  })()`);
  await sleep(200);
  await realClick('.bb-unread-wall-pill-text', { scrollIntoView: false });
  await sleep(500);
  const nativeReadSync = await evalJs(`(() => {
    const c0Tag = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="0"] .bb-wall-header-tag');
    const nextBtn = document.querySelector('.bb-wall-edge-btn--next');
    return {
      c0IsOld: Boolean(c0Tag?.classList.contains('bb-wall-header-tag--old')),
      nextIsOld: Boolean(nextBtn?.classList.contains('bb-wall-edge-btn--old'))
    };
  })()`);
  assert(nativeReadSync.c0IsOld && nativeReadSync.nextIsOld, 'Native #notificationTab losing .new-message downgraded cached card tags & nav button to gray');
  await realKey('Escape');
  await sleep(200);

  // 6f. Single-floor preview dialog popover protection (backdrop click & Escape)
  await evalJs(`(() => {
    const popover = document.querySelector('.notice-popover');
    if (!popover) return;
    popover.style.display = 'block';
    let tab = popover.querySelector('#notificationTab');
    if (!tab) {
      tab = document.createElement('div');
      tab.id = 'notificationTab';
      popover.appendChild(tab);
    }
    tab.style.display = 'block';
    let ul = tab.querySelector('ul');
    if (!ul) {
      ul = document.createElement('ul');
      tab.appendChild(ul);
    }
    ul.innerHTML = \`
      <li class="member-service__item">
        <a id="bbUxSingleCo" href="https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}" class="member-service__content">
          <div class="member-service__inner"><p class="member-service__msg">單樓預覽測試</p></div>
        </a>
      </li>
    \`;
  })()`);
  await sleep(150);
  await realClick('#bbUxSingleCo', { scrollIntoView: false });
  await sleep(900);

  const singlePopoverGeo = await mountOverflowStickerPopover('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)', { destroyOnClick: false });
  // Click blank backdrop -> closes popover only, dialog stays open
  await realClick({ x: Math.max(12, Math.round(singlePopoverGeo.cardLeft / 2)), y: 450 });
  await sleep(200);
  const singleAfterOutsideClick = await evalJs(`({
    open: document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open'),
    popoverGone: !document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop) .bb-test-sticker-root')
  })`);
  assert(singleAfterOutsideClick.open && singleAfterOutsideClick.popoverGone, 'Single-floor dialog: clicking blank backdrop closed popover ONLY and kept dialog open');

  // Escape with popover -> closes popover only; second Escape closes dialog
  await mountOverflowStickerPopover('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)', { destroyOnClick: false });
  await realKey('Escape');
  await sleep(180);
  const singleAfterEsc1 = await evalJs(`({
    open: document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open'),
    popoverGone: !document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop) .bb-test-sticker-root')
  })`);
  assert(singleAfterEsc1.open && singleAfterEsc1.popoverGone, 'Single-floor dialog: first Escape closed popover ONLY');

  await realKey('Escape');
  await sleep(200);
  const singleAfterEsc2 = await evalJs(`!document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open')`);
  assert(singleAfterEsc2, 'Single-floor dialog: second Escape closed dialog cleanly');

  // -------------------------------------------------------
  // 7. Improved Empty / Fallback UX Scenarios (Read on mobile, Other unread + cache, True zero cards)
  // -------------------------------------------------------
  await evalJs(`(() => {
    const popover = document.querySelector('.notice-popover');
    if (popover) popover.style.display = 'none';
  })()`);

  // 7a. Already read on mobile (0 new items, API has recently-read Co.php sn3) -> opens cards directly, zero blocking dialog, zero info bar!
  payloadMode = 'readOnMobile';
  await mountAndShowBadge('1');
  await realClick('.bb-unread-wall-pill', { scrollIntoView: false });
  await sleep(1000);
  const mobileReadState = await evalJs(`(() => {
    const c0 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="0"] .bb-wall-card');
    const c0Tag = c0?.querySelector('.bb-wall-header-tag');
    const nextBtn = document.querySelector('.bb-wall-edge-btn--next');
    return {
      isStatusCard: Boolean(document.querySelector('.bb-wall-card--status')),
      hasOtherBar: Boolean(document.querySelector('.bb-wall-other-notice-bar')),
      slotCount: document.querySelectorAll('.bb-notice-wall-slot').length,
      c0OpenHref: c0?.querySelector('.bb-notice-dialog-ext')?.href || '',
      c0TagIsOld: Boolean(c0Tag?.classList.contains('bb-wall-header-tag--old')),
      nextIsOld: Boolean(nextBtn?.classList.contains('bb-wall-edge-btn--old'))
    };
  })()`);
  assert(!mobileReadState.isStatusCard && !mobileReadState.hasOtherBar, 'Read-on-mobile scenario opens cards directly with zero blocking dialog and zero warning bar');
  assert(mobileReadState.c0OpenHref.includes(`sn=${sn3}`) && mobileReadState.c0TagIsOld && mobileReadState.nextIsOld, `Read-on-mobile synced latest read floor sn=${sn3} to Card 0 in gray (${JSON.stringify(mobileReadState)})`);
  await realKey('Escape');
  await sleep(220);

  // 7b. Unread is non-single-floor (2 ForumReply/MailboxNew) while cache has cards -> opens cards + slim non-blocking info bar (Light & Dark)
  payloadMode = 'otherUnreadOnly';
  await mountAndShowBadge('2');
  await realClick('.bb-unread-wall-pill', { scrollIntoView: false });
  await sleep(800);
  const otherBarState = await evalJs(`(() => {
    const bar = document.querySelector('.bb-wall-other-notice-bar');
    return {
      isStatusCard: Boolean(document.querySelector('.bb-wall-card--status')),
      slotCount: document.querySelectorAll('.bb-notice-wall-slot').length,
      barText: bar?.querySelector('.bb-wall-other-notice-text')?.textContent?.trim() || '',
      barLink: bar?.querySelector('.bb-wall-other-notice-link')?.href || '',
      hasMegaphoneSvg: Boolean(bar?.querySelector('.bb-wall-other-notice-icon svg path[d^="M12.6826"]'))
    };
  })()`);
  assert(!otherBarState.isStatusCard && otherBarState.slotCount >= 2, 'Non-single-floor unread with cache opens wall cards directly instead of blocking dialog');
  assert(otherBarState.barText.includes('共 2 則') && otherBarState.barLink.includes('notifylist.php') && otherBarState.hasMegaphoneSvg, `Slim info bar shows exact count, megaphone icon, and notifylist link (${JSON.stringify(otherBarState)})`);

  await screenshot('harness/.artifacts/ux_wall_other_notice_bar_light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  await screenshot('harness/.artifacts/ux_wall_other_notice_bar_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  await realClick('.bb-wall-other-notice-close', { scrollIntoView: false });
  await sleep(120);
  const barDismissedCleanly = await evalJs(`!document.querySelector('.bb-wall-other-notice-bar') && document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open')`);
  assert(barDismissedCleanly, 'Closing slim info bar removes bar while keeping wall open');
  await realKey('Escape');
  await sleep(220);

  // 7c. Truly zero cards (clear sessionStorage cache, reload, API returns ONLY non-single-floor items) -> shows status card with megaphone SVG
  await evalJs(`sessionStorage.removeItem('bb_unread_wall_cache_v1')`);
  const reload2Done = new Promise((resolve) => {
    const t = setTimeout(resolve, 15000);
    cdp.on('Page.loadEventFired', () => {
      clearTimeout(t);
      resolve();
    });
  });
  await cdp.send('Page.reload');
  await reload2Done;
  await sleep(1100);

  payloadMode = 'otherUnreadOnly';
  await mountAndShowBadge('2');
  await realClick('.bb-unread-wall-pill', { scrollIntoView: false });
  await sleep(500);
  const trueEmptyState = await evalJs(`(() => {
    const iconSvg = document.querySelector('.bb-wall-status-icon svg');
    return {
      isStatusCard: Boolean(document.querySelector('.bb-wall-card--status')),
      msg: document.querySelector('.bb-wall-status-msg')?.textContent?.trim() || '',
      link: document.querySelector('.bb-wall-status-btn--primary')?.href || '',
      hasMegaphoneSvg: Boolean(iconSvg?.querySelector('path[d^="M12.6826"]'))
    };
  })()`);
  assert(
    trueEmptyState.isStatusCard && trueEmptyState.msg.includes('沒有可預覽') && trueEmptyState.link.includes('notifylist.php') && trueEmptyState.hasMegaphoneSvg,
    `Truly zero-card fallback renders status card with Bahamut megaphone SVG (${JSON.stringify(trueEmptyState)})`
  );
  await screenshot('harness/.artifacts/ux_wall_true_empty_status_light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  await screenshot('harness/.artifacts/ux_wall_true_empty_status_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await realKey('Escape');
  await sleep(200);

  return { ok: true, assertionsCount: assertions.length, assertions };
}
