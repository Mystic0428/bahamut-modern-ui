/**
 * Custom Background E2E (real forum page + real popup, no mocked host DOM):
 * 1. Baseline forum page has no custom background layer.
 * 2. Popup shows 4 accessible tabs without horizontal overflow; "自訂背景" tab opens its panel.
 * 3. Picking a real oversized PNG through the native <input type=file> downscales it to 2560px,
 *    stores it in chrome.storage.local, auto-enables the feature and renders the preview.
 * 4. Dim slider (real pointer input) + tone select persist to chrome.storage.sync.
 * 5. Forum C.php paints the fixed ::before layer (blob: image, z-index -1) under the post content,
 *    with zero layout shift and post content still hit-testable on top.
 * 6. Live updates from storage (disable / re-enable / blur) apply without reload, sampled over time.
 * 7. Unsupported file type shows an error; "移除" clears the image and the page layer.
 */
import fs from 'node:fs';
import path from 'node:path';

export async function run(ctx) {
  const { cdp, url, extensionId, evalJs, realClick, screenshot, sleep } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };
  const popupUrl = `chrome-extension://${extensionId}/src/popup.html`;
  const artifactsDir = path.resolve('harness/.artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });

  // Track the extension's isolated-world context on the forum page so storage can be driven live.
  const isolatedContexts = [];
  cdp.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.auxData?.type === 'isolated' && String(context.origin || '').includes(extensionId)) {
      isolatedContexts.push(context.id);
    }
  });
  await cdp.send('Runtime.enable');

  const navigate = async (target, waitMs = 2500) => {
    isolatedContexts.length = 0;
    await cdp.send('Page.navigate', { url: target });
    await sleep(waitMs);
  };
  const evalInExtensionWorld = async (expression) => {
    for (const contextId of [...isolatedContexts].reverse()) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(async () => { if (!globalThis.BahaCustomBackgroundCore) throw new Error('not bb world'); return (${expression}); })()`,
        contextId,
        awaitPromise: true,
        returnByValue: true
      });
      if (!res.exceptionDetails) return res.result?.value;
    }
    throw new Error(`Extension isolated world not found (contexts=${isolatedContexts.length})`);
  };
  const pageLayer = () => evalJs(`(() => {
    const root = document.documentElement;
    const cs = getComputedStyle(root, '::before');
    return {
      hasClass: root.classList.contains('bb-custom-bg'),
      content: cs.content,
      position: cs.position,
      zIndex: cs.zIndex,
      bgImage: cs.backgroundImage.slice(0, 160),
      filter: cs.filter,
      width: Math.round(parseFloat(cs.width) || 0),
      cls: window.__bbHarness?.cls ?? null
    };
  })()`);
  const setFile = async (filePath) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: 1 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#customBgFileInput' });
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [filePath] });
  };

  // 1. Baseline
  const baseline = await pageLayer();
  assert(!baseline.hasClass && (baseline.content === 'none' || baseline.content === 'normal'), `Baseline forum page has no custom bg layer (${JSON.stringify(baseline)})`);

  // 2. Popup tabs
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 356, height: 640, deviceScaleFactor: 2, mobile: false });
  await navigate(popupUrl, 800);
  const tabsInfo = await evalJs(`(() => ({
    tabs: Array.from(document.querySelectorAll('[role="tab"]')).map((t) => ({ text: t.textContent.trim(), w: Math.round(t.getBoundingClientRect().width), sw: t.scrollWidth, cw: t.clientWidth })),
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
  }))()`);
  assert(tabsInfo.tabs.length === 4 && tabsInfo.tabs[3].text === '自訂背景', `Popup renders 4 tabs (${JSON.stringify(tabsInfo.tabs.map((t) => t.text))})`);
  assert(tabsInfo.overflowX <= 0 && tabsInfo.tabs.every((t) => t.sw <= t.cw), `Tab labels fit without overflow/clipping (${JSON.stringify(tabsInfo)})`);

  await realClick('#tabBtnBackground', { scrollIntoView: false });
  await sleep(150);
  const panelState = await evalJs(`(() => ({
    selected: document.querySelector('[role="tab"][aria-selected="true"]')?.dataset.tab,
    panelHidden: document.getElementById('tabPanelBackground').hidden,
    toggle: document.getElementById('customBgToggle').checked,
    removeDisabled: document.getElementById('customBgRemoveBtn').disabled,
    meta: document.getElementById('customBgMeta').textContent,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
  }))()`);
  assert(panelState.selected === 'background' && !panelState.panelHidden, 'Clicking 自訂背景 tab shows its panel');
  assert(!panelState.toggle && panelState.removeDisabled && panelState.overflowX <= 0, `Empty state: toggle off, remove disabled, no overflow (${JSON.stringify(panelState)})`);
  await screenshot('harness/.artifacts/custom-bg-popup-empty.png');

  // 3. Generate a real oversized PNG (3000x1500) and pick it via the native file input
  const pngB64 = await evalJs(`(() => {
    const c = document.createElement('canvas');
    c.width = 3000; c.height = 1500;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 3000, 1500);
    grad.addColorStop(0, '#ff6b6b'); grad.addColorStop(0.5, '#845ef7'); grad.addColorStop(1, '#22b8cf');
    g.fillStyle = grad; g.fillRect(0, 0, 3000, 1500);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < 40; i++) { g.beginPath(); g.arc((i * 211) % 3000, (i * 137) % 1500, 60 + (i % 5) * 20, 0, Math.PI * 2); g.fill(); }
    return c.toDataURL('image/png').split(',')[1];
  })()`);
  const pngPath = path.join(artifactsDir, 'custom-bg-test.png');
  fs.writeFileSync(pngPath, Buffer.from(pngB64, 'base64'));
  await setFile(pngPath);
  await sleep(1500);
  const afterPick = await evalJs(`(async () => {
    const core = globalThis.BahaCustomBackgroundCore;
    const local = await chrome.storage.local.get(core.IMAGE_KEY);
    const sync = await chrome.storage.sync.get(core.SETTINGS_KEY);
    const rec = local[core.IMAGE_KEY];
    return {
      width: rec?.width, height: rec?.height, name: rec?.name,
      prefix: rec?.dataUrl?.slice(0, 23), bytes: rec?.dataUrl?.length,
      settings: sync[core.SETTINGS_KEY],
      toggle: document.getElementById('customBgToggle').checked,
      previewBg: getComputedStyle(document.getElementById('customBgPreview')).backgroundImage.slice(0, 30),
      emptyHidden: document.getElementById('customBgEmpty').hidden,
      status: document.getElementById('customBgStatus').textContent,
      meta: document.getElementById('customBgMeta').textContent,
      removeDisabled: document.getElementById('customBgRemoveBtn').disabled
    };
  })()`);
  assert(afterPick.width === 2560 && afterPick.height === 1280, `Oversized image downscaled to 2560x1280 (${afterPick.width}x${afterPick.height})`);
  assert(afterPick.prefix === 'data:image/webp;base64,' && afterPick.bytes < 4 * 1024 * 1024, `Stored as WebP data URL under cap (${afterPick.bytes} chars)`);
  assert(afterPick.settings?.enabled === true && afterPick.toggle, 'Picking an image auto-enables the feature');
  assert(afterPick.previewBg.startsWith('url("data:image/webp') && afterPick.emptyHidden && !afterPick.removeDisabled, 'Preview renders picked image');
  assert(afterPick.status === '已套用' && afterPick.meta.includes('custom-bg-test.png'), `Status + meta shown (${afterPick.status} / ${afterPick.meta})`);

  // 4. Dim slider via real pointer click near its right end, tone via select change
  await realClick('#customBgDimRange', { scrollIntoView: false, offsetXRatio: 0.85 });
  await sleep(200);
  await realClick('#customBgPanelRange', { scrollIntoView: true, offsetXRatio: 0.5 });
  await sleep(200);
  const panelSaved = await evalJs(`(async () => {
    const core = globalThis.BahaCustomBackgroundCore;
    const sync = await chrome.storage.sync.get(core.SETTINGS_KEY);
    return { panel: sync[core.SETTINGS_KEY].panel, label: document.getElementById('customBgPanelValue').textContent };
  })()`);
  assert(panelSaved.panel >= 35 && panelSaved.panel <= 55 && panelSaved.label === `${panelSaved.panel}%`, `Panel transparency slider persists via real input (${JSON.stringify(panelSaved)})`);
  await evalJs(`(() => { const s = document.getElementById('customBgToneSelect'); s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  const tuned = await evalJs(`(async () => {
    const core = globalThis.BahaCustomBackgroundCore;
    const sync = await chrome.storage.sync.get(core.SETTINGS_KEY);
    return {
      settings: sync[core.SETTINGS_KEY],
      label: document.getElementById('customBgDimValue').textContent,
      overlay: document.querySelector('.bb-bg-preview-overlay')?.style.background || ''
    };
  })()`);
  assert(tuned.settings.dim >= 60 && tuned.label === `${tuned.settings.dim}%`, `Real slider input persisted dim=${tuned.settings.dim} (${tuned.label})`);
  assert(tuned.settings.tone === 'dark' && tuned.overlay.startsWith('rgba(0, 0, 0'), `Tone persisted and preview overlay follows (${tuned.overlay})`);
  const previewLayout = await evalJs(`(() => {
    const empty = document.getElementById('customBgEmpty');
    const meta = document.getElementById('customBgMeta');
    return { emptyDisplay: getComputedStyle(empty).display, metaText: meta.textContent };
  })()`);
  assert(previewLayout.emptyDisplay === 'none', `Empty placeholder fully hidden once image is set (${previewLayout.emptyDisplay})`);
  assert(previewLayout.metaText.startsWith('2560×1280・'), `Meta leads with dimensions so they never truncate (${previewLayout.metaText})`);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(150);
  await screenshot('harness/.artifacts/custom-bg-popup-light.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await sleep(150);
  await screenshot('harness/.artifacts/custom-bg-popup-dark.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  // Use a readable light overlay for the page screenshot.
  await evalJs(`chrome.storage.sync.set({ [globalThis.BahaCustomBackgroundCore.SETTINGS_KEY]: { enabled: true, tone: 'light', dim: 35, blur: 0 } })`);

  // 5. Forum page paints the layer under content
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate(url, 3500);
  const applied = await pageLayer();
  assert(applied.hasClass && applied.position === 'fixed' && applied.zIndex === '-1', `Forum page has fixed z-index:-1 layer (${JSON.stringify(applied)})`);
  assert(/url\("blob:https:\/\/forum\.gamer\.com\.tw\//.test(applied.bgImage) && applied.bgImage.includes('linear-gradient'), `Layer uses overlay + blob image (${applied.bgImage})`);
  const loadShifts = await evalJs(`(window.__bbHarness?.shifts || []).map((x) => ({ v: x.value, n: (x.sources || []).map((src) => src.node).join(',') }))`);
  assert(applied.cls === null || applied.cls <= 0.01, `No load-time layout shift with background enabled (cls=${applied.cls}, shifts=${JSON.stringify(loadShifts).slice(0, 300)})`);
  const hit = await evalJs(`(() => {
    const post = document.querySelector('.c-article__content') || document.querySelector('.bb-x-card');
    if (!post) return { found: false };
    post.scrollIntoView({ block: 'center' });
    const r = post.getBoundingClientRect();
    // Sample the middle of the post's visible area (below the sticky top nav).
    const top = Math.max(r.top, 160);
    const bottom = Math.min(r.bottom, innerHeight);
    const el = document.elementFromPoint(r.left + r.width / 2, (top + bottom) / 2);
    return { found: true, onTop: post.contains(el), tag: el?.tagName, cls: el?.className?.toString().slice(0, 60) };
  })()`);
  assert(hit.found && hit.onTop, `Post content stays on top and clickable (${JSON.stringify(hit)})`);
  await evalJs(`window.scrollTo(0, 0)`);
  await sleep(300);
  await screenshot('harness/.artifacts/custom-bg-forum-light.png');

  // 5b. Content panel transparency ("內容透明度")
  const panelProbe = () => evalJs(`(() => {
    const post = document.querySelector('.c-section__main.c-post');
    const footer = document.querySelector('.c-post__footer.c-reply');
    const editor = document.querySelector('.c-section__main.c-editor');
    return {
      glass: document.documentElement.classList.contains('bb-custom-bg-glass'),
      post: post && getComputedStyle(post).backgroundColor,
      footer: footer && getComputedStyle(footer).backgroundColor,
      editor: editor && getComputedStyle(editor).backgroundColor
    };
  })()`);
  const opaquePanels = await panelProbe();
  assert(!opaquePanels.glass && opaquePanels.post === 'rgb(255, 255, 255)', `Panels stay native/opaque at 0% (${JSON.stringify(opaquePanels)})`);
  await evalInExtensionWorld(`chrome.storage.sync.set({ [BahaCustomBackgroundCore.SETTINGS_KEY]: { enabled: true, tone: 'light', dim: 20, blur: 0, panel: 40 } })`);
  await sleep(250);
  const glassLight = await panelProbe();
  assert(glassLight.glass && glassLight.post === 'rgba(255, 255, 255, 0.6)', `Light theme post card turns 60% opaque (${glassLight.post})`);
  assert(glassLight.footer === 'rgba(0, 0, 0, 0)', `Nested footer does not stack a second layer (${glassLight.footer})`);
  assert(!glassLight.editor || !/rgba\(255, 255, 255, 0\.6\)/.test(glassLight.editor), `Editor stays opaque (${glassLight.editor})`);
  await screenshot('harness/.artifacts/custom-bg-forum-glass-light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await evalInExtensionWorld(`chrome.storage.sync.set({ [BahaCustomBackgroundCore.SETTINGS_KEY]: { enabled: true, tone: 'dark', dim: 45, blur: 0, panel: 40 } })`);
  await sleep(250);
  const glassDark = await panelProbe();
  assert(glassDark.post === 'rgba(35, 35, 37, 0.6)', `Dark theme post card uses dark translucent surface (${glassDark.post})`);
  await evalJs(`window.scrollTo(0, 1400)`);
  await sleep(300);
  await screenshot('harness/.artifacts/custom-bg-forum-glass-dark.png');
  await evalJs(`(document.documentElement.removeAttribute('data-theme'), window.scrollTo(0, 0), true)`);
  await evalInExtensionWorld(`chrome.storage.sync.set({ [BahaCustomBackgroundCore.SETTINGS_KEY]: { enabled: true, tone: 'light', dim: 35, blur: 0, panel: 0 } })`);
  await sleep(250);
  const backToOpaque = await panelProbe();
  assert(!backToOpaque.glass && backToOpaque.post === 'rgb(255, 255, 255)', `Setting 0% restores native opaque panels live (${backToOpaque.post})`);

  // 6. Live updates via storage, sampled mid-transition
  await evalInExtensionWorld(`chrome.storage.sync.set({ [BahaCustomBackgroundCore.SETTINGS_KEY]: { enabled: false, tone: 'light', dim: 35, blur: 0 } })`);
  const offSamples = [];
  for (const t of [50, 150, 400, 1500]) {
    await sleep(t - (offSamples.length ? [50, 150, 400][offSamples.length - 1] : 0));
    offSamples.push((await pageLayer()).hasClass);
  }
  assert(offSamples.every((v) => v === false), `Disable applies live and stays off (${offSamples})`);
  await evalInExtensionWorld(`chrome.storage.sync.set({ [BahaCustomBackgroundCore.SETTINGS_KEY]: { enabled: true, tone: 'dark', dim: 50, blur: 8 } })`);
  await sleep(200);
  const reOn = await pageLayer();
  assert(reOn.hasClass && reOn.filter === 'blur(8px)' && reOn.bgImage.includes('rgba(0, 0, 0, 0.5'), `Re-enable with dark/blur applies live (${reOn.filter} ${reOn.bgImage.slice(0, 60)})`);
  assert(reOn.width >= 1440 + 32 - 20, `Blurred layer is oversized to hide soft edges (width=${reOn.width})`);
  // Rapid toggling must settle on the last value.
  await evalInExtensionWorld(`(async () => {
    const k = BahaCustomBackgroundCore.SETTINGS_KEY;
    for (let i = 0; i < 6; i++) await chrome.storage.sync.set({ [k]: { enabled: i % 2 === 1, tone: 'light', dim: 35, blur: 0 } });
  })()`);
  await sleep(400);
  const settled = await pageLayer();
  assert(settled.hasClass && settled.filter === 'blur(0px)', `Rapid toggles settle on final enabled state (${JSON.stringify({ c: settled.hasClass, f: settled.filter })})`);

  // 7. Popup: unsupported file -> error; remove -> page cleared
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 356, height: 640, deviceScaleFactor: 2, mobile: false });
  await navigate(popupUrl, 800);
  const txtPath = path.join(artifactsDir, 'custom-bg-not-image.txt');
  fs.writeFileSync(txtPath, 'not an image');
  await setFile(txtPath);
  await sleep(400);
  const badFile = await evalJs(`(() => ({
    status: document.getElementById('customBgStatus').textContent,
    isError: document.getElementById('customBgStatus').classList.contains('is-error'),
    stillHasImage: !document.getElementById('customBgRemoveBtn').disabled
  }))()`);
  assert(badFile.isError && badFile.status === '不支援的圖片格式' && badFile.stillHasImage, `Unsupported file rejected, existing image kept (${JSON.stringify(badFile)})`);

  await evalJs(`(window.confirm = () => true, true)`);
  await realClick('#customBgRemoveBtn', { scrollIntoView: false });
  await sleep(400);
  const removed = await evalJs(`(async () => {
    const core = globalThis.BahaCustomBackgroundCore;
    const local = await chrome.storage.local.get(core.IMAGE_KEY);
    return {
      stored: Boolean(local[core.IMAGE_KEY]),
      emptyShown: !document.getElementById('customBgEmpty').hidden,
      removeDisabled: document.getElementById('customBgRemoveBtn').disabled,
      status: document.getElementById('customBgStatus').textContent
    };
  })()`);
  assert(!removed.stored && removed.emptyShown && removed.removeDisabled && removed.status === '已移除', `Remove clears storage + preview (${JSON.stringify(removed)})`);

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate(url, 3000);
  const cleared = await pageLayer();
  assert(!cleared.hasClass, 'Forum page has no layer once image removed (even with enabled=true)');

  return { ok: true, assertions };
}
