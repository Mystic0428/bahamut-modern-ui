(() => {
  'use strict';

  const CORE = globalThis.BahaCustomBackgroundCore;
  if (!CORE || window.__bbCustomBgLoaded) return;
  window.__bbCustomBgLoaded = true;

  const ROOT_CLASS = 'bb-custom-bg';
  const GLASS_CLASS = 'bb-custom-bg-glass';
  const root = document.documentElement;

  let settings = { ...CORE.DEFAULT_SETTINGS };
  let imageRecord = null;
  let objectUrl = '';
  let objectUrlSource = '';

  // Decode locally instead of fetch(data:) so the page CSP never gets involved.
  function dataUrlToObjectUrl(dataUrl) {
    const comma = dataUrl.indexOf(',');
    const mime = dataUrl.slice(5, dataUrl.indexOf(';'));
    const binary = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  }

  function releaseObjectUrl() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = '';
    objectUrlSource = '';
  }

  function clear() {
    root.classList.remove(ROOT_CLASS, GLASS_CLASS);
    root.style.removeProperty('--bb-custom-bg-image');
    root.style.removeProperty('--bb-custom-bg-panel-alpha');
    root.style.removeProperty('--bb-custom-bg-overlay');
    root.style.removeProperty('--bb-custom-bg-blur');
    releaseObjectUrl();
  }

  function apply() {
    if (!settings.enabled || !imageRecord) {
      clear();
      return;
    }
    if (objectUrlSource !== imageRecord.dataUrl) {
      releaseObjectUrl();
      try {
        objectUrl = dataUrlToObjectUrl(imageRecord.dataUrl);
        objectUrlSource = imageRecord.dataUrl;
      } catch (_) {
        clear();
        return;
      }
    }
    root.style.setProperty('--bb-custom-bg-image', `url("${objectUrl}")`);
    root.style.setProperty('--bb-custom-bg-overlay', CORE.overlayColor(settings));
    root.style.setProperty('--bb-custom-bg-blur', `${settings.blur}px`);
    root.style.setProperty('--bb-custom-bg-panel-alpha', CORE.panelAlpha(settings));
    root.classList.add(ROOT_CLASS);
    root.classList.toggle(GLASS_CLASS, settings.panel > 0);
  }

  async function init() {
    try {
      const [syncRes, localRes] = await Promise.all([
        chrome.storage.sync.get({ [CORE.SETTINGS_KEY]: CORE.DEFAULT_SETTINGS }),
        chrome.storage.local.get(CORE.IMAGE_KEY)
      ]);
      settings = CORE.normalizeSettings(syncRes[CORE.SETTINGS_KEY]);
      imageRecord = CORE.sanitizeImageRecord(localRes[CORE.IMAGE_KEY]);
      apply();
    } catch (_) {}
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    let dirty = false;
    if (areaName === 'sync' && changes[CORE.SETTINGS_KEY]) {
      settings = CORE.normalizeSettings(changes[CORE.SETTINGS_KEY].newValue);
      dirty = true;
    }
    if (areaName === 'local' && changes[CORE.IMAGE_KEY]) {
      imageRecord = CORE.sanitizeImageRecord(changes[CORE.IMAGE_KEY].newValue);
      dirty = true;
    }
    if (dirty) apply();
  });

  void init();
})();
