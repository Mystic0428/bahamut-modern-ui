(function (root) {
  'use strict';

  const SETTINGS_KEY = 'bb_blacklist_settings';
  // The original shared cache has no owner. Only import after explicit confirmation.
  const SHARED_CACHE_KEY = 'bb_blacklist_cache';
  const SHARED_IMPORT_KEY = 'bb_blacklist_cache_imported_v1';
  function cacheKey(owner) {
    const id = normalizeUidKey(owner);
    return /^[a-z0-9_]+$/.test(id) ? 'bb_blacklist_cache:' + id : null;
  }

  function cookieOwner(value) {
    try {
      const uid = normalizeUidKey(decodeURIComponent(value || ''));
      return cacheKey(uid) ? uid : '';
    } catch (_) {
      return '';
    }
  }

  function pageOwner() {
    return cookieOwner(document.cookie.match(/(?:^|;\s*)BAHAID=([^;]+)/)?.[1]);
  }

  async function browserOwner() {
    const cookie = await chrome.cookies.get({ url: 'https://forum.gamer.com.tw/', name: 'BAHAID' });
    return cookieOwner(cookie?.value);
  }

  function watchPageCache(onChange) {
    let owner;
    let version = 0;
    function refresh() {
      const next = pageOwner();
      if (owner === next) return;
      owner = next;
      const request = ++version;
      onChange(owner, null);
      const key = cacheKey(owner);
      if (key) chrome.storage.local.get(key, res => {
        if (request === version && owner === pageOwner()) onChange(owner, res[key] || {});
      });
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      refresh();
      const key = cacheKey(owner);
      if (key && changes[key]) {
        version++;
        onChange(owner, changes[key].newValue || {});
      }
    });
    window.cookieStore?.addEventListener('change', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return refresh;
  }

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

  function cleanStr(value, maxLen) {
    if (typeof value !== 'string') return '';
    const trimmed = value.replace(/\s+/g, ' ').trim();
    if (!trimmed) return '';
    return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
  }

  function threadUrl(raw) {
    if (!raw) return '';
    try {
      const url = new URL(raw, 'https://forum.gamer.com.tw/');
      if (url.origin !== 'https://forum.gamer.com.tw' || !/^\/(C|Co|switch)\.php$/i.test(url.pathname)) return '';
      const bsn = url.searchParams.get('bsn');
      const snA = url.searchParams.get('snA');
      if (!/^\d+$/.test(bsn) || !/^\d+$/.test(snA)) return '';
      return 'https://forum.gamer.com.tw/C.php?bsn=' + bsn + '&snA=' + snA;
    } catch (_) {
      return '';
    }
  }

  function sanitizeWhere(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {};
    const url = threadUrl(raw.url);
    if (url) out.url = url;
    const title = cleanStr(raw.title, 100);
    if (title) out.title = title;
    const board = cleanStr(raw.board, 40);
    if (board) out.board = board;
    return Object.keys(out).length > 0 ? out : null;
  }

  function sanitizeMeta(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {};
    const u = cleanStr(raw.u, 64);
    if (u) out.u = u;
    const n = cleanStr(raw.n, 64);
    if (n) out.n = n;
    const w = sanitizeWhere(raw.w);
    if (w) out.w = w;
    return Object.keys(out).length > 0 ? out : null;
  }

  function buildCacheEntry(status, previousEntry, nowMs = Date.now(), meta = null) {
    const entry = { s: status, t: nowMs };
    if (status === 'blocked') {
      const wasBlocked = Boolean(previousEntry && previousEntry.s === 'blocked');
      const prevFirst = wasBlocked ? previousEntry.f || previousEntry.t : null;
      entry.f = Number.isFinite(prevFirst) ? prevFirst : nowMs;

      const cleanMeta = sanitizeMeta(meta);
      const prevMeta = wasBlocked ? sanitizeMeta(previousEntry) : null;
      const u = cleanMeta?.u || prevMeta?.u;
      const n = cleanMeta?.n || prevMeta?.n;
      // Preserve where first detected; backfill if missing
      const w = prevMeta?.w || cleanMeta?.w;
      if (u) entry.u = u;
      if (n) entry.n = n;
      if (w) entry.w = w;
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
      const meta = sanitizeMeta(raw);
      if (meta?.u) out.u = meta.u;
      if (meta?.n) out.n = meta.n;
      if (meta?.w) out.w = meta.w;
    }
    return out;
  }

  function mergeCacheEntries(existingCache, incomingCache) {
    const merged = {};

    const upsert = (rawKey, rawEntry) => {
      const key = normalizeUidKey(rawKey);
      const entry = sanitizeCacheEntry(rawEntry);
      if (!cacheKey(key) || key === '__proto__' || !entry) return;

      const current = Object.hasOwn(merged, key) ? merged[key] : null;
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

        const u = newer.u || current.u || entry.u;
        const n = newer.n || current.n || entry.n;
        const earliest =
          current.s === 'blocked' && entry.s === 'blocked'
            ? (current.f || current.t) <= (entry.f || entry.t)
              ? current
              : entry
            : current.s === 'blocked'
              ? current
              : entry;
        const w = earliest.w || current.w || entry.w;
        if (u) next.u = u;
        if (n) next.n = n;
        if (w) next.w = w;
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

  // Preserve account-specific results even if a legacy timestamp is newer.
  function recoverSharedCache(current, shared) {
    const next = { ...current };
    const legacy = mergeCacheEntries({}, shared);
    let added = 0, earlier = 0, blocked = 0;
    for (const [uid, entry] of Object.entries(legacy)) {
      if (entry.s === 'blocked') blocked++;
      if (!Object.hasOwn(next, uid)) {
        next[uid] = entry;
        added++;
      } else if (entry.s === 'blocked' && next[uid]?.s === 'blocked' &&
                 entry.f < (next[uid].f ?? next[uid].t)) {
        next[uid] = { ...next[uid], f: entry.f };
        earlier++;
      }
    }
    return { next, added, earlier, blocked, total: Object.keys(legacy).length };
  }

  function getBlockedList(cacheObj) {
    if (!cacheObj || typeof cacheObj !== 'object') return [];
    const list = [];
    for (const [rawKey, rawEntry] of Object.entries(cacheObj)) {
      const key = normalizeUidKey(rawKey);
      const entry = sanitizeCacheEntry(rawEntry);
      if (!key || !entry || entry.s !== 'blocked') continue;
      list.push({
        key,
        uid: entry.u || key,
        nick: entry.n || '',
        detectedAt: entry.f || entry.t,
        lastCheckedAt: entry.t,
        where: entry.w || null
      });
    }
    list.sort((a, b) => b.detectedAt - a.detectedAt || b.lastCheckedAt - a.lastCheckedAt);
    return list;
  }

  function formatTime(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatBadgeText(entry) {
    return '偵測到黑單';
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

    function enqueue(uid, worker, scope = '') {
      const target = normalizeUidKey(uid);
      const key = scope + ":" + target;
      if (!target) {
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
    SHARED_CACHE_KEY, SHARED_IMPORT_KEY, recoverSharedCache,
    cacheKey, pageOwner, browserOwner, watchPageCache,
    MIGRATED_KEY,
    LEGACY_KEYS,
    DEFAULT_SETTINGS,
    SETTING_OPTIONS,
    safeJsonParse,
    allowedNumber,
    normalizeSettings,
    normalizeUidKey,
    uidFromHref,
    threadUrl,
    sanitizeWhere,
    parseShopResponse,
    buildCacheEntry,
    isCacheValid,
    mergeCacheEntries,
    getBlockedList,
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
