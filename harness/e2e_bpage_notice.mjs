/**
 * E2E lifecycle verification script for B.php Notification Quick-Preview & Unread/Recent Wall:
 * 1. Initial load: zero navigation_notification.php calls, zero eager forum_c.js/sticker.js loads,
 *    zero extension-caused layout shifts, pill hidden, native B.php list untouched.
 * 2. Unread/recent pill + wall lifecycle on B.php using real live Co.php floors:
 *    - Badge observer (display:none ignored, visible shows pill)
 *    - Geometry & z-index (clears .main-nav, .BH-menuE, board right buttons; below .main-nav & #BH-menu-path)
 *    - Light & dark theme screenshots
 *    - Click-to-open -> fetches navigation_notification.php -> clears native badge -> lazy-loads
 *      forum_c.js, sticker.js, baha_gif.css & hidden Tippy templates
 *    - Real Co.php split-pane render, commentFormatter, initCommentInput, sticker delegate,
 *      comment sort/expand controls, PhotoSwipe check
 *    - Card switching with 50/150/400/1500ms transition sampling, rapid Arrow keys, close ->
 *      recent pill "最近通知 (x/y)", resume without re-fetching API, × dismiss
 * 3. Notification popover quick-preview lifecycle on B.php:
 *    - Real click on Co.php link -> split-pane dialog renders & hydrates (light + dark screenshots)
 *    - Close via close button, Esc, backdrop click (mid-transition sampling)
 *    - Multi-post C.php link NOT intercepted
 *    - Disabling bb_notice_preview setting stops intercepting Co.php links
 * 4. Post-hydration B.php native DOM & CSS integrity check.
 */
export async function run(ctx) {
  const { evalJs, realClick, realKey, screenshot, sleep, cdp } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  async function countDuplicateForumIds() {
    return evalJs(`(() => {
      const counts = new Map();
      document.querySelectorAll('[id^="post_"], [id^="Commendlist_"]').forEach((el) => {
        counts.set(el.id, (counts.get(el.id) || 0) + 1);
      });
      const dups = [];
      for (const [id, c] of counts.entries()) {
        if (c > 1) dups.push({ id, count: c });
      }
      return dups;
    })()`);
  }

  // -------------------------------------------------------
  // 1. Initial load: zero background calls, zero eager Co assets, zero ext CLS, zero B.php pollution
  // -------------------------------------------------------
  const initState = await evalJs(`(() => {
    const pill = document.querySelector('.bb-unread-wall-pill');
    const wall = document.querySelector('.bb-notice-wall-backdrop');
    const previewDlg = document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)');
    const perfResources = performance.getEntriesByType('resource').map((e) => e.name);
    const bgNoticeApiCalls = perfResources.filter((n) => n.includes('navigation_notification.php')).length;
    const eagerForumC = perfResources.filter((n) => n.includes('/js/forum_c.js')).length;
    const eagerSticker = perfResources.filter((n) => n.includes('/js/plugins/sticker.js')).length;
    const eagerBahaGif = perfResources.filter((n) => n.includes('baha_gif.css')).length;

    const shifts = window.__bbHarness?.shifts || [];
    const extShifts = shifts.filter((s) =>
      (s.sources || []).some((src) => /(?:^|\\.)bb-/.test(src.node || '') || /#bb/i.test(src.node || ''))
    );

    const bList = document.querySelector('.b-list-wrap');
    const bListRect = bList ? bList.getBoundingClientRect() : null;
    const firstRow = document.querySelector('.b-list__row');
    const firstRowStyle = firstRow ? getComputedStyle(firstRow) : null;

    const cLinks = Array.from(document.querySelectorAll('a[href*="C.php?bsn="]'))
      .map((a) => {
        try {
          const u = new URL(a.getAttribute('href'), location.href);
          return { bsn: u.searchParams.get('bsn'), snA: u.searchParams.get('snA'), href: u.toString() };
        } catch (_) {
          return null;
        }
      })
      .filter((x) => x && x.bsn === '23805' && x.snA && /^\\d+$/.test(x.snA));
    const uniqueSnAs = [...new Set(cLinks.map((x) => x.snA))].slice(0, 6);

    return {
      hasPill: Boolean(pill),
      pillVisible: pill ? pill.classList.contains('bb-visible') : false,
      hasWall: Boolean(wall),
      wallOpen: wall ? wall.classList.contains('bb-open') : false,
      hasPreviewDlg: Boolean(previewDlg),
      previewOpen: previewDlg ? previewDlg.classList.contains('bb-open') : false,
      bgNoticeApiCalls,
      eagerForumC,
      eagerSticker,
      eagerBahaGif,
      hasForumCGlobal: Boolean(window.Forum?.C),
      hasStickerGlobal: Boolean(window.Bahamut?.Sticker),
      totalNativeCls: window.__bbHarness ? Number(window.__bbHarness.cls.toFixed(5)) : null,
      extShiftsCount: extShifts.length,
      extShifts,
      hasBList: Boolean(bList && bListRect && bListRect.width > 500),
      bListWidth: bListRect ? Math.round(bListRect.width) : 0,
      firstRowDisplay: firstRowStyle?.display || '',
      hasContentJsOnlyNodes: Boolean(document.querySelector('.bb-quick-reply-btn, .bb-yt-pill, .bb-x-card')),
      uniqueSnAs
    };
  })()`);

  assert(initState.hasPill && !initState.pillVisible, 'Unread wall pill exists and is hidden initially on B.php');
  assert(initState.hasWall && !initState.wallOpen, 'Notification wall backdrop exists and is closed initially');
  assert(initState.hasPreviewDlg && !initState.previewOpen, 'Notice quick-preview dialog exists and is closed initially');
  assert(initState.bgNoticeApiCalls === 0, 'Zero background navigation_notification.php calls on initial B.php load');
  assert(
    initState.eagerForumC === 0 && initState.eagerSticker === 0 && initState.eagerBahaGif === 0 && !initState.hasForumCGlobal && !initState.hasStickerGlobal,
    'forum_c.js, sticker.js, and baha_gif.css are NOT eagerly loaded on initial B.php load'
  );
  assert(initState.extShiftsCount === 0, `Zero layout shifts caused by extension nodes on B.php (native baseline CLS=${initState.totalNativeCls})`);
  assert(initState.hasBList && !initState.hasContentJsOnlyNodes, `B.php native list untouched (width=${initState.bListWidth}px) and zero C.php-only elements injected`);
  assert(initState.uniqueSnAs.length >= 2, `Discovered real threads on B.php (${initState.uniqueSnAs.join(', ')})`);

  // Discover >= 3 real Co.php floor sn IDs from live threads on this board (preferring posts with comments)
  const bsn = '23805';
  const discovered = await evalJs(`(async () => {
    const snAs = ${JSON.stringify(initState.uniqueSnAs)};
    const floors = [];
    const seen = new Set();
    for (const snA of snAs) {
      if (floors.length >= 4) break;
      try {
        const res = await fetch('/C.php?bsn=${bsn}&snA=' + snA, { credentials: 'include' });
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const posts = Array.from(doc.querySelectorAll('section.c-section[id^="post_"]'));
        for (const p of posts) {
          const sn = p.id.replace(/^post_/, '');
          if (!/^\\d+$/.test(sn) || seen.has(sn)) continue;
          seen.add(sn);
          const commentCount = p.querySelectorAll('.c-reply__item').length;
          const hasMore = Boolean(p.querySelector('.c-reply__head .more-reply'));
          const hasSort = Boolean(p.querySelector('.c-reply__head .sort-reply'));
          const hasImg = Boolean(p.querySelector('.c-article__content a.photoswipe-image img'));
          floors.push({ sn, snA, commentCount, hasMore, hasSort, hasImg });
        }
      } catch (_) {}
    }
    floors.sort((a, b) => ((b.hasSort ? 4 : 0) + (b.hasMore ? 3 : 0) + b.commentCount + (b.hasImg ? 2 : 0)) - ((a.hasSort ? 4 : 0) + (a.hasMore ? 3 : 0) + a.commentCount + (a.hasImg ? 2 : 0)));
    return floors.slice(0, 4);
  })()`);

  assert(Array.isArray(discovered) && discovered.length >= 3, `Collected >=3 real floor sns from live threads (${JSON.stringify(discovered)})`);
  const [f1, f2, f3] = discovered;
  const sn1 = f1.sn;
  const sn2 = f2.sn;
  const sn3 = f3.sn;

  // -------------------------------------------------------
  // 2. Unread badge observer & pill geometry on B.php (Light & Dark)
  // -------------------------------------------------------
  const badgeMounted = await evalJs(`(() => {
    const nav = document.querySelector('.main-nav');
    let badge = document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');
    if (!badge && nav) {
      const btn = document.createElement('button');
      btn.className = 'main-nav__btn bb-test-notice-btn';
      btn.type = 'button';
      btn.innerHTML = '<div class="tool__icon icon-notice"></div><data style="display: none;" class="notification-badge nav-notification-badge" value="1">1</data>';
      nav.appendChild(btn);
      badge = btn.querySelector('.notification-badge');
    }
    return Boolean(badge);
  })()`);
  assert(badgeMounted, 'Native-pattern .notification-badge mounted in .main-nav on B.php');
  await sleep(120);

  const hiddenWhileNone = await evalJs(`document.querySelector('.bb-unread-wall-pill')?.classList.contains('bb-visible')`);
  assert(!hiddenWhileNone, 'Pill stays hidden when .notification-badge has display:none despite value="1"');

  await evalJs(`(() => {
    const badge = document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');
    badge.textContent = '5';
    badge.setAttribute('value', '5');
    badge.style.display = 'inline-block';
  })()`);
  await sleep(260);

  const pillGeo = await evalJs(`(() => {
    const pill = document.querySelector('.bb-unread-wall-pill');
    const nav = document.querySelector('.main-nav');
    const menuPath = document.querySelector('#BH-menu-path');
    const menuE = document.querySelector('.BH-menuE');
    const rightBtns = Array.from(document.querySelectorAll('.BH-menu-forumA-right'));
    const bList = document.querySelector('.b-list-wrap');
    const pr = pill.getBoundingClientRect();
    const overlaps = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      return !(pr.right <= r.left || pr.left >= r.right || pr.bottom <= r.top || pr.top >= r.bottom);
    };
    return {
      visible: pill.classList.contains('bb-visible'),
      text: pill.querySelector('.bb-unread-wall-pill-text')?.textContent?.trim(),
      bgLight: getComputedStyle(pill).backgroundColor,
      pillRect: { top: Math.round(pr.top), bottom: Math.round(pr.bottom), left: Math.round(pr.left), right: Math.round(pr.right), w: Math.round(pr.width), h: Math.round(pr.height) },
      pillZ: Number(getComputedStyle(pill).zIndex) || 0,
      navZ: nav ? Number(getComputedStyle(nav).zIndex) || 0 : 100,
      menuPathZ: menuPath ? Number(getComputedStyle(menuPath).zIndex) || 0 : 90,
      navBottom: nav ? Math.round(nav.getBoundingClientRect().bottom) : 0,
      menuBottom: menuE ? Math.round(menuE.getBoundingClientRect().bottom) : 0,
      overlapsNav: overlaps(nav),
      overlapsMenuE: overlaps(menuE),
      overlapsRightBtns: rightBtns.some(overlaps),
      overlapsBList: overlaps(bList)
    };
  })()`);

  assert(pillGeo.visible && pillGeo.text === '有 5 則未讀通知', `Unread pill visible with text "${pillGeo.text}"`);
  assert(!pillGeo.overlapsNav && !pillGeo.overlapsMenuE && !pillGeo.overlapsRightBtns, `Pill (top=${pillGeo.pillRect.top}px) clears .main-nav, .BH-menuE, and board top-right buttons`);
  assert(!pillGeo.overlapsBList, 'Pill does not overlap .b-list-wrap article list');
  assert(pillGeo.pillZ < pillGeo.navZ && pillGeo.pillZ < pillGeo.menuPathZ, `Pill z-index (${pillGeo.pillZ}) stays below .main-nav (${pillGeo.navZ}) and #BH-menu-path (${pillGeo.menuPathZ})`);
  assert(pillGeo.bgLight === 'rgb(17, 126, 150)', `Light mode pill background matches #117e96 (got ${pillGeo.bgLight})`);

  await screenshot('harness/.artifacts/bpage_pill_light.png');

  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(300);
  const darkPillBg = await evalJs(`getComputedStyle(document.querySelector('.bb-unread-wall-pill')).backgroundColor`);
  assert(darkPillBg === 'rgb(20, 150, 171)', `Dark mode pill background matches #1496ab (got ${darkPillBg})`);
  await screenshot('harness/.artifacts/bpage_pill_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(150);

  // -------------------------------------------------------
  // 3. Intercept ONLY navigation_notification.php (Co.php hits real live Bahamut!)
  // -------------------------------------------------------
  let apiCallCount = 0;
  const mockPayload = {
    data: {
      list: [
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
          message: 'Alice 回覆了你的留言',
          date: '2 分鐘前',
          image: '',
          notificationKey: 'bk1',
          switch: { onoff: true, name: 'ForumCommentReply', id: 1 }
        },
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
          message: '你的文章獲得了 3 個推',
          date: '5 分鐘前',
          image: '',
          notificationKey: 'bk2',
          switch: { onoff: true, name: 'ForumGp', id: 2 }
        },
        {
          new: true,
          url: `https://forum.gamer.com.tw/C.php?bsn=${bsn}&snA=${f1.snA}`,
          message: '在討論串中有了新的回應',
          date: '6 分鐘前',
          image: '',
          notificationKey: 'bex1',
          switch: { onoff: true, name: 'ForumReply', id: 3 }
        },
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn2}`,
          message: 'Bob 在留言中提到了你',
          date: '10 分鐘前',
          image: '',
          notificationKey: 'bk3',
          switch: { onoff: true, name: 'ForumCommentTag', id: 4 }
        },
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn3}#Commendlist_${sn3}`,
          message: '在文章中有了新的留言',
          date: '15 分鐘前',
          image: '',
          notificationKey: 'bk4',
          switch: { onoff: true, name: 'ForumComment', id: 5 }
        }
      ]
    }
  };

  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: '*navigation_notification.php*', requestStage: 'Request' }]
  });
  cdp.on('Fetch.requestPaused', async (params) => {
    apiCallCount++;
    const bodyBase64 = Buffer.from(JSON.stringify(mockPayload), 'utf8').toString('base64');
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
  // 4. Click floating pill -> open wall -> verify lazy Co.php hydration on B.php
  // -------------------------------------------------------
  await realClick('.bb-unread-wall-pill');
  await sleep(2500); // Allow Co.php fetches + lazy-loading forum_c.js / sticker.js / baha_gif.css

  const wallOpenState = await evalJs(`(() => {
    const wall = document.querySelector('.bb-notice-wall-backdrop');
    const slots = Array.from(document.querySelectorAll('.bb-notice-wall-slot'));
    const c0 = slots[0]?.querySelector('.bb-wall-card');
    const c1 = slots[1]?.querySelector('.bb-wall-card');
    const c2 = slots[2]?.querySelector('.bb-wall-card');
    const body0 = c0?.querySelector('.bb-notice-dialog-body');
    const commentNodes = body0 ? Array.from(body0.querySelectorAll('.comment_content')) : [];
    const formattedComments = commentNodes.filter((n) => n.getAttribute('data-formatted') === 'yes').length;
    const replyInput = body0?.querySelector('.reply-input');
    const sortBtn = body0?.querySelector('.sort-reply');
    const moreBtn = body0?.querySelector('.c-reply__head .more-reply');
    const nativeBadge = document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');

    return {
      wallOpen: Boolean(wall?.classList.contains('bb-open')),
      slotCount: slots.length,
      c0Active: Boolean(c0?.classList.contains('bb-wall-card--active')),
      c0HasLeft: Boolean(body0?.querySelector('.bb-x-left')),
      c0HasRight: Boolean(body0?.querySelector('.bb-x-right')),
      c0TagCount: c0 ? c0.querySelectorAll('.bb-wall-header-tag').length : 0,
      c0Counter: c0?.querySelector('.bb-wall-header-counter')?.textContent?.trim() || '',
      c1Loaded: Boolean(c1?.querySelector('.bb-notice-dialog-body .bb-x-left')),
      c2Skeleton: Boolean(c2?.querySelector('.bb-notice-dialog-skeleton')),
      hasForumC: Boolean(window.Forum?.C),
      hasSticker: Boolean(window.Bahamut?.Sticker),
      hasBahaGifCss: Boolean(document.querySelector('link[href*="baha_gif.css"]')),
      hasTemplates: Boolean(document.getElementById('optionMenu') && document.getElementById('postInfo') && document.getElementById('replyMenu')),
      stickerInit: Boolean(body0?._bbStickerInit),
      replyInputHasTippy: replyInput ? Boolean(replyInput._tippy) : null,
      commentCount: commentNodes.length,
      formattedComments,
      hasSortBtn: Boolean(sortBtn),
      sortBound: Boolean(sortBtn?._bbSortBound),
      hasMoreBtn: Boolean(moreBtn && getComputedStyle(moreBtn).display !== 'none'),
      hasPswp: Boolean(document.querySelector('.pswp') && typeof window.PhotoSwipe === 'function'),
      nativeBadgeCleared: Boolean(nativeBadge && getComputedStyle(nativeBadge).display === 'none' && nativeBadge.textContent.trim() === '0'),
      c0Rect: c0 ? { left: Math.round(c0.getBoundingClientRect().left), top: Math.round(c0.getBoundingClientRect().top), w: Math.round(c0.getBoundingClientRect().width), h: Math.round(c0.getBoundingClientRect().height) } : null
    };
  })()`);

  assert(apiCallCount === 1, `Notification API called once (got ${apiCallCount})`);
  assert(wallOpenState.wallOpen && wallOpenState.slotCount === 3, `Wall opened with 3 deduplicated cards (got ${wallOpenState.slotCount})`);
  assert(wallOpenState.c0Active && wallOpenState.c0HasLeft && wallOpenState.c0HasRight, 'Card 0 rendered split-pane layout on B.php');
  assert(wallOpenState.c0TagCount === 2 && wallOpenState.c0Counter === '1 / 3', `Card 0 shows 2 merged tags & counter "1 / 3" (got tags=${wallOpenState.c0TagCount}, counter="${wallOpenState.c0Counter}")`);
  assert(wallOpenState.c1Loaded && wallOpenState.c2Skeleton, 'Card 1 preloaded & Card 2 stayed skeleton');
  assert(wallOpenState.hasForumC && wallOpenState.hasSticker && wallOpenState.hasBahaGifCss, 'Lazy-loaded forum_c.js, sticker.js, and baha_gif.css on first open');
  assert(wallOpenState.hasTemplates, 'Imported hidden Tippy templates (#optionMenu, #postInfo, #replyMenu) from Co.php');
  assert(wallOpenState.stickerInit, 'Sticker delegate initialized on dialog container');
  assert(wallOpenState.replyInputHasTippy !== false, 'Comment .reply-input tippy initialized cleanly');
  if (wallOpenState.commentCount > 0) {
    assert(wallOpenState.formattedComments === wallOpenState.commentCount, `All ${wallOpenState.commentCount} comments formatted by Forum.C.commentFormatter`);
  }
  if (wallOpenState.hasSortBtn) {
    assert(wallOpenState.sortBound, 'Comment sort dropdown bound inside dialog on B.php');
  }
  assert(wallOpenState.nativeBadgeCleared, 'Native topbar badge cleared immediately after wall open');

  const dups0 = await countDuplicateForumIds();
  assert(dups0.length === 0, `Zero duplicate IDs when Card 0 active (got ${JSON.stringify(dups0)})`);

  // Test sort dropdown interaction if present on Card 0
  if (wallOpenState.hasSortBtn) {
    await realClick('.bb-wall-card--active .sort-reply');
    await sleep(250);
    const sortMenuVisible = await evalJs(`Boolean(document.querySelector('.bb-notice-wall-backdrop .tippy-box .dropdown-menu'))`);
    assert(sortMenuVisible, 'Clicking comment sort control opened Tippy dropdown menu inside wall on B.php');
    // Click second sort option to close & test sort
    await realClick('.bb-notice-wall-backdrop .tippy-box .dropdown-menu a');
    await sleep(200);
  }

  // Test expand comments if more-reply is visible on Card 0
  if (wallOpenState.hasMoreBtn) {
    await realClick('.bb-wall-card--active .c-reply__head .more-reply');
    await sleep(1000);
    const expanded = await evalJs(`Boolean(document.querySelector('.bb-wall-card--active .c-reply__head .hide-reply:not(.is-hide)'))`);
    assert(expanded, 'Clicking more-reply expanded comments via /ajax/moreCommend.php inside wall on B.php');
  }

  // Test PhotoSwipe open & close via bb:open-photoswipe on B.php
  await evalJs(`window.dispatchEvent(new CustomEvent('bb:open-photoswipe', { detail: { src: 'https://i2.bahamut.com.tw/bahaLOGO_1200x630.jpg' } }))`);
  await sleep(300);
  const pswpOpened = await evalJs(`Boolean(document.querySelector('.pswp.pswp--open'))`);
  assert(pswpOpened, 'PhotoSwipe lightbox opened cleanly on B.php via bb:open-photoswipe');
  await realClick('.pswp__button--close');
  await sleep(250);

  await screenshot('harness/.artifacts/bpage_wall_light.png');

  // Dark theme wall screenshot
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(200);
  await screenshot('harness/.artifacts/bpage_wall_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(150);

  // -------------------------------------------------------
  // 5. Switch cards with 50/150/400/1500ms transition sampling + close -> recent pill -> resume -> dismiss
  // -------------------------------------------------------
  await realClick('.bb-wall-edge-btn--next');
  const transitionSamples = [];
  for (const delta of [50, 100, 250, 1100]) {
    await sleep(delta);
    const snap = await evalJs(`(() => {
      const c1 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-card');
      return { active: Boolean(c1?.classList.contains('bb-wall-card--active')), top: Math.round(c1.getBoundingClientRect().top) };
    })()`);
    transitionSamples.push(snap);
  }
  assert(transitionSamples.every((s) => s.active), 'Card 1 remained active across 50/150/400/1500ms transition samples');

  const card2LazyLoaded = await evalJs(`Boolean(document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="2"] .bb-notice-dialog-body .bb-x-left'))`);
  assert(card2LazyLoaded, 'Card 2 lazily loaded once Card 1 became active');

  // Rapid ArrowDown / ArrowUp
  await realKey('ArrowDown');
  await sleep(60);
  await realKey('ArrowUp');
  await sleep(450);
  const settledCard1 = await evalJs(`Boolean(document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-card')?.classList.contains('bb-wall-card--active'))`);
  assert(settledCard1, 'Rapid ArrowDown/ArrowUp settled cleanly on Card 1');

  // Close wall via left side-zone click + mid-transition sampling
  const sideX = Math.max(10, Math.round(wallOpenState.c0Rect.left / 2));
  const sideY = Math.round(900 / 2);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sideX, y: sideY, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sideX, y: sideY, button: 'left', clickCount: 1 });
  for (const delta of [50, 100, 250]) {
    await sleep(delta);
    const stillOpen = await evalJs(`document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open')`);
    assert(!stillOpen, `Wall remained closed at +${delta}ms sample`);
  }

  const recentPillState = await evalJs(`(() => {
    const p = document.querySelector('.bb-unread-wall-pill');
    return {
      visible: p.classList.contains('bb-visible'),
      recentMode: p.classList.contains('bb-unread-wall-pill--recent'),
      text: p.querySelector('.bb-unread-wall-pill-text')?.textContent?.trim()
    };
  })()`);
  assert(
    recentPillState.visible && recentPillState.recentMode && recentPillState.text === '最近通知 (2/3)',
    `Wall closed to recent pill "最近通知 (2/3)" (got ${JSON.stringify(recentPillState)})`
  );
  await screenshot('harness/.artifacts/bpage_recent_pill.png');

  // Reopen from recent pill -> resumes at 2/3 without re-fetching API
  const apiBeforeResume = apiCallCount;
  await realClick('.bb-unread-wall-pill-text');
  await sleep(450);
  const resumeState = await evalJs(`({
    open: document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open'),
    counter: document.querySelector('.bb-wall-card--active .bb-wall-header-counter')?.textContent?.trim()
  })`);
  assert(apiCallCount === apiBeforeResume, 'Reopening from recent pill made zero extra notification API calls');
  assert(resumeState.open && resumeState.counter === '2 / 3', `Resumed cleanly at Card 1 "2 / 3" (got "${resumeState.counter}")`);

  // Close with Esc and dismiss recent pill with ×
  await realKey('Escape');
  await sleep(250);
  await realClick('.bb-unread-wall-pill-dismiss');
  await sleep(200);
  const dismissed = await evalJs(`!document.querySelector('.bb-unread-wall-pill').classList.contains('bb-visible')`);
  assert(dismissed, 'Clicking × dismissed recent pill cleanly');

  // -------------------------------------------------------
  // 6. Notice Popover Quick-Preview Dialog Lifecycle on B.php
  // -------------------------------------------------------
  await evalJs(`(() => {
    const popover = document.querySelector('.notice-popover');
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
        <a id="bbTestCoLink" href="https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}" class="member-service__content">
          <div class="member-service__inner"><p class="member-service__msg">測試單樓留言通知</p><time class="member-service__time">1 分鐘前</time></div>
        </a>
      </li>
      <li class="member-service__item">
        <a id="bbTestCLink" href="https://forum.gamer.com.tw/C.php?bsn=${bsn}&snA=${f1.snA}" class="member-service__content" target="_blank">
          <div class="member-service__inner"><p class="member-service__msg">在討論串中有了新的回應</p><time class="member-service__time">3 分鐘前</time></div>
        </a>
      </li>
    \`;
  })()`);
  await sleep(200);

  // Real click single-floor Co.php link -> opens split-pane preview dialog
  await realClick('#bbTestCoLink', { scrollIntoView: false });
  await sleep(1600);

  const previewOpenState = await evalJs(`(() => {
    const dlg = document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)');
    const body = dlg?.querySelector('.bb-notice-dialog-body');
    const comments = body ? Array.from(body.querySelectorAll('.comment_content')) : [];
    return {
      open: Boolean(dlg?.classList.contains('bb-open')),
      hasLeft: Boolean(body?.querySelector('.bb-x-left')),
      hasRight: Boolean(body?.querySelector('.bb-x-right')),
      title: dlg?.querySelector('.bb-notice-dialog-title')?.textContent?.trim() || '',
      stickerInit: Boolean(body?._bbStickerInit),
      formattedCount: comments.filter((c) => c.getAttribute('data-formatted') === 'yes').length,
      totalComments: comments.length
    };
  })()`);
  assert(
    previewOpenState.open && previewOpenState.hasLeft && previewOpenState.hasRight,
    `Single-floor Co.php click opened split-pane preview dialog on B.php (title="${previewOpenState.title.slice(0, 30)}")`
  );
  assert(previewOpenState.stickerInit, 'Quick-preview dialog hydrated sticker delegate');
  if (previewOpenState.totalComments > 0) {
    assert(previewOpenState.formattedCount === previewOpenState.totalComments, 'Quick-preview dialog formatted all comments');
  }

  await screenshot('harness/.artifacts/bpage_preview_light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(200);
  await screenshot('harness/.artifacts/bpage_preview_dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(150);

  // Close via close button
  await realClick('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop) .bb-modal-close', { scrollIntoView: false });
  for (const delta of [50, 150, 300]) {
    await sleep(delta);
    const isOpen = await evalJs(`document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open')`);
    assert(!isOpen, `Preview dialog stayed closed at +${delta}ms after close button`);
  }

  // Reopen & close via Esc
  await realClick('#bbTestCoLink', { scrollIntoView: false });
  await sleep(600);
  await realKey('Escape');
  await sleep(250);
  const closedByEsc = await evalJs(`!document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open')`);
  assert(closedByEsc, 'Preview dialog closed cleanly via Escape');

  // Reopen & close via backdrop click
  await realClick('#bbTestCoLink', { scrollIntoView: false });
  await sleep(600);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 10, y: 450, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 10, y: 450, button: 'left', clickCount: 1 });
  await sleep(250);
  const closedByBackdrop = await evalJs(`!document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open')`);
  assert(closedByBackdrop, 'Preview dialog closed cleanly via backdrop click');

  // Multi-post C.php link must NOT be intercepted
  const cLinkIntercepted = await evalJs(`(() => {
    const link = document.getElementById('bbTestCLink');
    let preventedByExtension = false;
    link.addEventListener('click', (e) => {
      preventedByExtension = e.defaultPrevented;
      e.preventDefault(); // Prevent navigation in test runner
    }, { once: true });
    link.click();
    const dlgOpen = document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open');
    return { preventedByExtension, dlgOpen };
  })()`);
  assert(!cLinkIntercepted.preventedByExtension && !cLinkIntercepted.dlgOpen, 'Multi-post C.php link inside .notice-popover is NOT intercepted');

  // Disabling bb_notice_preview setting stops intercepting Co.php links
  const disabledSettingCheck = await evalJs(`(() => {
    window.dispatchEvent(new CustomEvent('bb:notice-preview-setting', { detail: { enabled: false } }));
    const link = document.getElementById('bbTestCoLink');
    let preventedByExtension = false;
    link.addEventListener('click', (e) => {
      preventedByExtension = e.defaultPrevented;
      e.preventDefault(); // Prevent navigation in test runner
    }, { once: true });
    link.click();
    const dlgOpen = document.querySelector('.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)').classList.contains('bb-open');
    window.dispatchEvent(new CustomEvent('bb:notice-preview-setting', { detail: { enabled: true } }));
    return { preventedByExtension, dlgOpen };
  })()`);
  assert(!disabledSettingCheck.preventedByExtension && !disabledSettingCheck.dlgOpen, 'Disabling bb_notice_preview setting stops intercepting Co.php links');

  // Hide test popover and verify B.php native list integrity after all interactions
  const postIntegrity = await evalJs(`(() => {
    const popover = document.querySelector('.notice-popover');
    if (popover) popover.style.display = 'none';
    const bList = document.querySelector('.b-list-wrap');
    const row = document.querySelector('.b-list__row');
    return {
      bListWidth: bList ? Math.round(bList.getBoundingClientRect().width) : 0,
      rowDisplay: row ? getComputedStyle(row).display : '',
      leakedStashed: document.querySelectorAll('[id*="__bb_bg_"], [id*="__bb_w"]').length
    };
  })()`);
  assert(
    postIntegrity.bListWidth === initState.bListWidth && postIntegrity.rowDisplay === initState.firstRowDisplay && postIntegrity.leakedStashed === 0,
    `B.php native list geometry & styles 100% preserved after lazy-loading & interactions (width=${postIntegrity.bListWidth}px)`
  );

  return { ok: true, assertionsCount: assertions.length, assertions };
}
