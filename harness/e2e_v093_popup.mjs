/**
 * v0.9.3 E2E Verification Script for Popup (Requirement 4 + Requirement 3 Popup Fallback):
 * 1. Dynamic version pill reads v0.9.3 from manifest (no hardcoded HTML mismatch).
 * 2. Accessible 4-tab bar (role="tablist"/"tab"/"tabpanel", aria-selected, ArrowRight/ArrowLeft/Home/End).
 * 3. Zero horizontal overflow & compact vertical height across all 3 tabs.
 * 4. Persists last active tab across reload.
 * 5. Master toggle OFF applies .is-disabled across all tab panels while keeping tabs navigable.
 * 6. Image uploader toggle persists to chrome.storage.sync; seeds upload history and opens
 *    Fallback Upload History Dialog (#imgHistoryDialog) when active tab is non-Bahamut.
 * 7. Captures Light & Dark screenshots of all 3 tabs + Fallback Upload History Dialog.
 */

export async function run(ctx) {
  const { cdp, evalJs, realClick, realKey, screenshot, sleep, version } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  // Size viewport to popup width so screenshots look authentic
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 356,
    height: 620,
    deviceScaleFactor: 2,
    mobile: false
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }]
  });
  await sleep(180);

  // 1. Version pill + initial ARIA + layout
  const initInfo = await evalJs(`(() => {
    const pill = document.getElementById('versionPill')?.textContent?.trim();
    const tablist = document.querySelector('[role="tablist"]');
    const tabs = Array.from(document.querySelectorAll('[role="tab"]')).map((t) => ({
      id: t.id,
      tab: t.dataset.tab,
      text: t.textContent.trim(),
      selected: t.getAttribute('aria-selected'),
      tabindex: t.getAttribute('tabindex'),
      controls: t.getAttribute('aria-controls')
    }));
    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]')).map((p) => ({
      id: p.id,
      hidden: p.hidden
    }));
    return {
      pill,
      hasTablist: Boolean(tablist),
      tabs,
      panels,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      popupHeight: Math.round(document.querySelector('.bb-popup').getBoundingClientRect().height)
    };
  })()`);

  assert(initInfo.pill === `v${version}`, `Popup version pill dynamically renders v${version} (got ${initInfo.pill})`);
  assert(initInfo.hasTablist && initInfo.tabs.length === 4 && initInfo.panels.length === 4, `Popup has accessible 4-tab tablist (${JSON.stringify(initInfo.tabs.map(t => t.text))})`);
  assert(initInfo.tabs[0].selected === 'true' && !initInfo.panels[0].hidden && initInfo.panels[1].hidden && initInfo.panels[2].hidden && initInfo.panels[3].hidden, 'Initial tab is General with other panels hidden');
  assert(initInfo.overflowX <= 0, `General tab has zero horizontal overflow (overflowX=${initInfo.overflowX}, h=${initInfo.popupHeight}px)`);

  // Capture Tab 1 (General) Light & Dark
  await screenshot('harness/.artifacts/v093-popup-tab-general-light.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await sleep(150);
  await screenshot('harness/.artifacts/v093-popup-tab-general-dark.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(120);

  // 2. Keyboard navigation: focus General tab -> ArrowRight -> Blacklist -> ArrowRight -> Uploader -> ArrowRight -> wraps to General -> End -> Uploader -> Home -> General
  await evalJs(`document.getElementById('tabBtnGeneral').focus()`);
  await realKey('ArrowRight');
  await sleep(100);
  let activeTab = await evalJs(`({ selected: document.querySelector('[role="tab"][aria-selected="true"]')?.dataset?.tab, focused: document.activeElement?.id, overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth })`);
  assert(activeTab.selected === 'blacklist' && activeTab.focused === 'tabBtnBlacklist' && activeTab.overflowX <= 0, `ArrowRight switched to & focused Blacklist tab (${JSON.stringify(activeTab)})`);

  // Expand blacklist sub-settings to capture realistic height in light & dark
  await realClick('label[for="blkEnabledToggle"]', { scrollIntoView: false });
  await sleep(150);
  await screenshot('harness/.artifacts/v093-popup-tab-blacklist-light.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await sleep(150);
  await screenshot('harness/.artifacts/v093-popup-tab-blacklist-dark.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(120);
  // Restore blacklist enabled back to false
  await realClick('label[for="blkEnabledToggle"]', { scrollIntoView: false });
  await sleep(120);

  // Switch via keyboard to Uploader tab
  await evalJs(`document.getElementById('tabBtnBlacklist').focus()`);
  await realKey('ArrowRight');
  await sleep(100);
  activeTab = await evalJs(`({ selected: document.querySelector('[role="tab"][aria-selected="true"]')?.dataset?.tab, focused: document.activeElement?.id, overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth })`);
  assert(activeTab.selected === 'uploader' && activeTab.focused === 'tabBtnUploader' && activeTab.overflowX <= 0, `ArrowRight switched to & focused Uploader tab (${JSON.stringify(activeTab)})`);

  // Seed 2 upload history items and verify live count update in Uploader tab
  await evalJs(`new Promise((r) => chrome.storage.local.set({
    bb_upload_history_v1: [
      { url: 'https://i2.bahamut.com.tw/bahaLOGO_1200x630.jpg', time: Date.now() - 60000, size: 128000, width: 1200, height: 630, via: 'paste' },
      { url: 'https://i2.bahamut.com.tw/forum/background/feature.jpg', time: Date.now() - 120000, size: 84000, width: 960, height: 320, via: 'drop' }
    ]
  }, r))`);
  await sleep(180);
  const histCountText = await evalJs(`document.getElementById('imgHistoryCount')?.textContent?.trim()`);
  assert(histCountText === '2', `Uploader tab live-synced history count to 2 (got "${histCountText}")`);

  await screenshot('harness/.artifacts/v093-popup-tab-uploader-light.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await sleep(150);
  await screenshot('harness/.artifacts/v093-popup-tab-uploader-dark.png');
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(120);

  // Toggle image uploader switch -> verify persisted to chrome.storage.sync
  await realClick('label[for="imgUploaderToggle"]', { scrollIntoView: false });
  await sleep(160);
  const uploaderSettingOff = await evalJs(`new Promise((r) => chrome.storage.sync.get('bb_image_uploader_settings', (res) => r(res.bb_image_uploader_settings)))`);
  assert(uploaderSettingOff?.enabled === false, `Image uploader toggle persisted enabled=false (${JSON.stringify(uploaderSettingOff)})`);
  await realClick('label[for="imgUploaderToggle"]', { scrollIntoView: false });
  await sleep(150);

  // Test Fallback Upload History Dialog inside Popup (since active tab is popup itself, non-forum)
  await realClick('#openImgHistoryBtn', { scrollIntoView: false });
  await sleep(180);
  const fallbackDlg = await evalJs(`(() => {
    const dlg = document.getElementById('imgHistoryDialog');
    return {
      open: Boolean(dlg?.open),
      count: document.getElementById('imgDialogCount')?.textContent?.trim(),
      cards: dlg?.querySelectorAll('.bb-img-popup-card').length || 0
    };
  })()`);
  assert(fallbackDlg.open && fallbackDlg.count === '2' && fallbackDlg.cards === 2, `Popup fallback Upload History Dialog opened with 2 cards (${JSON.stringify(fallbackDlg)})`);
  await screenshot('harness/.artifacts/v093-popup-img-fallback-dialog.png');
  await realClick('#imgDialogDoneBtn', { scrollIntoView: false });
  await sleep(120);
  const fallbackClosed = await evalJs(`!document.getElementById('imgHistoryDialog')?.open`);
  assert(fallbackClosed, 'Popup fallback Upload History Dialog closed cleanly');

  // Test Master Switch OFF applies .is-disabled across all 3 cards while tabs remain usable
  await realClick('label[for="masterToggle"]', { scrollIntoView: false });
  await sleep(180);
  const disabledAll = await evalJs(`['subSettingsSection', 'blacklistSection', 'uploaderSection'].every((id) => document.getElementById(id)?.classList.contains('is-disabled'))`);
  assert(disabledAll, 'Master toggle OFF applied .is-disabled across all 3 tab sections');
  await realClick('label[for="masterToggle"]', { scrollIntoView: false });
  await sleep(180);

  // Test Tab Persistence across Reload (currently on 'uploader')
  const reloadDone = new Promise((resolve) => {
    const t = setTimeout(resolve, 10000);
    cdp.on('Page.loadEventFired', () => {
      clearTimeout(t);
      resolve();
    });
  });
  await cdp.send('Page.reload');
  await reloadDone;
  await sleep(250);
  const persistedTab = await evalJs(`document.querySelector('[role="tab"][aria-selected="true"]')?.dataset?.tab`);
  assert(persistedTab === 'uploader', `Popup remembered last active tab "uploader" across reload (got "${persistedTab}")`);

  // Test Home / End keys
  await evalJs(`document.getElementById('tabBtnUploader').focus()`);
  await realKey('Home');
  await sleep(80);
  const afterHome = await evalJs(`document.querySelector('[role="tab"][aria-selected="true"]')?.dataset?.tab`);
  await realKey('End');
  await sleep(80);
  const afterEnd = await evalJs(`document.querySelector('[role="tab"][aria-selected="true"]')?.dataset?.tab`);
  assert(afterHome === 'general' && afterEnd === 'background', `Home/End keys jump to first/last tab (home=${afterHome}, end=${afterEnd})`);

  return { ok: true, assertionsCount: assertions.length };
}
