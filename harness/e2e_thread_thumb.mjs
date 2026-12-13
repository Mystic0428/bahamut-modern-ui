/**
 * E2E lifecycle verification script for the thread thumbnail PhotoSwipe button (.bb-x-thread-thumb-btn).
 */
export async function run(ctx) {
  const { evalJs, realClick, realKey, screenshot, sleep } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  const initial = await evalJs(`(() => {
    const btn = document.querySelector('.bb-x-thread-thumb-btn');
    const h1 = document.querySelector('.bb-x-thread-h1');
    if (!btn || !h1) return { hasBtn: Boolean(btn), hasH1: Boolean(h1) };
    const r = btn.getBoundingClientRect();
    const pswp = document.querySelector('.pswp');
    return {
      hasBtn: true,
      hasH1: true,
      text: btn.textContent.trim(),
      visible: r.width > 0 && r.height > 0,
      pswpInitiallyOpen: Boolean(pswp?.classList.contains('pswp--open'))
    };
  })()`);

  assert(initial.hasBtn && initial.visible, 'Thread thumbnail button is rendered and visible next to title');
  assert(initial.text === '縮圖', `Button label is 縮圖 (${initial.text})`);
  assert(initial.pswpInitiallyOpen === false, 'PhotoSwipe lightbox is closed initially');

  await screenshot('harness/.artifacts/thumb_btn_default.png');

  // Click button via real CDP input to open native PhotoSwipe
  await realClick('.bb-x-thread-thumb-btn');
  let opened = { isOpen: false, imgSrc: '' };
  for (let i = 0; i < 16; i++) {
    await sleep(150);
    opened = await evalJs(`(() => {
      const pswp = document.querySelector('.pswp');
      const imgs = Array.from(pswp?.querySelectorAll('.pswp__img') || []);
      const withSrc = imgs.find((el) => /^https?:\\/\\//i.test(el.getAttribute('src') || ''));
      return {
        isOpen: Boolean(pswp?.classList.contains('pswp--open')),
        imgSrc: withSrc?.getAttribute('src') || ''
      };
    })()`);
    if (opened.isOpen && opened.imgSrc) break;
  }
  assert(opened.isOpen === true, 'Clicking thumbnail button opens native PhotoSwipe lightbox');
  assert(/^https?:\/\//i.test(opened.imgSrc), `PhotoSwipe displays thumbnail image (${opened.imgSrc.slice(0, 60)})`);

  await screenshot('harness/.artifacts/thumb_pswp_open.png');

  // Click PhotoSwipe close button via real CDP input and sample post-transition state
  await realClick('.pswp__button--close');
  await sleep(150);
  await sleep(450);

  const closed = await evalJs(`Boolean(document.querySelector('.pswp')?.classList.contains('pswp--open'))`);
  assert(closed === false, 'Clicking close button cleanly closes PhotoSwipe lightbox');

  return { ok: true, passedAssertions: assertions.length, assertions };
}
