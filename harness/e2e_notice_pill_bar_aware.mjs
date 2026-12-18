/**
 * Notice pill: horizontally-aware top clamping (real C.php, real mouse drags).
 * The board menu bar (#BH-menu-path) is centered and narrower than wide viewports, so beside it
 * the pill must be allowed right under the full-width main nav instead of leaving a 40px gap.
 * 1. 1440px default: pill overlaps the bar horizontally -> unchanged top 96 / right 20.
 * 2. 1920px default: pill is right of the bar -> sits 12px under the main nav (top 56).
 * 3. Drag up at the right/left edges -> may reach top 52; drag into the bar's span -> pushed below it.
 * 4. Saved edge position re-clamps on resize (1920 -> 1440 -> 1920), sampled mid-transition.
 * 5. The pill never intersects the main nav or the board menu bar in any state.
 */

export async function run(ctx) {
  const { cdp, evalJs, screenshot, sleep } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  const setWidth = async (width) => {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  };

  // Same approach as e2e_notice_pill_drag_and_wall_ux.mjs: surface a nav unread badge.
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
    await sleep(300);
  }

  async function dragMouse(fromX, fromY, toX, toY, steps = 10) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fromX, y: fromY });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fromX, y: fromY, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(fromX + ((toX - fromX) * i) / steps);
      const y = Math.round(fromY + ((toY - fromY) * i) / steps);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
      await sleep(16);
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: toX, y: toY, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(200);
  }

  const geom = () => evalJs(`(() => {
    const pill = document.querySelector('.bb-unread-wall-pill');
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; };
    const p = rect(pill), nav = rect(document.querySelector('.main-nav')), bar = rect(document.querySelector('#BH-menu-path'));
    const hit = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    return {
      visible: pill ? getComputedStyle(pill).visibility === 'visible' : false,
      pill: p, nav, bar,
      rightGap: p ? Math.round(document.documentElement.clientWidth - p.r) : null,
      overlapsNav: Boolean(hit(p, nav)), overlapsBar: Boolean(hit(p, bar))
    };
  })()`);
  const center = (g) => ({ x: Math.round((g.pill.l + g.pill.r) / 2), y: Math.round((g.pill.t + g.pill.b) / 2) });
  const noOverlap = (g, label) => assert(!g.overlapsNav && !g.overlapsBar, `${label}: pill does not cover nav/bar (${JSON.stringify(g.pill)} bar=${JSON.stringify(g.bar)})`);

  // Start from a clean saved position.
  await evalJs(`(async () => { try { localStorage.clear(); } catch (_) {} return true; })()`);

  // 1. 1440 default
  await setWidth(1440);
  await mountAndShowBadge('5');
  await sleep(400);
  let g = await geom();
  assert(g.visible, 'Pill visible with unread badge');
  assert(Math.abs(g.pill.t - 96) <= 1 && Math.abs(g.rightGap - 20) <= 1, `1440 default unchanged: top 96 / right 20 (${g.pill.t}/${g.rightGap})`);
  assert(g.pill.l < g.bar.r, `1440: pill overlaps bar horizontally (pill.l=${g.pill.l} bar.r=${g.bar.r})`);
  noOverlap(g, '1440 default');

  // 2. 1920 default
  await setWidth(1920);
  await sleep(400);
  g = await geom();
  assert(g.pill.l >= g.bar.r, `1920: pill is right of the board bar (pill.l=${g.pill.l} bar.r=${g.bar.r})`);
  assert(g.pill.t === g.nav.b + 12 && Math.abs(g.rightGap - 20) <= 1, `1920 default sits 12px under main nav (top=${g.pill.t}, nav.b=${g.nav.b}, rightGap=${g.rightGap})`);
  noOverlap(g, '1920 default');
  await screenshot('harness/.artifacts/pill-bar-aware-1920-default.png');

  // 3a. Drag to the top at the right edge -> reaches top 52
  let c = center(g);
  await dragMouse(c.x, c.y, c.x, 0);
  g = await geom();
  assert(g.pill.t === g.nav.b + 8, `Right edge drag-up reaches nav.b + 8 (top=${g.pill.t})`);
  noOverlap(g, 'right edge top');

  // 3b. Drag horizontally into the bar's span -> pushed below the bar while moving, and on drop
  c = center(g);
  const intoBarX = Math.round((g.bar.l + g.bar.r) / 2);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 12; i++) {
    const x = Math.round(c.x + ((intoBarX - c.x) * i) / 12);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: c.y, button: 'left', buttons: 1 });
    await sleep(16);
    const mid = await geom();
    if (mid.overlapsBar || mid.overlapsNav) throw new Error(`Assertion failed: pill covered a bar mid-drag at step ${i} (${JSON.stringify(mid.pill)})`);
  }
  assertions.push('Pill never covers nav/bar during a horizontal drag into the bar span');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: intoBarX, y: c.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(250);
  g = await geom();
  assert(g.pill.t === g.bar.b + 8, `Dropped inside bar span sits below the bar (top=${g.pill.t}, bar.b=${g.bar.b})`);
  noOverlap(g, 'inside bar span');

  // 3c. Left edge, top
  c = center(g);
  await dragMouse(c.x, c.y, 0, 0, 14);
  g = await geom();
  assert(g.pill.l === 8 && g.pill.t === g.nav.b + 8, `Left edge drag-up reaches top (l=${g.pill.l}, t=${g.pill.t})`);
  noOverlap(g, 'left edge top');
  await screenshot('harness/.artifacts/pill-bar-aware-1920-left.png');

  // 4. Saved left-edge position re-clamps on resize, sampled over time
  await setWidth(1280);
  const samples = [];
  for (const wait of [50, 100, 250, 1100]) {
    await sleep(wait);
    samples.push(await geom());
  }
  for (const s of samples) noOverlap(s, `resize 1280 @${samples.indexOf(s)}`);
  const settled = samples[samples.length - 1];
  assert(settled.pill.l < settled.bar.r && settled.pill.r > settled.bar.l && settled.pill.t === settled.bar.b + 8, `At 1280 the bar spans the left edge, pill pushed below it (t=${settled.pill.t})`);
  await setWidth(1920);
  await sleep(400);
  g = await geom();
  assert(g.pill.t === g.nav.b + 8 && g.pill.l === 8, `Back at 1920 the saved top position is restored (t=${g.pill.t})`);

  return { ok: true, assertions };
}
