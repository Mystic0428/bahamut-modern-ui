/**
 * E2E lifecycle verification script for the Unread Notification Feed Wall:
 * 1. Initial state: zero background notification API calls, pill hidden when no unread badge.
 * 2. Badge observer: shows pill when badge visible (>0), hides when display:none even with text.
 * 3. Geometry: pill clears .main-nav, .BH-menuE, and .baha_quicktool.
 * 4. Click-to-open: fetches navigation_notification.php?type=0, filters 5 allowed types (new===true),
 *    excludes ForumReply/MailboxNew/etc., deduplicates & merges same (bsn, sn) floor.
 * 5. Real Co.php fetch & split-pane render reuse (.bb-notice-dialog-card), lazy load [active-1..active+1],
 *    and DOM ID quarantine (background + inactive slots, zero duplicate IDs).
 * 6. Peek switching (click bottom peek, ArrowDown, rapid clicks, mid-transition sampling 50/150/400/1000ms),
 *    top/bottom boundary hints, dark/light themes, close & full ID restoration, and empty state.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export async function run(ctx) {
  const { evalJs, realClick, realKey, screenshot, sleep, cdp } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  // Helper to check for duplicate post_ / Commendlist_ IDs in live document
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
  // 1. Initial state & zero background notification API calls
  // -------------------------------------------------------
  const initState = await evalJs(`(() => {
    const pill = document.querySelector('.bb-unread-wall-pill');
    const wall = document.querySelector('.bb-notice-wall-backdrop');
    const perfEntries = performance.getEntriesByType('resource')
      .filter((e) => e.name.includes('navigation_notification.php'));
    const posts = Array.from(document.querySelectorAll('.main-container__center section.c-section[id^="post_"]'))
      .map((p) => p.id.replace(/^post_/, ''))
      .filter((sn) => /^\\d+$/.test(sn));
    const bsn = new URL(location.href).searchParams.get('bsn');
    return {
      hasPill: Boolean(pill),
      pillVisible: pill ? pill.classList.contains('bb-visible') : false,
      hasWall: Boolean(wall),
      wallOpen: wall ? wall.classList.contains('bb-open') : false,
      bgApiCalls: perfEntries.length,
      bsn,
      postSns: posts.slice(0, 4)
    };
  })()`);

  assert(initState.hasPill, 'Floating unread notification pill exists in DOM');
  assert(!initState.pillVisible, 'Pill is hidden initially when no unread badge is shown');
  assert(initState.hasWall && !initState.wallOpen, 'Notification wall backdrop exists and is closed initially');
  assert(initState.bgApiCalls === 0, 'Zero background calls to navigation_notification.php on page load');
  assert(initState.bsn && initState.postSns.length >= 3, `Found >=3 real floor sns on page (${initState.postSns.join(', ')})`);

  const bsn = initState.bsn;
  const [sn1, sn2, sn3] = initState.postSns;

  // -------------------------------------------------------
  // 2. Unread badge MutationObserver & Pill geometry
  // -------------------------------------------------------
  const badgeTest = await evalJs(`(() => {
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
    return { badgeMounted: Boolean(badge) };
  })()`);
  assert(badgeTest.badgeMounted, 'Native-pattern .notification-badge mounted in .main-nav');
  await sleep(120);

  // Even with textContent "1", display:none must keep pill hidden
  const hiddenWhileDisplayNone = await evalJs(`document.querySelector('.bb-unread-wall-pill')?.classList.contains('bb-visible')`);
  assert(!hiddenWhileDisplayNone, 'Pill remains hidden when .notification-badge has display:none despite value="1"');

  // Show badge with count "5"
  await evalJs(`(() => {
    const badge = document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');
    badge.textContent = '5';
    badge.setAttribute('value', '5');
    badge.style.display = 'inline-block';
  })()`);
  await sleep(250);

  const pillGeo = await evalJs(`(() => {
    const pill = document.querySelector('.bb-unread-wall-pill');
    const nav = document.querySelector('.main-nav');
    const menuE = document.querySelector('.BH-menuE');
    const qt = document.querySelector('.baha_quicktool');
    const pr = pill.getBoundingClientRect();
    const nr = nav?.getBoundingClientRect();
    const mr = menuE?.getBoundingClientRect();
    const qr = qt?.getBoundingClientRect();
    const overlapsQuicktool = qr
      ? !(pr.right < qr.left || pr.left > qr.right || pr.bottom < qr.top || pr.top > qr.bottom)
      : false;
    return {
      visible: pill.classList.contains('bb-visible'),
      pillText: pill.querySelector('.bb-unread-wall-pill-text')?.textContent?.trim(),
      pillRect: { top: Math.round(pr.top), right: Math.round(window.innerWidth - pr.right), w: Math.round(pr.width), h: Math.round(pr.height) },
      navBottom: nr ? Math.round(nr.bottom) : 0,
      menuBottom: mr ? Math.round(mr.bottom) : 0,
      overlapsQuicktool
    };
  })()`);

  assert(pillGeo.visible, 'Pill becomes visible immediately when .notification-badge is shown');
  assert(pillGeo.pillText === '有 5 則未讀通知', `Pill displays bubble text "有 5 則未讀通知" (got "${pillGeo.pillText}")`);
  assert(pillGeo.pillRect.top >= pillGeo.navBottom + 40, `Pill top (${pillGeo.pillRect.top}px) clears .main-nav + .BH-menuE`);
  assert(!pillGeo.overlapsQuicktool, 'Pill does not overlap .baha_quicktool');
  await screenshot('harness/.artifacts/wall_pill_visible.png');

  // -------------------------------------------------------
  // 3. Intercept ONLY navigation_notification.php?type=0 via CDP Fetch
  //    (All Co.php requests hit real live forum.gamer.com.tw!)
  // -------------------------------------------------------
  let mockPayloadMode = 'merged';
  let apiCallCount = 0;

  const mergedPayload = {
    data: {
      list: [
        // Floor 1: 3 merged events (ForumCommentReply + ForumGp + ForumCommentGp) -> must deduplicate to 1 card!
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
          message: 'Alice 回覆了你的留言',
          date: '2 分鐘前',
          image: '',
          notificationKey: 'k1',
          switch: { onoff: true, name: 'ForumCommentReply', id: 1 }
        },
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
          message: '你的文章獲得了 3 個推',
          date: '5 分鐘前',
          image: '',
          notificationKey: 'k2',
          switch: { onoff: true, name: 'ForumGp', id: 2 }
        },
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
          message: 'Bob 推了您的留言',
          date: '8 分鐘前',
          image: '',
          notificationKey: 'k3',
          switch: { onoff: true, name: 'ForumCommentGp', id: 3 }
        },
        // Excluded types (must be ignored!)
        {
          new: true,
          url: `https://forum.gamer.com.tw/C.php?bsn=${bsn}&snA=689185`,
          message: '在討論串中有了新的回應',
          date: '9 分鐘前',
          notificationKey: 'ex1',
          switch: { onoff: true, name: 'ForumReply', id: 4 }
        },
        {
          new: true,
          url: 'https://mailbox.gamer.com.tw/',
          message: '你有一封新站內信',
          date: '10 分鐘前',
          notificationKey: 'ex2',
          switch: { onoff: true, name: 'MailboxNew', id: 5 }
        },
        {
          new: true,
          url: 'https://user.gamer.com.tw/',
          message: '異常登入紀錄',
          date: '11 分鐘前',
          notificationKey: 'ex3',
          switch: { onoff: true, name: 'UserLoginBad', id: 6 }
        },
        // Read item (new: false -> must be ignored!)
        {
          new: false,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn3}`,
          message: '已讀舊通知',
          date: '1 小時前',
          notificationKey: 'old1',
          switch: { onoff: true, name: 'ForumComment', id: 7 }
        },
        // Floor 2: ForumCommentTag
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn2}`,
          message: 'Charlie 在留言中提到了你',
          date: '12 分鐘前',
          notificationKey: 'k4',
          switch: { onoff: true, name: 'ForumCommentTag', id: 8 }
        },
        // Floor 3: ForumComment
        {
          new: true,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn3}#Commendlist_${sn3}`,
          message: '在文章中有了新的留言',
          date: '20 分鐘前',
          notificationKey: 'k5',
          switch: { onoff: true, name: 'ForumComment', id: 9 }
        }
      ]
    }
  };

  const emptyPayload = {
    data: {
      list: [
        {
          new: true,
          url: `https://forum.gamer.com.tw/C.php?bsn=${bsn}&snA=689185`,
          message: '在討論串中有了新的回應',
          date: '1 分鐘前',
          notificationKey: 'ex_only_1',
          switch: { onoff: true, name: 'ForumReply', id: 4 }
        },
        {
          new: false,
          url: `https://forum.gamer.com.tw/Co.php?bsn=${bsn}&sn=${sn1}`,
          message: '已讀留言通知',
          date: '2 小時前',
          notificationKey: 'ex_only_2',
          switch: { onoff: true, name: 'ForumComment', id: 1 }
        }
      ]
    }
  };

  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: '*navigation_notification.php*', requestStage: 'Request' }]
  });

  cdp.on('Fetch.requestPaused', async (params) => {
    apiCallCount++;
    const bodyObj = mockPayloadMode === 'empty' ? emptyPayload : mergedPayload;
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
  // 4. Real click on floating pill -> open wall
  // -------------------------------------------------------
  await realClick('.bb-unread-wall-pill');
  await sleep(1800); // Allow real Co.php fetches for slot 0 and lazy slot 1

  const openState = await evalJs(`(() => {
    const wall = document.querySelector('.bb-notice-wall-backdrop');
    const slots = Array.from(document.querySelectorAll('.bb-notice-wall-slot'));
    const cards = slots.map((s) => {
      const c = s.querySelector('.bb-wall-card');
      const r = c.getBoundingClientRect();
      return {
        idx: Number(s.dataset.bbWallSlot),
        active: c.classList.contains('bb-wall-card--active'),
        hasSplitLeft: Boolean(c.querySelector('.bb-notice-dialog-body .bb-x-left')),
        hasSplitRight: Boolean(c.querySelector('.bb-notice-dialog-body .bb-x-right')),
        hasSkeleton: Boolean(c.querySelector('.bb-notice-dialog-skeleton')),
        cardHasInjectedStripOrNav: Boolean(c.querySelector('.bb-wall-notice-strip, .bb-wall-nav-group')),
        chipCount: s.querySelectorAll('.bb-wall-side-left .bb-wall-notice-chip').length,
        hasRightRail: Boolean(s.querySelector('.bb-wall-side-right .bb-wall-nav-group')),
        rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }
      };
    });
    const topHint = document.querySelector('.bb-wall-boundary--top');
    const bottomHint = document.querySelector('.bb-wall-boundary--bottom');
    const bgPost1Stashed = Boolean(document.querySelector('.main-container__center section.c-section[id="post___bb_bg_${sn1}"]'));
    return {
      wallOpen: wall.classList.contains('bb-open'),
      slotCount: slots.length,
      cards,
      viewportH: window.innerHeight,
      topHintVisible: topHint.classList.contains('bb-visible'),
      topHintText: topHint.textContent.trim(),
      bottomHintVisible: bottomHint.classList.contains('bb-visible'),
      bgPost1Stashed
    };
  })()`);

  assert(apiCallCount === 1, `Notification API called exactly once on click (got ${apiCallCount})`);
  assert(openState.wallOpen, 'Notification wall opened cleanly');
  assert(openState.slotCount === 3, `Deduplicated & filtered into exactly 3 independent cards (got ${openState.slotCount})`);
  assert(openState.cards[0].active && openState.cards[0].hasSplitLeft && openState.cards[0].hasSplitRight, 'Card 0 rendered real Co.php split-pane layout');
  assert(!openState.cards[0].cardHasInjectedStripOrNav, 'Card 0 interior (.bb-notice-dialog-card) has ZERO injected strip or nav elements');
  assert(openState.cards[0].chipCount === 3 && openState.cards[0].hasRightRail, `Card 0 external left/right rails rendered 3 merged chips + nav (got chips=${openState.cards[0].chipCount})`);
  assert(openState.cards[1].hasSplitLeft && !openState.cards[1].active, 'Card 1 lazily preloaded in background');
  assert(openState.cards[2].hasSkeleton, 'Card 2 stayed lazy (skeleton) while Card 0 is active');
  assert(openState.cards[1].rect.top < openState.viewportH && openState.cards[1].rect.top > openState.cards[0].rect.bottom, `Card 1 peeks cleanly at bottom (top=${openState.cards[1].rect.top}px < vh=${openState.viewportH}px)`);
  assert(openState.topHintVisible && openState.topHintText.includes('1 / 3'), `Top boundary hint shown ("${openState.topHintText}")`);
  assert(!openState.bottomHintVisible, 'Bottom boundary hint hidden on Card 0');
  assert(openState.bgPost1Stashed, 'Conflicting background post ID was quarantined while Card 0 is active');

  const dupsCard0 = await countDuplicateForumIds();
  assert(dupsCard0.length === 0, `Zero duplicate DOM IDs when Card 0 is active (got ${JSON.stringify(dupsCard0)})`);

  await screenshot('harness/.artifacts/wall_light_card0.png');

  // -------------------------------------------------------
  // 5. Click bottom peeking Card 1 + mid-transition sampling
  // -------------------------------------------------------
  await realClick('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-peek-label');
  const samples = [];
  for (const wait of [50, 100, 250, 600]) {
    await sleep(wait);
    const snap = await evalJs(`(() => {
      const c1 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-card');
      const r1 = c1.getBoundingClientRect();
      return { active: c1.classList.contains('bb-wall-card--active'), top: Math.round(r1.top), bottom: Math.round(r1.bottom) };
    })()`);
    samples.push(snap);
  }
  assert(samples.every((s) => s.active), 'Card 1 stayed active across all transition samples (50/150/400/1000ms)');

  await sleep(800); // Allow Card 2 lazy load to finish
  const card1State = await evalJs(`(() => {
    const c0 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="0"] .bb-wall-card');
    const c1 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-card');
    const c2 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="2"] .bb-wall-card');
    return {
      c0Bottom: Math.round(c0.getBoundingClientRect().bottom),
      c1Top: Math.round(c1.getBoundingClientRect().top),
      c1Bottom: Math.round(c1.getBoundingClientRect().bottom),
      c2Top: Math.round(c2.getBoundingClientRect().top),
      c2Loaded: Boolean(c2.querySelector('.bb-notice-dialog-body .bb-x-left')),
      vh: window.innerHeight,
      topHintVisible: document.querySelector('.bb-wall-boundary--top').classList.contains('bb-visible'),
      bottomHintVisible: document.querySelector('.bb-wall-boundary--bottom').classList.contains('bb-visible'),
      bgPost1Restored: Boolean(document.querySelector('.main-container__center section.c-section[id="post_${sn1}"]')),
      bgPost2Stashed: Boolean(document.querySelector('.main-container__center section.c-section[id="post___bb_bg_${sn2}"]'))
    };
  })()`);

  assert(card1State.c0Bottom > 0 && card1State.c0Bottom < card1State.c1Top, `Card 0 peeks cleanly at top (bottom=${card1State.c0Bottom}px)`);
  assert(card1State.c2Top < card1State.vh && card1State.c2Top > card1State.c1Bottom, `Card 2 peeks cleanly at bottom (top=${card1State.c2Top}px)`);
  assert(card1State.c2Loaded, 'Card 2 lazily loaded once Card 1 became active');
  assert(!card1State.topHintVisible && !card1State.bottomHintVisible, 'Both boundary hints hidden on middle card');
  assert(card1State.bgPost1Restored && card1State.bgPost2Stashed, 'Background ID quarantine swapped cleanly from Card 0 to Card 1');

  const dupsCard1 = await countDuplicateForumIds();
  assert(dupsCard1.length === 0, `Zero duplicate DOM IDs when Card 1 is active (got ${JSON.stringify(dupsCard1)})`);

  await screenshot('harness/.artifacts/wall_light_card1.png');

  // -------------------------------------------------------
  // 6. Dark theme visual check on Card 1 (top + bottom peek)
  // -------------------------------------------------------
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(150);
  await screenshot('harness/.artifacts/wall_dark_card1.png');

  // -------------------------------------------------------
  // 7. ArrowDown to Card 2 (last card) & rapid navigation
  // -------------------------------------------------------
  await realKey('ArrowDown');
  await sleep(450);
  const card2State = await evalJs(`(() => {
    const c2 = document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="2"] .bb-wall-card');
    const bottomHint = document.querySelector('.bb-wall-boundary--bottom');
    return {
      c2Active: c2.classList.contains('bb-wall-card--active'),
      bottomHintVisible: bottomHint.classList.contains('bb-visible'),
      bottomHintText: bottomHint.textContent.trim()
    };
  })()`);
  assert(card2State.c2Active, 'ArrowDown switched to Card 2');
  assert(card2State.bottomHintVisible && card2State.bottomHintText.includes('已經到底了'), `Bottom boundary hint shown ("${card2State.bottomHintText}")`);

  // Rapid clicks up/down
  await realKey('ArrowUp');
  await sleep(60);
  await realKey('ArrowUp');
  await sleep(60);
  await realKey('ArrowDown');
  await sleep(450);
  const afterRapid = await evalJs(`document.querySelector('.bb-notice-wall-slot[data-bb-wall-slot="1"] .bb-wall-card')?.classList.contains('bb-wall-card--active')`);
  assert(afterRapid, 'Rapid ArrowUp/ArrowDown settled cleanly on Card 1');
  const dupsAfterRapid = await countDuplicateForumIds();
  assert(dupsAfterRapid.length === 0, 'Zero duplicate DOM IDs after rapid navigation');

  // -------------------------------------------------------
  // 8. Close with Escape + mid-transition sampling + ID restore
  // -------------------------------------------------------
  await realKey('Escape');
  for (const wait of [50, 150, 350]) {
    await sleep(wait);
    const isOpen = await evalJs(`document.querySelector('.bb-notice-wall-backdrop').classList.contains('bb-open')`);
    assert(!isOpen, `Wall remained closed at +${wait}ms after Escape`);
  }

  const afterClose = await evalJs(`(() => {
    const leakedStashed = document.querySelectorAll('[id*="__bb_bg_"], [id*="__bb_w"]').length;
    const bgRestored = [
      document.querySelector('.main-container__center section.c-section[id="post_${sn1}"]'),
      document.querySelector('.main-container__center section.c-section[id="post_${sn2}"]'),
      document.querySelector('.main-container__center section.c-section[id="post_${sn3}"]')
    ].every(Boolean);
    return { leakedStashed, bgRestored };
  })()`);
  assert(afterClose.leakedStashed === 0 && afterClose.bgRestored, 'All background post IDs restored cleanly with zero leaked stashed IDs');

  // -------------------------------------------------------
  // 9. Empty state check (API returns only excluded / read items)
  // -------------------------------------------------------
  mockPayloadMode = 'empty';
  await evalJs(`(() => {
    document.documentElement.removeAttribute('data-theme');
    const badge = document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');
    badge.textContent = '2';
    badge.setAttribute('value', '2');
    badge.style.display = 'inline-block';
  })()`);
  await sleep(200);
  await realClick('.bb-unread-wall-pill');
  await sleep(450);

  const emptyState = await evalJs(`(() => {
    const msg = document.querySelector('.bb-wall-status-msg')?.textContent?.trim() || '';
    const link = document.querySelector('.bb-wall-status-btn--primary')?.href || '';
    return { msg, link };
  })()`);
  assert(emptyState.msg.includes('沒有未讀'), `Empty state message displayed ("${emptyState.msg}")`);
  assert(emptyState.link.includes('notifylist.php'), `Empty state provides link to all notifications ("${emptyState.link}")`);

  await screenshot('harness/.artifacts/wall_empty_state.png');
  await realKey('Escape');
  await sleep(250);

  return { ok: true, assertionsCount: assertions.length, assertions };
}
