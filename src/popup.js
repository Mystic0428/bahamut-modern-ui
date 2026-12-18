'use strict';

const BLK_CORE = globalThis.BahaBlacklistCore;
const IMG_CORE = globalThis.BahaImageUploaderCore;
const BG_CORE = globalThis.BahaCustomBackgroundCore;

const KEYS = {
  enabled: 'bb_enabled',
  autoPager: 'bb_auto_pager',
  noticePreview: 'bb_notice_preview',
  myPostsLastFloor: 'bb_my_posts_last_floor'
};

const ACTIVE_TAB_STORAGE_KEY = 'bb_popup_active_tab';
const TAB_IDS = ['general', 'blacklist', 'uploader', 'background'];

const versionPill = document.getElementById('versionPill');
const masterToggle = document.getElementById('masterToggle');
const autoPagerToggle = document.getElementById('autoPagerToggle');
const noticePreviewToggle = document.getElementById('noticePreviewToggle');
const myPostsLastFloorToggle = document.getElementById('myPostsLastFloorToggle');
const subSettingsSection = document.getElementById('subSettingsSection');
const blacklistSection = document.getElementById('blacklistSection');
const uploaderSection = document.getElementById('uploaderSection');
const customBgSection = document.getElementById('customBgSection');
const reloadBanner = document.getElementById('reloadBanner');
const reloadBtn = document.getElementById('reloadBtn');

// Tabs
const tabButtons = Array.from(document.querySelectorAll('.bb-tab[role="tab"]'));
const tabPanels = Array.from(document.querySelectorAll('.bb-tab-panel[role="tabpanel"]'));

// Blacklist controls
const blkEnabledToggle = document.getElementById('blkEnabledToggle');
const blkLoginWarning = document.getElementById('blkLoginWarning');
const blkSubSettings = document.getElementById('blkSubSettings');
const blkHideToggle = document.getElementById('blkHideToggle');
const blkAutoBlockToggle = document.getElementById('blkAutoBlockToggle');
const blkCacheHoursSelect = document.getElementById('blkCacheHoursSelect');
const blkIntervalSelect = document.getElementById('blkIntervalSelect');
const blkDebugToggle = document.getElementById('blkDebugToggle');
const blkTotalCount = document.getElementById('blkTotalCount');
const blkDetectedLink = document.getElementById('blkDetectedLink');
const blkCacheStatus = document.getElementById('blkCacheStatus');
const blkClearCacheBtn = document.getElementById('blkClearCacheBtn');

// Blacklist list dialog controls
const blkListDialog = document.getElementById('blkListDialog');
const blkDialogCount = document.getElementById('blkDialogCount');
const blkDialogSearchWrap = document.getElementById('blkDialogSearchWrap');
const blkDialogSearch = document.getElementById('blkDialogSearch');
const blkDialogBody = document.getElementById('blkDialogBody');
const blkDialogCloseBtn = document.getElementById('blkDialogCloseBtn');
const blkDialogDoneBtn = document.getElementById('blkDialogDoneBtn');

// Image Uploader controls
const imgUploaderToggle = document.getElementById('imgUploaderToggle');
const imgHistoryCount = document.getElementById('imgHistoryCount');
const imgHistoryStatus = document.getElementById('imgHistoryStatus');
const openImgHistoryBtn = document.getElementById('openImgHistoryBtn');
const imgHistoryDialog = document.getElementById('imgHistoryDialog');
const imgDialogCount = document.getElementById('imgDialogCount');
const imgDialogBody = document.getElementById('imgDialogBody');
const imgDialogCloseBtn = document.getElementById('imgDialogCloseBtn');
const imgDialogDoneBtn = document.getElementById('imgDialogDoneBtn');
const imgDialogExportBtn = document.getElementById('imgDialogExportBtn');
const imgDialogClearBtn = document.getElementById('imgDialogClearBtn');

// Custom Background controls
const customBgToggle = document.getElementById('customBgToggle');
const customBgPreview = document.getElementById('customBgPreview');
const customBgEmpty = document.getElementById('customBgEmpty');
const customBgMeta = document.getElementById('customBgMeta');
const customBgStatus = document.getElementById('customBgStatus');
const customBgPickBtn = document.getElementById('customBgPickBtn');
const customBgRemoveBtn = document.getElementById('customBgRemoveBtn');
const customBgFileInput = document.getElementById('customBgFileInput');
const customBgToneSelect = document.getElementById('customBgToneSelect');
const customBgDimRange = document.getElementById('customBgDimRange');
const customBgDimValue = document.getElementById('customBgDimValue');
const customBgBlurRange = document.getElementById('customBgBlurRange');
const customBgBlurValue = document.getElementById('customBgBlurValue');
const customBgPanelRange = document.getElementById('customBgPanelRange');
const customBgPanelValue = document.getElementById('customBgPanelValue');

const imgHistoryStore = IMG_CORE?.createHistoryStore();

let initialEnabled = true;
let blkSettings = { ...BLK_CORE.DEFAULT_SETTINGS };
let blkCacheSnapshot = {};
let imgSettings = { ...(IMG_CORE?.DEFAULT_SETTINGS || { enabled: true }) };
let imgHistorySnapshot = [];
let bgSettings = { ...(BG_CORE?.DEFAULT_SETTINGS || { enabled: false }) };
let bgImage = null;
let bgStatusTimer = null;
let cacheStatusTimer = null;

try {
  const manifest = chrome.runtime.getManifest();
  if (manifest?.version && versionPill) {
    versionPill.textContent = `v${manifest.version}`;
  }
} catch (_) {}

// ---------- Accessible Tab Bar ----------
function activateTab(tabId, { focus = false, persist = true } = {}) {
  const nextId = TAB_IDS.includes(tabId) ? tabId : 'general';
  for (const btn of tabButtons) {
    const selected = btn.dataset.tab === nextId;
    btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    btn.setAttribute('tabindex', selected ? '0' : '-1');
    if (selected && focus) btn.focus();
  }
  for (const panel of tabPanels) {
    panel.hidden = panel.dataset.panel !== nextId;
  }
  if (persist) {
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, nextId);
    } catch (_) {}
  }
}

try {
  const savedTab = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
  if (savedTab && TAB_IDS.includes(savedTab)) {
    activateTab(savedTab, { focus: false, persist: false });
  }
} catch (_) {}

tabButtons.forEach((btn, idx) => {
  btn.addEventListener('click', () => {
    activateTab(btn.dataset.tab, { focus: false, persist: true });
  });
  btn.addEventListener('keydown', (e) => {
    let targetIdx = null;
    if (e.key === 'ArrowRight') targetIdx = (idx + 1) % tabButtons.length;
    else if (e.key === 'ArrowLeft') targetIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = tabButtons.length - 1;
    if (targetIdx !== null) {
      e.preventDefault();
      activateTab(tabButtons[targetIdx].dataset.tab, { focus: true, persist: true });
    }
  });
});

function syncSubSettingsDisabled(enabled) {
  subSettingsSection?.classList.toggle('is-disabled', !enabled);
  blacklistSection?.classList.toggle('is-disabled', !enabled);
  uploaderSection?.classList.toggle('is-disabled', !enabled);
  customBgSection?.classList.toggle('is-disabled', !enabled);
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

function renderImageUploaderSettings(nextSettings) {
  if (!IMG_CORE) return;
  imgSettings = IMG_CORE.normalizeSettings(nextSettings);
  if (imgUploaderToggle) imgUploaderToggle.checked = imgSettings.enabled;
}

function saveImageUploaderSettings(patch) {
  if (!IMG_CORE) return;
  const next = IMG_CORE.normalizeSettings({ ...imgSettings, ...patch });
  renderImageUploaderSettings(next);
  chrome.storage.sync.set({ [IMG_CORE.SETTINGS_KEY]: next });
}

function renderCustomBgSettings(nextSettings) {
  if (!BG_CORE) return;
  bgSettings = BG_CORE.normalizeSettings(nextSettings);
  if (customBgToggle) customBgToggle.checked = bgSettings.enabled;
  if (customBgToneSelect) customBgToneSelect.value = bgSettings.tone;
  if (customBgDimRange) customBgDimRange.value = String(bgSettings.dim);
  if (customBgDimValue) customBgDimValue.textContent = `${bgSettings.dim}%`;
  if (customBgBlurRange) customBgBlurRange.value = String(bgSettings.blur);
  if (customBgBlurValue) customBgBlurValue.textContent = `${bgSettings.blur}px`;
  if (customBgPanelRange) customBgPanelRange.value = String(bgSettings.panel);
  if (customBgPanelValue) customBgPanelValue.textContent = `${bgSettings.panel}%`;
  renderCustomBgPreview();
}

function saveCustomBgSettings(patch) {
  if (!BG_CORE) return;
  const next = BG_CORE.normalizeSettings({ ...bgSettings, ...patch });
  renderCustomBgSettings(next);
  chrome.storage.sync.set({ [BG_CORE.SETTINGS_KEY]: next });
}

function renderCustomBgPreview() {
  if (!customBgPreview || !BG_CORE) return;
  customBgPreview.querySelector('.bb-bg-preview-overlay')?.remove();
  if (!bgImage) {
    customBgPreview.style.backgroundImage = '';
    if (customBgEmpty) customBgEmpty.hidden = false;
    if (customBgMeta) customBgMeta.textContent = 'PNG／JPG／WebP（GIF 轉靜態）';
    if (customBgRemoveBtn) customBgRemoveBtn.disabled = true;
    return;
  }
  customBgPreview.style.backgroundImage = `url("${bgImage.dataUrl}")`;
  const overlay = document.createElement('div');
  overlay.className = 'bb-bg-preview-overlay';
  overlay.style.background = BG_CORE.overlayColor(bgSettings);
  overlay.style.backdropFilter = bgSettings.blur ? `blur(${Math.ceil(bgSettings.blur / 4)}px)` : '';
  customBgPreview.appendChild(overlay);
  if (customBgEmpty) customBgEmpty.hidden = true;
  if (customBgMeta) {
    const label = bgImage.name || '自訂圖片';
    customBgMeta.textContent = `${bgImage.width}×${bgImage.height}・${label}`;
    customBgMeta.title = customBgMeta.textContent;
  }
  if (customBgRemoveBtn) customBgRemoveBtn.disabled = false;
}

function renderCustomBgImage(record) {
  bgImage = BG_CORE ? BG_CORE.sanitizeImageRecord(record) : null;
  renderCustomBgPreview();
}

function showCustomBgStatus(message, { error = false } = {}) {
  if (!customBgStatus) return;
  customBgStatus.textContent = message;
  customBgStatus.classList.toggle('is-error', error);
  if (bgStatusTimer) clearTimeout(bgStatusTimer);
  bgStatusTimer = null;
  if (!message || error) return;
  bgStatusTimer = setTimeout(() => {
    customBgStatus.textContent = '';
    bgStatusTimer = null;
  }, 2400);
}

function renderImageHistoryCount(list) {
  imgHistorySnapshot = IMG_CORE ? IMG_CORE.sanitizeHistoryList(list) : [];
  if (imgHistoryCount) {
    imgHistoryCount.textContent = String(imgHistorySnapshot.length);
  }
  if (imgHistoryDialog?.open) {
    renderImageHistoryDialog();
  }
}

async function copyTextInPopup(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {}
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

function renderImageHistoryDialog() {
  if (!imgDialogBody || !IMG_CORE) return;
  const list = imgHistorySnapshot;
  if (imgDialogCount) imgDialogCount.textContent = String(list.length);
  if (imgDialogExportBtn) imgDialogExportBtn.disabled = list.length === 0;
  if (imgDialogClearBtn) imgDialogClearBtn.disabled = list.length === 0;

  imgDialogBody.textContent = '';

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'bb-blk-empty';
    empty.textContent = '目前還沒有圖片上傳紀錄。在巴哈哈啦區貼上或拖曳圖片即可自動記錄於此。';
    imgDialogBody.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of list.slice(0, IMG_CORE.HISTORY_PAGE_SIZE)) {
    const card = document.createElement('article');
    card.className = 'bb-img-popup-card';

    const img = document.createElement('img');
    img.className = 'bb-img-popup-thumb';
    img.loading = 'lazy';
    img.src = item.url;
    img.alt = '';

    const meta = document.createElement('div');
    meta.className = 'bb-img-popup-meta';
    meta.textContent = `${IMG_CORE.formatTime(item.time)}・${IMG_CORE.formatSize(item.size)}`;
    meta.title = meta.textContent;

    const actions = document.createElement('div');
    actions.className = 'bb-img-popup-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = '複製';
    let copyTimer = null;
    copyBtn.addEventListener('click', async () => {
      if (await copyTextInPopup(item.url)) {
        copyBtn.textContent = '✓ 已複製';
        copyBtn.classList.add('is-done');
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copyBtn.textContent = '複製';
          copyBtn.classList.remove('is-done');
        }, IMG_CORE.COPIED_RESET_DELAY);
      }
    });

    const openLink = document.createElement('a');
    openLink.href = item.url;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.textContent = '開啟 ↗';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'is-danger';
    delBtn.textContent = '刪除';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm('確定要從上傳紀錄中刪除這張圖片嗎？（不會刪除巴哈圖床原圖）')) return;
      const next = await imgHistoryStore.remove(item.url).catch(() => null);
      if (next) renderImageHistoryCount(next);
    });

    actions.append(copyBtn, openLink, delBtn);
    card.append(img, meta, actions);
    frag.appendChild(card);
  }
  imgDialogBody.appendChild(frag);
}

function openImageHistoryFallbackDialog() {
  if (!imgHistoryDialog) return;
  renderImageHistoryDialog();
  if (typeof imgHistoryDialog.showModal === 'function') {
    if (!imgHistoryDialog.open) imgHistoryDialog.showModal();
  } else {
    imgHistoryDialog.setAttribute('open', '');
  }
}

function closeImageHistoryFallbackDialog() {
  if (!imgHistoryDialog) return;
  if (typeof imgHistoryDialog.close === 'function' && imgHistoryDialog.open) {
    imgHistoryDialog.close();
  } else {
    imgHistoryDialog.removeAttribute('open');
  }
}

function renderCacheCount(cacheObj) {
  blkCacheSnapshot = cacheObj && typeof cacheObj === 'object' ? cacheObj : {};
  const entries = Object.values(blkCacheSnapshot);
  const total = entries.length;
  const blocked = entries.filter((entry) => entry?.s === 'blocked').length;
  if (blkTotalCount) {
    blkTotalCount.textContent = String(total);
  }
  if (blkDetectedLink) {
    blkDetectedLink.textContent = `偵測到 ${blocked} 人`;
    blkDetectedLink.classList.toggle('has-detected', blocked > 0);
  }
  if (blkListDialog?.open) {
    renderBlacklistDialog();
  }
}

function renderBlacklistDialog() {
  if (!blkDialogBody) return;
  const fullList = BLK_CORE.getBlockedList(blkCacheSnapshot);
  const query = (blkDialogSearch?.value || '').trim().toLowerCase();
  const filtered = query
    ? fullList.filter((item) => {
        const hay = [
          item.uid,
          item.nick,
          item.where?.title || '',
          item.where?.board || ''
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(query);
      })
    : fullList;

  if (blkDialogCount) {
    blkDialogCount.textContent = String(fullList.length);
  }
  if (blkDialogSearchWrap) {
    blkDialogSearchWrap.hidden = fullList.length === 0;
  }

  blkDialogBody.textContent = '';

  if (fullList.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'bb-blk-empty';
    empty.textContent = '目前尚未偵測到任何將你加入黑名單的使用者。';
    blkDialogBody.appendChild(empty);
    return;
  }

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'bb-blk-empty';
    empty.textContent = `找不到符合「${blkDialogSearch.value.trim()}」的黑名單紀錄。`;
    blkDialogBody.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of filtered) {
    const card = document.createElement('article');
    card.className = 'bb-blk-item';

    const head = document.createElement('div');
    head.className = 'bb-blk-item-head';

    const who = document.createElement('div');
    who.className = 'bb-blk-item-who';

    if (item.nick) {
      const nickEl = document.createElement('span');
      nickEl.className = 'bb-blk-item-nick';
      nickEl.textContent = item.nick;
      nickEl.title = item.nick;
      who.appendChild(nickEl);
    }

    const uidLink = document.createElement('a');
    uidLink.className = 'bb-blk-item-uid';
    uidLink.href = `https://home.gamer.com.tw/${encodeURIComponent(item.uid)}`;
    uidLink.target = '_blank';
    uidLink.rel = 'noopener noreferrer';
    uidLink.textContent = item.uid;
    uidLink.title = `開啟 ${item.uid} 的巴哈小屋`;
    who.appendChild(uidLink);

    const tag = document.createElement('span');
    tag.className = 'bb-blk-item-tag';
    tag.textContent = '黑單你';

    head.appendChild(who);
    head.appendChild(tag);
    card.appendChild(head);

    const timeEl = document.createElement('div');
    timeEl.className = 'bb-blk-item-time';
    const firstStr = BLK_CORE.formatTime(item.detectedAt);
    const lastStr = BLK_CORE.formatTime(item.lastCheckedAt);
    const firstLine = document.createElement('span');
    firstLine.textContent = firstStr === lastStr ? `偵測時間：${firstStr}` : `首次偵測：${firstStr}`;
    timeEl.appendChild(firstLine);
    if (firstStr !== lastStr) {
      const lastLine = document.createElement('span');
      lastLine.textContent = `最後確認：${lastStr}`;
      timeEl.appendChild(lastLine);
    }
    card.appendChild(timeEl);

    const whereWrap = document.createElement('div');
    whereWrap.className = 'bb-blk-item-where';

    if (item.where && (item.where.title || item.where.url)) {
      if (item.where.board) {
        const metaRow = document.createElement('div');
        metaRow.className = 'bb-blk-item-where-meta';
        const boardEl = document.createElement('span');
        boardEl.className = 'bb-blk-item-board';
        boardEl.textContent = item.where.board;
        metaRow.appendChild(boardEl);
        whereWrap.appendChild(metaRow);
      }

      const linkText = item.where.title || item.where.url;
      if (item.where.url) {
        const linkEl = document.createElement('a');
        linkEl.className = 'bb-blk-item-link';
        linkEl.href = item.where.url;
        linkEl.target = '_blank';
        linkEl.rel = 'noopener noreferrer';
        linkEl.textContent = `${linkText} ↗`;
        linkEl.title = linkText;
        whereWrap.appendChild(linkEl);
      } else if (linkText) {
        const titleEl = document.createElement('div');
        titleEl.className = 'bb-blk-item-link';
        titleEl.textContent = linkText;
        whereWrap.appendChild(titleEl);
      }
    } else {
      const legacyEl = document.createElement('div');
      legacyEl.className = 'bb-blk-item-legacy';
      legacyEl.textContent = '舊版快取紀錄（尚未記錄偵測文章，下次遇見將自動補齊）';
      whereWrap.appendChild(legacyEl);
    }

    card.appendChild(whereWrap);
    frag.appendChild(card);
  }

  blkDialogBody.appendChild(frag);
}

function openBlacklistDialog() {
  if (!blkListDialog) return;
  if (blkDialogSearch) blkDialogSearch.value = '';
  renderBlacklistDialog();
  if (typeof blkListDialog.showModal === 'function') {
    if (!blkListDialog.open) blkListDialog.showModal();
  } else {
    blkListDialog.setAttribute('open', '');
  }
}

function closeBlacklistDialog() {
  if (!blkListDialog) return;
  if (typeof blkListDialog.close === 'function' && blkListDialog.open) {
    blkListDialog.close();
  } else {
    blkListDialog.removeAttribute('open');
  }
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

async function getActiveBahamutTab({ forumOnly = false } = {}) {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    const pattern = forumOnly ? /^https:\/\/forum\.gamer\.com\.tw\//i : /^https:\/\/[^/]*\.gamer\.com\.tw\//i;
    if (tab?.id && typeof tab.url === 'string' && pattern.test(tab.url)) {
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
  const tab = await getActiveBahamutTab({ forumOnly: true });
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
    [BLK_CORE.SETTINGS_KEY]: BLK_CORE.DEFAULT_SETTINGS,
    ...(IMG_CORE ? { [IMG_CORE.SETTINGS_KEY]: IMG_CORE.DEFAULT_SETTINGS } : {}),
    ...(BG_CORE ? { [BG_CORE.SETTINGS_KEY]: BG_CORE.DEFAULT_SETTINGS } : {})
  },
  (res) => {
    initialEnabled = res[KEYS.enabled] !== false;
    masterToggle.checked = initialEnabled;
    autoPagerToggle.checked = res[KEYS.autoPager] !== false;
    noticePreviewToggle.checked = res[KEYS.noticePreview] !== false;
    myPostsLastFloorToggle.checked = res[KEYS.myPostsLastFloor] !== false;
    syncSubSettingsDisabled(initialEnabled);
    renderBlacklistSettings(res[BLK_CORE.SETTINGS_KEY]);
    if (IMG_CORE) {
      renderImageUploaderSettings(res[IMG_CORE.SETTINGS_KEY]);
    }
    if (BG_CORE) {
      renderCustomBgSettings(res[BG_CORE.SETTINGS_KEY]);
    }
  }
);

if (BG_CORE) {
  chrome.storage.local
    .get(BG_CORE.IMAGE_KEY)
    .then((res) => renderCustomBgImage(res[BG_CORE.IMAGE_KEY]))
    .catch(() => renderCustomBgImage(null));
}

if (imgHistoryStore) {
  imgHistoryStore
    .load()
    .then(renderImageHistoryCount)
    .catch(() => renderImageHistoryCount([]));
}

const recovery = document.getElementById('blkRecovery');
const summary = document.getElementById('blkRecoverySummary');
const info = document.getElementById('blkRecoveryInfo');
const actions = document.getElementById('blkRecoveryActions');
const review = document.getElementById('blkReview');
const cancel = document.getElementById('blkCancel');
const confirmImport = document.getElementById('blkImport');
const { SHARED_CACHE_KEY, SHARED_IMPORT_KEY } = BLK_CORE;

function showRecovery(confirming) {
  actions.hidden = false;
  review.hidden = confirming;
  cancel.hidden = confirmImport.hidden = !confirming;
  info.textContent = confirming
    ? `舊資料沒有標記所屬帳號。請確認是 ${cacheOwner} 的紀錄，只能匯入一次。保留目前結果與來源，雙方都偵測到黑單時採用較早的首次偵測時間。原始備份會保留。`
    : `目前帳號為 ${cacheOwner}。可從本機備份補回舊紀錄，不會重新查詢或自動反黑。`;
}

review.onclick = () => showRecovery(true);
cancel.onclick = () => showRecovery(false);
confirmImport.onclick = async () => {
  const version = cacheVersion;
  actions.hidden = true;
  blkClearCacheBtn.disabled = true;
  info.textContent = '正在匯入…';
  const result = await chrome.runtime.sendMessage({ type: 'bb:blk-import-shared', owner: cacheOwner })
    .catch(() => null);
  if (version !== cacheVersion) return;
  blkClearCacheBtn.disabled = false;
  if (!result?.ok) {
    showRecovery(false);
    info.textContent = '無法匯入。請重新開啟面板，確認登入帳號與本機儲存空間。';
    return;
  }
  recovery.hidden = false;
  summary.textContent = `已匯入至 ${cacheOwner}`;
  info.textContent = `新增 ${result.added} 人，補回 ${result.earlier} 人的首次偵測時間。舊版備份已保留。`;
};

let cacheOwner = '';
let cacheVersion = 0;
async function refreshAccount() {
  const version = ++cacheVersion;
  cacheOwner = '';
  recovery.hidden = true;
  closeBlacklistDialog();
  blkDialogBody.replaceChildren();
  renderCacheCount({});
  blkClearCacheBtn.disabled = blkDetectedLink.disabled = true;
  const owner = await BLK_CORE.browserOwner();
  if (!owner || version !== cacheVersion) return;
  cacheOwner = owner;
  const key = BLK_CORE.cacheKey(owner);
  const res = await chrome.storage.local.get([key, SHARED_CACHE_KEY, SHARED_IMPORT_KEY]);
  if (version !== cacheVersion) return;
  renderCacheCount(res[key]);
  blkClearCacheBtn.disabled = blkDetectedLink.disabled = false;
  if (!res[SHARED_IMPORT_KEY] && res[SHARED_CACHE_KEY]) {
    const { total, blocked } = BLK_CORE.recoverSharedCache({}, res[SHARED_CACHE_KEY]);
    if (!total) return;
    summary.textContent = `舊版快取 ${total} 人（偵測到 ${blocked} 人）`;
    showRecovery(false);
    recovery.hidden = false;
  }
}

chrome.cookies.onChanged.addListener(({ cookie }) => {
  if (cookie.name === 'BAHAID') void refreshAccount();
});
void refreshAccount();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[SHARED_IMPORT_KEY] && !actions.hidden) recovery.hidden = true;
  const key = BLK_CORE.cacheKey(cacheOwner);
  if (areaName === 'local' && key && changes[key]) {
    renderCacheCount(changes[key].newValue);
  }
  if (areaName === 'local' && IMG_CORE && changes[IMG_CORE.HISTORY_KEY]) {
    renderImageHistoryCount(changes[IMG_CORE.HISTORY_KEY].newValue);
  }
  if (areaName === 'sync' && changes[BLK_CORE.SETTINGS_KEY]) {
    renderBlacklistSettings(changes[BLK_CORE.SETTINGS_KEY].newValue);
  }
  if (areaName === 'sync' && IMG_CORE && changes[IMG_CORE.SETTINGS_KEY]) {
    renderImageUploaderSettings(changes[IMG_CORE.SETTINGS_KEY].newValue);
  }
  if (areaName === 'sync' && BG_CORE && changes[BG_CORE.SETTINGS_KEY]) {
    renderCustomBgSettings(changes[BG_CORE.SETTINGS_KEY].newValue);
  }
  if (areaName === 'local' && BG_CORE && changes[BG_CORE.IMAGE_KEY]) {
    renderCustomBgImage(changes[BG_CORE.IMAGE_KEY].newValue);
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

imgUploaderToggle?.addEventListener('change', () => {
  saveImageUploaderSettings({ enabled: imgUploaderToggle.checked });
});

openImgHistoryBtn?.addEventListener('click', async () => {
  const tab = await getActiveBahamutTab({ forumOnly: true });
  if (tab?.id) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'bb:open-img-history-dialog' });
      if (res?.ok) {
        window.close();
        return;
      }
    } catch (_) {}
  }
  openImageHistoryFallbackDialog();
});

customBgToggle?.addEventListener('change', () => {
  if (customBgToggle.checked && !bgImage) {
    showCustomBgStatus('請先選擇一張圖片');
  }
  saveCustomBgSettings({ enabled: customBgToggle.checked });
});

customBgToneSelect?.addEventListener('change', () => {
  saveCustomBgSettings({ tone: customBgToneSelect.value });
});

// Preview follows the slider live; persist on release to stay under storage.sync write quotas.
customBgDimRange?.addEventListener('input', () => {
  renderCustomBgSettings({ ...bgSettings, dim: Number(customBgDimRange.value) });
});
customBgDimRange?.addEventListener('change', () => {
  saveCustomBgSettings({ dim: Number(customBgDimRange.value) });
});

customBgBlurRange?.addEventListener('input', () => {
  renderCustomBgSettings({ ...bgSettings, blur: Number(customBgBlurRange.value) });
});
customBgBlurRange?.addEventListener('change', () => {
  saveCustomBgSettings({ blur: Number(customBgBlurRange.value) });
});

customBgPanelRange?.addEventListener('input', () => {
  renderCustomBgSettings({ ...bgSettings, panel: Number(customBgPanelRange.value) });
});
customBgPanelRange?.addEventListener('change', () => {
  saveCustomBgSettings({ panel: Number(customBgPanelRange.value) });
});

customBgPickBtn?.addEventListener('click', () => {
  customBgFileInput?.click();
});

customBgFileInput?.addEventListener('change', async () => {
  const file = customBgFileInput.files?.[0];
  customBgFileInput.value = '';
  if (!file || !BG_CORE) return;
  customBgPickBtn.disabled = true;
  showCustomBgStatus('處理中…');
  try {
    const record = await BG_CORE.encodeImageFile(file);
    await chrome.storage.local.set({ [BG_CORE.IMAGE_KEY]: record });
    renderCustomBgImage(record);
    if (!bgSettings.enabled) saveCustomBgSettings({ enabled: true });
    showCustomBgStatus('已套用');
  } catch (err) {
    showCustomBgStatus(err?.message || '圖片處理失敗', { error: true });
  } finally {
    customBgPickBtn.disabled = false;
  }
});

customBgRemoveBtn?.addEventListener('click', async () => {
  if (!BG_CORE || !bgImage) return;
  if (!window.confirm('確定要移除自訂背景圖嗎？')) return;
  await chrome.storage.local.remove(BG_CORE.IMAGE_KEY).catch(() => null);
  renderCustomBgImage(null);
  showCustomBgStatus('已移除');
});

imgDialogCloseBtn?.addEventListener('click', closeImageHistoryFallbackDialog);
imgDialogDoneBtn?.addEventListener('click', closeImageHistoryFallbackDialog);
imgHistoryDialog?.addEventListener('click', (e) => {
  if (e.target === imgHistoryDialog) closeImageHistoryFallbackDialog();
});

imgDialogExportBtn?.addEventListener('click', () => {
  if (!imgHistorySnapshot.length) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(imgHistorySnapshot, null, 2)], { type: 'application/json' })
  );
  link.download = `baha-upload-history-${Date.now()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

imgDialogClearBtn?.addEventListener('click', async () => {
  if (!imgHistoryStore || !imgHistorySnapshot.length) return;
  if (!window.confirm('確定要清除全部上傳紀錄？圖片本身不會被刪除。')) return;
  await imgHistoryStore.clear().catch(() => null);
  renderImageHistoryCount([]);
  if (imgHistoryStatus) {
    imgHistoryStatus.textContent = '已清除';
    setTimeout(() => {
      if (imgHistoryStatus.textContent === '已清除') imgHistoryStatus.textContent = '';
    }, 2400);
  }
});

blkDetectedLink?.addEventListener('click', async () => {
  const tab = await getActiveBahamutTab();
  if (tab?.id) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'bb:open-blk-list-dialog' });
      if (res?.ok) {
        window.close();
        return;
      }
    } catch (_) {}
  }
  openBlacklistDialog();
});

blkDialogSearch?.addEventListener('input', () => {
  renderBlacklistDialog();
});

blkDialogCloseBtn?.addEventListener('click', closeBlacklistDialog);
blkDialogDoneBtn?.addEventListener('click', closeBlacklistDialog);

blkListDialog?.addEventListener('click', (e) => {
  if (e.target === blkListDialog) {
    closeBlacklistDialog();
  }
});

blkClearCacheBtn?.addEventListener('click', () => {
  blkClearCacheBtn.disabled = true;
  const version = cacheVersion;
  chrome.runtime.sendMessage({ type: 'bb:blk-clear-cache', owner: cacheOwner }, (res) => {
    if (version !== cacheVersion) return;
    blkClearCacheBtn.disabled = false;
    if (chrome.runtime.lastError || !res?.ok) {
      showInlineCacheStatus('清除失敗');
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
