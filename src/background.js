'use strict';

const ENABLED_KEY = 'bb_enabled';

const CONTENT_SCRIPTS = [
  {
    id: 'bb-notice-css',
    matches: ['https://*.gamer.com.tw/*'],
    css: ['src/notice.css'],
    runAt: 'document_start'
  },
  {
    id: 'bb-global-js',
    matches: ['https://*.gamer.com.tw/*'],
    js: ['src/global.js'],
    runAt: 'document_start'
  },
  {
    id: 'bb-content-css',
    matches: [
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    css: ['src/content.css'],
    runAt: 'document_start'
  },
  {
    id: 'bb-content-js',
    matches: [
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    js: ['src/content.js'],
    runAt: 'document_end'
  },
  {
    id: 'bb-page-bridge-js',
    matches: [
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    js: ['src/page-bridge.js'],
    runAt: 'document_end',
    world: 'MAIN'
  }
];

const SCRIPT_IDS = CONTENT_SCRIPTS.map((s) => s.id);

let syncChain = Promise.resolve();

function updateBadge(enabled) {
  if (enabled) {
    chrome.action.setBadgeText({ text: '' });
  } else {
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#52525b' });
    chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  }
}

async function applyEnabledState(enabled) {
  const isEnabled = enabled !== false;
  updateBadge(isEnabled);

  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: SCRIPT_IDS });
  const existingIds = existing.map((s) => s.id);

  if (!isEnabled) {
    if (existingIds.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: existingIds });
    }
    return;
  }

  if (existingIds.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: existingIds });
  }
  await chrome.scripting.registerContentScripts(CONTENT_SCRIPTS);
}

function syncFromStorage() {
  syncChain = syncChain
    .then(async () => {
      const res = await chrome.storage.sync.get({ [ENABLED_KEY]: true });
      await applyEnabledState(res[ENABLED_KEY] !== false);
    })
    .catch((err) => {
      console.error('[Bahamut Modern UI] Failed to sync content scripts:', err);
    });
  return syncChain;
}

chrome.runtime.onInstalled.addListener(() => {
  syncFromStorage();
});

chrome.runtime.onStartup.addListener(() => {
  syncFromStorage();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'sync' && changes[ENABLED_KEY]) {
    syncChain = syncChain
      .then(() => applyEnabledState(changes[ENABLED_KEY].newValue !== false))
      .catch((err) => {
        console.error('[Bahamut Modern UI] Failed to toggle content scripts:', err);
      });
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'bb:set-enabled') {
    const nextEnabled = Boolean(msg.enabled);
    chrome.storage.sync.set({ [ENABLED_KEY]: nextEnabled }, () => {
      syncChain = syncChain
        .then(() => applyEnabledState(nextEnabled))
        .then(() => sendResponse({ ok: true, enabled: nextEnabled }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
    });
    return true;
  }
});
