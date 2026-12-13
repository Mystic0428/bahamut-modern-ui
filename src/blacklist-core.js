(function (root) {
  'use strict';

  const SETTINGS_KEY = 'bb_blacklist_settings';
  const CACHE_KEY = 'bb_blacklist_cache';
  const MIGRATED_KEY = 'bb_blacklist_migrated_v1';

  const LEGACY_KEYS = Object.freeze({
    settings: 'baha_blacklist_settings_v1',
    cache: 'baha_blk_cache_v2'
  });

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: false,
    hideBlockedContent: true,
    autoBlockBack: true,
    cacheHours: 24,
    requestInterval: 1500,
    debug: false
  });

  const SETTING_OPTIONS = Object.freeze({
    cacheHours: Object.freeze([12, 24, 72, 168]),
    requestInterval: Object.freeze([1500, 2000, 3000, 5000])
  });

  function safeJsonParse(value, fallback) {
    try {
      return value ? JSON.parse(value) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function allowedNumber(value, choices, fallback) {
    const num = Number(value);
    return choices.includes(num) ? num : fallback;
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
      hideBlockedContent:
        typeof src.hideBlockedContent === 'boolean'
          ? src.hideBlockedContent
          : DEFAULT_SETTINGS.hideBlockedContent,
      autoBlockBack:
        typeof src.autoBlockBack === 'boolean'
          ? src.autoBlockBack
          : DEFAULT_SETTINGS.autoBlockBack,
      cacheHours: allowedNumber(src.cacheHours, SETTING_OPTIONS.cacheHours, DEFAULT_SETTINGS.cacheHours),
      requestInterval: allowedNumber(
        src.requestInterval,
        SETTING_OPTIONS.requestInterval,
        DEFAULT_SETTINGS.requestInterval
      ),
      debug: typeof src.debug === 'boolean' ? src.debug : DEFAULT_SETTINGS.debug
    };
  }

  function normalizeUidKey(uid) {
    return typeof uid === 'string' ? uid.trim().toLowerCase() : '';
  }

  function uidFromHref(href) {
    if (typeof href !== 'string' || !href) return null;
    const match = href.match(/home\.gamer\.com\.tw\/([A-Za-z0-9_]+)/i);
    if (!match) return null;
    return match[1].toLowerCase() !== 'profile' ? match[1] : null;
  }

  function parseShopResponse(html, finalUrl, targetUid) {
    const urlStr = typeof finalUrl === 'string' ? finalUrl : '';
    const bodyStr = typeof html === 'string' ? html : '';

    if (
      /user\.gamer\.com\.tw\/login\.php/i.test(urlStr) ||
      /<form[^>]+action=["'][^"']*\/login\.php/i.test(bodyStr)
    ) {
      return { s: 'unknown', reason: 'logged_out' };
    }

    const match = bodyStr.match(/class=["']AR-myar6["'][^>]*>\s*帳號：([A-Za-z0-9_]+)/);
    const targetLower = normalizeUidKey(targetUid);
    if (match && targetLower && match[1].toLowerCase() !== targetLower) {
      return { s: 'blocked' };
    }
    return { s: 'ok' };
  }

  function buildCacheEntry(status, previousEntry, nowMs = Date.now()) {
    const entry = { s: status, t: nowMs };
    if (status === 'blocked') {
      const prevFirst =
        previousEntry && previousEntry.s === 'blocked'
          ? previousEntry.f || previousEntry.t
          : null;
      entry.f = Number.isFinite(prevFirst) ? prevFirst : nowMs;
    }
    return entry;
  }

  function isCacheValid(entry, cacheHours, nowMs = Date.now()) {
    if (!entry || (entry.s !== 'blocked' && entry.s !== 'ok')) return false;
    if (!Number.isFinite(entry.t)) return false;
    const hours = allowedNumber(cacheHours, SETTING_OPTIONS.cacheHours, DEFAULT_SETTINGS.cacheHours);
    return nowMs - entry.t < hours * 60 * 60 * 1000;
  }

  function sanitizeCacheEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.s !== 'blocked' && raw.s !== 'ok') return null;
    if (!Number.isFinite(raw.t)) return null;
    const out = { s: raw.s, t: raw.t };
    if (raw.s === 'blocked') {
      out.f = Number.isFinite(raw.f) ? raw.f : raw.t;
    }
    return out;
  }

  function mergeCacheEntries(existingCache, incomingCache) {
    const merged = {};

    const upsert = (rawKey, rawEntry) => {
      const key = normalizeUidKey(rawKey);
      const entry = sanitizeCacheEntry(rawEntry);
      if (!key || !entry) return;

      const current = merged[key];
      if (!current) {
        merged[key] = entry;
        return;
      }

      const newer = entry.t >= current.t ? entry : current;
      const next = { s: newer.s, t: newer.t };
      if (next.s === 'blocked') {
        const candidates = [];
        if (current.s === 'blocked') candidates.push(current.f || current.t);
        if (entry.s === 'blocked') candidates.push(entry.f || entry.t);
        const valid = candidates.filter((v) => Number.isFinite(v));
        next.f = valid.length > 0 ? Math.min(...valid) : next.t;
      }
      merged[key] = next;
    };

    if (existingCache && typeof existingCache === 'object') {
      for (const [k, v] of Object.entries(existingCache)) {
        upsert(k, v);
      }
    }
    if (incomingCache && typeof incomingCache === 'object') {
      for (const [k, v] of Object.entries(incomingCache)) {
        upsert(k, v);
      }
    }

    return merged;
  }

  function formatTime(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatBadgeText(entry) {
    const detectedAt = entry?.f || entry?.t || Date.now();
    return `已偵測到將你黑單 · ${formatTime(detectedAt)}`;
  }

  function formatBadgeTitle(entry) {
    const detectedAt = entry?.f || entry?.t || Date.now();
    const lastCheckedAt = entry?.t || detectedAt;
    return `此使用者已將你加入黑名單\n首次偵測：${formatTime(detectedAt)}\n最後確認：${formatTime(lastCheckedAt)}`;
  }

  function createSerialQueue(options = {}) {
    const getIntervalMs =
      typeof options.getIntervalMs === 'function'
        ? options.getIntervalMs
        : () => DEFAULT_SETTINGS.requestInterval;
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const sleepFn =
      typeof options.sleep === 'function'
        ? options.sleep
        : (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    const queue = [];
    const inFlight = new Map();
    let running = false;
    let lastCompletedAt = 0;

    async function drain() {
      if (running) return;
      running = true;
      try {
        while (queue.length > 0) {
          const job = queue.shift();
          const intervalMs = Math.max(0, Number(getIntervalMs()) || 0);
          if (lastCompletedAt > 0 && intervalMs > 0) {
            const elapsed = nowFn() - lastCompletedAt;
            const waitMs = intervalMs - elapsed;
            if (waitMs > 0) {
              await sleepFn(waitMs);
            }
          }

          let didNetwork = true;
          try {
            const result = await job.worker(job.uid);
            if (result && result._fromCache) {
              didNetwork = false;
            }
            job.resolve(result);
          } catch (err) {
            job.reject(err);
          } finally {
            if (didNetwork) {
              lastCompletedAt = nowFn();
            }
            inFlight.delete(job.key);
          }
        }
      } finally {
        running = false;
      }
    }

    function enqueue(uid, worker) {
      const key = normalizeUidKey(uid);
      if (!key) {
        return Promise.resolve({ s: 'unknown' });
      }
      if (inFlight.has(key)) {
        return inFlight.get(key);
      }

      const promise = new Promise((resolve, reject) => {
        queue.push({ key, uid: String(uid).trim(), worker, resolve, reject });
      });
      inFlight.set(key, promise);
      void drain();
      return promise;
    }

    function size() {
      return queue.length;
    }

    function pendingCount() {
      return inFlight.size;
    }

    return { enqueue, size, pendingCount };
  }

  const api = Object.freeze({
    SETTINGS_KEY,
    CACHE_KEY,
    MIGRATED_KEY,
    LEGACY_KEYS,
    DEFAULT_SETTINGS,
    SETTING_OPTIONS,
    safeJsonParse,
    allowedNumber,
    normalizeSettings,
    normalizeUidKey,
    uidFromHref,
    parseShopResponse,
    buildCacheEntry,
    isCacheValid,
    mergeCacheEntries,
    formatTime,
    formatBadgeText,
    formatBadgeTitle,
    createSerialQueue
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.BahaBlacklistCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
