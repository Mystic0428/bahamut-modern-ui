'use strict';

const BLK_CORE = globalThis.BahaBlacklistCore;

const KEYS = {
  enabled: 'bb_enabled',
  autoPager: 'bb_auto_pager',
  noticePreview: 'bb_notice_preview',
  myPostsLastFloor: 'bb_my_posts_last_floor'
};

const versionPill = document.getElementById('versionPill');
const masterToggle = document.getElementById('masterToggle');
const autoPagerToggle = document.getElementById('autoPagerToggle');
const noticePreviewToggle = document.getElementById('noticePreviewToggle');
const myPostsLastFloorToggle = document.getElementById('myPostsLastFloorToggle');
const subSettingsSection = document.getElementById('subSettingsSection');
const blacklistSection = document.getElementById('blacklistSection');
const reloadBanner = document.getElementById('reloadBanner');
const reloadBtn = document.getElementById('reloadBtn');

// Blacklist controls
const blkEnabledToggle = document.getElementById('blkEnabledToggle');
const blkLoginWarning = document.getElementById('blkLoginWarning');
const blkSubSettings = document.getElementById('blkSubSettings');
const blkHideToggle = document.getElementById('blkHideToggle');
const blkAutoBlockToggle = document.getElementById('blkAutoBlockToggle');
const blkCacheHoursSelect = document.getElementById('blkCacheHoursSelect');
const blkIntervalSelect = document.getElementById('blkIntervalSelect');
const blkDebugToggle = document.getElementById('blkDebugToggle');
const blkCacheCount = document.getElementById('blkCacheCount');
const blkCacheStatus = document.getElementById('blkCacheStatus');
const blkClearCacheBtn = document.getElementById('blkClearCacheBtn');

let initialEnabled = true;
let blkSettings = { ...BLK_CORE.DEFAULT_SETTINGS };
let cacheStatusTimer = null;

try {
  const manifest = chrome.runtime.getManifest();
  if (manifest?.version && versionPill) {
    versionPill.textContent = `v${manifest.version}`;
  }
} catch (_) {}

function syncSubSettingsDisabled(enabled) {
  subSettingsSection?.classList.toggle('is-disabled', !enabled);
  blacklistSection?.classList.toggle('is-disabled', !enabled);
}

function renderBlacklistSettings(nextSettings) {
  blkSettings = BLK_CORE.normalizeSettings(nextSettings);
  if (blkEnabledToggle) blkEnabledToggle.checked = blkSettings.enabled;
  if (blkHideToggle) blkHideToggle.checked = blkSettings.hideBlockedContent;
  if (blkAutoBlockToggle) blkAutoBlockToggle.checked = blkSettings.autoBlockBack;
  if (blkCacheHoursSelect) blkCacheHoursSelect.value = String(blkSettings.cacheHours);
  if (blkIntervalSelect) blkIntervalSelect.value = String(blkSettings.requestInterval);
  if (blkDebugToggle) blkDebugToggle.checked = blkSettings.debug;
  if (blkSubSettings) blkSubSettings.hidden = !blkSettings.enabled;
}

function saveBlacklistSettings(patch) {
  const next = BLK_CORE.normalizeSettings({ ...blkSettings, ...patch });
  renderBlacklistSettings(next);
  chrome.storage.sync.set({ [BLK_CORE.SETTINGS_KEY]: next });
}

function renderCacheCount(cacheObj) {
  if (!blkCacheCount) return;
  const entries = cacheObj && typeof cacheObj === 'object' ? Object.values(cacheObj) : [];
  const total = entries.length;
  const blocked = entries.filter((entry) => entry?.s === 'blocked').length;
  blkCacheCount.textContent = `已快取 ${total} 人（偵測到 ${blocked} 人）`;
}

function showInlineCacheStatus(message) {
  if (!blkCacheStatus) return;
  blkCacheStatus.textContent = message;
  if (cacheStatusTimer) clearTimeout(cacheStatusTimer);
  cacheStatusTimer = setTimeout(() => {
    blkCacheStatus.textContent = '';
    cacheStatusTimer = null;
  }, 2400);
}

async function getActiveBahamutTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    if (tab?.id && typeof tab.url === 'string' && /^https:\/\/[^/]*\.gamer\.com\.tw\//i.test(tab.url)) {
      return tab;
    }
  } catch (_) {}
  return null;
}

async function updateReloadBannerVisibility(currentEnabled) {
  if (!reloadBanner) return;
  if (currentEnabled === initialEnabled) {
    reloadBanner.hidden = true;
    return;
  }
  const tab = await getActiveBahamutTab();
  reloadBanner.hidden = !tab;
}

async function checkActiveTabLoginState() {
  if (!blkLoginWarning) return;
  const tab = await getActiveBahamutTab();
  if (!tab?.id || !/^https:\/\/forum\.gamer\.com\.tw\/(?:C|Co)\.php/i.test(tab.url || '')) {
    blkLoginWarning.hidden = true;
    return;
  }
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'bb:blk-get-login-state' });
    blkLoginWarning.hidden = res?.isLoggedIn !== false;
  } catch (_) {
    blkLoginWarning.hidden = true;
  }
}

chrome.storage.sync.get(
  {
    [KEYS.enabled]: true,
    [KEYS.autoPager]: true,
    [KEYS.noticePreview]: true,
    [KEYS.myPostsLastFloor]: true,
    [BLK_CORE.SETTINGS_KEY]: BLK_CORE.DEFAULT_SETTINGS
  },
  (res) => {
    initialEnabled = res[KEYS.enabled] !== false;
    masterToggle.checked = initialEnabled;
    autoPagerToggle.checked = res[KEYS.autoPager] !== false;
    noticePreviewToggle.checked = res[KEYS.noticePreview] !== false;
    myPostsLastFloorToggle.checked = res[KEYS.myPostsLastFloor] !== false;
    syncSubSettingsDisabled(initialEnabled);
    renderBlacklistSettings(res[BLK_CORE.SETTINGS_KEY]);
  }
);

chrome.storage.local.get({ [BLK_CORE.CACHE_KEY]: {} }, (res) => {
  renderCacheCount(res[BLK_CORE.CACHE_KEY]);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[BLK_CORE.CACHE_KEY]) {
    renderCacheCount(changes[BLK_CORE.CACHE_KEY].newValue);
  }
  if (areaName === 'sync' && changes[BLK_CORE.SETTINGS_KEY]) {
    renderBlacklistSettings(changes[BLK_CORE.SETTINGS_KEY].newValue);
  }
});

void checkActiveTabLoginState();

masterToggle.addEventListener('change', () => {
  const nextEnabled = masterToggle.checked;
  syncSubSettingsDisabled(nextEnabled);
  chrome.runtime.sendMessage({ type: 'bb:set-enabled', enabled: nextEnabled }, () => {
    if (chrome.runtime.lastError) {
      chrome.storage.sync.set({ [KEYS.enabled]: nextEnabled });
    }
    updateReloadBannerVisibility(nextEnabled);
  });
});

autoPagerToggle.addEventListener('change', () => {
  chrome.storage.sync.set({ [KEYS.autoPager]: autoPagerToggle.checked });
});

noticePreviewToggle.addEventListener('change', () => {
  chrome.storage.sync.set({ [KEYS.noticePreview]: noticePreviewToggle.checked });
});

myPostsLastFloorToggle.addEventListener('change', () => {
  chrome.storage.sync.set({ [KEYS.myPostsLastFloor]: myPostsLastFloorToggle.checked });
});

blkEnabledToggle?.addEventListener('change', () => {
  saveBlacklistSettings({ enabled: blkEnabledToggle.checked });
});

blkHideToggle?.addEventListener('change', () => {
  saveBlacklistSettings({ hideBlockedContent: blkHideToggle.checked });
});

blkAutoBlockToggle?.addEventListener('change', () => {
  saveBlacklistSettings({ autoBlockBack: blkAutoBlockToggle.checked });
});

blkCacheHoursSelect?.addEventListener('change', () => {
  saveBlacklistSettings({ cacheHours: Number(blkCacheHoursSelect.value) });
});

blkIntervalSelect?.addEventListener('change', () => {
  saveBlacklistSettings({ requestInterval: Number(blkIntervalSelect.value) });
});

blkDebugToggle?.addEventListener('change', () => {
  saveBlacklistSettings({ debug: blkDebugToggle.checked });
});

blkClearCacheBtn?.addEventListener('click', () => {
  blkClearCacheBtn.disabled = true;
  chrome.runtime.sendMessage({ type: 'bb:blk-clear-cache' }, (res) => {
    blkClearCacheBtn.disabled = false;
    if (chrome.runtime.lastError || !res?.ok) {
      chrome.storage.local.set({ [BLK_CORE.CACHE_KEY]: {} }, () => {
        renderCacheCount({});
        showInlineCacheStatus('已清除');
      });
      return;
    }
    renderCacheCount({});
    showInlineCacheStatus('已清除');
  });
});

reloadBtn.addEventListener('click', async () => {
  const tab = await getActiveBahamutTab();
  if (tab?.id) {
    await chrome.tabs.reload(tab.id);
    window.close();
  }
});
