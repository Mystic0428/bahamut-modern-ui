/**
 * "看我的文" ⇄ "看全部" toggle E2E (real thread, real clicks, same-tab navigation):
 * 1. Logged-out full thread: no toggle (nothing to filter by).
 * 2. With a BAHAID cookie: full thread shows "看我的文" (inactive) linking to s_author=<me>, same tab.
 * 3. Real click navigates in the SAME tab (no new target) to the filtered view;
 *    button flips to "看全部" (aria-pressed=true, active style).
 * 4. Scroll to a later floor, real click "看全部": lands on the full thread (no s_author)
 *    with that exact floor in view, even when it lives on a later page.
 * 5. Browser Back returns to the filtered view.
 * 6. Someone else's filter (s_author=<other>) also offers "看全部".
 * Geometry: toggle stays aligned with "回文" in both states.
 */

export async function run(ctx) {
  const { cdp, evalJs, realClick, screenshot, sleep } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  const BSN = '60030';
  const SNA = '518915';
  const ME = 'gary830105'; // author with floors on several pages of this thread
  const OTHER = 'myself2796';
  const threadUrl = `https://forum.gamer.com.tw/C.php?bsn=${BSN}&snA=${SNA}`;

  const pageTargets = async () =>
    (await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page').length;
  const btnState = () => evalJs(`(() => {
    const btn = document.querySelector('.baha_quicktool .bb-my-posts-btn');
    const reply = document.querySelector('.baha_quicktool .bb-quick-reply-btn');
    if (!btn) return { exists: false, url: location.href };
    const r = btn.getBoundingClientRect();
    const rr = reply?.getBoundingClientRect();
    return {
      exists: true,
      url: location.href,
      label: btn.querySelector('.bb-btn-label')?.textContent.trim(),
      pressed: btn.getAttribute('aria-pressed'),
      active: btn.classList.contains('bb-my-posts-active'),
      target: btn.getAttribute('target'),
      href: btn.href,
      title: btn.title,
      color: getComputedStyle(btn).color,
      x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height),
      replyX: rr ? Math.round(rr.left) : null, replyW: rr ? Math.round(rr.width) : null,
      belowReply: rr ? Math.round(r.top - rr.bottom) : null
    };
  })()`);
  const navigate = async (url, waitMs = 3500) => {
    await cdp.send('Page.navigate', { url });
    await sleep(waitMs);
  };

  // 1. Logged out
  await navigate(threadUrl);
  const loggedOut = await btnState();
  assert(!loggedOut.exists, 'Logged-out full thread has no 看我的文 toggle');

  // 2. Simulate the account id the button reads (BAHAID cookie). The server clears a BAHAID
  //    without a real session, so re-plant it in every new document before content scripts run.
  const { identifier: cookieScript } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `document.cookie = 'BAHAID=${ME}; path=/';`
  });
  await navigate(threadUrl);
  const mine = await btnState();
  assert(mine.exists && mine.label === '看我的文' && mine.pressed === 'false' && !mine.active, `Full thread shows inactive 看我的文 (${JSON.stringify(mine)})`);
  assert(mine.target === null, `看我的文 opens in the same tab (target=${mine.target})`);
  assert(mine.href.includes(`s_author=${ME}`) && mine.href.includes(`snA=${SNA}`), `看我的文 links to own filter (${mine.href})`);
  assert(mine.x === mine.replyX && mine.w === mine.replyW && mine.belowReply >= 0 && mine.belowReply <= 16, `Toggle aligned under 回文 (${JSON.stringify(mine)})`);
  await screenshot('harness/.artifacts/my-posts-toggle-off.png');

  // 3. Real click -> same tab filtered view
  const targetsBefore = await pageTargets();
  await realClick('.baha_quicktool .bb-my-posts-btn', { scrollIntoView: false });
  await sleep(4000);
  const targetsAfter = await pageTargets();
  const filtered = await btnState();
  assert(targetsAfter === targetsBefore, `No new tab opened (${targetsBefore} -> ${targetsAfter})`);
  assert(filtered.url.includes(`s_author=${ME}`), `Same tab navigated to own filter (${filtered.url})`);
  assert(filtered.exists && filtered.label === '看全部' && filtered.pressed === 'true' && filtered.active, `Filtered view shows active 看全部 (${JSON.stringify(filtered)})`);
  assert(filtered.title.includes('只顯示我的文'), `Tooltip explains own filter (${filtered.title})`);
  assert(filtered.color !== mine.color, `Active state is visually distinct (${mine.color} -> ${filtered.color})`);
  assert(filtered.x === filtered.replyX && filtered.w === filtered.replyW, 'Active toggle keeps 回文 alignment');
  await screenshot('harness/.artifacts/my-posts-toggle-on.png');

  // 4. Scroll so the LAST filtered floor is at the top, then click 看全部
  const anchor = await evalJs(`(() => {
    const posts = [...document.querySelectorAll('.main-container__center section.c-section[id^="post_"]')];
    const last = posts[posts.length - 1];
    window.scrollTo(0, window.scrollY + last.getBoundingClientRect().top - 140);
    return last.id.replace('post_', '');
  })()`);
  await sleep(600);
  await realClick('.baha_quicktool .bb-my-posts-btn', { scrollIntoView: false });
  await sleep(4500);
  const landed = await evalJs(`(() => {
    const el = document.getElementById('post_${anchor}');
    return {
      url: location.href,
      found: Boolean(el),
      top: el ? Math.round(el.getBoundingClientRect().top) : null,
      label: document.querySelector('.baha_quicktool .bb-my-posts-btn .bb-btn-label')?.textContent.trim()
    };
  })()`);
  assert(!landed.url.includes('s_author') && !/[?&]sn=/.test(landed.url) && /[?&]page=\d+/.test(landed.url) && landed.url.endsWith(`#${anchor}`), `看全部 opens canonical page URL with floor hash, no sn param (${landed.url})`);
  assert(landed.found && landed.top !== null && landed.top >= 0 && landed.top < 500, `Anchor floor ${anchor} is in view on full thread (top=${landed.top})`);
  assert(landed.label === '看我的文', `Button flips back to 看我的文 (${landed.label})`);

  // Regression: native pager links echo the query string; they must not carry `sn`
  // (server lets sn override page, so every page link bounced back to the same page).
  const pagerLinks = await evalJs(`[...document.querySelectorAll('#BH-pagebtn a[href]')].map((a) => a.getAttribute('href'))`);
  assert(pagerLinks.length > 0 && pagerLinks.every((h) => !/[?&]sn=/.test(h)), `Native pager links carry no sn (${pagerLinks.slice(0, 3).join(' | ')})`);
  const page2Link = pagerLinks.find((h) => /[?&]page=2(&|$)/.test(h));
  await cdp.send('Page.navigate', { url: new URL(page2Link, landed.url).href });
  await sleep(3500);
  const onPage2 = await evalJs(`({ url: location.href, pageNow: document.querySelector('#BH-pagebtn .pagenow')?.textContent?.trim(), hasAnchor: Boolean(document.getElementById('post_${anchor}')) })`);
  assert(onPage2.pageNow === '2' && !onPage2.hasAnchor, `Switching page after 看全部 really lands on page 2 (${JSON.stringify(onPage2)})`);
  await cdp.send('Runtime.evaluate', { expression: 'history.back()' });
  await sleep(3500);

  // 5. Browser Back -> filtered view again
  await cdp.send('Runtime.evaluate', { expression: 'history.back()' });
  await sleep(4000);
  const back = await btnState();
  assert(back.url.includes(`s_author=${ME}`) && back.label === '看全部', `Back button returns to filtered view (${back.url})`);

  // 5b. Cross-page: a floor that lives on page 3 of the full thread
  await navigate(`${threadUrl}&page=3`);
  const p3 = await evalJs(`(() => {
    const post = document.querySelector('.main-container__center section.c-section[id^="post_"]');
    const handle = post?.querySelector('.bb-x-handle')?.textContent?.trim()?.replace(/^@/, '') ||
      post?.querySelector('.c-post__header__author .userid')?.textContent?.trim() || '';
    return { sn: post?.id.replace('post_', ''), author: handle };
  })()`);
  assert(p3.sn && p3.author, `Found page-3 floor and author (${JSON.stringify(p3)})`);
  await navigate(`${threadUrl}&s_author=${encodeURIComponent(p3.author)}`);
  await evalJs(`(() => {
    const el = document.getElementById('post_${p3.sn}');
    if (el) window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 140);
    return Boolean(el);
  })()`);
  await sleep(500);
  const busyBefore = await evalJs(`document.querySelector('.baha_quicktool .bb-my-posts-btn').getAttribute('aria-busy')`);
  await realClick('.baha_quicktool .bb-my-posts-btn', { scrollIntoView: false });
  await sleep(60);
  const midNav = await evalJs(`({ busy: document.querySelector('.baha_quicktool .bb-my-posts-btn')?.getAttribute('aria-busy'), label: document.querySelector('.baha_quicktool .bb-my-posts-btn .bb-btn-label')?.textContent })`).catch(() => ({ busy: 'navigated', label: '' }));
  // Rapid repeat click while resolving must not start a second navigation.
  await realClick('.baha_quicktool .bb-my-posts-btn', { scrollIntoView: false }).catch(() => {});
  await sleep(4500);
  const cross = await evalJs(`(() => {
    const el = document.getElementById('post_${p3.sn}');
    return { url: location.href, pageNow: document.querySelector('#BH-pagebtn .pagenow')?.textContent?.trim(), top: el ? Math.round(el.getBoundingClientRect().top) : null };
  })()`);
  assert(busyBefore === null && (midNav.busy === 'true' || midNav.busy === 'navigated'), `Shows busy state while resolving page (${JSON.stringify(midNav)})`);
  assert(cross.pageNow === '3' && /[?&]page=3(&|$)/.test(cross.url) && cross.url.endsWith(`#${p3.sn}`), `Cross-page 看全部 lands on page 3 (${cross.url})`);
  assert(cross.top !== null && cross.top >= 0 && cross.top < 500, `Page-3 floor is in view (top=${cross.top})`);

  // 6. Someone else's filter
  await navigate(`${threadUrl}&s_author=${OTHER}`);
  const other = await btnState();
  assert(other.exists && other.label === '看全部' && other.active && other.title.includes(OTHER), `Other author filter offers 看全部 (${other.title})`);
  assert(/^https:\/\/forum\.gamer\.com\.tw\/C\.php\?bsn=\d+&snA=\d+$/.test(other.href), `Middle-click fallback href is the plain thread URL without s_author/sn (${other.href})`);

  await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: cookieScript });
  return { ok: true, assertions };
}
