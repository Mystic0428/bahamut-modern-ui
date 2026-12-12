'use strict';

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
const reloadBanner = document.getElementById('reloadBanner');
const reloadBtn = document.getElementById('reloadBtn');

let initialEnabled = true;

try {
  const manifest = chrome.runtime.getManifest();
  if (manifest?.version && versionPill) {
    versionPill.textContent = `v${manifest.version}`;
  }
} catch (_) {}

function syncSubSettingsDisabled(enabled) {
  subSettingsSection?.classList.toggle('is-disabled', !enabled);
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

chrome.storage.sync.get(
  {
    [KEYS.enabled]: true,
    [KEYS.autoPager]: true,
    [KEYS.noticePreview]: true,
    [KEYS.myPostsLastFloor]: true
  },
  (res) => {
    initialEnabled = res[KEYS.enabled] !== false;
    masterToggle.checked = initialEnabled;
    autoPagerToggle.checked = res[KEYS.autoPager] !== false;
    noticePreviewToggle.checked = res[KEYS.noticePreview] !== false;
    myPostsLastFloorToggle.checked = res[KEYS.myPostsLastFloor] !== false;
    syncSubSettingsDisabled(initialEnabled);
  }
);

masterToggle.addEventListener('change', () => {
  const nextEnabled = masterToggle.checked;
  syncSubSettingsDisabled(nextEnabled);
  chrome.runtime.sendMessage({ type: 'bb:set-enabled', enabled: nextEnabled }, () => {
    // Fallback in case service worker didn't reply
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

reloadBtn.addEventListener('click', async () => {
  const tab = await getActiveBahamutTab();
  if (tab?.id) {
    await chrome.tabs.reload(tab.id);
    window.close();
  }
});
