(() => {
  'use strict';

  const core = globalThis.BahaBlacklistCore;
  if (!core) return;

  const {
    SETTINGS_KEY,
    CACHE_KEY,
    MIGRATED_KEY,
    LEGACY_KEYS,
    DEFAULT_SETTINGS,
    safeJsonParse,
    normalizeSettings,
    normalizeUidKey,
    uidFromHref,
    isCacheValid,
    formatBadgeText,
    formatBadgeTitle
  } = core;

  let settings = { ...DEFAULT_SETTINGS };
  let cache = {};
  let initialized = false;
  let observerTimer = null;

  const log = (...args) => {
    if (settings.debug) {
      console.debug('[巴哈黑名單偵測]', ...args);
    }
  };

  function detectLoginState() {
    const replyAvatar = document.querySelector('.c-reply__editor .reply-avatar');
    if (replyAvatar) {
      const href = replyAvatar.getAttribute('href') || replyAvatar.href || '';
      if (/\/login\.php(?:[?#]|$)/i.test(href)) {
        return { isLoggedIn: false, currentUid: null };
      }
      const uid = uidFromHref(href);
      if (uid) {
        return { isLoggedIn: true, currentUid: uid };
      }
    }

    const navHomeLink = document.querySelector(
      '.TOP-my a[href*="home.gamer.com.tw/"], .member-popover a[href*="home.gamer.com.tw/"]'
    );
    if (navHomeLink) {
      const href = navHomeLink.getAttribute('href') || navHomeLink.href || '';
      if (!/\/login\.php(?:[?#]|$)/i.test(href)) {
        const uid = uidFromHref(href);
        if (uid) {
          return { isLoggedIn: true, currentUid: uid };
        }
      }
    }

    const cookieMatch = document.cookie.match(/(?:^|;\s*)BAHAID=([^;]+)/);
    if (cookieMatch?.[1]) {
      try {
        const decoded = decodeURIComponent(cookieMatch[1]).trim();
        if (/^[A-Za-z0-9_]+$/.test(decoded)) {
          return { isLoggedIn: true, currentUid: decoded };
        }
      } catch (_) {}
    }

    return { isLoggedIn: false, currentUid: null };
  }

  function getFloorUid(section) {
    if (!section) return null;
    const nativeUid = section.querySelector('.c-post__header__author a.userid')?.textContent?.trim();
    if (nativeUid) return nativeUid;
    const modernUid = section.querySelector('.bb-x-header .bb-x-handle')?.textContent?.trim();
    if (modernUid) return modernUid;
    return null;
  }

  function getReplyUid(replyItem) {
    if (!replyItem) return null;
    const userLink = replyItem.querySelector('a.reply-content__user');
    if (!userLink) return null;
    return uidFromHref(userLink.href || userLink.getAttribute('href') || '');
  }

  const BAN_ICON_SVG =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="6"></circle>' +
    '<line x1="3.75" y1="3.75" x2="12.25" y2="12.25"></line>' +
    '</svg>';

  function removeFloorBadge(section) {
    if (!section) return;
    section
      .querySelectorAll('.bb-x-header .bb-blk-badge, .c-post__header__author .bb-blk-badge')
      .forEach((el) => {
        el.remove();
      });
  }

  function ensureFloorBadge(section, entry) {
    if (!section || !entry) return;
    const text = formatBadgeText(entry);
    const tooltip = formatBadgeTitle(entry);

    const xHeader = section.querySelector('.bb-x-header');
    if (xHeader) {
      // Remove any fallback badge in hidden native header if present
      section.querySelectorAll('.c-post__header__author .bb-blk-badge').forEach((el) => el.remove());

      // 1) Top-right corner badge (mirrors .bb-x-floor at top-left)
      let cornerBadge = xHeader.querySelector(':scope > .bb-blk-corner');
      if (!cornerBadge) {
        cornerBadge = document.createElement('span');
        cornerBadge.className = 'bb-blk-badge bb-blk-corner';
        cornerBadge.setAttribute('role', 'status');
        cornerBadge.innerHTML = `${BAN_ICON_SVG}<span class="bb-blk-label"></span>`;
        xHeader.appendChild(cornerBadge);
      }
      const labelEl = cornerBadge.querySelector('.bb-blk-label');
      if (labelEl) labelEl.textContent = text;
      cornerBadge.dataset.bbBlkTooltip = tooltip;
      cornerBadge.setAttribute('aria-label', tooltip);

      // 2) Matching icon badge on the floor author's avatar
      const avatarWrap = xHeader.querySelector('.bb-x-avatar-wrap');
      if (avatarWrap) {
        let avatarBadge = avatarWrap.querySelector(':scope > .bb-blk-avatar-badge');
        if (!avatarBadge) {
          avatarBadge = document.createElement('span');
          avatarBadge.className = 'bb-blk-badge bb-blk-avatar-badge';
          avatarBadge.setAttribute('role', 'status');
          avatarBadge.innerHTML = BAN_ICON_SVG;
          avatarWrap.appendChild(avatarBadge);
        }
        avatarBadge.dataset.bbBlkTooltip = tooltip;
        avatarBadge.setAttribute('aria-label', tooltip);
      }
      return;
    }

    // Fallback when .bb-x-header has not been rendered (or native layout)
    const useridLink = section.querySelector('.c-post__header__author a.userid');
    if (!useridLink || !useridLink.parentElement) return;
    let badge = useridLink.parentElement.querySelector(':scope > .bb-blk-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'bb-blk-badge bb-blk-inline-fallback';
      badge.innerHTML = `${BAN_ICON_SVG}<span class="bb-blk-label"></span>`;
      useridLink.insertAdjacentElement('afterend', badge);
    }
    const labelEl = badge.querySelector('.bb-blk-label');
    if (labelEl) labelEl.textContent = text;
    badge.dataset.bbBlkTooltip = tooltip;
    badge.setAttribute('aria-label', tooltip);
  }

  function removeReplyBadge(replyItem) {
    if (!replyItem) return;
    replyItem.querySelectorAll('.bb-blk-badge').forEach((el) => el.remove());
    replyItem.querySelectorAll('.bb-blk-reply-wrap').forEach((el) => {
      el.classList.remove('bb-blk-reply-wrap');
    });
  }

  function ensureReplyBadge(replyItem, entry) {
    if (!replyItem || !entry) return;
    const tooltip = formatBadgeTitle(entry);
    const replyAvatar = replyItem.querySelector('a.reply-avatar');

    if (replyAvatar && replyAvatar.parentElement) {
      const wrap = replyAvatar.parentElement;
      wrap.classList.add('bb-blk-reply-wrap');

      let badge = wrap.querySelector(':scope > .bb-blk-avatar-badge');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'bb-blk-badge bb-blk-avatar-badge';
        badge.setAttribute('role', 'status');
        badge.innerHTML = BAN_ICON_SVG;
        replyAvatar.insertAdjacentElement('afterend', badge);
      }
      badge.dataset.bbBlkTooltip = tooltip;
      badge.setAttribute('aria-label', tooltip);
      return;
    }

    // Fallback if reply avatar is absent
    const userLink = replyItem.querySelector('a.reply-content__user');
    if (!userLink || !userLink.parentElement) return;
    let badge = userLink.parentElement.querySelector(':scope > .bb-blk-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'bb-blk-badge bb-blk-inline-fallback';
      badge.innerHTML = `${BAN_ICON_SVG}<span class="bb-blk-label"></span>`;
      userLink.insertAdjacentElement('afterend', badge);
    }
    const labelEl = badge.querySelector('.bb-blk-label');
    if (labelEl) labelEl.textContent = formatBadgeText(entry);
    badge.dataset.bbBlkTooltip = tooltip;
    badge.setAttribute('aria-label', tooltip);
  }

  function applyEntryToFloor(section, entry) {
    const isBlocked = Boolean(
      settings.enabled && entry && isCacheValid(entry, settings.cacheHours) && entry.s === 'blocked'
    );
    if (isBlocked) {
      ensureFloorBadge(section, entry);
      section.classList.toggle('bb-blk-hidden', Boolean(settings.hideBlockedContent));
    } else {
      removeFloorBadge(section);
      section.classList.remove('bb-blk-hidden');
    }
  }

  function applyEntryToReply(replyItem, entry) {
    const isBlocked = Boolean(
      settings.enabled && entry && isCacheValid(entry, settings.cacheHours) && entry.s === 'blocked'
    );
    if (isBlocked) {
      ensureReplyBadge(replyItem, entry);
      replyItem.classList.toggle('bb-blk-hidden', Boolean(settings.hideBlockedContent));
    } else {
      removeReplyBadge(replyItem);
      replyItem.classList.remove('bb-blk-hidden');
    }
  }

  function reapplyAllVisuals(root = document) {
    const { currentUid } = detectLoginState();
    const myKey = normalizeUidKey(currentUid);

    if (!settings.enabled) {
      root.querySelectorAll('.bb-blk-badge').forEach((el) => el.remove());
      root.querySelectorAll('.bb-blk-reply-wrap').forEach((el) => el.classList.remove('bb-blk-reply-wrap'));
      root.querySelectorAll('.bb-blk-hidden').forEach((el) => el.classList.remove('bb-blk-hidden'));
      return;
    }

    const sections = [];
    if (root.matches?.('section.c-section')) sections.push(root);
    root.querySelectorAll('section.c-section').forEach((s) => sections.push(s));

    for (const section of sections) {
      const rawUid = section.dataset.bbBlkFloorUid || getFloorUid(section);
      const uidKey = normalizeUidKey(rawUid);
      if (!uidKey || uidKey === myKey) {
        removeFloorBadge(section);
        section.classList.remove('bb-blk-hidden');
        continue;
      }
      section.dataset.bbBlkFloorUid = uidKey;
      applyEntryToFloor(section, cache[uidKey]);
    }

    const replies = [];
    if (root.matches?.('.c-reply__item')) replies.push(root);
    root.querySelectorAll('.c-reply__item').forEach((r) => replies.push(r));

    for (const item of replies) {
      const rawUid = item.dataset.bbBlkReplyUid || getReplyUid(item);
      const uidKey = normalizeUidKey(rawUid);
      if (!uidKey || uidKey === myKey) {
        removeReplyBadge(item);
        item.classList.remove('bb-blk-hidden');
        continue;
      }
      item.dataset.bbBlkReplyUid = uidKey;
      applyEntryToReply(item, cache[uidKey]);
    }
  }

  function resetScannedStates(root = document) {
    root.querySelectorAll('section.c-section[data-bb-blk-floor-state]').forEach((el) => {
      delete el.dataset.bbBlkFloorState;
    });
    root.querySelectorAll('.c-reply__item[data-bb-blk-reply-state]').forEach((el) => {
      delete el.dataset.bbBlkReplyState;
    });
  }

  function triggerAutoBlockBack(currentUid, targetUid) {
    if (!settings.enabled || !settings.autoBlockBack || !currentUid || !targetUid) return;
    if (normalizeUidKey(currentUid) === normalizeUidKey(targetUid)) return;
    window.dispatchEvent(
      new CustomEvent('bb:blk-block-back', {
        detail: { currentUid, targetUid }
      })
    );
    log('觸發自動反黑', targetUid);
  }

  function applyResultForUid(uidKey, entry) {
    document.querySelectorAll('section.c-section').forEach((section) => {
      if (section.dataset.bbBlkFloorUid === uidKey) {
        applyEntryToFloor(section, entry);
        section.dataset.bbBlkFloorState = 'done';
      }
    });
    document.querySelectorAll('.c-reply__item').forEach((item) => {
      if (item.dataset.bbBlkReplyUid === uidKey) {
        applyEntryToReply(item, entry);
        item.dataset.bbBlkReplyState = 'done';
      }
    });
  }

  function getPageBoardAndTitle(el) {
    const dialog = el?.closest?.('.bb-notice-dialog-card');
    if (dialog) {
      const dialogTitle = dialog.querySelector('.bb-notice-dialog-title')?.textContent?.trim() || '';
      const dialogUrl = dialog.querySelector('.bb-notice-dialog-ext')?.href || location.href;
      return { title: dialogTitle, board: '', baseUrl: dialogUrl };
    }

    const h1 =
      document.querySelector('.bb-x-thread-h1')?.textContent?.trim() ||
      document.querySelector('.c-post__header__title')?.textContent?.trim() ||
      '';
    const rawDocTitle = document.title || '';
    const boardMatch = rawDocTitle.match(/@(.+?)\s+哈啦板/);
    const board =
      boardMatch?.[1]?.trim() ||
      document.querySelector('.BH-menuE a[href*="B.php"]')?.textContent?.trim() ||
      '';
    const fallbackTitle = rawDocTitle.replace(/\s*@.+$/, '').trim();
    return {
      title: h1 || fallbackTitle,
      board,
      baseUrl: location.href
    };
  }

  function buildTargetUrl(baseUrl, anchorId) {
    try {
      const u = new URL(baseUrl, location.href);
      u.hash = anchorId ? `#${anchorId}` : '';
      return u.toString();
    } catch (_) {
      return '';
    }
  }

  function buildFloorMeta(section, rawUid) {
    const { title, board, baseUrl } = getPageBoardAndTitle(section);
    const nick =
      section.querySelector('.bb-x-header .bb-x-name')?.textContent?.trim() ||
      section.querySelector('.c-post__header__author a.username')?.textContent?.trim() ||
      '';
    const floorAttr = section.querySelector('.floor')?.getAttribute('data-floor');
    const floorText = section.querySelector('.floor')?.textContent?.trim() || '';
    const loc = floorAttr ? `${floorAttr} 樓` : floorText || '';
    const floorHref = section.querySelector('.floor')?.href || '';
    const url = floorHref && /^https:\/\/forum\.gamer\.com\.tw\//i.test(floorHref)
      ? floorHref
      : buildTargetUrl(baseUrl, section.id || '');
    return {
      u: rawUid,
      n: nick,
      w: { url, title, board, loc }
    };
  }

  function buildReplyMeta(replyItem, rawUid) {
    const section = replyItem.closest('section.c-section');
    const { title, board, baseUrl } = getPageBoardAndTitle(replyItem);
    const nick = replyItem.querySelector('a.reply-content__user')?.textContent?.trim() || '';
    const floorAttr = section?.querySelector('.floor')?.getAttribute('data-floor');
    const loc = floorAttr ? `${floorAttr} 樓留言` : '留言';
    const commentEl = replyItem.id?.startsWith('Commendcontent_')
      ? replyItem
      : replyItem.querySelector('[id^="Commendcontent_"]');
    const url = buildTargetUrl(baseUrl, commentEl?.id || section?.id || '');
    return {
      u: rawUid,
      n: nick,
      w: { url, title, board, loc }
    };
  }

  const inFlightKeys = new Set();
  const backfilledKeys = new Set();

  function maybeBackfillMeta(uidKey, rawUid, cached, meta) {
    if (!cached || cached.s !== 'blocked' || !meta) return;
    if (cached.w && cached.n && cached.u) return;
    if (backfilledKeys.has(uidKey)) return;
    backfilledKeys.add(uidKey);
    chrome.runtime.sendMessage({ type: 'bb:blk-backfill-meta', uid: rawUid, meta }, (res) => {
      if (!chrome.runtime.lastError && res?.entry) {
        cache[uidKey] = res.entry;
      }
    });
  }

  function requestUserCheck(uidKey, rawUid, currentUid, meta) {
    if (inFlightKeys.has(uidKey)) return;
    inFlightKeys.add(uidKey);

    chrome.runtime.sendMessage({ type: 'bb:blk-check-user', uid: rawUid, meta }, (response) => {
      inFlightKeys.delete(uidKey);
      if (chrome.runtime.lastError || !response?.ok) {
        log('背景偵測失敗', rawUid, chrome.runtime.lastError?.message || response?.error);
        applyResultForUid(uidKey, null);
        return;
      }

      const entry = response.entry;
      log('偵測完成', rawUid, entry?.s);
      if (entry && (entry.s === 'blocked' || entry.s === 'ok')) {
        cache[uidKey] = entry;
      }
      if (entry?.s === 'blocked') {
        triggerAutoBlockBack(currentUid, rawUid);
      }
      applyResultForUid(uidKey, entry);
    });
  }

  function scanAndEnqueue(root = document) {
    if (!settings.enabled) return;
    const { isLoggedIn, currentUid } = detectLoginState();
    if (!isLoggedIn || !currentUid) {
      log('目前未登入，略過黑名單偵測');
      return;
    }

    const myKey = normalizeUidKey(currentUid);
    const toCheck = new Map();

    const sections = [];
    if (root.matches?.('section.c-section')) sections.push(root);
    root.querySelectorAll('section.c-section').forEach((s) => sections.push(s));

    for (const section of sections) {
      const rawUid = getFloorUid(section);
      const uidKey = normalizeUidKey(rawUid);
      if (!uidKey || uidKey === myKey) continue;
      section.dataset.bbBlkFloorUid = uidKey;

      const cached = cache[uidKey];
      if (cached && isCacheValid(cached, settings.cacheHours)) {
        applyEntryToFloor(section, cached);
        section.dataset.bbBlkFloorState = 'done';
        if (cached.s === 'blocked' && (!cached.w || !cached.n || !cached.u)) {
          maybeBackfillMeta(uidKey, rawUid, cached, buildFloorMeta(section, rawUid));
        }
        continue;
      }

      if (section.dataset.bbBlkFloorState === 'pending' || section.dataset.bbBlkFloorState === 'done') {
        continue;
      }
      section.dataset.bbBlkFloorState = 'pending';
      if (!toCheck.has(uidKey)) {
        toCheck.set(uidKey, { rawUid, meta: buildFloorMeta(section, rawUid) });
      }
    }

    const replies = [];
    if (root.matches?.('.c-reply__item')) replies.push(root);
    root.querySelectorAll('.c-reply__item').forEach((r) => replies.push(r));

    for (const item of replies) {
      const rawUid = getReplyUid(item);
      const uidKey = normalizeUidKey(rawUid);
      if (!uidKey || uidKey === myKey) continue;
      item.dataset.bbBlkReplyUid = uidKey;

      const cached = cache[uidKey];
      if (cached && isCacheValid(cached, settings.cacheHours)) {
        applyEntryToReply(item, cached);
        item.dataset.bbBlkReplyState = 'done';
        if (cached.s === 'blocked' && (!cached.w || !cached.n || !cached.u)) {
          maybeBackfillMeta(uidKey, rawUid, cached, buildReplyMeta(item, rawUid));
        }
        continue;
      }

      if (item.dataset.bbBlkReplyState === 'pending' || item.dataset.bbBlkReplyState === 'done') {
        continue;
      }
      item.dataset.bbBlkReplyState = 'pending';
      if (!toCheck.has(uidKey)) {
        toCheck.set(uidKey, { rawUid, meta: buildReplyMeta(item, rawUid) });
      }
    }

    for (const [uidKey, item] of toCheck.entries()) {
      requestUserCheck(uidKey, item.rawUid, currentUid, item.meta);
    }
  }

  async function maybeMigrateLegacyStorage() {
    try {
      const rawSettings = localStorage.getItem(LEGACY_KEYS.settings);
      const rawCache = localStorage.getItem(LEGACY_KEYS.cache);
      if (!rawSettings && !rawCache) return;

      const flag = await chrome.storage.local.get({ [MIGRATED_KEY]: false });
      if (flag[MIGRATED_KEY]) return;

      const legacySettings = rawSettings ? safeJsonParse(rawSettings, null) : null;
      const legacyCache = rawCache ? safeJsonParse(rawCache, null) : null;

      await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'bb:blk-migrate-legacy', legacySettings, legacyCache },
          () => resolve()
        );
      });
    } catch (_) {}
  }

  async function loadInitialState() {
    await maybeMigrateLegacyStorage();
    const [syncRes, localRes] = await Promise.all([
      chrome.storage.sync.get({ [SETTINGS_KEY]: DEFAULT_SETTINGS }),
      chrome.storage.local.get({ [CACHE_KEY]: {} })
    ]);
    settings = normalizeSettings(syncRes[SETTINGS_KEY]);
    cache = localRes[CACHE_KEY] && typeof localRes[CACHE_KEY] === 'object' ? localRes[CACHE_KEY] : {};
    initialized = true;

    reapplyAllVisuals(document);
    if (settings.enabled) {
      scanAndEnqueue(document);
    }
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (!initialized) return;

    if (areaName === 'sync' && changes[SETTINGS_KEY]) {
      const prevEnabled = settings.enabled;
      const prevCacheHours = settings.cacheHours;
      settings = normalizeSettings(changes[SETTINGS_KEY].newValue);
      reapplyAllVisuals(document);

      if (settings.enabled && (!prevEnabled || settings.cacheHours !== prevCacheHours)) {
        resetScannedStates(document);
        scanAndEnqueue(document);
      }
    }

    if (areaName === 'local' && changes[CACHE_KEY]) {
      const prevCount = Object.keys(cache).length;
      const nextCache =
        changes[CACHE_KEY].newValue && typeof changes[CACHE_KEY].newValue === 'object'
          ? changes[CACHE_KEY].newValue
          : {};
      cache = nextCache;
      reapplyAllVisuals(document);

      if (settings.enabled && prevCount > 0 && Object.keys(nextCache).length === 0) {
        resetScannedStates(document);
        scanAndEnqueue(document);
      }
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'bb:blk-get-login-state') {
      sendResponse({ ok: true, ...detectLoginState() });
      return false;
    }
  });

  function scheduleDynamicScan() {
    if (!initialized || !settings.enabled) return;
    if (observerTimer) return;
    observerTimer = setTimeout(() => {
      observerTimer = null;
      reapplyAllVisuals(document);
      scanAndEnqueue(document);
    }, 60);
  }

  function startObserver() {
    if (!document.body) return;
    const observer = new MutationObserver((mutations) => {
      if (!initialized || !settings.enabled) return;
      const relevant = mutations.some((mutation) => {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (
            node.matches?.('.c-reply__item, section.c-section, .bb-x-header, .bb-notice-dialog-body') ||
            node.querySelector?.('.c-reply__item, section.c-section, .bb-x-header')
          ) {
            return true;
          }
        }
        return false;
      });
      if (relevant) {
        scheduleDynamicScan();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  void loadInitialState().then(startObserver);
})();
