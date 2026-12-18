'use strict';

importScripts('blacklist-core.js');

const BLK_CORE = globalThis.BahaBlacklistCore;
const ENABLED_KEY = 'bb_enabled';
const SHOP_TIMEOUT_MS = 15000;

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
    js: ['src/blacklist-core.js', 'src/global.js'],
    runAt: 'document_start'
  },
  {
    id: 'bb-bpage-css',
    matches: ['https://forum.gamer.com.tw/B.php*'],
    css: ['src/bpage.css'],
    runAt: 'document_start'
  },
  {
    id: 'bb-notice-preview-css',
    matches: [
      'https://forum.gamer.com.tw/B.php*',
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    css: ['src/notice-preview.css'],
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
    id: 'bb-blacklist-css',
    matches: [
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    css: ['src/blacklist.css'],
    runAt: 'document_start'
  },
  {
    id: 'bb-custom-bg-css',
    matches: ['https://forum.gamer.com.tw/*'],
    css: ['src/custom-background.css'],
    runAt: 'document_start'
  },
  {
    id: 'bb-custom-bg-js',
    matches: ['https://forum.gamer.com.tw/*'],
    js: ['src/custom-background-core.js', 'src/custom-background.js'],
    runAt: 'document_start'
  },
  {
    id: 'bb-image-uploader-css',
    matches: ['https://forum.gamer.com.tw/*'],
    css: ['src/image-uploader.css'],
    runAt: 'document_start'
  },
  {
    id: 'bb-notice-preview-js',
    matches: [
      'https://forum.gamer.com.tw/B.php*',
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    js: ['src/post-card-shared.js', 'src/notice-preview.js'],
    runAt: 'document_end'
  },
  {
    id: 'bb-content-js',
    matches: [
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    js: ['src/post-card-shared.js', 'src/content.js'],
    runAt: 'document_end'
  },
  {
    id: 'bb-blacklist-js',
    matches: [
      'https://forum.gamer.com.tw/C.php*',
      'https://forum.gamer.com.tw/Co.php*'
    ],
    js: ['src/blacklist-core.js', 'src/post-card-shared.js', 'src/blacklist.js'],
    runAt: 'document_end'
  },
  {
    id: 'bb-image-uploader-js',
    matches: ['https://forum.gamer.com.tw/*'],
    js: ['src/image-uploader-core.js', 'src/image-uploader.js'],
    runAt: 'document_end'
  },
  {
    id: 'bb-page-bridge-js',
    matches: ['https://forum.gamer.com.tw/*'],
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

let blkSettingsCache = { ...BLK_CORE.DEFAULT_SETTINGS };
let blkCacheWriteChain = Promise.resolve();

async function getBlacklistSettings() {
  const res = await chrome.storage.sync.get({ [BLK_CORE.SETTINGS_KEY]: BLK_CORE.DEFAULT_SETTINGS });
  blkSettingsCache = BLK_CORE.normalizeSettings(res[BLK_CORE.SETTINGS_KEY]);
  return blkSettingsCache;
}

let accountRevision = 0;
chrome.cookies.onChanged.addListener(({ cookie }) => {
  if (cookie.name === 'BAHAID') accountRevision++;
});

async function isCurrentAccount({ owner, revision }) {
  return Boolean(owner) && owner === await BLK_CORE.browserOwner() && revision === accountRevision;
}

async function getBlacklistCache(account) {
  const key = BLK_CORE.cacheKey(account.owner);
  const res = await chrome.storage.local.get(key);
  return res[key] || {};
}

function queueCacheWrite(task) {
  const write = blkCacheWriteChain.then(task);
  blkCacheWriteChain = write.catch(() => {});
  return write;
}

function mutateBlacklistCache(account, mutator) {
  return queueCacheWrite(async () => {
    const current = await getBlacklistCache(account);
    if (!await isCurrentAccount(account)) throw new Error('Account changed');
    const next = mutator(current);
    if (next !== undefined) {
      await chrome.storage.local.set({ [BLK_CORE.cacheKey(account.owner)]: next });
    }
  });
}

function importSharedCache(account) {
  return queueCacheWrite(async () => {
    const { SHARED_CACHE_KEY, SHARED_IMPORT_KEY } = BLK_CORE;
    const key = BLK_CORE.cacheKey(account.owner);
    if (!key) return { ok: false };
    const data = await chrome.storage.local.get([key, SHARED_CACHE_KEY, SHARED_IMPORT_KEY]);
    if (data[SHARED_IMPORT_KEY]) return { ok: false };
    const { next, added, earlier, total } = BLK_CORE.recoverSharedCache(data[key], data[SHARED_CACHE_KEY]);
    if (!total || !await isCurrentAccount(account)) return { ok: false };
    // Claim the backup once, without deleting it or replaying detection / auto-block.
    await chrome.storage.local.set({ [key]: next, [SHARED_IMPORT_KEY]: true });
    return { ok: true, added, earlier };
  });
}

async function fetchShopPage(uid) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHOP_TIMEOUT_MS);
  try {
    const url = `https://avatar1.gamer.com.tw/shop.php?reciver=${encodeURIComponent(uid)}&settype=2`;
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      redirect: 'follow',
      signal: controller.signal
    });
    const html = await res.text();
    return { html, finalUrl: res.url || url };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const blacklistQueue = BLK_CORE.createSerialQueue({
  getIntervalMs: () => blkSettingsCache.requestInterval
});

async function handleBlacklistCheckUser(account, uid, meta = null) {
  const settings = await getBlacklistSettings();
  if (!settings.enabled) {
    return { ok: true, entry: { s: 'unknown', reason: 'disabled' } };
  }

  const key = BLK_CORE.normalizeUidKey(uid);
  if (!key) {
    return { ok: true, entry: { s: 'unknown' } };
  }

  const initialCache = await getBlacklistCache(account);
  if (BLK_CORE.isCacheValid(initialCache[key], settings.cacheHours)) {
    return { ok: true, entry: initialCache[key], cached: true };
  }

  const entry = await blacklistQueue.enqueue(uid, async (targetUid) => {
    const freshSettings = await getBlacklistSettings();
    if (!freshSettings.enabled || !await isCurrentAccount(account)) {
      return { s: 'unknown', _fromCache: true };
    }

    const latestCache = await getBlacklistCache(account);
    if (BLK_CORE.isCacheValid(latestCache[key], freshSettings.cacheHours)) {
      return { ...latestCache[key], _fromCache: true };
    }

    if (!await isCurrentAccount(account)) return { s: 'unknown', _fromCache: true };
    const response = await fetchShopPage(targetUid);
    if (!response) {
      return { s: 'unknown' };
    }

    const parsed = BLK_CORE.parseShopResponse(response.html, response.finalUrl, targetUid);
    if (parsed.s === 'unknown') {
      return { s: 'unknown' };
    }

    let savedEntry = null;
    await mutateBlacklistCache(account, (curr) => {
      const next = { ...curr };
      savedEntry = BLK_CORE.buildCacheEntry(parsed.s, next[key], Date.now(), meta);
      next[key] = savedEntry;
      return next;
    });
    return savedEntry || { s: 'unknown' };
  }, account.owner + ':' + account.revision);

  if (entry && entry._fromCache) {
    const { _fromCache, ...cleanEntry } = entry;
    return { ok: true, entry: cleanEntry, cached: true };
  }
  return { ok: true, entry: entry || { s: 'unknown' }, cached: false };
}

async function handleBlacklistBackfillMeta(account, uid, meta) {
  const key = BLK_CORE.normalizeUidKey(uid);
  if (!key || !meta) return { ok: false };
  let updated = null;
  await mutateBlacklistCache(account, (curr) => {
    const existing = curr[key];
    if (!existing || existing.s !== 'blocked') return undefined;
    if (existing.w && existing.n && existing.u) return undefined;
    const next = { ...curr };
    updated = BLK_CORE.buildCacheEntry('blocked', existing, existing.t, meta);
    next[key] = updated;
    return next;
  });
  return { ok: true, entry: updated };
}

async function handleBlacklistMigrateLegacy(legacySettings) {
  const flagRes = await chrome.storage.local.get({ [BLK_CORE.MIGRATED_KEY]: false });
  if (flagRes[BLK_CORE.MIGRATED_KEY]) {
    return { ok: true, migrated: false };
  }

  let settingsApplied = false;
  if (legacySettings && typeof legacySettings === 'object') {
    const syncRes = await chrome.storage.sync.get(BLK_CORE.SETTINGS_KEY);
    if (syncRes[BLK_CORE.SETTINGS_KEY] === undefined) {
      const normalized = BLK_CORE.normalizeSettings(legacySettings);
      await chrome.storage.sync.set({ [BLK_CORE.SETTINGS_KEY]: normalized });
      blkSettingsCache = normalized;
      settingsApplied = true;
    }
  }

  await chrome.storage.local.set({ [BLK_CORE.MIGRATED_KEY]: true });
  return { ok: true, migrated: true, settingsApplied };
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'sync' && changes[ENABLED_KEY]) {
    syncChain = syncChain
      .then(() => applyEnabledState(changes[ENABLED_KEY].newValue !== false))
      .catch((err) => {
        console.error('[Bahamut Modern UI] Failed to toggle content scripts:', err);
      });
  }
  if (areaName === 'sync' && changes[BLK_CORE.SETTINGS_KEY]) {
    blkSettingsCache = BLK_CORE.normalizeSettings(changes[BLK_CORE.SETTINGS_KEY].newValue);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'bb:blk-import-shared' && _sender.url === chrome.runtime.getURL('src/popup.html')) {
    importSharedCache({ owner: msg.owner, revision: accountRevision })
      .then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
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

  if (['bb:blk-check-user', 'bb:blk-backfill-meta', 'bb:blk-clear-cache'].includes(msg?.type)) {
    const account = { owner: msg.owner, revision: accountRevision };
    (async () => {
      if (!await isCurrentAccount(account)) return { ok: false };
      if (msg.type === 'bb:blk-clear-cache') {
        await mutateBlacklistCache(account, () => ({}));
        return { ok: true };
      }
      const handler = msg.type === 'bb:blk-check-user' ? handleBlacklistCheckUser : handleBlacklistBackfillMeta;
      const result = await handler(account, msg.uid, msg.meta);
      return await isCurrentAccount(account) ? result : { ok: false };
    })().then(sendResponse).catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === 'bb:blk-migrate-legacy') {
    handleBlacklistMigrateLegacy(msg.legacySettings)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
