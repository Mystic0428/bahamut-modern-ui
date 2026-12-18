'use strict';

((root, factory) => {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.BahaCustomBackgroundCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, () => {
  const SETTINGS_KEY = 'bb_custom_bg_settings';
  // Image data is too large for chrome.storage.sync (8 KB per item), keep it local.
  const IMAGE_KEY = 'bb_custom_bg_image_v1';
  const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif'];
  const MAX_EDGE = 2560;
  // chrome.storage.local is shared with upload history / blacklist cache (10 MB quota).
  const MAX_DATA_URL_LENGTH = 4 * 1024 * 1024;
  const ENCODE_QUALITIES = [0.86, 0.76, 0.64, 0.5];
  const TONES = ['light', 'dark'];

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: false,
    tone: 'light',
    dim: 35,
    blur: 0,
    panel: 0
  });

  function clampInt(value, min, max, fallback) {
    const num = Math.round(Number(value));
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      enabled: src.enabled === true,
      tone: TONES.includes(src.tone) ? src.tone : DEFAULT_SETTINGS.tone,
      dim: clampInt(src.dim, 0, 90, DEFAULT_SETTINGS.dim),
      blur: clampInt(src.blur, 0, 20, DEFAULT_SETTINGS.blur),
      // Content panel transparency in percent: 0 keeps native opaque cards.
      panel: clampInt(src.panel, 0, 90, DEFAULT_SETTINGS.panel)
    };
  }

  function isImageDataUrl(value) {
    return typeof value === 'string'
      && value.length <= MAX_DATA_URL_LENGTH
      && /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(value);
  }

  function sanitizeImageRecord(raw) {
    if (!raw || typeof raw !== 'object' || !isImageDataUrl(raw.dataUrl)) return null;
    return {
      dataUrl: raw.dataUrl,
      name: typeof raw.name === 'string' ? raw.name.slice(0, 200) : '',
      width: clampInt(raw.width, 1, MAX_EDGE, 1),
      height: clampInt(raw.height, 1, MAX_EDGE, 1),
      time: Number.isFinite(Number(raw.time)) ? Number(raw.time) : 0
    };
  }

  function fitSize(width, height, maxEdge = MAX_EDGE) {
    const w = Math.max(1, Math.round(Number(width) || 1));
    const h = Math.max(1, Math.round(Number(height) || 1));
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    return {
      width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale))
    };
  }

  function overlayColor(settings) {
    const s = normalizeSettings(settings);
    const alpha = (s.dim / 100).toFixed(2);
    return s.tone === 'dark' ? `rgba(0, 0, 0, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
  }

  function panelAlpha(settings) {
    return (1 - normalizeSettings(settings).panel / 100).toFixed(2);
  }

  function readBlobAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('讀取圖片失敗'));
      reader.readAsDataURL(blob);
    });
  }

  // Browser-only: downscale + re-encode a user-picked file so it fits local storage.
  async function encodeImageFile(file) {
    if (!file || !ACCEPTED_TYPES.includes(String(file.type).toLowerCase())) {
      throw new Error('不支援的圖片格式');
    }
    const bitmap = await createImageBitmap(file);
    try {
      const { width, height } = fitSize(bitmap.width, bitmap.height);
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0, width, height);
      for (const quality of ENCODE_QUALITIES) {
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
        const dataUrl = await readBlobAsDataUrl(blob);
        if (isImageDataUrl(dataUrl)) {
          return { dataUrl, name: String(file.name || ''), width, height, time: Date.now() };
        }
      }
      throw new Error('圖片壓縮後仍過大，請改用較小的圖片');
    } finally {
      bitmap.close?.();
    }
  }

  return {
    SETTINGS_KEY,
    IMAGE_KEY,
    ACCEPTED_TYPES,
    MAX_EDGE,
    MAX_DATA_URL_LENGTH,
    DEFAULT_SETTINGS,
    normalizeSettings,
    isImageDataUrl,
    sanitizeImageRecord,
    fitSize,
    overlayColor,
    panelAlpha,
    encodeImageFile
  };
});
