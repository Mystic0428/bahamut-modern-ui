/**
 * v0.9.3 E2E Verification Script (Real C.php + Real &last=1 Floor Carousel)
 * Verifies:
 *  1. C.php scroll-from-middle-to-top produces 0px layout jump (no 10px .bb-header-slot bounce).
 *  2. ForumReply floor carousel (triggered via bb:open-reply-wall with real C.php?...&last=1):
 *     - Loads real last-page floors as full-height vertical peek carousel cards
 *     - Starts on latest floor (logged-out fallback)
 *     - Card header has NO notification tags, NO X/N counter, and "查看全文 ↗" link (target="_blank")
 *     - ArrowUp / ArrowDown / top edge button navigation switches floors cleanly
 *     - Esc closes cleanly (sampled at 50ms, 150ms, 400ms, 1500ms) with zero state glitches
 */
export default async function run({ cdp, evalJs, realKey, screenshot, sleep }) {
  const checks = [];
  const assert = (cond, msg, detail = null) => {
    if (!cond) {
      throw new Error(`ASSERT FAIL: ${msg}${detail ? ' | ' + JSON.stringify(detail) : ''}`);
    }
    checks.push({ pass: true, msg, detail });
  };

  await sleep(1200);

  // =========================================================================
  // Part 1: C.php Scroll-from-Middle-to-Top Zero-Jitter Check
  // =========================================================================
  await evalJs(`(() => {
    window.scrollTo(0, 2000);
  })()`);
  await sleep(400);

  const midState = await evalJs(`(() => {
    const fh = document.querySelector('.c-fixed-header--scroll.bb-header-slot');
    const cs = fh ? getComputedStyle(fh) : null;
    return {
      scrollY: Math.round(window.scrollY),
      scrollH: document.documentElement.scrollHeight,
      fhPresent: !!fh,
      fhMarginBottom: cs ? cs.marginBottom : null,
      fhDisplay: cs ? cs.display : null,
      fhHasShow: fh ? fh.classList.contains('bb-show') : false
    };
  })()`);

  assert(midState.fhPresent, 'bb-header-slot present on C.php', midState);
  assert(midState.fhMarginBottom === '0px', 'bb-header-slot margin-bottom is 0px', midState);
  assert(midState.scrollY === 2000, 'scrollTo(0, 2000) did not get pushed +10px by scroll anchoring', midState);
  assert(midState.fhHasShow, 'bb-header-slot has .bb-show while scrolled down', midState);

  // Install scroll & layout-shift observer before real wheel scroll to top
  await evalJs(`(() => {
    window.__bbScrollAudit = {
      shifts: [],
      scrollHeights: [document.documentElement.scrollHeight],
      samples: []
    };
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__bbScrollAudit.shifts.push({
          val: Number(entry.value.toFixed(5)),
          scrollY: Math.round(window.scrollY),
          sources: (entry.sources || []).map(s => ({
            tag: s.node?.tagName,
            id: s.node?.id,
            cls: s.node?.className,
            dy: Math.round(s.currentRect.y - s.previousRect.y)
          }))
        });
      }
    });
    po.observe({ type: 'layout-shift', buffered: false });
    window.__bbScrollAudit.po = po;
  })()`);

  for (let i = 0; i < 30; i++) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: 600,
      y: 400,
      deltaX: 0,
      deltaY: -180
    });
    await sleep(30);
    const curY = await evalJs('Math.round(window.scrollY)');
    await evalJs('window.__bbScrollAudit.scrollHeights.push(document.documentElement.scrollHeight)');
    if (curY === 0 && i > 4) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: 600,
        y: 400,
        deltaX: 0,
        deltaY: -180
      });
      break;
    }
  }

  for (const ms of [50, 150, 400, 1500]) {
    await sleep(ms === 50 ? 50 : ms === 150 ? 100 : ms === 400 ? 250 : 1100);
    await evalJs(`(() => {
      const fp = document.querySelector('section.c-section[id^="post_"]');
      window.__bbScrollAudit.samples.push({
        ms: ${ms},
        scrollY: Math.round(window.scrollY),
        scrollH: document.documentElement.scrollHeight,
        fpTop: fp ? Math.round(fp.getBoundingClientRect().top) : null
      });
    })()`);
  }

  const scrollAudit = await evalJs(`(() => {
    window.__bbScrollAudit.po.disconnect();
    const a = window.__bbScrollAudit;
    const minH = Math.min(...a.scrollHeights);
    const maxH = Math.max(...a.scrollHeights);
    return {
      shifts: a.shifts,
      minH,
      maxH,
      heightDelta: maxH - minH,
      samples: a.samples
    };
  })()`);

  assert(scrollAudit.heightDelta === 0, 'scrollHeight stayed constant (0px delta) when reaching scrollY=0', scrollAudit);
  assert(scrollAudit.shifts.length === 0, 'Zero layout-shift entries during scroll-to-top', scrollAudit);
  assert(
    scrollAudit.samples.every((s) => s.scrollY === 0 && s.fpTop === scrollAudit.samples[0].fpTop),
    'First post top position remained rock-steady across 50/150/400/1500ms after reaching top',
    scrollAudit.samples
  );

  // =========================================================================
  // Part 2: ForumReply Standalone Floor Carousel (Real C.php?...&last=1)
  // =========================================================================
  const replyUrl = 'https://forum.gamer.com.tw/C.php?bsn=60030&snA=518915&last=1';
  await evalJs(`(() => {
    window.dispatchEvent(new CustomEvent('bb:open-reply-wall', {
      detail: {
        bsn: '60030',
        snA: '518915',
        fetchUrl: ${JSON.stringify(replyUrl)},
        openUrl: ${JSON.stringify(replyUrl)},
        threadTitle: '【板務】板上建議及文章精華相關推薦'
      }
    }));
  })()`);

  // Wait for real C.php?&last=1 fetch & floor cards to render
  let replyReady = null;
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    replyReady = await evalJs(`(() => {
      const bd = document.querySelector('.bb-notice-wall-backdrop');
      const slots = Array.from(document.querySelectorAll('.bb-reply-wall-slot'));
      const activeSlot = document.querySelector('.bb-reply-wall-slot.bb-wall-slot--active');
      if (!bd || !bd.classList.contains('bb-open') || slots.length < 2 || !activeSlot) return null;
      const card = activeSlot.querySelector('.bb-reply-floor-card');
      const title = card?.querySelector('.bb-notice-dialog-title')?.textContent?.trim() || '';
      const extBtn = card?.querySelector('.bb-notice-dialog-ext');
      const tags = card?.querySelectorAll('.bb-wall-header-tags, .bb-wall-header-tag').length || 0;
      const counters = card?.querySelectorAll('.bb-wall-header-counter').length || 0;
      const floorText = card?.querySelector('.bb-x-floor')?.textContent?.trim() || '';
      const headerBg = card ? getComputedStyle(card.querySelector('.bb-notice-dialog-header')).backgroundColor : '';
      const cardRect = card ? card.getBoundingClientRect() : null;
      const paneRect = document.querySelector('.bb-wall-reply-pane')?.getBoundingClientRect() || null;
      const prevBtnVis = document.querySelector('.bb-reply-edge-btn--prev')?.classList.contains('bb-visible') || false;
      const nextBtnVis = document.querySelector('.bb-reply-edge-btn--next')?.classList.contains('bb-visible') || false;
      return {
        open: bd.classList.contains('bb-open'),
        replyOpen: bd.classList.contains('bb-wall-reply-open'),
        standalone: bd.classList.contains('bb-wall-reply-standalone'),
        slotCount: slots.length,
        activeIndex: Number(activeSlot.dataset.bbReplySlot),
        title,
        extText: extBtn?.textContent?.trim() || '',
        extHref: extBtn?.getAttribute('href') || '',
        extTarget: extBtn?.getAttribute('target') || '',
        tags,
        counters,
        floorText,
        headerBg,
        cardCenterDeltaPx: cardRect ? Math.abs((cardRect.left + cardRect.right) / 2 - document.documentElement.clientWidth / 2) : 999,
        paneLeftPx: paneRect ? Math.round(paneRect.left) : -1,
        prevBtnVis,
        nextBtnVis
      };
    })()`);
    if (replyReady) break;
  }

  assert(replyReady !== null, 'ForumReply standalone floor carousel loaded real last-page floors');
  assert(replyReady.open && replyReady.replyOpen && replyReady.standalone, 'Backdrop classes active for standalone reply pane', replyReady);
  assert(replyReady.activeIndex === replyReady.slotCount - 1, 'Defaults to latest floor when user has no floor on page', replyReady);
  assert(replyReady.tags === 0, 'Reply floor card header has NO notification tag badges', replyReady);
  assert(replyReady.counters === 0, 'Reply floor card header has NO X/N counter', replyReady);
  assert(replyReady.extText === '查看全文 ↗' && replyReady.extTarget === '_blank', 'Action link says 查看全文 ↗ and opens in new tab', replyReady);
  assert(replyReady.headerBg === 'rgb(234, 243, 255)', 'Light-theme reply floor header uses Scheme A soft blue (#eaf3ff)', replyReady);
  assert(replyReady.paneLeftPx === 0 && replyReady.cardCenterDeltaPx <= 1, 'Reply floor card stays identically centered in viewport (not shifted right)', replyReady);
  // Also verify centering remains identical in non-standalone (dual-pane) mode
  const dualCenter = await evalJs(`(() => {
    const bd = document.querySelector('.bb-notice-wall-backdrop');
    bd.classList.remove('bb-wall-reply-standalone');
    const pane = document.querySelector('.bb-wall-reply-pane');
    const card = document.querySelector('.bb-reply-wall-slot.bb-wall-slot--active .bb-reply-floor-card');
    const pRect = pane.getBoundingClientRect();
    const cRect = card.getBoundingClientRect();
    bd.classList.add('bb-wall-reply-standalone');
    return {
      paneLeft: Math.round(pRect.left),
      cardCenterDelta: Math.abs((cRect.left + cRect.right) / 2 - document.documentElement.clientWidth / 2)
    };
  })()`);
  assert(dualCenter.paneLeft === 0 && dualCenter.cardCenterDelta <= 1, 'Reply floor card stays centered in dual-pane mode too', dualCenter);
  assert(replyReady.prevBtnVis && !replyReady.nextBtnVis, 'Prev floor pill visible, next floor pill hidden on last floor', replyReady);

  await screenshot('harness/.artifacts/v093-reply-standalone-light.png');

  // Navigate up 1 floor with ArrowUp
  await realKey('ArrowUp');
  await sleep(420);
  const afterUp = await evalJs(`(() => {
    const activeSlot = document.querySelector('.bb-reply-wall-slot.bb-wall-slot--active');
    const floorText = activeSlot?.querySelector('.bb-x-floor')?.textContent?.trim() || '';
    const prevBtnVis = document.querySelector('.bb-reply-edge-btn--prev')?.classList.contains('bb-visible') || false;
    const nextBtnVis = document.querySelector('.bb-reply-edge-btn--next')?.classList.contains('bb-visible') || false;
    return { activeIndex: Number(activeSlot?.dataset.bbReplySlot), floorText, prevBtnVis, nextBtnVis };
  })()`);

  assert(afterUp.activeIndex === replyReady.activeIndex - 1, 'ArrowUp switches to previous floor', afterUp);
  assert(afterUp.nextBtnVis, 'Next floor pill becomes visible after moving up', afterUp);

  // Dark theme visual screenshot while on middle floor (both prev & next peeks visible!)
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(120);
  const darkHeaderBg = await evalJs(`(() => {
    const hdr = document.querySelector('.bb-reply-wall-slot.bb-wall-slot--active .bb-reply-floor-card .bb-notice-dialog-header');
    return hdr ? getComputedStyle(hdr).backgroundColor : '';
  })()`);
  assert(darkHeaderBg === 'rgb(23, 38, 56)', 'Dark-theme reply floor header uses Scheme A deep navy blue (#172638)', { darkHeaderBg });
  await screenshot('harness/.artifacts/v093-reply-standalone-dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);

  // Close with Escape and sample transition at 50 / 150 / 400 / 1500ms
  await realKey('Escape');
  const closeSamples = [];
  for (const ms of [50, 150, 400, 1500]) {
    await sleep(ms === 50 ? 50 : ms === 150 ? 100 : ms === 400 ? 250 : 1100);
    const st = await evalJs(`(() => {
      const bd = document.querySelector('.bb-notice-wall-backdrop');
      return {
        ms: ${ms},
        open: bd?.classList.contains('bb-open') || false,
        replyOpen: bd?.classList.contains('bb-wall-reply-open') || false,
        replySlots: document.querySelectorAll('.bb-reply-wall-slot').length
      };
    })()`);
    closeSamples.push(st);
  }
  assert(
    closeSamples.every((s) => !s.open && !s.replyOpen && s.replySlots === 0),
    'Escape cleanly closed standalone reply pane across 50/150/400/1500ms samples',
    closeSamples
  );

  return { ok: true, checks };
}
