'use strict';

((root, factory) => {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.BahaImageUploaderCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, () => {
  const SETTINGS_KEY = 'bb_image_uploader_settings';
  const HISTORY_KEY = 'bb_upload_history_v1';
  const HISTORY_LIMIT = 1000;
  const HISTORY_PAGE_SIZE = 60;
  const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp'];
  const MAX_WIDTH = 1920;
  const UPLOAD_INTERVAL = 1500;
  const RETRY_DELAY = 3000;
  const REQUEST_TIMEOUT = 30000;
  const COPIED_RESET_DELAY = 2000;

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true
  });

  const BAHA_HOSTS = /(?:^|\.)(?:bahamut\.com\.tw|gamer\.com\.tw)$/i;
  const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|bmp|avif)$/i;
  const IMAGE_HOSTS = /(?:^|\.)(?:fbcdn\.net|cdninstagram\.com|twimg\.com|i\.imgur\.com|pximg\.net|truth\.bahamut\.com\.tw)$/i;

  const API = Object.freeze({
    forumToken: (bsn) => `https://api.gamer.com.tw/forum/v1/image_token.php?bsn=${bsn}`,
    forumDone: (token, bsn) =>
      `https://api.gamer.com.tw/forum/v1/image_upload.php?token=${encodeURIComponent(token)}&bsn=${bsn}`,
    commonToken: () => 'https://api.gamer.com.tw/ajax/common/truth_image_token.php',
    commonDone: (token) =>
      `https://api.gamer.com.tw/ajax/common/truth_image_realupload.php?token=${encodeURIComponent(token)}`,
    upload: 'https://picc.gamer.com.tw/ajax/truth_image_upload.php'
  });

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      enabled: src.enabled !== false
    };
  }

  function formatTime(ms) {
    const num = Number(ms);
    if (!Number.isFinite(num) || num <= 0) return '—';
    const d = new Date(num);
    if (Number.isNaN(d.getTime())) return '—';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatSize(bytes) {
    const n = Number(bytes) || 0;
    return n >= 1024 * 1024
      ? `${(n / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(n / 1024))} KB`;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  function isSafeImageUrl(value) {
    if (typeof value !== 'string' || !/^https:\/\/[^\s"'<>[\]\\]+$/.test(value)) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && BAHA_HOSTS.test(url.hostname);
    } catch (_) {
      return false;
    }
  }

  function isImageUrl(value) {
    if (typeof value !== 'string') return false;
    if (/^data:image\//i.test(value)) return true;
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && (IMAGE_EXT.test(url.pathname) || IMAGE_HOSTS.test(url.hostname));
    } catch (_) {
      return false;
    }
  }

  function safeGetData(dt, type) {
    try {
      return (dt && typeof dt.getData === 'function' ? dt.getData(type) : '') || '';
    } catch (_) {
      return '';
    }
  }

  // Only accept real image files; ignore Excel/Word previews that also carry real text,
  // and leave plain URLs / HTML to native paste behavior.
  function extractImageSources(dt) {
    if (!dt) return [];
    const plainText = safeGetData(dt, 'text/plain').trim();
    const hasRealText = Boolean(plainText) && !(/^\S+$/.test(plainText) && isImageUrl(plainText));

    const files = [...(dt.files || [])].filter((file) => typeof file?.type === 'string' && file.type.startsWith('image/'));
    if (!files.length && dt.items) {
      [...dt.items].forEach((item) => {
        if (item?.kind !== 'file' || typeof item.type !== 'string' || !item.type.startsWith('image/')) return;
        const file = typeof item.getAsFile === 'function' ? item.getAsFile() : null;
        if (file) files.push(file);
      });
    }

    if (files.length && !hasRealText) {
      return files.map((file) => ({ file }));
    }
    return [];
  }

  function parseBsn(rawBsn, searchStr = '') {
    const fromRaw = typeof rawBsn === 'string' ? rawBsn.trim() : '';
    if (/^\d+$/.test(fromRaw)) return fromRaw;
    const fromSearch = searchStr ? (new URLSearchParams(searchStr).get('bsn') || '').trim() : '';
    return /^\d+$/.test(fromSearch) ? fromSearch : '';
  }

  function sanitizeHistoryEntry(entry) {
    if (!entry || typeof entry !== 'object' || !isSafeImageUrl(entry.url)) return null;
    const time = Number(entry.time);
    const size = Number(entry.size);
    const width = Number(entry.width);
    const height = Number(entry.height);
    return {
      url: entry.url,
      time: Number.isFinite(time) && time > 0 ? Math.round(time) : Date.now(),
      size: Number.isFinite(size) && size >= 0 ? Math.round(size) : 0,
      width: Number.isFinite(width) && width > 0 ? Math.round(width) : 0,
      height: Number.isFinite(height) && height > 0 ? Math.round(height) : 0,
      bsn: typeof entry.bsn === 'string' && /^\d+$/.test(entry.bsn) ? entry.bsn : '',
      page: typeof entry.page === 'string' ? entry.page.slice(0, 500) : '',
      via: entry.via === 'drop' ? 'drop' : 'paste',
      from: typeof entry.from === 'string' ? entry.from.slice(0, 200) : ''
    };
  }

  function sanitizeHistoryList(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const clean = sanitizeHistoryEntry(item);
      if (!clean || seen.has(clean.url)) continue;
      seen.add(clean.url);
      out.push(clean);
      if (out.length >= HISTORY_LIMIT) break;
    }
    return out;
  }

  function addHistoryEntry(list, entry) {
    const clean = sanitizeHistoryEntry(entry);
    const base = sanitizeHistoryList(list);
    if (!clean) return base;
    const deduped = base.filter((item) => item.url !== clean.url);
    deduped.unshift(clean);
    return deduped.slice(0, HISTORY_LIMIT);
  }

  function removeHistoryEntry(list, url) {
    const base = sanitizeHistoryList(list);
    return base.filter((item) => item.url !== url);
  }

  function storageGet(area, defaults) {
    return new Promise((resolve, reject) => {
      if (!area || typeof area.get !== 'function') {
        reject(new Error('Storage unavailable'));
        return;
      }
      try {
        if (area.get.length <= 1) {
          Promise.resolve(area.get(defaults)).then(resolve, reject);
          return;
        }
        area.get(defaults, (res) => {
          const err = typeof chrome !== 'undefined' ? chrome.runtime?.lastError : null;
          if (err) reject(new Error(err.message || String(err)));
          else resolve(res);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  function storageSet(area, payload) {
    return new Promise((resolve, reject) => {
      if (!area || typeof area.set !== 'function') {
        reject(new Error('Storage unavailable'));
        return;
      }
      try {
        if (area.set.length <= 1) {
          Promise.resolve(area.set(payload)).then(resolve, reject);
          return;
        }
        area.set(payload, () => {
          const err = typeof chrome !== 'undefined' ? chrome.runtime?.lastError : null;
          if (err) reject(new Error(err.message || String(err)));
          else resolve();
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  function createHistoryStore(storageArea) {
    const getArea = () => storageArea || (typeof chrome !== 'undefined' ? chrome.storage?.local : null);
    let writeChain = Promise.resolve();

    function enqueueWrite(task) {
      const next = writeChain.then(task);
      writeChain = next.catch(() => {});
      return next;
    }

    async function load() {
      const area = getArea();
      if (!area) return [];
      const res = await storageGet(area, { [HISTORY_KEY]: [] });
      return sanitizeHistoryList(res?.[HISTORY_KEY]);
    }

    function add(entry) {
      const clean = sanitizeHistoryEntry(entry);
      if (!clean) return Promise.reject(new Error('無效的圖片網址'));
      return enqueueWrite(async () => {
        const area = getArea();
        const res = await storageGet(area, { [HISTORY_KEY]: [] });
        const next = addHistoryEntry(res?.[HISTORY_KEY], clean);
        await storageSet(area, { [HISTORY_KEY]: next });
        return next;
      });
    }

    function remove(url) {
      return enqueueWrite(async () => {
        const area = getArea();
        const res = await storageGet(area, { [HISTORY_KEY]: [] });
        const next = removeHistoryEntry(res?.[HISTORY_KEY], url);
        await storageSet(area, { [HISTORY_KEY]: next });
        return next;
      });
    }

    function clear() {
      return enqueueWrite(async () => {
        const area = getArea();
        await storageSet(area, { [HISTORY_KEY]: [] });
        return [];
      });
    }

    return { load, add, remove, clear };
  }

  function apiError(json) {
    return json?.error?.message || (json?.code !== undefined && json?.message) || '';
  }

  async function fetchJson(url, options = {}, { fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { credentials: 'include', signal: controller.signal, ...options });
      if (!res.ok) throw new Error(`伺服器回應 HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('伺服器回應逾時');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function uploadToBaha(blob, bsn, { fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT } = {}) {
    const cleanBsn = parseBsn(bsn);
    const tokenJson = await fetchJson(
      cleanBsn ? API.forumToken(cleanBsn) : API.commonToken(),
      {},
      { fetchImpl, timeoutMs }
    );
    const token = tokenJson?.token || tokenJson?.data?.token;
    if (!token) {
      const errMsg = apiError(tokenJson);
      throw new Error(errMsg === 'ERR_NOLOGIN' ? '請先登入巴哈姆特' : errMsg || '取得上傳權杖失敗');
    }

    const ext = { 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' }[blob?.type] || 'jpg';
    const form = new FormData();
    form.append('token', token);
    form.append('dzfile', blob, `image.${ext}`);
    const uploadJson = await fetchJson(
      API.upload,
      { method: 'POST', body: form },
      { fetchImpl, timeoutMs }
    );
    if (!uploadJson?.token) {
      throw new Error(apiError(uploadJson) || '上傳失敗');
    }

    const doneJson = await fetchJson(
      cleanBsn ? API.forumDone(uploadJson.token, cleanBsn) : API.commonDone(uploadJson.token),
      {},
      { fetchImpl, timeoutMs }
    );
    const list = doneJson?.data?.list || (Array.isArray(doneJson) ? doneJson : null);
    if (!list?.[0]) {
      throw new Error(apiError(doneJson) || '上傳失敗');
    }
    if (!isSafeImageUrl(list[0])) {
      throw new Error('伺服器回傳的圖片網址不正確');
    }
    return list[0];
  }

  return {
    SETTINGS_KEY,
    DEFAULT_SETTINGS,
    HISTORY_KEY,
    HISTORY_LIMIT,
    HISTORY_PAGE_SIZE,
    ACCEPTED_TYPES,
    MAX_WIDTH,
    UPLOAD_INTERVAL,
    RETRY_DELAY,
    REQUEST_TIMEOUT,
    COPIED_RESET_DELAY,
    API,
    normalizeSettings,
    formatTime,
    formatSize,
    escapeHtml,
    isSafeImageUrl,
    isImageUrl,
    extractImageSources,
    parseBsn,
    sanitizeHistoryEntry,
    sanitizeHistoryList,
    addHistoryEntry,
    removeHistoryEntry,
    createHistoryStore,
    apiError,
    fetchJson,
    uploadToBaha
  };
});
