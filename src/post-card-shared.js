(() => {
  'use strict';

  if (globalThis.BetterBahaShared) return;

  const SPECIAL_POST_CLASSES = [
    'c-post--feature',
    'c-post--manager',
    'c-post--expert',
    'c-post--donate'
  ];

  const CO_TEMPLATE_IDS = [
    'optionMenu',
    'postInfo',
    'replyMenu',
    'editorChoiceTemplate',
    'manageMenu'
  ];

  const FALLBACK_CO_ASSETS = {
    forumC: 'https://i2.bahamut.com.tw/js/forum_c.js',
    sticker: 'https://i2.bahamut.com.tw/js/plugins/sticker.js',
    bahaGifCss: 'https://i2.bahamut.com.tw/css/plugins/baha_gif.css'
  };

  function resolveMyUserId() {
    const cookieMatch = document.cookie.match(/(?:^|;\s*)BAHAID=([^;]+)/);
    if (cookieMatch?.[1]) {
      try {
        return decodeURIComponent(cookieMatch[1]).trim();
      } catch (_) {
        return cookieMatch[1].trim();
      }
    }
    const homeLink =
      document.querySelector('.c-reply__editor .reply-avatar')?.getAttribute('href') ||
      document.querySelector('.TOP-my a[href*="home.gamer.com.tw/"], .member-popover a[href*="home.gamer.com.tw/"]')?.getAttribute('href') ||
      '';
    const idMatch = homeLink.match(/home\.gamer\.com\.tw\/([^/?#]+)/i);
    return idMatch ? idMatch[1].trim() : '';
  }

  function buildSmallAvatarUrl(userid, fallbackSrc) {
    const id = (userid || '').trim().toLowerCase();
    if (id.length >= 2) {
      return `https://avatar2.bahamut.com.tw/avataruserpic/${id[0]}/${id[1]}/${id}/${id}_s.png`;
    }
    return fallbackSrc || 'https://i2.bahamut.com.tw/noface160.png';
  }

  function resolveFloorHref(postEl, floorEl, fallbackFloorHref) {
    const rawHref = floorEl?.getAttribute('href')?.trim() || '';
    if (rawHref && rawHref !== '#' && !/^javascript:/i.test(rawHref)) {
      return rawHref;
    }
    if (fallbackFloorHref) {
      return fallbackFloorHref;
    }
    const snMatch = (postEl?.id || '').match(/^post_(\d+)$/);
    const bsn =
      postEl?.querySelector('textarea[data-bsn]')?.getAttribute('data-bsn') ||
      new URLSearchParams(location.search).get('bsn') ||
      '';
    if (snMatch && bsn) {
      return `Co.php?bsn=${encodeURIComponent(bsn)}&sn=${encodeURIComponent(snMatch[1])}`;
    }
    return location.href;
  }

  let cachedThreadThumbUrl = null;
  function getThreadThumbnailUrl() {
    if (cachedThreadThumbUrl !== null) return cachedThreadThumbUrl;
    const raw = (
      document.querySelector('meta[name="thumbnail"]')?.getAttribute('content') ||
      document.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
      ''
    ).trim();
    if (!raw || !/^https?:\/\//i.test(raw)) {
      cachedThreadThumbUrl = '';
      return '';
    }
    if (/i2\.bahamut\.com\.tw\/bahaLOGO/i.test(raw) || /\/FORUM\/thread_thumbnail\//i.test(raw)) {
      cachedThreadThumbUrl = '';
      return '';
    }
    cachedThreadThumbUrl = raw;
    return raw;
  }

  function buildTwitterHeader(postEl, options = {}) {
    const usernameEl = postEl.querySelector('.c-post__header__author .username');
    const useridEl = postEl.querySelector('.c-post__header__author .userid');
    const floorEl = postEl.querySelector('.c-post__header__author .floor');
    const postCountEl = postEl.querySelector('.c-post__header__author .postcount');
    const headerInfoEl = postEl.querySelector('.c-post__header__info');
    const timeEls = headerInfoEl ? Array.from(headerInfoEl.querySelectorAll('.edittime')) : [];
    const mobileEl = headerInfoEl?.querySelector('a.mobile') || null;
    const sideAvatarImg = postEl.querySelector('.c-user__avatar img');
    const userLevelEl = postEl.querySelector('.c-user__side .userlevel');
    const honorEl = postEl.querySelector('.c-user__honor');

    const username = usernameEl?.textContent?.trim() || '勇者';
    const userid = useridEl?.textContent?.trim() || '';
    const profileHref = usernameEl?.getAttribute('href') || (userid ? `https://home.gamer.com.tw/${userid}` : 'javascript:;');
    const floorText = floorEl?.textContent?.trim() || '';
    const floorHref = resolveFloorHref(postEl, floorEl, options.fallbackFloorHref);
    const fallbackAvatar = sideAvatarImg?.getAttribute('data-src') || sideAvatarImg?.getAttribute('src') || '';
    const avatarUrl = buildSmallAvatarUrl(userid, fallbackAvatar);

    const xHeader = document.createElement('div');
    xHeader.className = 'bb-x-header';

    const avatarWrap = document.createElement('div');
    avatarWrap.className = 'bb-x-avatar-wrap';

    const avatarLink = document.createElement('a');
    avatarLink.className = 'bb-x-avatar-link';
    avatarLink.href = profileHref;
    avatarLink.target = '_blank';
    avatarLink.rel = 'noopener';
    if (userid) {
      avatarLink.classList.add('gamercard');
      avatarLink.setAttribute('data-gamercard-userid', userid);
    }

    const avatarImg = document.createElement('img');
    avatarImg.className = 'bb-x-avatar';
    avatarImg.src = avatarUrl;
    avatarImg.alt = username;
    avatarImg.addEventListener('error', () => {
      if (fallbackAvatar && avatarImg.src !== fallbackAvatar) {
        avatarImg.src = fallbackAvatar;
      }
    });
    avatarLink.appendChild(avatarImg);
    avatarWrap.appendChild(avatarLink);

    if (userLevelEl) {
      userLevelEl.classList.add('bb-x-level');
      avatarWrap.appendChild(userLevelEl);
    }

    const metaDiv = document.createElement('div');
    metaDiv.className = 'bb-x-author-meta';

    const lineDiv = document.createElement('div');
    lineDiv.className = 'bb-x-author-line';

    const nameLink = document.createElement('a');
    nameLink.className = 'bb-x-name';
    nameLink.href = profileHref;
    nameLink.target = '_blank';
    nameLink.rel = 'noopener';
    nameLink.textContent = username;
    lineDiv.appendChild(nameLink);

    if (userid) {
      const handleLink = document.createElement('a');
      handleLink.className = 'bb-x-handle';
      handleLink.href = profileHref;
      handleLink.target = '_blank';
      handleLink.rel = 'noopener';
      handleLink.textContent = userid;
      lineDiv.appendChild(handleLink);
    }

    for (const tEl of timeEls) {
      const dot = document.createElement('span');
      dot.className = 'bb-x-dot';
      dot.textContent = '·';
      tEl.classList.add('bb-x-time');
      lineDiv.appendChild(dot);
      lineDiv.appendChild(tEl);
    }

    if (mobileEl) {
      mobileEl.classList.add('bb-x-mobile');
      lineDiv.appendChild(mobileEl);
    }

    metaDiv.appendChild(lineDiv);

    if (honorEl) {
      const rawHonors = (honorEl.getAttribute('data-honors') || '').trim();
      if (rawHonors || honorEl.childElementCount > 0) {
        honorEl.classList.add('bb-x-honors');
        metaDiv.appendChild(honorEl);
      }
    }

    if (floorText) {
      const floorElOut = document.createElement('a');
      floorElOut.className = 'bb-x-floor';
      floorElOut.textContent = floorText;
      floorElOut.href = floorHref;
      floorElOut.title = '只看此樓';
      if (options.openInNewTab) {
        floorElOut.target = '_blank';
        floorElOut.rel = 'noopener';
      }
      xHeader.appendChild(floorElOut);
    }

    xHeader.appendChild(avatarWrap);
    xHeader.appendChild(metaDiv);

    const rightGroup = document.createElement('div');
    rightGroup.className = 'bb-x-header-right';

    if (postCountEl) {
      postCountEl.classList.add('bb-x-postcount');
      rightGroup.appendChild(postCountEl);
    }

    if (rightGroup.childElementCount > 0) {
      xHeader.appendChild(rightGroup);
    }

    return xHeader;
  }

  function buildCommentsHeaderForFooter(postFooter) {
    if (!postFooter) return null;
    const visibleCount = postFooter.querySelectorAll('.c-reply__item').length;
    const moreText = postFooter.querySelector('.c-reply__head .more-reply')?.textContent || '';
    const hiddenMatch = moreText.match(/(\d+)/);
    const hiddenCount = hiddenMatch ? parseInt(hiddenMatch[1], 10) : 0;
    const totalCount = visibleCount + hiddenCount;

    const commentsHeader = document.createElement('div');
    commentsHeader.className = 'bb-x-comments-header';
    const commentsTitle = document.createElement('span');
    commentsTitle.className = 'bb-x-comments-title';
    commentsTitle.textContent = `留言 (${totalCount})`;
    commentsHeader.appendChild(commentsTitle);

    const sortReplyEl = postFooter.querySelector('.c-reply__head .sort-reply');
    if (sortReplyEl) {
      commentsHeader.appendChild(sortReplyEl);
    }

    const replyHead = postFooter.querySelector('.c-reply__head');
    if (replyHead && !replyHead.querySelector('.more-reply, .hide-reply, .old-reply')) {
      replyHead.style.display = 'none';
    }

    return { commentsHeader, totalCount, hasSort: Boolean(sortReplyEl) };
  }

  // Unified post component shared by both main-page cards ('card') and quick-preview/wall dialogs ('split')
  function renderTwitterPost(postEl, options = {}) {
    const layout = options.layout || 'card';
    if (!postEl || postEl.dataset.bbPostLayout === layout) return;

    const mainPost = postEl.querySelector('.c-section__main.c-post');
    const postBody = mainPost?.querySelector('.c-post__body');
    const postFooter = mainPost?.querySelector('.c-post__footer.c-reply');
    if (!mainPost || !postBody) return;

    postEl.dataset.bbPostLayout = layout;
    const isSpecialPost = SPECIAL_POST_CLASSES.some((cls) => mainPost.classList.contains(cls));
    const xHeader = buildTwitterHeader(postEl, options);

    if (layout === 'split') {
      const leftPane = document.createElement('div');
      leftPane.className = 'bb-x-left';
      if (isSpecialPost) {
        const specialBanner = document.createElement('div');
        specialBanner.className = 'bb-x-special-banner';
        specialBanner.appendChild(xHeader);
        leftPane.appendChild(specialBanner);
      } else {
        leftPane.appendChild(xHeader);
      }
      leftPane.appendChild(postBody);

      const rightPane = document.createElement('div');
      rightPane.className = 'bb-x-right';

      const info = buildCommentsHeaderForFooter(postFooter);
      if (info) {
        rightPane.appendChild(info.commentsHeader);
      } else {
        const commentsHeader = document.createElement('div');
        commentsHeader.className = 'bb-x-comments-header';
        commentsHeader.innerHTML = `<span class="bb-x-comments-title">留言 (0)</span>`;
        rightPane.appendChild(commentsHeader);
      }

      if (postFooter) {
        rightPane.appendChild(postFooter);
      }

      mainPost.appendChild(leftPane);
      mainPost.appendChild(rightPane);
      return;
    }

    // Default 'card' layout for main page (C.php / Co.php)
    postEl.classList.add('bb-x-card');

    const titleEl = postEl.querySelector('.c-post__header__title');
    const catLink = postEl.querySelector('.tag-category a');
    let titleBar = null;
    if (titleEl) {
      titleBar = document.createElement('div');
      titleBar.className = 'bb-x-thread-title';
      if (catLink) {
        const catOut = document.createElement('a');
        catOut.className = 'bb-x-thread-cat';
        catOut.href = catLink.getAttribute('href') || 'javascript:;';
        catOut.textContent = catLink.textContent.trim();
        titleBar.appendChild(catOut);
      }
      const h1 = document.createElement('h1');
      h1.className = 'bb-x-thread-h1';
      h1.textContent = titleEl.textContent.trim();
      titleBar.appendChild(h1);

      const thumbUrl = getThreadThumbnailUrl();
      if (thumbUrl) {
        const thumbBtn = document.createElement('button');
        thumbBtn.type = 'button';
        thumbBtn.className = 'bb-x-thread-thumb-btn';
        thumbBtn.title = '查看文章列表縮圖';
        thumbBtn.setAttribute('aria-label', '查看文章列表縮圖');
        thumbBtn.innerHTML = `
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/>
          </svg>
          <span>縮圖</span>
        `;
        thumbBtn.addEventListener('click', () => {
          window.dispatchEvent(new CustomEvent('bb:open-photoswipe', { detail: { src: thumbUrl } }));
        });
        titleBar.appendChild(thumbBtn);
      }
    }

    if (isSpecialPost) {
      const specialBanner = document.createElement('div');
      specialBanner.className = 'bb-x-special-banner';
      if (titleBar) {
        specialBanner.appendChild(titleBar);
      }
      specialBanner.appendChild(xHeader);
      mainPost.insertBefore(specialBanner, postBody);

      const wrap = document.createElement('div');
      wrap.className = 'bb-x-card-body-wrap bb-x-card-body-after-banner';
      mainPost.insertBefore(wrap, postBody);
      wrap.appendChild(postBody);
    } else {
      if (titleBar) {
        mainPost.insertBefore(titleBar, postBody);
      }
      const wrap = document.createElement('div');
      wrap.className = 'bb-x-card-body-wrap';
      wrap.appendChild(xHeader);
      mainPost.insertBefore(wrap, postBody);
      wrap.appendChild(postBody);
    }

    if (postFooter) {
      const info = buildCommentsHeaderForFooter(postFooter);
      if (info && (info.totalCount > 0 || info.hasSort)) {
        postFooter.insertBefore(info.commentsHeader, postFooter.firstChild);
      }
    }
  }

  // Block background page wheel scrolling while keeping the browser scrollbar intact (zero layout shift)
  function attachModalWheelLock(modalRoot) {
    if (!modalRoot || modalRoot._bbWheelLockAttached) return;
    modalRoot._bbWheelLockAttached = true;

    modalRoot.addEventListener(
      'wheel',
      (e) => {
        let el = e.target;
        while (el && el !== modalRoot) {
          const cs = getComputedStyle(el);
          const isScrollable =
            (cs.overflowY === 'auto' || cs.overflowY === 'scroll') &&
            el.scrollHeight > el.clientHeight + 1;
          if (isScrollable) {
            const atTop = el.scrollTop <= 0 && e.deltaY < 0;
            const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && e.deltaY > 0;
            if (atTop || atBottom) {
              e.preventDefault();
            }
            return;
          }
          el = el.parentElement;
        }
        e.preventDefault();
      },
      { passive: false }
    );
  }

  function readCachedBooleanSetting(storageKey, defaultValue = true) {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === null ? defaultValue : saved === 'true';
    } catch (_) {
      return defaultValue;
    }
  }

  function writeCachedBooleanSetting(storageKey, value) {
    try {
      localStorage.setItem(storageKey, value ? 'true' : 'false');
    } catch (_) {}
  }

  function readBooleanSetting(storageKey, callback) {
    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.get({ [storageKey]: true }, (res) => {
        callback(res[storageKey] !== false);
      });
    } else {
      callback(readCachedBooleanSetting(storageKey, true));
    }
  }

  function buildSplitSkeletonHTML() {
    return `
      <div class="bb-notice-dialog-skeleton" aria-busy="true">
        <div class="bb-x-left">
          <div class="bb-x-header">
            <div class="bb-sk-block bb-sk-circle" style="width:42px;height:42px;"></div>
            <div class="bb-x-author-meta" style="gap:7px;">
              <div class="bb-sk-block" style="width:160px;height:14px;"></div>
              <div class="bb-sk-block" style="width:105px;height:12px;"></div>
            </div>
            <div class="bb-sk-block bb-sk-pill" style="width:52px;height:20px;margin-left:auto;"></div>
          </div>
          <div class="bb-sk-lines">
            <div class="bb-sk-block" style="width:94%;height:15px;"></div>
            <div class="bb-sk-block" style="width:86%;height:15px;"></div>
            <div class="bb-sk-block" style="width:72%;height:15px;"></div>
            <div class="bb-sk-block" style="width:100%;height:180px;margin-top:6px;border-radius:12px;"></div>
            <div class="bb-sk-block" style="width:62%;height:15px;"></div>
          </div>
        </div>
        <div class="bb-x-right">
          <div class="bb-x-comments-header">留言</div>
          <div class="bb-sk-comments-list">
            <div class="bb-sk-comment-item">
              <div class="bb-sk-block bb-sk-circle" style="width:32px;height:32px;"></div>
              <div class="bb-sk-comment-body">
                <div class="bb-sk-block" style="width:45%;height:12px;"></div>
                <div class="bb-sk-block" style="width:90%;height:13px;"></div>
              </div>
            </div>
            <div class="bb-sk-comment-item">
              <div class="bb-sk-block bb-sk-circle" style="width:32px;height:32px;"></div>
              <div class="bb-sk-comment-body">
                <div class="bb-sk-block" style="width:38%;height:12px;"></div>
                <div class="bb-sk-block" style="width:82%;height:13px;"></div>
              </div>
            </div>
            <div class="bb-sk-comment-item">
              <div class="bb-sk-block bb-sk-circle" style="width:32px;height:32px;"></div>
              <div class="bb-sk-comment-body">
                <div class="bb-sk-block" style="width:52%;height:12px;"></div>
                <div class="bb-sk-block" style="width:76%;height:13px;"></div>
              </div>
            </div>
          </div>
          <div class="bb-sk-editor-bar">
            <div class="bb-sk-block bb-sk-circle" style="width:32px;height:32px;"></div>
            <div class="bb-sk-block" style="flex:1;height:34px;border-radius:8px;"></div>
          </div>
        </div>
      </div>
    `;
  }

  function makeStashedId(id, prefix = '__bb_bg_') {
    const idx = id.indexOf('_');
    if (idx !== -1) {
      return `${id.slice(0, idx + 1)}${prefix}${id.slice(idx + 1)}`;
    }
    return `${prefix}${id}`;
  }

  function escapeSelectorId(id) {
    return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/([^\w-])/g, '\\$1');
  }

  function ensureCoTemplatesFromDoc(doc) {
    if (!doc || !document.body) return;
    for (const id of CO_TEMPLATE_IDS) {
      if (document.getElementById(id)) continue;
      const srcEl = doc.getElementById(id);
      if (!srcEl) continue;
      const imported = document.importNode(srcEl, true);
      if (imported.tagName !== 'TEMPLATE') {
        imported.style.display = 'none';
      }
      imported.dataset.bbImportedTemplate = '1';
      document.body.appendChild(imported);
    }
  }

  function resolveBahamutAssetUrl(rawUrl, fallbackUrl) {
    if (typeof rawUrl === 'string' && rawUrl.trim()) {
      try {
        const parsed = new URL(rawUrl.trim(), 'https://forum.gamer.com.tw/');
        if (parsed.origin === 'https://i2.bahamut.com.tw') {
          return parsed.toString();
        }
      } catch (_) {}
    }
    return fallbackUrl;
  }

  function extractCoAssetUrls(doc) {
    let forumC = FALLBACK_CO_ASSETS.forumC;
    let sticker = FALLBACK_CO_ASSETS.sticker;
    let bahaGifCss = FALLBACK_CO_ASSETS.bahaGifCss;

    if (doc) {
      for (const s of doc.querySelectorAll('script[src]')) {
        const src = s.getAttribute('src') || '';
        if (/\/js\/forum_c\.js(?:\?|$)/i.test(src)) {
          forumC = resolveBahamutAssetUrl(src, forumC);
        } else if (/\/js\/plugins\/sticker\.js(?:\?|$)/i.test(src)) {
          sticker = resolveBahamutAssetUrl(src, sticker);
        }
      }
      for (const link of doc.querySelectorAll('link[href]')) {
        const href = link.getAttribute('href') || '';
        if (/\/css\/plugins\/baha_gif\.css(?:\?|$)/i.test(href)) {
          bahaGifCss = resolveBahamutAssetUrl(href, bahaGifCss);
        }
      }
    }

    return { forumC, sticker, bahaGifCss };
  }

  // Imported preview posts lose their source document when attached to the host.
  const previewThreads = new WeakMap();
  function readThreadSource(doc, href) {
    const { threadUrl } = globalThis.BahaBlacklistCore;
    const url = threadUrl(href) || threadUrl(
      doc.querySelector('a[href*="switch.php?"][href*="snA="]')?.getAttribute('href')
    );
    const raw = doc.querySelector('meta[property="og:title"]')?.content || doc.title || '';
    const board = raw.match(/@([^@]+?)\s+哈啦板/)?.[1]?.trim() || '';
    const title = raw.replace(/\s*@[^@]+?\s+哈啦板.*$/, '').trim();
    return { url, title, board };
  }

  globalThis.BetterBahaShared = {
    previewThreads,
    readThreadSource,
    SPECIAL_POST_CLASSES,
    resolveMyUserId,
    buildSmallAvatarUrl,
    resolveFloorHref,
    getThreadThumbnailUrl,
    buildTwitterHeader,
    buildCommentsHeaderForFooter,
    renderTwitterPost,
    attachModalWheelLock,
    readCachedBooleanSetting,
    writeCachedBooleanSetting,
    readBooleanSetting,
    buildSplitSkeletonHTML,
    makeStashedId,
    escapeSelectorId,
    ensureCoTemplatesFromDoc,
    extractCoAssetUrls
  };
})();
