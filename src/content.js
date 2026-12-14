(() => {
  'use strict';

  const INIT_ATTR = 'data-bb-quick-reply-init';
  const PAGER_INIT_ATTR = 'data-bb-autopager-init';
  const STORAGE_KEY = 'bb_auto_pager';
  const NOTICE_PREVIEW_KEY = 'bb_notice_preview';
  const MY_POSTS_LAST_FLOOR_KEY = 'bb_my_posts_last_floor';
  const MAX_GAP_PAGES_AFTER_POST = 5;
  const NAV_OFFSET = 96;
  let activePinStop = null;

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

    // Avatar wrapper (holds circular avatar + bottom-right level badge)
    const avatarWrap = document.createElement('div');
    avatarWrap.className = 'bb-x-avatar-wrap';

    // Avatar with native .gamercard hover card support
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

    // Move native .edittime.tippy-post-info directly to preserve hover post-info tippy (IP + mtime)
    for (const tEl of timeEls) {
      const dot = document.createElement('span');
      dot.className = 'bb-x-dot';
      dot.textContent = '·';
      tEl.classList.add('bb-x-time');
      lineDiv.appendChild(dot);
      lineDiv.appendChild(tEl);
    }

    // Move native mobile posting icon ("手機發文") directly
    if (mobileEl) {
      mobileEl.classList.add('bb-x-mobile');
      lineDiv.appendChild(mobileEl);
    }

    metaDiv.appendChild(lineDiv);

    // Second row under username: native user honor badges (.c-user__honor)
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

    // Right side of header: native GP/BP (.postcount)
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

  const SPECIAL_POST_CLASSES = [
    'c-post--feature',
    'c-post--manager',
    'c-post--expert',
    'c-post--donate'
  ];

  // Unified post component shared by both main-page cards ('card') and quick-preview dialog ('split')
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

  function initTwitterCardsOnPage() {
    document.querySelectorAll('.main-container__center section.c-section[id^="post_"]').forEach((postEl) => {
      renderTwitterPost(postEl, { layout: 'card' });
    });
    window.dispatchEvent(new CustomEvent('bb:bind-comment-sort'));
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

  function readAutoPagerSetting(callback) {
    readBooleanSetting(STORAGE_KEY, callback);
  }

  function resolveThreadTitle() {
    const domTitle =
      document.querySelector('.bb-x-thread-h1')?.textContent?.trim() ||
      document.querySelector('.c-post__header__title')?.textContent?.trim() ||
      document.querySelector('.c-fixed-header--scroll .c-menu__title, .c-menu__title')?.textContent?.trim() ||
      '';
    if (domTitle) return domTitle;

    const formTitle = document
      .querySelector('form[name="frm"] input[name="title"]')
      ?.value?.replace(/^RE:\s*/i, '')
      .trim();
    if (formTitle) return formTitle;

    return document.title
      .replace(/\s*[@＠].*$/, '')
      .replace(/\s*-\s*巴哈姆特.*$/, '')
      .trim();
  }

  function initQuickReplyModal() {
    const quickReply = document.querySelector('.c-quick-reply');
    const quickTool = document.querySelector('.baha_quicktool');
    if (!quickReply || !quickTool) return;

    const replySection = quickReply.closest('section.c-section');
    if (!replySection || replySection.hasAttribute(INIT_ATTR)) return;
    replySection.setAttribute(INIT_ATTR, 'true');

    const threadTitle = resolveThreadTitle();
    const modalHeadingText = threadTitle ? `快速回文至 ${threadTitle}` : '快速回文';

    // Mark section as our modal container (kept in-place in DOM so iframe#editor never reloads)
    replySection.classList.add('bb-reply-modal');
    replySection.setAttribute('role', 'dialog');
    replySection.setAttribute('aria-modal', 'true');
    replySection.setAttribute('aria-label', modalHeadingText);

    // Inject modal header at the top of .c-quick-reply
    const header = document.createElement('div');
    header.className = 'bb-modal-header';
    header.innerHTML = `
      <div class="bb-modal-title">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1.003 1.003 0 0 0 0-1.42l-2.34-2.34a1.003 1.003 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.84-1.82z"/>
        </svg>
        <span class="bb-modal-title-text"></span>
      </div>
      <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
    `;
    const titleTextEl = header.querySelector('.bb-modal-title-text');
    if (titleTextEl) {
      titleTextEl.textContent = modalHeadingText;
      titleTextEl.title = modalHeadingText;
    }
    quickReply.insertBefore(header, quickReply.firstChild);

    // Create button in the right-side .baha_quicktool bar
    const triggerBtn = document.createElement('div');
    triggerBtn.className = 'quicktool iconbtn bb-quick-reply-btn';
    triggerBtn.setAttribute('role', 'button');
    triggerBtn.setAttribute('tabindex', '0');
    triggerBtn.setAttribute('title', '快速回覆');
    triggerBtn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1.003 1.003 0 0 0 0-1.42l-2.34-2.34a1.003 1.003 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.84-1.82z"/>
      </svg>
      <span class="bb-btn-label">回文</span>
    `;

    // Insert before .jumpfloor so it sits prominently at the top of the right-side toolbar
    const jumpFloor = quickTool.querySelector('.quicktool.jumpfloor');
    if (jumpFloor) {
      quickTool.insertBefore(triggerBtn, jumpFloor);
    } else {
      quickTool.appendChild(triggerBtn);
    }

    // Add "看我的文" button right below "回文" (opens in new tab)
    function buildMyPostsUrl(userId, jumpToLastFloor = true) {
      const sp = new URLSearchParams(location.search);
      const bsn = sp.get('bsn') || document.querySelector('form[name="frm"] input[name="bsn"]')?.value || '';
      const snA = sp.get('snA') || document.querySelector('form[name="frm"] input[name="snA"]')?.value || '';
      if (!bsn || !snA || !userId) return '';
      const params = new URLSearchParams({ bsn, snA });
      const subbsn = sp.get('subbsn');
      if (subbsn) params.set('subbsn', subbsn);
      params.set('s_author', userId);
      if (jumpToLastFloor) {
        params.set('last', '1');
        return `https://forum.gamer.com.tw/C.php?${params.toString()}#down`;
      }
      return `https://forum.gamer.com.tw/C.php?${params.toString()}`;
    }

    function applyMyPostsBtnState(btn, userId, jumpToLastFloor) {
      const url = buildMyPostsUrl(userId, jumpToLastFloor);
      if (url) btn.href = url;
      btn.setAttribute(
        'title',
        jumpToLastFloor
          ? `看我的文・跳到最後一樓（${userId}，另開新分頁）`
          : `看我的文（${userId}，另開新分頁）`
      );
    }

    const myUserId = resolveMyUserId();
    const initialMyPostsUrl = buildMyPostsUrl(myUserId, true);
    if (initialMyPostsUrl && !quickTool.querySelector('.bb-my-posts-btn')) {
      const myPostsBtn = document.createElement('a');
      myPostsBtn.className = 'quicktool iconbtn bb-my-posts-btn';
      myPostsBtn.target = '_blank';
      myPostsBtn.rel = 'noopener';
      applyMyPostsBtnState(myPostsBtn, myUserId, true);
      myPostsBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2.5c-3.33 0-10 1.67-10 5V22h20v-2.5c0-3.33-6.67-5-10-5z"/>
        </svg>
        <span class="bb-btn-label">看我的文</span>
      `;
      triggerBtn.insertAdjacentElement('afterend', myPostsBtn);

      readBooleanSetting(MY_POSTS_LAST_FLOOR_KEY, (enabled) => {
        applyMyPostsBtnState(myPostsBtn, myUserId, enabled);
      });

      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
          if (areaName === 'sync' && changes[MY_POSTS_LAST_FLOOR_KEY]) {
            applyMyPostsBtnState(myPostsBtn, myUserId, changes[MY_POSTS_LAST_FLOOR_KEY].newValue !== false);
          }
        });
      }
    }

    const sendBtn = quickReply.querySelector('input.btn--send');
    const originalSendLabel = sendBtn?.value || '送出';

    function setSubmittingState(submitting) {
      if (!sendBtn) return;
      sendBtn.disabled = submitting;
      sendBtn.classList.toggle('bb-submitting', submitting);
      sendBtn.value = submitting ? '送出中…' : originalSendLabel;
    }

    function hasDraftContent() {
      const iframe = quickReply.querySelector('iframe#editor');
      const source = quickReply.querySelector('textarea#source');
      const iframeText = iframe?.contentDocument?.body?.innerText?.trim() || '';
      const iframeHasImg = !!iframe?.contentDocument?.body?.querySelector('img');
      const sourceText = source?.value?.trim() || '';
      return Boolean(iframeText || iframeHasImg || sourceText);
    }

    function updateDraftIndicator() {
      triggerBtn.classList.toggle('bb-has-draft', hasDraftContent());
    }

    function focusEditor() {
      const postTips = quickReply.querySelector('#postTips');
      if (postTips && getComputedStyle(postTips).display !== 'none') {
        postTips.click();
        return;
      }
      const source = quickReply.querySelector('textarea#source');
      if (source && getComputedStyle(source).display !== 'none') {
        source.focus();
        return;
      }
      const iframe = quickReply.querySelector('iframe#editor');
      if (iframe?.contentWindow) {
        iframe.contentWindow.focus();
      }
    }

    function openModal() {
      replySection.classList.add('bb-open');
      document.body.classList.add('bb-reply-modal-open');
      requestAnimationFrame(() => {
        focusEditor();
      });
    }

    function closeModal() {
      replySection.classList.remove('bb-open');
      document.body.classList.remove('bb-reply-modal-open');
      const tplBox = quickReply.querySelector('#add-template_box');
      const demoBox = quickReply.querySelector('#add-demonstratio_box');
      if (tplBox) tplBox.style.display = 'none';
      if (demoBox) demoBox.style.display = 'none';
      updateDraftIndicator();
    }

    attachModalWheelLock(replySection);

    triggerBtn.addEventListener('click', openModal);
    triggerBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openModal();
      }
    });

    header.querySelector('.bb-modal-close').addEventListener('click', closeModal);

    replySection.addEventListener('mousedown', (e) => {
      if (e.target === replySection) {
        closeModal();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && replySection.classList.contains('bb-open')) {
        closeModal();
      }
    });

    const iframe = quickReply.querySelector('iframe#editor');
    const bindIframeEsc = () => {
      try {
        const doc = iframe?.contentDocument;
        if (doc && !doc._bbEscBound) {
          doc._bbEscBound = true;
          doc.documentElement.style.overflowY = 'auto';
          doc.documentElement.style.scrollbarWidth = 'thin';
          doc.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && replySection.classList.contains('bb-open')) {
              closeModal();
            }
          });
        }
      } catch (_) {}
    };
    if (iframe) {
      bindIframeEsc();
      iframe.addEventListener('load', bindIframeEsc);
    }

    // React to no-reload posting lifecycle events from page-bridge.js
    window.addEventListener('bb:post-submitting', () => {
      setSubmittingState(true);
    });

    window.addEventListener('bb:post-failed', () => {
      setSubmittingState(false);
    });

    window.addEventListener('bb:post-succeeded', () => {
      setSubmittingState(false);
      closeModal();
      triggerBtn.classList.remove('bb-has-draft');
    });
  }

  function initAutoPager() {
    const center = document.querySelector('.main-container__center');
    if (!center || center.hasAttribute(PAGER_INIT_ATTR)) return;

    const initialPosts = Array.from(center.querySelectorAll('section.c-section[id^="post_"]'));
    if (initialPosts.length === 0) {
      document.body.classList.add('bb-pager-ready');
      return;
    }

    const pageBtn = document.querySelector('#BH-pagebtn');
    center.setAttribute(PAGER_INIT_ATTR, 'true');

    let autoPagerEnabled = false;

    const parsePageNum = (el) => {
      const n = parseInt(el?.querySelector('.pagenow')?.textContent?.trim() || '', 10);
      if (Number.isFinite(n) && n > 0) return n;
      const urlPage = parseInt(new URLSearchParams(location.search).get('page') || '1', 10);
      return Number.isFinite(urlPage) && urlPage > 0 ? urlPage : 1;
    };

    const parseLastPageNum = (el, fallbackPage) => {
      if (!el) return fallbackPage;
      const links = Array.from(el.querySelectorAll('.BH-pagebtnA a'));
      let maxNum = fallbackPage;
      for (const a of links) {
        const n = parseInt(a.textContent?.trim() || '', 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
      return maxNum;
    };

    const hasLink = (el, selector) => {
      const link = el?.querySelector(selector);
      return Boolean(link && !link.classList.contains('no') && link.getAttribute('href'));
    };

    const initialPage = parsePageNum(pageBtn);
    let minLoadedPage = initialPage;
    let maxLoadedPage = initialPage;
    let activePage = initialPage;
    let hasPrevPage = initialPage > 1 && hasLink(pageBtn, 'a.prev');
    let hasNextPage = hasLink(pageBtn, 'a.next');
    let isLoadingPrev = false;
    let isLoadingNext = false;
    let isSyncingPost = false;
    let prevCooldownUntil = 0;

    const loadedPostIds = new Set();
    for (const post of initialPosts) {
      loadedPostIds.add(post.id);
      post.dataset.bbPage = String(initialPage);
    }

    const PRESERVED_PAGE_PARAMS = ['bsn', 'snA', 'subbsn', 's_author', 's_sort', 's_key', 's_type', 'gp', 'media'];

    function buildPageUrl(pageNum) {
      const current = new URL(location.href);
      const next = new URL(current.pathname, current.origin);
      for (const key of PRESERVED_PAGE_PARAMS) {
        const val = current.searchParams.get(key);
        if (val !== null && val !== '') {
          next.searchParams.set(key, val);
        }
      }
      next.searchParams.set('page', String(pageNum));
      return next.toString();
    }

    function createDivider(labelText, pageNum) {
      const div = document.createElement('div');
      div.className = 'bb-page-divider';
      div.dataset.bbDividerPage = String(pageNum);
      div.textContent = labelText;
      return div;
    }

    function createBar(className) {
      const bar = document.createElement('div');
      bar.className = `bb-pager-bar ${className}`;
      return bar;
    }

    // Insert top bar right before the first post (and all its leading <a name="..."> anchors)
    const firstPost = initialPosts[0];
    let firstAnchor = firstPost;
    while (
      firstAnchor.previousElementSibling?.tagName === 'A' &&
      firstAnchor.previousElementSibling.getAttribute('name')
    ) {
      firstAnchor = firstAnchor.previousElementSibling;
    }

    const topBar = createBar('bb-pager-top');
    firstAnchor.before(topBar);

    // Insert bottom bar right after the last post
    const lastPost = initialPosts[initialPosts.length - 1];
    const bottomBar = createBar('bb-pager-bottom');
    lastPost.insertAdjacentElement('afterend', bottomBar);

    function renderTopBar(errorMsg = '') {
      topBar.classList.remove('bb-clickable', 'bb-done');
      if (isLoadingPrev) {
        topBar.innerHTML = `<span class="bb-spinner"></span><span>正在載入第 ${minLoadedPage - 1} 頁…</span>`;
      } else if (errorMsg) {
        topBar.classList.add('bb-clickable');
        topBar.textContent = `載入失敗（${errorMsg}），點擊重試載入第 ${minLoadedPage - 1} 頁`;
      } else if (hasPrevPage) {
        topBar.classList.add('bb-clickable');
        topBar.textContent = `↑ 往上滑到頂載入第 ${minLoadedPage - 1} 頁（或點擊載入）`;
      } else {
        topBar.classList.add('bb-done');
        topBar.textContent = `已到達第 1 頁`;
      }
    }

    function renderBottomBar(errorMsg = '') {
      bottomBar.classList.remove('bb-clickable', 'bb-done');
      if (isSyncingPost) {
        bottomBar.innerHTML = `<span class="bb-spinner"></span><span>發文成功，正在同步最新樓層…</span>`;
      } else if (isLoadingNext) {
        bottomBar.innerHTML = `<span class="bb-spinner"></span><span>正在載入第 ${maxLoadedPage + 1} 頁…</span>`;
      } else if (errorMsg) {
        bottomBar.classList.add('bb-clickable');
        bottomBar.textContent = `載入失敗（${errorMsg}），點擊重試載入第 ${maxLoadedPage + 1} 頁`;
      } else if (hasNextPage) {
        bottomBar.classList.add('bb-clickable');
        bottomBar.textContent = `↓ 往下滑載入第 ${maxLoadedPage + 1} 頁（或點擊載入）`;
      } else {
        bottomBar.classList.add('bb-done');
        bottomBar.textContent = `已到達最後一頁（第 ${maxLoadedPage} 頁）`;
      }
    }

    renderTopBar();
    renderBottomBar();

    async function fetchPageByUrl(urlStr, fallbackPageNum) {
      const res = await fetch(urlStr, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const fetchedPageBtn = doc.querySelector('#BH-pagebtn');
      const resolvedPage = parsePageNum(fetchedPageBtn) || fallbackPageNum;
      const lastPageNum = parseLastPageNum(fetchedPageBtn, resolvedPage);
      const fetchedPosts = Array.from(doc.querySelectorAll('section.c-section[id^="post_"]'));

      // Extract fresh CSRF/double-post tokens if present
      const newFrm = doc.querySelector('form[name="frm"]');
      if (newFrm) {
        const code = newFrm.querySelector('input[name="code"]')?.value;
        const pwd = newFrm.querySelector('input[name="pwd"]')?.value;
        if (code || pwd) {
          window.dispatchEvent(new CustomEvent('bb:refresh-form-tokens', { detail: { code, pwd } }));
        }
      }

      const nodesToInsert = [];
      const newPostIds = [];

      for (const post of fetchedPosts) {
        if (!post.id || loadedPostIds.has(post.id)) continue;
        loadedPostIds.add(post.id);

        const prevSib = post.previousElementSibling;
        if (prevSib && prevSib.tagName === 'A' && prevSib.getAttribute('name')) {
          nodesToInsert.push(document.importNode(prevSib, true));
        }

        const importedPost = document.importNode(post, true);
        importedPost.dataset.bbPage = String(resolvedPage);
        renderTwitterPost(importedPost, { layout: 'card' });
        nodesToInsert.push(importedPost);
        newPostIds.push(importedPost.id);
      }

      const disabledCount = doc.querySelectorAll('section.c-section[id^="disable_"]').length;

      return {
        resolvedPage,
        lastPageNum,
        nodesToInsert,
        newPostIds,
        fetchedPostCount: fetchedPosts.length,
        disabledCount,
        hasPrev: resolvedPage > 1 && hasLink(fetchedPageBtn, 'a.prev'),
        hasNext: hasLink(fetchedPageBtn, 'a.next')
      };
    }

    function fetchPage(pageNum) {
      return fetchPageByUrl(buildPageUrl(pageNum), pageNum);
    }

    function hydratePosts(postIds) {
      if (!postIds.length) return;
      window.dispatchEvent(new CustomEvent('bb:hydrate-posts', { detail: { postIds } }));
    }

    async function loadPrevPage() {
      if (isLoadingPrev || !hasPrevPage || minLoadedPage <= 1) return;
      const targetPage = minLoadedPage - 1;
      isLoadingPrev = true;
      renderTopBar();

      try {
        const { resolvedPage, nodesToInsert, newPostIds, fetchedPostCount, disabledCount, hasPrev } =
          await fetchPage(targetPage);

        if (nodesToInsert.length === 0) {
          if (fetchedPostCount === 0 && disabledCount === 0) {
            throw new Error('未取得樓層資料');
          }
          if (resolvedPage !== targetPage) {
            throw new Error(`頁碼異常（回傳第 ${resolvedPage} 頁）`);
          }
        }

        if (nodesToInsert.length > 0) {
          const anchorEl = topBar.nextElementSibling;
          const prevTop = anchorEl ? anchorEl.getBoundingClientRect().top : 0;
          const prevScrollHeight = document.documentElement.scrollHeight;
          const prevScrollY = window.scrollY;

          const frag = document.createDocumentFragment();
          frag.appendChild(createDivider(`第 ${targetPage} 頁`, targetPage));
          for (const node of nodesToInsert) {
            frag.appendChild(node);
          }
          if (!anchorEl?.classList.contains('bb-page-divider')) {
            frag.appendChild(createDivider(`第 ${minLoadedPage} 頁`, minLoadedPage));
          }

          topBar.after(frag);

          if (anchorEl) {
            const delta = anchorEl.getBoundingClientRect().top - prevTop;
            if (delta !== 0) {
              window.scrollBy({ top: delta, behavior: 'instant' });
            }
          } else {
            const delta = document.documentElement.scrollHeight - prevScrollHeight;
            window.scrollTo({ top: prevScrollY + delta, behavior: 'instant' });
          }

          hydratePosts(newPostIds);
        }

        minLoadedPage = targetPage;
        hasPrevPage = hasPrev;
        lastScrollY = window.scrollY;
        prevCooldownUntil = Date.now() + 650;
      } catch (err) {
        isLoadingPrev = false;
        renderTopBar(err?.message || '網路錯誤');
        return;
      }

      isLoadingPrev = false;
      renderTopBar();
    }

    async function loadNextPage() {
      if (isLoadingNext || isSyncingPost || !hasNextPage) return;
      const targetPage = maxLoadedPage + 1;
      isLoadingNext = true;
      renderBottomBar();

      try {
        const { resolvedPage, nodesToInsert, newPostIds, fetchedPostCount, disabledCount, hasNext } =
          await fetchPage(targetPage);

        if (nodesToInsert.length === 0) {
          if (fetchedPostCount === 0 && disabledCount === 0) {
            throw new Error('未取得樓層資料');
          }
          if (resolvedPage !== targetPage) {
            throw new Error(`頁碼異常（回傳第 ${resolvedPage} 頁）`);
          }
        }

        if (nodesToInsert.length > 0) {
          const frag = document.createDocumentFragment();
          frag.appendChild(createDivider(`第 ${targetPage} 頁`, targetPage));
          for (const node of nodesToInsert) {
            frag.appendChild(node);
          }
          bottomBar.before(frag);
          hydratePosts(newPostIds);
        }

        maxLoadedPage = targetPage;
        hasNextPage = hasNext;
        notifyWatcherPostsLoaded();
      } catch (err) {
        isLoadingNext = false;
        renderBottomBar(err?.message || '網路錯誤');
        return;
      }

      isLoadingNext = false;
      renderBottomBar();
    }

    function highlightAndScrollToPost(postEl) {
      if (!postEl) return;
      postEl.classList.remove('bb-new-post-highlight');
      void postEl.offsetWidth;
      postEl.classList.add('bb-new-post-highlight');
      pinElementToTop(postEl, NAV_OFFSET, 4500);
      lastScrollY = window.scrollY;
      syncActivePageUrl();
    }

    function hasTargetPageParam(urlStr) {
      if (!urlStr) return false;
      try {
        const u = new URL(urlStr, location.href);
        return ['page', 'last', 'gothis', 'to', 'sn'].some((k) => u.searchParams.has(k));
      } catch (_) {
        return false;
      }
    }

    function getPostAuthorId(postEl) {
      if (!postEl) return '';
      const handle = postEl.querySelector('.bb-x-handle')?.textContent?.trim() || '';
      if (handle) return handle.replace(/^@/, '').toLowerCase();
      return (postEl.querySelector('.c-post__header__author .userid')?.textContent?.trim() || '').toLowerCase();
    }

    // After no-reload post succeeds, fetch any new floors on maxLoadedPage + subsequent pages up to the new post
    async function syncAfterPost(targetUrl) {
      if (isSyncingPost) return;
      isSyncingPost = true;
      renderBottomBar();

      let targetSn = null;
      if (targetUrl) {
        try {
          const u = new URL(targetUrl, location.href);
          const rawTarget =
            u.searchParams.get('gothis') ||
            u.searchParams.get('to') ||
            u.searchParams.get('sn') ||
            (u.hash ? u.hash.replace(/^#/, '') : '');
          const snMatch = rawTarget.match(/^(?:post_)?(\d+)$/);
          targetSn = snMatch ? snMatch[1] : null;
        } catch (_) {}
      }

      const allNewPostIds = [];

      const appendLatestPage = async (fallbackLastPage) => {
        const latestUrl = hasTargetPageParam(targetUrl) ? targetUrl : buildPageUrl(fallbackLastPage);
        const latestRes = await fetchPageByUrl(latestUrl, fallbackLastPage);
        if (latestRes.nodesToInsert.length > 0) {
          const frag = document.createDocumentFragment();
          frag.appendChild(createDivider(`第 ${latestRes.resolvedPage} 頁（最新回覆）`, latestRes.resolvedPage));
          for (const node of latestRes.nodesToInsert) {
            frag.appendChild(node);
          }
          bottomBar.before(frag);
          hydratePosts(latestRes.newPostIds);
          allNewPostIds.push(...latestRes.newPostIds);
        }
        maxLoadedPage = Math.max(maxLoadedPage, latestRes.resolvedPage);
        hasNextPage = latestRes.hasNext;
      };

      try {
        // Step 1: Re-fetch current maxLoadedPage to pick up newly added tail posts on this same page
        const tailRes = await fetchPage(maxLoadedPage);
        if (tailRes.nodesToInsert.length > 0) {
          const frag = document.createDocumentFragment();
          for (const node of tailRes.nodesToInsert) {
            frag.appendChild(node);
          }
          bottomBar.before(frag);
          hydratePosts(tailRes.newPostIds);
          allNewPostIds.push(...tailRes.newPostIds);
        }

        hasNextPage = tailRes.hasNext;
        let latestPageNum = tailRes.lastPageNum;

        // Step 2: If new posts spilled over to subsequent pages, load them in sequence (capped)
        if (hasNextPage) {
          const gap = latestPageNum - maxLoadedPage;
          if (gap > 0 && gap <= MAX_GAP_PAGES_AFTER_POST) {
            let steps = 0;
            while (hasNextPage && steps < MAX_GAP_PAGES_AFTER_POST) {
              steps++;
              const nextPage = maxLoadedPage + 1;
              const pageRes = await fetchPage(nextPage);
              if (pageRes.nodesToInsert.length > 0) {
                const frag = document.createDocumentFragment();
                frag.appendChild(createDivider(`第 ${nextPage} 頁`, nextPage));
                for (const node of pageRes.nodesToInsert) {
                  frag.appendChild(node);
                }
                bottomBar.before(frag);
                hydratePosts(pageRes.newPostIds);
                allNewPostIds.push(...pageRes.newPostIds);
              }
              maxLoadedPage = nextPage;
              hasNextPage = pageRes.hasNext;
              if (pageRes.lastPageNum > latestPageNum) {
                latestPageNum = pageRes.lastPageNum;
              }
            }
            if (hasNextPage) {
              await appendLatestPage(latestPageNum);
            }
          } else {
            // Far behind the latest page: jump-append the latest page directly instead of fetching huge gaps
            await appendLatestPage(latestPageNum);
          }
        }
      } catch (err) {
        isSyncingPost = false;
        renderBottomBar(err?.message || '同步失敗');
        return;
      }

      isSyncingPost = false;
      renderBottomBar();
      notifyWatcherPostsLoaded();

      // Jump to and pin the newly posted floor across any image/layout shifts
      let targetPostEl = targetSn ? document.getElementById(`post_${targetSn}`) : null;
      if (!targetPostEl && allNewPostIds.length > 0) {
        const myId = resolveMyUserId().toLowerCase();
        if (myId) {
          for (let i = allNewPostIds.length - 1; i >= 0; i--) {
            const candidate = document.getElementById(allNewPostIds[i]);
            if (candidate && getPostAuthorId(candidate) === myId) {
              targetPostEl = candidate;
              break;
            }
          }
        }
        if (!targetPostEl) {
          targetPostEl = document.getElementById(allNewPostIds[allNewPostIds.length - 1]);
        }
      }
      if (targetPostEl) {
        highlightAndScrollToPost(targetPostEl);
      }
    }

    window.addEventListener('bb:post-succeeded', (event) => {
      syncAfterPost(event?.detail?.targetUrl || null);
    });

    // Manual click fallback on top/bottom bars
    topBar.addEventListener('click', () => {
      if (hasPrevPage && !isLoadingPrev) loadPrevPage();
    });
    bottomBar.addEventListener('click', () => {
      if (hasNextPage && !isLoadingNext && !isSyncingPost) loadNextPage();
    });

    // Bottom auto-load via IntersectionObserver (active only when autoPagerEnabled)
    const bottomObserver = new IntersectionObserver(
      (entries) => {
        if (!autoPagerEnabled) return;
        for (const entry of entries) {
          if (entry.isIntersecting && hasNextPage && !isLoadingNext && !isSyncingPost) {
            loadNextPage();
          }
        }
      },
      { rootMargin: '450px 0px' }
    );

    let pagerReadyApplied = false;
    function setAutoPagerEnabled(enabled) {
      const nextEnabled = Boolean(enabled);
      if (pagerReadyApplied && autoPagerEnabled === nextEnabled) return;
      pagerReadyApplied = true;
      autoPagerEnabled = nextEnabled;
      document.body.classList.add('bb-pager-ready');
      if (autoPagerEnabled && pageBtn) {
        document.body.classList.add('bb-autopager-active');
        bottomObserver.observe(bottomBar);
      } else {
        document.body.classList.remove('bb-autopager-active');
        bottomObserver.disconnect();
      }
    }

    // Apply synchronously from localStorage cache before first anchor alignment to avoid async layout shift
    setAutoPagerEnabled(readCachedBooleanSetting(STORAGE_KEY, true));

    readAutoPagerSetting((enabled) => {
      writeCachedBooleanSetting(STORAGE_KEY, enabled);
      setAutoPagerEnabled(enabled);
    });

    window.addEventListener('bb:autopager-setting', (event) => {
      const nextEnabled = event?.detail?.enabled !== false;
      writeCachedBooleanSetting(STORAGE_KEY, nextEnabled);
      setAutoPagerEnabled(nextEnabled);
    });

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'sync' && changes[STORAGE_KEY]) {
          const nextEnabled = changes[STORAGE_KEY].newValue !== false;
          writeCachedBooleanSetting(STORAGE_KEY, nextEnabled);
          setAutoPagerEnabled(nextEnabled);
        }
      });
    }

    // Top auto-load when scrolling up to top (or wheeling up while already at top)
    let lastScrollY = window.scrollY;
    let urlSyncScheduled = false;

    function syncActivePageUrl() {
      urlSyncScheduled = false;
      if (!autoPagerEnabled || document.fullscreenElement) return;
      const posts = center.querySelectorAll('section.c-section[id^="post_"][data-bb-page]');
      const probeY = 140;
      let visiblePage = activePage;

      for (const post of posts) {
        const rect = post.getBoundingClientRect();
        if (rect.bottom >= probeY) {
          const p = parseInt(post.dataset.bbPage || '', 10);
          if (Number.isFinite(p) && p > 0) {
            visiblePage = p;
          }
          break;
        }
      }

      if (visiblePage !== activePage) {
        activePage = visiblePage;
        history.replaceState(null, '', buildPageUrl(activePage));
      }
    }

    window.addEventListener(
      'scroll',
      () => {
        if (document.fullscreenElement) return;
        const currentY = window.scrollY;
        const scrollingUp = currentY < lastScrollY;
        lastScrollY = currentY;

        if (!autoPagerEnabled) return;

        if (scrollingUp && currentY <= 120 && Date.now() >= prevCooldownUntil && hasPrevPage && !isLoadingPrev) {
          loadPrevPage();
        }

        if (!urlSyncScheduled) {
          urlSyncScheduled = true;
          requestAnimationFrame(syncActivePageUrl);
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'wheel',
      (e) => {
        if (!autoPagerEnabled || document.fullscreenElement) return;
        if (e.deltaY < 0 && window.scrollY <= 10 && Date.now() >= prevCooldownUntil && hasPrevPage && !isLoadingPrev) {
          loadPrevPage();
        }
      },
      { passive: true }
    );

    // Prevent Chrome/Bahamut fullscreen exit (e.g. YouTube iframe + ESC) from jumping back to top
    // and prevent fullscreen's transient scrollY=0 from triggering loadPrevPage().
    let preFullscreenScrollY = null;
    let lastNormalScrollY = window.scrollY;

    window.addEventListener(
      'scroll',
      () => {
        if (!document.fullscreenElement) {
          lastNormalScrollY = window.scrollY;
        }
      },
      { passive: true }
    );

    function handleFullscreenChange() {
      if (document.fullscreenElement) {
        const currentY = window.scrollY;
        preFullscreenScrollY = currentY > 0 ? currentY : lastNormalScrollY;
        prevCooldownUntil = Date.now() + 1000;
      } else if (preFullscreenScrollY !== null) {
        const targetY = preFullscreenScrollY;
        preFullscreenScrollY = null;
        prevCooldownUntil = Date.now() + 800;
        const restore = () => {
          if (document.fullscreenElement) return;
          if (Math.abs(window.scrollY - targetY) > 2) {
            window.scrollTo({ top: targetY, behavior: 'instant' });
          }
          lastScrollY = window.scrollY;
          lastNormalScrollY = window.scrollY;
        };
        restore();
        requestAnimationFrame(restore);
        setTimeout(restore, 60);
      }
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

    // =========================================================
    // Thread Watcher ("監看此串") — Periodic polling + Bottom-Center Pill
    // =========================================================
    let watcherOnPostsLoaded = null;
    function notifyWatcherPostsLoaded() {
      watcherOnPostsLoaded?.();
    }

    function initThreadWatcher() {
      if (/\/Co\.php/i.test(location.pathname)) return;
      const quickTool = document.querySelector('.baha_quicktool');
      if (!quickTool || quickTool.querySelector('.bb-watch-thread-btn')) return;

      const WATCH_INTERVAL_KEY = 'bb_watch_interval_min';
      const PRESET_MINUTES = [1, 2, 3, 5, 10];
      const DEFAULT_MINUTES = 1;

      const sp = new URLSearchParams(location.search);
      const threadBsn = sp.get('bsn') || document.querySelector('form[name="frm"] input[name="bsn"]')?.value || '';
      const threadSnA = sp.get('snA') || document.querySelector('form[name="frm"] input[name="snA"]')?.value || '';
      const WATCH_THREAD_KEY = threadBsn && threadSnA ? `bb_watch_thread:${threadBsn}:${threadSnA}` : '';

      function readThreadWatchEnabled() {
        if (!WATCH_THREAD_KEY) return false;
        try {
          return localStorage.getItem(WATCH_THREAD_KEY) === 'true';
        } catch (_) {
          return false;
        }
      }

      function writeThreadWatchEnabled(enabled) {
        if (!WATCH_THREAD_KEY) return;
        try {
          if (enabled) {
            localStorage.setItem(WATCH_THREAD_KEY, 'true');
          } else {
            localStorage.removeItem(WATCH_THREAD_KEY);
          }
        } catch (_) {}
      }

      function clampMinutes(val) {
        const n = parseInt(String(val), 10);
        if (!Number.isFinite(n)) return DEFAULT_MINUTES;
        return Math.min(60, Math.max(1, n));
      }

      function readWatchInterval(callback) {
        if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
          chrome.storage.sync.get({ [WATCH_INTERVAL_KEY]: DEFAULT_MINUTES }, (res) => {
            callback(clampMinutes(res[WATCH_INTERVAL_KEY]));
          });
        } else {
          const saved = localStorage.getItem(WATCH_INTERVAL_KEY);
          callback(saved === null ? DEFAULT_MINUTES : clampMinutes(saved));
        }
      }

      function writeWatchInterval(minutes) {
        const clamped = clampMinutes(minutes);
        try {
          localStorage.setItem(WATCH_INTERVAL_KEY, String(clamped));
        } catch (_) {}
        if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
          chrome.storage.sync.set({ [WATCH_INTERVAL_KEY]: clamped });
        }
      }

      function extractPostSn(postId) {
        const m = String(postId || '').match(/^post_(\d+)$/);
        return m ? parseInt(m[1], 10) : 0;
      }

      function getCurrentMaxLoadedSn() {
        let maxSn = 0;
        for (const id of loadedPostIds) {
          const sn = extractPostSn(id);
          if (sn > maxSn) maxSn = sn;
        }
        return maxSn;
      }

      let watchEnabled = false;
      let watchMinutes = DEFAULT_MINUTES;
      let watchTimerId = null;
      let isChecking = false;
      let isLoadingWatched = false;
      let baselineMaxSn = getCurrentMaxLoadedSn();
      let pendingNewPosts = []; // [{ id, sn, page, userid, username, avatarUrl }]
      let lastCheckTimeStr = '';
      let lastCheckError = '';

      // 1. Right-side quicktool button ("監看此串")
      const watchBtn = document.createElement('div');
      watchBtn.className = 'quicktool iconbtn bb-watch-thread-btn';
      watchBtn.setAttribute('role', 'button');
      watchBtn.setAttribute('tabindex', '0');
      watchBtn.setAttribute('title', '監看此串');
      watchBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/>
        </svg>
        <span class="bb-btn-label">監看此串</span>
      `;

      const anchorBtn =
        quickTool.querySelector('.bb-my-posts-btn') ||
        quickTool.querySelector('.bb-quick-reply-btn');
      if (anchorBtn) {
        anchorBtn.insertAdjacentElement('afterend', watchBtn);
      } else {
        const jumpFloor = quickTool.querySelector('.quicktool.jumpfloor');
        if (jumpFloor) {
          quickTool.insertBefore(watchBtn, jumpFloor);
        } else {
          quickTool.appendChild(watchBtn);
        }
      }

      // 2. Popover settings panel next to the watch button
      const popover = document.createElement('div');
      popover.className = 'bb-watch-popover';
      popover.setAttribute('role', 'dialog');
      popover.setAttribute('aria-label', '監看此串設定');
      popover.innerHTML = `
        <div class="bb-watch-popover-row bb-watch-popover-head">
          <span class="bb-watch-popover-title">監看此串</span>
          <label class="bb-watch-switch">
            <input type="checkbox" class="bb-watch-toggle-input" />
            <span class="bb-watch-switch-track"><span class="bb-watch-switch-thumb"></span></span>
          </label>
        </div>
        <div class="bb-watch-popover-section">
          <div class="bb-watch-popover-label">檢查頻率（分鐘）</div>
          <div class="bb-watch-presets">
            ${PRESET_MINUTES.map((m) => `<button type="button" class="bb-watch-preset" data-min="${m}">${m}分</button>`).join('')}
          </div>
          <div class="bb-watch-custom-row">
            <span>每</span>
            <input type="number" class="bb-watch-interval-input" min="1" max="60" step="1" value="${DEFAULT_MINUTES}" />
            <span>分鐘檢查一次</span>
          </div>
        </div>
        <div class="bb-watch-popover-footer">
          <span class="bb-watch-status">未開啟</span>
          <button type="button" class="bb-watch-check-now">立即檢查</button>
        </div>
      `;
      document.body.appendChild(popover);

      const toggleInput = popover.querySelector('.bb-watch-toggle-input');
      const intervalInput = popover.querySelector('.bb-watch-interval-input');
      const presetBtns = Array.from(popover.querySelectorAll('.bb-watch-preset'));
      const statusEl = popover.querySelector('.bb-watch-status');
      const checkNowBtn = popover.querySelector('.bb-watch-check-now');

      // 3. Bottom-center X/Twitter-style floating pill for new posts
      const newPill = document.createElement('button');
      newPill.type = 'button';
      newPill.className = 'bb-watch-new-pill';
      newPill.setAttribute('aria-live', 'polite');
      newPill.innerHTML = `
        <span class="bb-watch-pill-arrow" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 4v14m0 0l-6-6m6 6l6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </span>
        <span class="bb-watch-avatars"></span>
        <span class="bb-watch-pill-text"></span>
      `;
      document.body.appendChild(newPill);

      const pillArrowEl = newPill.querySelector('.bb-watch-pill-arrow');
      const pillAvatarsEl = newPill.querySelector('.bb-watch-avatars');
      const pillTextEl = newPill.querySelector('.bb-watch-pill-text');

      function formatTimeNow() {
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      }

      function updateIntervalUI() {
        intervalInput.value = String(watchMinutes);
        for (const btn of presetBtns) {
          btn.classList.toggle('bb-active', parseInt(btn.dataset.min || '', 10) === watchMinutes);
        }
      }

      function updateButtonAndStatusUI() {
        watchBtn.classList.toggle('bb-watching', watchEnabled);
        watchBtn.classList.toggle('bb-has-new', pendingNewPosts.length > 0);
        const labelEl = watchBtn.querySelector('.bb-btn-label');
        if (labelEl) {
          labelEl.textContent = watchEnabled ? `每${watchMinutes}分` : '監看此串';
        }
        watchBtn.title = watchEnabled
          ? `監看此串中（每 ${watchMinutes} 分鐘檢查一次）`
          : '監看此串';

        toggleInput.checked = watchEnabled;
        checkNowBtn.disabled = isChecking || isLoadingWatched;

        if (isLoadingWatched) {
          statusEl.textContent = '載入新樓層中…';
        } else if (isChecking) {
          statusEl.textContent = '正在檢查新樓層…';
        } else if (lastCheckError) {
          statusEl.textContent = `檢查失敗：${lastCheckError}`;
        } else if (pendingNewPosts.length > 0) {
          statusEl.textContent = `發現 ${pendingNewPosts.length} 樓新回覆`;
        } else if (watchEnabled) {
          statusEl.textContent = lastCheckTimeStr
            ? `監看中・上次 ${lastCheckTimeStr}`
            : `監看中・每 ${watchMinutes} 分鐘檢查`;
        } else {
          statusEl.textContent = '未開啟';
        }
      }

      function renderNewPill() {
        const count = pendingNewPosts.length;
        if (count === 0 && !isLoadingWatched) {
          newPill.classList.remove('bb-visible', 'bb-loading');
          return;
        }

        newPill.classList.add('bb-visible');
        newPill.classList.toggle('bb-loading', isLoadingWatched);
        newPill.disabled = isLoadingWatched;

        if (isLoadingWatched) {
          pillArrowEl.innerHTML = `<span class="bb-spinner"></span>`;
          pillTextEl.textContent = '正在載入新樓層…';
          return;
        }

        pillArrowEl.innerHTML = `
          <svg viewBox="0 0 24 24">
            <path d="M12 4v14m0 0l-6-6m6 6l6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        `;

        // Collect up to 3 distinct author avatars from the newly detected posts
        const seenUsers = new Set();
        const avatarPosts = [];
        for (const p of pendingNewPosts) {
          const key = (p.userid || p.username || p.id).toLowerCase();
          if (seenUsers.has(key)) continue;
          seenUsers.add(key);
          avatarPosts.push(p);
          if (avatarPosts.length >= 3) break;
        }

        pillAvatarsEl.innerHTML = '';
        for (const p of avatarPosts) {
          const img = document.createElement('img');
          img.className = 'bb-watch-avatar';
          img.src = p.avatarUrl || 'https://i2.bahamut.com.tw/noface160.png';
          img.alt = p.username || '';
          img.addEventListener('error', () => {
            if (img.src !== 'https://i2.bahamut.com.tw/noface160.png') {
              img.src = 'https://i2.bahamut.com.tw/noface160.png';
            }
          });
          pillAvatarsEl.appendChild(img);
        }

        pillTextEl.textContent = `有 ${count} 樓新回覆`;
      }

      async function fetchPagePostsMeta(pageNum) {
        const res = await fetch(buildPageUrl(pageNum), { credentials: 'include', cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const fetchedPageBtn = doc.querySelector('#BH-pagebtn');
        const resolvedPage = parsePageNum(fetchedPageBtn) || pageNum;
        const lastPageNum = parseLastPageNum(fetchedPageBtn, resolvedPage);
        const fetchedPosts = Array.from(doc.querySelectorAll('section.c-section[id^="post_"]'));

        const postsMeta = [];
        for (const post of fetchedPosts) {
          const sn = extractPostSn(post.id);
          if (!sn) continue;
          const username = post.querySelector('.c-post__header__author .username')?.textContent?.trim() || '勇者';
          const userid = post.querySelector('.c-post__header__author .userid')?.textContent?.trim() || '';
          const sideAvatarImg = post.querySelector('.c-user__avatar img');
          const fallbackAvatar = sideAvatarImg?.getAttribute('data-src') || sideAvatarImg?.getAttribute('src') || '';
          const avatarUrl = buildSmallAvatarUrl(userid, fallbackAvatar);
          postsMeta.push({
            id: post.id,
            sn,
            page: resolvedPage,
            userid,
            username,
            avatarUrl
          });
        }

        return {
          resolvedPage,
          lastPageNum,
          postsMeta
        };
      }

      async function establishBaseline() {
        baselineMaxSn = Math.max(baselineMaxSn, getCurrentMaxLoadedSn());
        if (!hasNextPage) return;
        try {
          const curMeta = await fetchPagePostsMeta(maxLoadedPage);
          for (const p of curMeta.postsMeta) {
            if (p.sn > baselineMaxSn) baselineMaxSn = p.sn;
          }
          if (curMeta.lastPageNum > maxLoadedPage) {
            const lastMeta = await fetchPagePostsMeta(curMeta.lastPageNum);
            for (const p of lastMeta.postsMeta) {
              if (p.sn > baselineMaxSn) baselineMaxSn = p.sn;
            }
          }
        } catch (_) {}
      }

      async function checkForNewPosts() {
        if (isChecking || isLoadingWatched || isSyncingPost) return;
        isChecking = true;
        lastCheckError = '';
        updateButtonAndStatusUI();

        try {
          const discovered = new Map();
          for (const existing of pendingNewPosts) {
            if (!loadedPostIds.has(existing.id)) {
              discovered.set(existing.id, existing);
            }
          }

          const collectFromMeta = (meta) => {
            for (const p of meta.postsMeta) {
              if (!loadedPostIds.has(p.id) && p.sn > baselineMaxSn) {
                discovered.set(p.id, p);
              }
            }
          };

          const tailMeta = await fetchPagePostsMeta(maxLoadedPage);
          collectFromMeta(tailMeta);

          const latestPageNum = tailMeta.lastPageNum;
          if (latestPageNum > maxLoadedPage) {
            const gap = latestPageNum - maxLoadedPage;
            if (gap <= MAX_GAP_PAGES_AFTER_POST) {
              for (let p = maxLoadedPage + 1; p <= latestPageNum; p++) {
                const pageMeta = await fetchPagePostsMeta(p);
                collectFromMeta(pageMeta);
              }
            } else {
              // Far behind (> MAX_GAP_PAGES_AFTER_POST): skip scanning stale intermediate pages
              const lastMeta = await fetchPagePostsMeta(latestPageNum);
              collectFromMeta(lastMeta);
            }
          }

          pendingNewPosts = Array.from(discovered.values()).sort((a, b) => a.sn - b.sn);
          lastCheckTimeStr = formatTimeNow();
        } catch (err) {
          lastCheckError = err?.message || '網路錯誤';
        } finally {
          isChecking = false;
          updateButtonAndStatusUI();
          renderNewPill();
        }
      }

      async function loadPendingNewPosts() {
        if (isLoadingWatched || isSyncingPost || pendingNewPosts.length === 0) return;

        const oldestNew = pendingNewPosts[0];
        const oldestNewPostId = oldestNew?.id || null;
        const oldestNewPostPage = oldestNew?.page || null;
        const highestPendingSn = pendingNewPosts[pendingNewPosts.length - 1]?.sn || 0;

        // If far behind (> MAX_GAP_PAGES_AFTER_POST), navigate directly to the target page
        // instead of force-appending a distant page with a broken pagination gap.
        if (oldestNewPostPage && oldestNewPostPage - maxLoadedPage > MAX_GAP_PAGES_AFTER_POST) {
          const hash = oldestNewPostId ? `#${encodeURIComponent(oldestNewPostId)}` : '';
          window.location.assign(`${buildPageUrl(oldestNewPostPage)}${hash}`);
          return;
        }

        isLoadingWatched = true;
        updateButtonAndStatusUI();
        renderNewPill();

        const allNewPostIds = [];

        try {
          // Step 1: Re-fetch current maxLoadedPage to pick up new tail posts on this same page
          const tailRes = await fetchPage(maxLoadedPage);
          if (tailRes.nodesToInsert.length > 0) {
            const frag = document.createDocumentFragment();
            for (const node of tailRes.nodesToInsert) {
              frag.appendChild(node);
            }
            bottomBar.before(frag);
            hydratePosts(tailRes.newPostIds);
            allNewPostIds.push(...tailRes.newPostIds);
          }

          hasNextPage = tailRes.hasNext;
          let latestPageNum = tailRes.lastPageNum;

          // Step 2: Load subsequent pages containing the new posts
          if (hasNextPage) {
            const gap = latestPageNum - maxLoadedPage;
            if (gap > 0 && gap <= MAX_GAP_PAGES_AFTER_POST) {
              let steps = 0;
              while (hasNextPage && steps < MAX_GAP_PAGES_AFTER_POST) {
                steps++;
                const nextPage = maxLoadedPage + 1;
                const pageRes = await fetchPage(nextPage);
                if (pageRes.nodesToInsert.length > 0) {
                  const frag = document.createDocumentFragment();
                  frag.appendChild(createDivider(`第 ${nextPage} 頁`, nextPage));
                  for (const node of pageRes.nodesToInsert) {
                    frag.appendChild(node);
                  }
                  bottomBar.before(frag);
                  hydratePosts(pageRes.newPostIds);
                  allNewPostIds.push(...pageRes.newPostIds);
                }
                maxLoadedPage = nextPage;
                hasNextPage = pageRes.hasNext;
                if (pageRes.lastPageNum > latestPageNum) {
                  latestPageNum = pageRes.lastPageNum;
                }
              }
            } else if (gap > MAX_GAP_PAGES_AFTER_POST) {
              // Far behind: navigate directly to the page containing the new posts to preserve continuous pagination
              const targetPage =
                oldestNewPostPage && oldestNewPostPage > maxLoadedPage ? oldestNewPostPage : latestPageNum;
              const hash = oldestNewPostId ? `#${encodeURIComponent(oldestNewPostId)}` : '';
              window.location.assign(`${buildPageUrl(targetPage)}${hash}`);
              return;
            }
          }

          baselineMaxSn = Math.max(baselineMaxSn, getCurrentMaxLoadedSn(), highestPendingSn);
          pendingNewPosts = [];
          renderBottomBar();
        } catch (err) {
          lastCheckError = err?.message || '載入失敗';
        } finally {
          isLoadingWatched = false;
          updateButtonAndStatusUI();
          renderNewPill();
        }

        // Scroll to the OLDEST of the newly loaded floors
        const targetPostEl =
          (oldestNewPostId && document.getElementById(oldestNewPostId)) ||
          (allNewPostIds.length > 0 ? document.getElementById(allNewPostIds[0]) : null);
        if (targetPostEl) {
          highlightAndScrollToPost(targetPostEl);
        }
      }

      function stopWatchTimer() {
        if (watchTimerId !== null) {
          clearInterval(watchTimerId);
          watchTimerId = null;
        }
      }

      function startWatchTimer() {
        stopWatchTimer();
        if (!watchEnabled) return;
        watchTimerId = setInterval(() => {
          checkForNewPosts();
        }, watchMinutes * 60 * 1000);
      }

      async function setWatchEnabled(enabled, { persist = true } = {}) {
        watchEnabled = Boolean(enabled);
        lastCheckError = '';
        if (persist) {
          writeThreadWatchEnabled(watchEnabled);
        }
        updateButtonAndStatusUI();
        if (watchEnabled) {
          await establishBaseline();
          if (!watchEnabled) return;
          startWatchTimer();
        } else {
          stopWatchTimer();
          pendingNewPosts = [];
          renderNewPill();
        }
        updateButtonAndStatusUI();
      }

      function setWatchIntervalMinutes(minutes) {
        watchMinutes = clampMinutes(minutes);
        writeWatchInterval(watchMinutes);
        updateIntervalUI();
        if (watchEnabled) {
          startWatchTimer();
        }
        updateButtonAndStatusUI();
      }

      function positionPopover() {
        const rect = watchBtn.getBoundingClientRect();
        const popWidth = 252;
        const left = Math.max(12, rect.left - popWidth - 10);
        const top = Math.min(window.innerHeight - 220, Math.max(56, rect.top - 10));
        popover.style.left = `${left}px`;
        popover.style.top = `${top}px`;
      }

      function openPopover() {
        positionPopover();
        popover.classList.add('bb-open');
      }

      function closePopover() {
        popover.classList.remove('bb-open');
      }

      watchBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (popover.classList.contains('bb-open')) {
          closePopover();
        } else {
          openPopover();
        }
      });

      watchBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (popover.classList.contains('bb-open')) {
            closePopover();
          } else {
            openPopover();
          }
        }
      });

      popover.addEventListener('click', (e) => {
        e.stopPropagation();
      });

      toggleInput.addEventListener('change', () => {
        setWatchEnabled(toggleInput.checked);
      });

      for (const btn of presetBtns) {
        btn.addEventListener('click', () => {
          setWatchIntervalMinutes(btn.dataset.min);
        });
      }

      intervalInput.addEventListener('change', () => {
        setWatchIntervalMinutes(intervalInput.value);
      });

      checkNowBtn.addEventListener('click', () => {
        checkForNewPosts();
      });

      newPill.addEventListener('click', () => {
        loadPendingNewPosts();
      });

      document.addEventListener('click', (e) => {
        if (popover.classList.contains('bb-open') && !popover.contains(e.target) && !watchBtn.contains(e.target)) {
          closePopover();
        }
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && popover.classList.contains('bb-open')) {
          closePopover();
        }
      });

      window.addEventListener('pagehide', stopWatchTimer);

      watcherOnPostsLoaded = () => {
        baselineMaxSn = Math.max(baselineMaxSn, getCurrentMaxLoadedSn());
        if (pendingNewPosts.length > 0) {
          pendingNewPosts = pendingNewPosts.filter((p) => !loadedPostIds.has(p.id));
          renderNewPill();
          updateButtonAndStatusUI();
        }
      };

      readWatchInterval((mins) => {
        watchMinutes = mins;
        updateIntervalUI();
        if (readThreadWatchEnabled()) {
          setWatchEnabled(true, { persist: false });
        } else {
          updateButtonAndStatusUI();
        }
      });
    }

    initThreadWatcher();
  }

  function initStickyHeaderSwap() {
    const menuPath = document.getElementById('BH-menu-path');
    const fixedHeader = document.querySelector('.c-fixed-header--scroll');
    if (!menuPath || !fixedHeader || fixedHeader.classList.contains('bb-header-slot')) return;

    // Move .c-fixed-header--scroll right after #BH-menu-path (above #bh-banner)
    // so it shares the exact same 40px slot at top:44px and never waits below or covers the ad.
    menuPath.insertAdjacentElement('afterend', fixedHeader);
    fixedHeader.classList.add('bb-header-slot');

    const cMenu = fixedHeader.querySelector('.c-menu');

    function updateSwap() {
      const scrolledPastTop = window.scrollY >= 44;
      fixedHeader.classList.toggle('bb-show', scrolledPastTop);
      if (cMenu) {
        cMenu.classList.toggle('is-scroll', scrolledPastTop);
      }
    }

    updateSwap();
    window.addEventListener('scroll', updateSwap, { passive: true });
  }

  function initNoticePreviewDialog() {
    const noticePopover = document.querySelector('.notice-popover');
    if (!noticePopover || noticePopover.hasAttribute('data-bb-notice-dialog-init')) return;
    noticePopover.setAttribute('data-bb-notice-dialog-init', 'true');

    // Create reusable centered dialog
    const backdrop = document.createElement('div');
    backdrop.className = 'bb-notice-dialog-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', '通知預覽');
    backdrop.innerHTML = `
      <div class="bb-notice-dialog-card">
        <div class="bb-notice-dialog-header">
          <div class="bb-notice-dialog-title">通知內容</div>
          <div class="bb-notice-dialog-actions">
            <a class="bb-notice-dialog-ext" href="#" target="_blank" rel="noopener">新分頁開啟 ↗</a>
            <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
          </div>
        </div>
        <div class="bb-notice-dialog-body"></div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const titleEl = backdrop.querySelector('.bb-notice-dialog-title');
    const extLinkEl = backdrop.querySelector('.bb-notice-dialog-ext');
    const bodyEl = backdrop.querySelector('.bb-notice-dialog-body');
    const closeBtn = backdrop.querySelector('.bb-modal-close');

    let activeRequestId = 0;
    let noticePreviewEnabled = true;

    function setNoticePreviewEnabled(enabled) {
      noticePreviewEnabled = Boolean(enabled);
      if (!noticePreviewEnabled && backdrop.classList.contains('bb-open')) {
        closeDialog();
      }
    }

    readBooleanSetting(NOTICE_PREVIEW_KEY, (enabled) => {
      setNoticePreviewEnabled(enabled);
    });

    window.addEventListener('bb:notice-preview-setting', (event) => {
      setNoticePreviewEnabled(event?.detail?.enabled !== false);
    });

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'sync' && changes[NOTICE_PREVIEW_KEY]) {
          setNoticePreviewEnabled(changes[NOTICE_PREVIEW_KEY].newValue !== false);
        }
      });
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

    const quarantinedBgPosts = [];

    function makeStashedId(id) {
      const idx = id.indexOf('_');
      if (idx !== -1) {
        return `${id.slice(0, idx + 1)}__bb_bg_${id.slice(idx + 1)}`;
      }
      return `__bb_bg_${id}`;
    }

    function escapeSelectorId(id) {
      return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/([^\w-])/g, '\\$1');
    }

    function quarantineConflictingBackgroundPosts(postIds) {
      restoreQuarantinedBackgroundPosts({ syncComments: false, clearDialog: false });
      const center = document.querySelector('.main-container__center');
      if (!center || !Array.isArray(postIds) || postIds.length === 0) return;

      for (const postId of postIds) {
        if (!postId) continue;
        const bgPost = center.querySelector(`section.c-section[id="${escapeSelectorId(postId)}"]`);
        if (!bgPost) continue;

        const stashedIds = [];
        const idNodes = [bgPost, ...bgPost.querySelectorAll('[id]')];
        for (const el of idNodes) {
          const origId = el.id;
          if (!origId) continue;
          stashedIds.push({ el, id: origId });
          el.id = makeStashedId(origId);
        }

        const stashedSnbs = [];
        for (const el of bgPost.querySelectorAll('[data-snb]')) {
          const origSnb = el.getAttribute('data-snb');
          if (origSnb === null) continue;
          stashedSnbs.push({ el, snb: origSnb });
          el.removeAttribute('data-snb');
        }

        quarantinedBgPosts.push({
          bgPost,
          originalPostId: postId,
          stashedIds,
          stashedSnbs,
          commentDirty: false,
          observer: null
        });
      }
    }

    function watchDialogCommentsForSync() {
      for (const entry of quarantinedBgPosts) {
        const dialogPost = bodyEl.querySelector(`#${escapeSelectorId(entry.originalPostId)}`);
        const dialogList = dialogPost?.querySelector('[id^="Commendlist_"]');
        if (!dialogList) continue;

        const observer = new MutationObserver(() => {
          entry.commentDirty = true;
        });
        observer.observe(dialogList, { childList: true });
        entry.observer = observer;
      }
    }

    function restoreQuarantinedBackgroundPosts({ syncComments = true, clearDialog = false } = {}) {
      const pendingSyncs = [];

      for (const entry of quarantinedBgPosts) {
        if (entry.observer) {
          entry.observer.disconnect();
          entry.observer = null;
        }
        if (syncComments && entry.commentDirty) {
          const dialogPost = bodyEl.querySelector(`#${escapeSelectorId(entry.originalPostId)}`);
          const dialogList = dialogPost?.querySelector('[id^="Commendlist_"]');
          if (dialogList) {
            pendingSyncs.push({
              bgPost: entry.bgPost,
              originalPostId: entry.originalPostId,
              listHtml: dialogList.innerHTML
            });
          }
        }
      }

      if (clearDialog) {
        bodyEl.innerHTML = '';
      }

      while (quarantinedBgPosts.length > 0) {
        const entry = quarantinedBgPosts.pop();
        for (const item of entry.stashedIds) {
          item.el.id = item.id;
        }
        for (const item of entry.stashedSnbs) {
          item.el.setAttribute('data-snb', item.snb);
        }
      }

      if (pendingSyncs.length > 0) {
        const syncedPostIds = [];
        for (const sync of pendingSyncs) {
          const bgList = sync.bgPost.querySelector('[id^="Commendlist_"]');
          if (!bgList) continue;
          bgList.innerHTML = sync.listHtml;

          const bgFooter = sync.bgPost.querySelector('.c-post__footer.c-reply');
          const bgTitle = bgFooter?.querySelector('.bb-x-comments-title');
          if (bgFooter && bgTitle) {
            const visibleCount = bgList.querySelectorAll('.c-reply__item').length;
            const moreBtn = bgFooter.querySelector('.c-reply__head .more-reply');
            const moreHidden = !moreBtn || moreBtn.classList.contains('is-hide') || moreBtn.style.display === 'none';
            const hiddenMatch = !moreHidden ? (moreBtn.textContent || '').match(/(\d+)/) : null;
            const hiddenCount = hiddenMatch ? parseInt(hiddenMatch[1], 10) : 0;
            bgTitle.textContent = `留言 (${visibleCount + hiddenCount})`;
          }
          syncedPostIds.push(sync.originalPostId);
        }

        if (syncedPostIds.length > 0) {
          window.dispatchEvent(new CustomEvent('bb:hydrate-posts', { detail: { postIds: syncedPostIds } }));
        }
      }
    }

    function openDialog(urlStr, fallbackTitle) {
      restoreQuarantinedBackgroundPosts({ syncComments: true, clearDialog: true });
      titleEl.textContent = fallbackTitle || '載入通知中…';
      extLinkEl.href = urlStr;
      bodyEl.classList.remove('bb-multi-post');
      bodyEl.innerHTML = buildSplitSkeletonHTML();
      backdrop.classList.add('bb-open');
    }

    function closeDialog() {
      restoreQuarantinedBackgroundPosts({ syncComments: true, clearDialog: true });
      backdrop.classList.remove('bb-open');
      activeRequestId++;
    }

    attachModalWheelLock(backdrop);

    // Close on click (not mousedown) so the click event doesn't fall through to body
    // and trigger Bahamut's global click handler that closes .notice-popover!
    let mousedownOnBackdrop = false;

    backdrop.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      mousedownOnBackdrop = e.target === backdrop;
    });

    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mousedownOnBackdrop && e.target === backdrop) {
        closeDialog();
      }
      mousedownOnBackdrop = false;
    });

    closeBtn.addEventListener('mousedown', (e) => {
      e.stopPropagation();
    });

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeDialog();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.classList.contains('bb-open')) {
        if (document.querySelector('dialog.dialogify[open]')) return;
        closeDialog();
      }
    });

    async function loadNoticeIntoDialog(urlStr, fallbackTitle, options = {}) {
      const reqId = ++activeRequestId;
      openDialog(urlStr, fallbackTitle);

      let hash = '';
      let fetchUrl = urlStr;
      try {
        const u = new URL(urlStr, location.href);
        hash = u.hash || '';
        u.hash = '';
        fetchUrl = u.toString();
      } catch (_) {}

      try {
        const res = await fetch(fetchUrl, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        if (reqId !== activeRequestId) return;

        const doc = new DOMParser().parseFromString(html, 'text/html');
        const posts = Array.from(doc.querySelectorAll('section.c-section[id^="post_"]'));

        if (posts.length === 0) {
          bodyEl.innerHTML = `<div class="bb-notice-dialog-loading">找不到對應的文章樓層，請點右上角「新分頁開啟 ↗」查看。</div>`;
          return;
        }

        // For C.php (multi-post page), show the latest 5 posts to keep the dialog snappy
        const isCoPage = /\/Co\.php/i.test(fetchUrl);
        const postsToShow = isCoPage ? posts : posts.slice(-5);
        bodyEl.classList.toggle('bb-multi-post', postsToShow.length > 1);

        const firstTitle = postsToShow[0]?.querySelector('.c-post__header__title')?.textContent?.trim();
        if (firstTitle) titleEl.textContent = firstTitle;

        const frag = document.createDocumentFragment();
        for (const post of postsToShow) {
          const imported = document.importNode(post, true);
          // Eagerly resolve lazy images & embedded iframes (e.g. YouTube) inside the dialog
          imported.querySelectorAll('img.lazyload[data-src], iframe.lazyload[data-src]').forEach((el) => {
            el.src = el.getAttribute('data-src');
            el.classList.remove('lazyload');
            el.classList.add('lazyloaded');
          });
          renderTwitterPost(imported, {
            layout: 'split',
            fallbackFloorHref: fetchUrl,
            openInNewTab: true
          });
          frag.appendChild(imported);
        }

        quarantineConflictingBackgroundPosts(postsToShow.map((p) => p.id).filter(Boolean));
        bodyEl.innerHTML = '';
        bodyEl.appendChild(frag);
        bodyEl.scrollTop = 0;

        // Hydrate comments, stickers, tippy menus, and comment input via page-bridge.js
        window.dispatchEvent(
          new CustomEvent('bb:hydrate-posts', {
            detail: { containerSelector: '.bb-notice-dialog-body' }
          })
        );
        watchDialogCommentsForSync();

        // Scroll to & highlight the target comment inside the right pane if URL had a hash,
        // or keep the comments pane pinned to the bottom for "有了新的留言" notifications
        // across async commentFormatter DOM updates and late-loading sticker/image assets.
        const pinCommentsToBottom = () => {
          const lists = bodyEl.querySelectorAll('.bb-x-right [id^="Commendlist_"]');
          lists.forEach((list) => {
            let stopped = false;
            let stopTimer = null;
            let resizeObserver = null;
            let mutationObserver = null;

            const stop = () => {
              if (stopped) return;
              stopped = true;
              if (stopTimer) clearTimeout(stopTimer);
              if (resizeObserver) resizeObserver.disconnect();
              if (mutationObserver) mutationObserver.disconnect();
              list.removeEventListener('wheel', stop);
              list.removeEventListener('pointerdown', stop);
              list.removeEventListener('touchstart', stop);
            };

            const snapBottom = () => {
              if (stopped || reqId !== activeRequestId || !list.isConnected) {
                stop();
                return;
              }
              list.scrollTop = list.scrollHeight;
            };

            const watchImagesIn = (root) => {
              if (!root || !root.querySelectorAll) return;
              const imgs = root.tagName === 'IMG' ? [root] : Array.from(root.querySelectorAll('img'));
              imgs.forEach((img) => {
                if (img._bbBottomSnapBound) return;
                img._bbBottomSnapBound = true;
                if (resizeObserver) resizeObserver.observe(img);
                if (!img.complete) {
                  img.addEventListener('load', snapBottom, { once: true });
                  img.addEventListener('error', snapBottom, { once: true });
                }
              });
            };

            list.addEventListener('wheel', stop, { once: true, passive: true });
            list.addEventListener('pointerdown', stop, { once: true, passive: true });
            list.addEventListener('touchstart', stop, { once: true, passive: true });

            if (typeof ResizeObserver === 'function') {
              resizeObserver = new ResizeObserver(snapBottom);
              resizeObserver.observe(list);
              list.querySelectorAll(':scope > .c-reply__item').forEach((item) => {
                resizeObserver.observe(item);
              });
            }

            if (typeof MutationObserver === 'function') {
              mutationObserver = new MutationObserver((mutations) => {
                for (const m of mutations) {
                  m.addedNodes.forEach((node) => {
                    if (node.nodeType !== 1) return;
                    if (resizeObserver && node.classList?.contains('c-reply__item')) {
                      resizeObserver.observe(node);
                    }
                    watchImagesIn(node);
                  });
                }
                snapBottom();
              });
              mutationObserver.observe(list, { childList: true, subtree: true });
            }

            watchImagesIn(list);
            snapBottom();
            requestAnimationFrame(snapBottom);
            setTimeout(snapBottom, 150);
            setTimeout(snapBottom, 450);
            setTimeout(snapBottom, 1000);
            stopTimer = setTimeout(stop, 5000);
          });
        };

        requestAnimationFrame(() => {
          if (reqId !== activeRequestId) return;
          if (options.forceScrollBottom) {
            pinCommentsToBottom();
            return;
          }

          let targetEl = null;
          let isCommentHash = false;
          if (hash) {
            const commentMatch = hash.match(/^#comment(\d+)$/i);
            isCommentHash = Boolean(commentMatch);
            if (commentMatch) {
              targetEl = bodyEl.querySelector(`#Commendcontent_${commentMatch[1]}`);
            } else {
              try {
                targetEl = bodyEl.querySelector(hash);
              } catch (_) {}
            }
          }

          if (targetEl) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (isCommentHash) {
              targetEl.classList.add('bb-comment-highlight');
            }
          } else if (options.scrollCommentsToBottom) {
            pinCommentsToBottom();
          }
        });
      } catch (err) {
        if (reqId !== activeRequestId) return;
        bodyEl.innerHTML = `<div class="bb-notice-dialog-loading">載入失敗（${err?.message || '網路錯誤'}），請點右上角「新分頁開啟 ↗」查看。</div>`;
      }
    }

    // Intercept left-clicks on single-floor Co.php links inside .notice-popover;
    // keep multi-post C.php links ("在 ... 中有了新的回應") opening in a new tab natively.
    noticePopover.addEventListener('click', (e) => {
      if (!noticePreviewEnabled) return;
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const link = e.target.closest('a.member-service__content');
      if (!link) return;

      const href = link.getAttribute('href');
      if (!href) return;

      let parsed;
      try {
        parsed = new URL(href, location.href);
      } catch (_) {
        return;
      }

      if (parsed.origin !== 'https://forum.gamer.com.tw' || !/^\/Co\.php$/i.test(parsed.pathname)) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      // Keep .notice-popover open in the background so user can continue browsing notifications
      const fullNoticeMsg =
        link.querySelector('.member-service__msg')?.textContent?.trim() ||
        link.textContent?.trim() ||
        '';
      const fallbackTitle = fullNoticeMsg.slice(0, 60) || '通知內容';
      const isGroupedNewComment = /有了新的留言/.test(fullNoticeMsg);
      const isNewCommentNotice = /留言/.test(fullNoticeMsg);
      loadNoticeIntoDialog(parsed.toString(), fallbackTitle, {
        forceScrollBottom: isGroupedNewComment,
        scrollCommentsToBottom: isNewCommentNotice || !parsed.hash
      });
    });
  }

  function initUnreadNotificationWall() {
    if (document.querySelector('.bb-unread-wall-pill')) return;

    function buildWallSkeletonHTML() {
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

    function makeWallStashedId(id, prefix = '__bb_bg_') {
      const idx = id.indexOf('_');
      if (idx !== -1) {
        return `${id.slice(0, idx + 1)}${prefix}${id.slice(idx + 1)}`;
      }
      return `${prefix}${id}`;
    }

    function escapeWallSelectorId(id) {
      return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/([^\w-])/g, '\\$1');
    }

    const NOTIFICATION_API_URL = 'https://api.gamer.com.tw/common/v1/navigation_notification.php?type=0';
    const ALL_NOTICES_URL = 'https://home.gamer.com.tw/notifylist.php?t=A';
    const ALLOWED_SWITCH_META = {
      ForumComment: { label: '新留言', tone: 'comment' },
      ForumCommentReply: { label: '回覆留言', tone: 'reply' },
      ForumCommentTag: { label: '提及你', tone: 'tag' },
      ForumGp: { label: '獲得推', tone: 'gp' },
      ForumCommentGp: { label: '留言獲推', tone: 'comment-gp' }
    };

    // 1. Floating trigger pill (mirrors .bb-watch-new-pill language, top-right)
    const pillBtn = document.createElement('button');
    pillBtn.type = 'button';
    pillBtn.className = 'bb-unread-wall-pill';
    pillBtn.setAttribute('aria-label', '開啟未讀通知動態牆');
    pillBtn.innerHTML = `
      <span class="bb-unread-wall-pill-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
        </svg>
      </span>
      <span class="bb-unread-wall-pill-text"></span>
      <span class="bb-unread-wall-pill-dismiss" role="button" tabindex="0" title="收起" aria-label="收起最近通知">✕</span>
    `;
    document.body.appendChild(pillBtn);
    const pillTextEl = pillBtn.querySelector('.bb-unread-wall-pill-text');
    const pillDismissEl = pillBtn.querySelector('.bb-unread-wall-pill-dismiss');

    // 2. Wall backdrop & stage
    const backdrop = document.createElement('div');
    backdrop.className = 'bb-notice-dialog-backdrop bb-notice-wall-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', '未讀通知動態牆');
    backdrop.innerHTML = `
      <div class="bb-notice-wall-stage">
        <button type="button" class="bb-wall-edge-btn bb-wall-edge-btn--prev" aria-label="切換上一則通知">↑ 點擊切換上一則通知</button>
        <div class="bb-wall-overscroll bb-wall-overscroll--top" aria-live="polite">
          <span class="bb-wall-overscroll-label">已經是最上方</span>
        </div>
        <div class="bb-notice-wall-track"></div>
        <div class="bb-wall-overscroll bb-wall-overscroll--bottom" aria-live="polite">
          <span class="bb-wall-overscroll-label">已經到底了</span>
        </div>
        <button type="button" class="bb-wall-edge-btn bb-wall-edge-btn--next" aria-label="切換下一則通知">↓ 點擊切換下一則通知</button>
      </div>
    `;
    document.body.appendChild(backdrop);
    attachModalWheelLock(backdrop);

    const stageEl = backdrop.querySelector('.bb-notice-wall-stage');
    const trackEl = backdrop.querySelector('.bb-notice-wall-track');
    const prevEdgeBtn = backdrop.querySelector('.bb-wall-edge-btn--prev');
    const nextEdgeBtn = backdrop.querySelector('.bb-wall-edge-btn--next');
    const topOverscrollEl = backdrop.querySelector('.bb-wall-overscroll--top');
    const bottomOverscrollEl = backdrop.querySelector('.bb-wall-overscroll--bottom');

    prevEdgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      goToIndex(activeIndex - 1);
    });
    nextEdgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      goToIndex(activeIndex + 1);
    });

    const WALL_CACHE_KEY = 'bb_unread_wall_cache_v1';
    const WALL_CACHE_MAX_ITEMS = 10;
    const wallSyncChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('bb-unread-wall-sync') : null;
    let wallOpen = false;
    let wallSessionId = 0;
    let items = [];
    let slots = [];
    let activeIndex = 0;
    let consumedBadgeSignature = null;
    let cachedWallItems = [];
    let cachedLastIndex = 0;
    let cachedDismissed = false;
    let topOverscrollTimer = null;
    let bottomOverscrollTimer = null;
    let lastWheelSwitchAt = 0;
    const quarantinedBgPosts = [];

    function saveWallCache() {
      try {
        if (cachedWallItems.length === 0 || cachedDismissed) {
          sessionStorage.removeItem(WALL_CACHE_KEY);
          return;
        }
        sessionStorage.setItem(
          WALL_CACHE_KEY,
          JSON.stringify({ items: cachedWallItems, lastIndex: cachedLastIndex })
        );
      } catch (_) {}
    }

    function loadWallCache() {
      try {
        const raw = sessionStorage.getItem(WALL_CACHE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
          cachedWallItems = parsed.items;
          cachedLastIndex = Math.max(0, Math.min(cachedWallItems.length - 1, Number(parsed.lastIndex) || 0));
          cachedDismissed = false;
        }
      } catch (_) {}
    }
    loadWallCache();

    // --- Unread badge observer (zero polling) ---
    function findUnreadBadge() {
      return document.querySelector('.main-nav .tool__icon.icon-notice ~ .notification-badge');
    }

    function readUnreadBadgeState() {
      const badge = findUnreadBadge();
      if (!badge) return { hasUnread: false, countText: '', signature: '' };
      if (badge.hidden || badge.style.display === 'none') {
        return { hasUnread: false, countText: '', signature: '' };
      }
      const cs = getComputedStyle(badge);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) {
        return { hasUnread: false, countText: '', signature: '' };
      }
      const raw = (badge.textContent || badge.getAttribute('value') || '').trim();
      const match = raw.match(/^(\d+)(\+?)$/);
      if (!match) return { hasUnread: false, countText: '', signature: '' };
      const num = parseInt(match[1], 10);
      if (!Number.isFinite(num) || num <= 0) {
        return { hasUnread: false, countText: '', signature: '' };
      }
      const countText = `${num}${match[2]}`;
      return { hasUnread: true, countText, signature: countText };
    }

    function hasFreshUnreadToFetch() {
      const state = readUnreadBadgeState();
      return state.hasUnread && (consumedBadgeSignature === null || consumedBadgeSignature !== state.signature);
    }

    function syncPillVisibility({ resetConsumed = false } = {}) {
      const state = readUnreadBadgeState();
      if (!state.hasUnread) {
        consumedBadgeSignature = null;
      } else if (resetConsumed) {
        consumedBadgeSignature = null;
        cachedDismissed = false;
      }

      if (state.hasUnread && (consumedBadgeSignature === null || consumedBadgeSignature !== state.signature)) {
        pillBtn.classList.remove('bb-unread-wall-pill--recent');
        pillTextEl.textContent = `有 ${state.countText} 則未讀通知`;
        pillBtn.setAttribute('aria-label', `開啟未讀通知動態牆（有 ${state.countText} 則未讀通知）`);
        pillBtn.classList.toggle('bb-visible', !wallOpen);
        return;
      }

      if (cachedWallItems.length > 0 && !cachedDismissed) {
        pillBtn.classList.add('bb-unread-wall-pill--recent');
        pillTextEl.textContent = `最近通知 (${cachedLastIndex + 1}/${cachedWallItems.length})`;
        pillBtn.setAttribute('aria-label', `重新開啟最近通知（第 ${cachedLastIndex + 1} / ${cachedWallItems.length} 則）`);
        pillBtn.classList.toggle('bb-visible', !wallOpen);
        return;
      }

      pillBtn.classList.remove('bb-visible', 'bb-unread-wall-pill--recent');
    }

    let badgeObserver = null;
    let observedBadgeEl = null;

    function attachBadgeObserver() {
      const badge = findUnreadBadge();
      if (badge && badge !== observedBadgeEl) {
        if (badgeObserver) badgeObserver.disconnect();
        observedBadgeEl = badge;
        badgeObserver = new MutationObserver(() => {
          syncPillVisibility({ resetConsumed: true });
        });
        badgeObserver.observe(badge, {
          attributes: true,
          attributeFilter: ['style', 'class', 'value', 'hidden'],
          childList: true,
          characterData: true,
          subtree: true
        });
        if (badge.parentElement) {
          badgeObserver.observe(badge.parentElement, { childList: true });
        }
      }
      syncPillVisibility();
    }

    function mergeIntoRecentCache(newItems, { resetDismissed = true } = {}) {
      if (!Array.isArray(newItems) || newItems.length === 0) return cachedWallItems;
      const byKey = new Map();
      for (const item of newItems) {
        if (item?.key && !byKey.has(item.key)) {
          byKey.set(item.key, item);
        }
      }
      for (const oldItem of cachedWallItems) {
        if (oldItem?.key && !byKey.has(oldItem.key)) {
          byKey.set(oldItem.key, oldItem);
        }
      }
      cachedWallItems = Array.from(byKey.values()).slice(0, WALL_CACHE_MAX_ITEMS);
      cachedLastIndex = 0;
      if (resetDismissed) {
        cachedDismissed = false;
      }
      saveWallCache();
      if (wallSyncChannel) {
        try {
          wallSyncChannel.postMessage({ type: 'wall-synced', items: cachedWallItems });
        } catch (_) {}
      }
      return cachedWallItems;
    }

    if (wallSyncChannel) {
      wallSyncChannel.addEventListener('message', (event) => {
        const msg = event?.data;
        if (!msg || msg.type !== 'wall-synced') return;
        if (Array.isArray(msg.items) && msg.items.length > 0) {
          cachedWallItems = msg.items.slice(0, WALL_CACHE_MAX_ITEMS);
          cachedLastIndex = 0;
          saveWallCache();
        }
        window.dispatchEvent(new CustomEvent('bb:clear-notice-badge', { detail: { broadcast: false } }));
        syncPillVisibility();
      });
    }

    function inferSwitchNameFromNativeItem(li, url, msgText) {
      const btnName = li.querySelector('button[data-notification-name]')?.getAttribute('data-notification-name');
      if (btnName && Object.prototype.hasOwnProperty.call(ALLOWED_SWITCH_META, btnName)) {
        return btnName;
      }
      if (/回覆了你的留言|回覆.*留言/.test(msgText)) return 'ForumCommentReply';
      if (/提到了你|提及|標記/.test(msgText)) return 'ForumCommentTag';
      if (/推了.*留言|留言.*推/.test(msgText)) return 'ForumCommentGp';
      if (/獲得.*推/.test(msgText)) return 'ForumGp';
      if (/留言/.test(msgText) || /#comment\d+|#Commendlist_/i.test(url)) return 'ForumComment';
      return '';
    }

    function syncCacheFromNativeNotificationTab() {
      const listEl = document.querySelector('#notificationTab ul');
      if (!listEl) return;
      const liNodes = Array.from(listEl.querySelectorAll(':scope > li.member-service__item')).slice(0, 15);
      if (liNodes.length === 0) return;

      const rawFromDom = [];
      let hasNewDomItem = false;
      for (const li of liNodes) {
        const link = li.querySelector('a.member-service__content[href]');
        const url = link?.getAttribute('href') || '';
        if (!url) continue;
        const msgText = (li.querySelector('.member-service__msg')?.textContent || '').replace(/\s+/g, ' ').trim();
        const dateText = (li.querySelector('.member-service__time')?.textContent || '').trim();
        const switchName = inferSwitchNameFromNativeItem(li, url, msgText);
        if (!switchName) continue;
        const isNew = li.classList.contains('new-message');
        if (isNew) hasNewDomItem = true;
        rawFromDom.push({
          new: isNew,
          url,
          message: msgText,
          date: dateText,
          switch: { name: switchName }
        });
      }

      const parsed = parseAndMergeNotifications(rawFromDom, { onlyNew: false });
      if (parsed.length === 0) return;

      const prevTopKey = cachedWallItems[0]?.key || '';
      const nextItems = parsed.slice(0, WALL_CACHE_MAX_ITEMS);
      const changed =
        nextItems.length !== cachedWallItems.length ||
        nextItems[0]?.key !== prevTopKey ||
        nextItems[0]?.latestDate !== cachedWallItems[0]?.latestDate;

      if (!changed) return;

      // Keep recent cache synced with native dropdown's newest items
      cachedWallItems = nextItems;
      cachedLastIndex = 0;
      if (hasNewDomItem) {
        cachedDismissed = false;
      }
      saveWallCache();
      syncPillVisibility();
    }

    let noticeTabObserver = null;
    let observedNoticeTabEl = null;

    function attachNativeNoticeTabObserver() {
      const tabEl = document.querySelector('#notificationTab');
      if (tabEl && tabEl !== observedNoticeTabEl) {
        if (noticeTabObserver) noticeTabObserver.disconnect();
        observedNoticeTabEl = tabEl;
        noticeTabObserver = new MutationObserver(() => {
          syncCacheFromNativeNotificationTab();
        });
        noticeTabObserver.observe(tabEl, { childList: true, subtree: true });
        syncCacheFromNativeNotificationTab();
      }
    }

    attachBadgeObserver();
    attachNativeNoticeTabObserver();
    const navEl = document.querySelector('.main-nav');
    if (navEl) {
      const navObserver = new MutationObserver(() => {
        if (!observedBadgeEl || !observedBadgeEl.isConnected) {
          attachBadgeObserver();
        }
        if (!observedNoticeTabEl || !observedNoticeTabEl.isConnected) {
          attachNativeNoticeTabObserver();
        }
      });
      navObserver.observe(navEl, { childList: true, subtree: true });
    }

    // --- API parsing & (bsn, sn) deduplication ---
    function stripHtmlToText(htmlStr) {
      if (!htmlStr || typeof htmlStr !== 'string') return '';
      const tmp = document.createElement('div');
      tmp.innerHTML = htmlStr;
      return (tmp.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function extractNotificationList(payload) {
      if (Array.isArray(payload)) return payload;
      if (Array.isArray(payload?.data?.list)) return payload.data.list;
      if (Array.isArray(payload?.data)) return payload.data;
      if (Array.isArray(payload?.list)) return payload.list;
      return [];
    }

    function parseAndMergeNotifications(rawList, { onlyNew = true } = {}) {
      const byFloorKey = new Map();

      for (const item of rawList) {
        if (!item || (onlyNew && item.new !== true)) continue;
        const switchName = item?.switch?.name;
        if (!switchName || !Object.prototype.hasOwnProperty.call(ALLOWED_SWITCH_META, switchName)) {
          continue;
        }
        if (!item.url || typeof item.url !== 'string') continue;

        let parsed;
        try {
          parsed = new URL(item.url, 'https://forum.gamer.com.tw/');
        } catch (_) {
          continue;
        }
        if (parsed.origin !== 'https://forum.gamer.com.tw' || !/^\/Co\.php$/i.test(parsed.pathname)) {
          continue;
        }

        const bsn = parsed.searchParams.get('bsn');
        const sn = parsed.searchParams.get('sn');
        if (!bsn || !sn) continue;

        const floorKey = `${bsn}:${sn}`;
        const hash = parsed.hash || '';
        const commentMatch = hash.match(/^#comment(\d+)$/i);
        const commentId = commentMatch ? commentMatch[1] : null;
        const messageText = stripHtmlToText(item.message || '');

        const eventObj = {
          type: switchName,
          meta: ALLOWED_SWITCH_META[switchName],
          message: messageText,
          date: typeof item.date === 'string' ? item.date.trim() : '',
          image: typeof item.image === 'string' ? item.image : '',
          notificationKey: item.notificationKey || '',
          url: parsed.toString(),
          commentId
        };

        let group = byFloorKey.get(floorKey);
        if (!group) {
          group = {
            key: floorKey,
            bsn,
            sn,
            fetchUrl: `https://forum.gamer.com.tw/Co.php?bsn=${encodeURIComponent(bsn)}&sn=${encodeURIComponent(sn)}`,
            openUrl: parsed.toString(),
            events: [],
            highlightCommentIds: [],
            hasGroupedNewComment: false,
            latestDate: eventObj.date,
            fallbackTitle: messageText.slice(0, 64) || '未讀通知'
          };
          byFloorKey.set(floorKey, group);
        }

        group.events.push(eventObj);
        if (commentId && !group.highlightCommentIds.includes(commentId)) {
          group.highlightCommentIds.push(commentId);
          if (!/#comment\d+/i.test(group.openUrl)) {
            group.openUrl = parsed.toString();
          }
        }
        if (switchName === 'ForumComment') {
          group.hasGroupedNewComment = true;
        }
      }

      return Array.from(byFloorKey.values());
    }

    // --- DOM ID quarantine for background page & inactive wall slots ---
    function stashSlotIds(slot) {
      if (!slot || slot.idsStashed || !slot.bodyEl) return;
      const stashedIds = [];
      const stashedSnbs = [];
      const prefix = `__bb_w${slot.index}_`;

      for (const el of slot.bodyEl.querySelectorAll('[id]')) {
        const origId = el.id;
        if (!origId) continue;
        stashedIds.push({ el, id: origId });
        el.id = makeWallStashedId(origId, prefix);
      }
      for (const el of slot.bodyEl.querySelectorAll('[data-snb]')) {
        const origSnb = el.getAttribute('data-snb');
        if (origSnb === null) continue;
        stashedSnbs.push({ el, snb: origSnb });
        el.removeAttribute('data-snb');
      }

      slot.stashedIds = stashedIds;
      slot.stashedSnbs = stashedSnbs;
      slot.idsStashed = true;
    }

    function restoreSlotIds(slot) {
      if (!slot || !slot.idsStashed) return;
      if (Array.isArray(slot.stashedIds)) {
        for (const item of slot.stashedIds) {
          item.el.id = item.id;
        }
      }
      if (Array.isArray(slot.stashedSnbs)) {
        for (const item of slot.stashedSnbs) {
          item.el.setAttribute('data-snb', item.snb);
        }
      }
      slot.stashedIds = [];
      slot.stashedSnbs = [];
      slot.idsStashed = false;
    }

    function restoreBackgroundPosts({ syncFromBodyEl = null } = {}) {
      const pendingSyncs = [];

      for (const entry of quarantinedBgPosts) {
        if (entry.observer) {
          entry.observer.disconnect();
          entry.observer = null;
        }
        if (syncFromBodyEl && entry.commentDirty) {
          const dialogPost = syncFromBodyEl.querySelector(`#${escapeWallSelectorId(entry.originalPostId)}`);
          const dialogList = dialogPost?.querySelector('[id^="Commendlist_"]');
          if (dialogList) {
            pendingSyncs.push({
              bgPost: entry.bgPost,
              originalPostId: entry.originalPostId,
              listHtml: dialogList.innerHTML
            });
          }
        }
      }

      while (quarantinedBgPosts.length > 0) {
        const entry = quarantinedBgPosts.pop();
        for (const item of entry.stashedIds) {
          item.el.id = item.id;
        }
        for (const item of entry.stashedSnbs) {
          item.el.setAttribute('data-snb', item.snb);
        }
      }

      if (pendingSyncs.length > 0) {
        const syncedPostIds = [];
        for (const sync of pendingSyncs) {
          const bgList = sync.bgPost.querySelector('[id^="Commendlist_"]');
          if (!bgList) continue;
          bgList.innerHTML = sync.listHtml;

          const bgFooter = sync.bgPost.querySelector('.c-post__footer.c-reply');
          const bgTitle = bgFooter?.querySelector('.bb-x-comments-title');
          if (bgFooter && bgTitle) {
            const visibleCount = bgList.querySelectorAll('.c-reply__item').length;
            const moreBtn = bgFooter.querySelector('.c-reply__head .more-reply');
            const moreHidden = !moreBtn || moreBtn.classList.contains('is-hide') || moreBtn.style.display === 'none';
            const hiddenMatch = !moreHidden ? (moreBtn.textContent || '').match(/(\d+)/) : null;
            const hiddenCount = hiddenMatch ? parseInt(hiddenMatch[1], 10) : 0;
            bgTitle.textContent = `留言 (${visibleCount + hiddenCount})`;
          }
          syncedPostIds.push(sync.originalPostId);
        }

        if (syncedPostIds.length > 0) {
          window.dispatchEvent(new CustomEvent('bb:hydrate-posts', { detail: { postIds: syncedPostIds } }));
        }
      }
    }

    function quarantineBackgroundForSlot(slot) {
      if (!slot || !Array.isArray(slot.postIds) || slot.postIds.length === 0) return;
      const center = document.querySelector('.main-container__center');
      if (!center) return;

      for (const postId of slot.postIds) {
        if (!postId) continue;
        const bgPost = center.querySelector(`section.c-section[id="${escapeWallSelectorId(postId)}"]`);
        if (!bgPost) continue;

        const stashedIds = [];
        for (const el of [bgPost, ...bgPost.querySelectorAll('[id]')]) {
          const origId = el.id;
          if (!origId) continue;
          stashedIds.push({ el, id: origId });
          el.id = makeWallStashedId(origId, '__bb_bg_');
        }

        const stashedSnbs = [];
        for (const el of bgPost.querySelectorAll('[data-snb]')) {
          const origSnb = el.getAttribute('data-snb');
          if (origSnb === null) continue;
          stashedSnbs.push({ el, snb: origSnb });
          el.removeAttribute('data-snb');
        }

        const entry = {
          bgPost,
          originalPostId: postId,
          stashedIds,
          stashedSnbs,
          commentDirty: false,
          observer: null
        };

        const dialogPost = slot.bodyEl?.querySelector(`#${escapeWallSelectorId(postId)}`);
        const dialogList = dialogPost?.querySelector('[id^="Commendlist_"]');
        if (dialogList) {
          const observer = new MutationObserver(() => {
            entry.commentDirty = true;
          });
          observer.observe(dialogList, { childList: true });
          entry.observer = observer;
        }

        quarantinedBgPosts.push(entry);
      }
    }

    // --- Scroll & highlight helpers for active card ---
    function pinSlotCommentsToBottom(slot, sessionId) {
      const lists = slot.bodyEl.querySelectorAll('.bb-x-right [id^="Commendlist_"]');
      lists.forEach((list) => {
        let stopped = false;
        let stopTimer = null;
        let resizeObserver = null;
        let mutationObserver = null;

        const stop = () => {
          if (stopped) return;
          stopped = true;
          if (stopTimer) clearTimeout(stopTimer);
          if (resizeObserver) resizeObserver.disconnect();
          if (mutationObserver) mutationObserver.disconnect();
          list.removeEventListener('wheel', stop);
          list.removeEventListener('pointerdown', stop);
          list.removeEventListener('touchstart', stop);
        };

        const snapBottom = () => {
          if (stopped || sessionId !== wallSessionId || !list.isConnected || activeIndex !== slot.index) {
            stop();
            return;
          }
          list.scrollTop = list.scrollHeight;
        };

        list.addEventListener('wheel', stop, { once: true, passive: true });
        list.addEventListener('pointerdown', stop, { once: true, passive: true });
        list.addEventListener('touchstart', stop, { once: true, passive: true });

        if (typeof ResizeObserver === 'function') {
          resizeObserver = new ResizeObserver(snapBottom);
          resizeObserver.observe(list);
        }
        if (typeof MutationObserver === 'function') {
          mutationObserver = new MutationObserver(snapBottom);
          mutationObserver.observe(list, { childList: true, subtree: true });
        }

        snapBottom();
        requestAnimationFrame(snapBottom);
        setTimeout(snapBottom, 180);
        setTimeout(snapBottom, 500);
        stopTimer = setTimeout(stop, 3500);
      });
    }

    function focusCommentInSlot(slot, commentId) {
      if (!slot?.bodyEl || !commentId) return false;
      const targetEl = slot.bodyEl.querySelector(`#Commendcontent_${escapeWallSelectorId(commentId)}`);
      if (!targetEl) return false;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      targetEl.classList.remove('bb-comment-highlight');
      void targetEl.offsetWidth;
      targetEl.classList.add('bb-comment-highlight');
      return true;
    }

    function activateLoadedSlot(slot, sessionId) {
      if (!slot || slot.state !== 'loaded' || sessionId !== wallSessionId) return;

      // Ensure all other loaded slots have their IDs stashed first
      for (const other of slots) {
        if (other !== slot && other.state === 'loaded') {
          stashSlotIds(other);
        }
      }

      // Restore this slot's IDs and quarantine any conflicting background post
      restoreSlotIds(slot);
      quarantineBackgroundForSlot(slot);

      // Hydrate once when active with clean live IDs
      if (!slot.hydrated) {
        slot.hydrated = true;
        window.dispatchEvent(
          new CustomEvent('bb:hydrate-posts', {
            detail: { containerSelector: `.bb-notice-wall-slot[data-bb-wall-slot="${slot.index}"] .bb-notice-dialog-body` }
          })
        );
      }

      // Highlight target comments or pin to bottom on first activation
      if (!slot.scrollApplied) {
        slot.scrollApplied = true;
        requestAnimationFrame(() => {
          if (sessionId !== wallSessionId || activeIndex !== slot.index) return;
          const commentIds = slot.item.highlightCommentIds || [];
          let scrolledToComment = false;
          for (const cid of commentIds) {
            const el = slot.bodyEl.querySelector(`#Commendcontent_${escapeWallSelectorId(cid)}`);
            if (el) {
              el.classList.add('bb-comment-highlight');
              if (!scrolledToComment) {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                scrolledToComment = true;
              }
            }
          }
          if (!scrolledToComment && slot.item.hasGroupedNewComment) {
            pinSlotCommentsToBottom(slot, sessionId);
          }
        });
      }
    }

    async function ensureSlotLoaded(index, sessionId) {
      const slot = slots[index];
      if (!slot || slot.state === 'loading' || slot.state === 'loaded') return;
      slot.state = 'loading';

      try {
        const res = await fetch(slot.item.fetchUrl, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        if (sessionId !== wallSessionId) return;

        const doc = new DOMParser().parseFromString(html, 'text/html');
        const posts = Array.from(doc.querySelectorAll('section.c-section[id^="post_"]'));
        if (posts.length === 0) {
          slot.state = 'error';
          slot.bodyEl.innerHTML = `<div class="bb-notice-dialog-loading">找不到對應的文章樓層，請點右上角「新分頁開啟 ↗」查看。</div>`;
          return;
        }

        const firstTitle = posts[0]?.querySelector('.c-post__header__title')?.textContent?.trim();
        if (firstTitle && slot.titleEl) {
          slot.titleEl.textContent = firstTitle;
          slot.titleEl.title = firstTitle;
        }

        const frag = document.createDocumentFragment();
        const postIds = [];
        for (const post of posts) {
          const imported = document.importNode(post, true);
          imported.querySelectorAll('img.lazyload[data-src], iframe.lazyload[data-src]').forEach((el) => {
            el.src = el.getAttribute('data-src');
            el.classList.remove('lazyload');
            el.classList.add('lazyloaded');
          });
          renderTwitterPost(imported, {
            layout: 'split',
            fallbackFloorHref: slot.item.fetchUrl,
            openInNewTab: true
          });
          if (imported.id) postIds.push(imported.id);
          frag.appendChild(imported);
        }

        slot.postIds = postIds;
        slot.bodyEl.innerHTML = '';
        slot.bodyEl.appendChild(frag);
        slot.state = 'loaded';
        slot.idsStashed = false;

        if (activeIndex === slot.index && wallOpen && sessionId === wallSessionId) {
          activateLoadedSlot(slot, sessionId);
        } else {
          stashSlotIds(slot);
        }
      } catch (err) {
        if (sessionId !== wallSessionId) return;
        slot.state = 'error';
        slot.bodyEl.innerHTML = `<div class="bb-notice-dialog-loading">載入失敗（${err?.message || '網路錯誤'}），請點右上角「新分頁開啟 ↗」查看。</div>`;
      }
    }

    function clearOverscrollFeedback() {
      if (topOverscrollTimer) {
        clearTimeout(topOverscrollTimer);
        topOverscrollTimer = null;
      }
      if (bottomOverscrollTimer) {
        clearTimeout(bottomOverscrollTimer);
        bottomOverscrollTimer = null;
      }
      topOverscrollEl.classList.remove('bb-overscroll-active');
      bottomOverscrollEl.classList.remove('bb-overscroll-active');
    }

    function triggerOverscroll(edge) {
      if (!wallOpen || slots.length === 0) return;
      const isTop = edge === 'top';
      const el = isTop ? topOverscrollEl : bottomOverscrollEl;
      const otherEl = isTop ? bottomOverscrollEl : topOverscrollEl;

      otherEl.classList.remove('bb-overscroll-active');
      if (isTop && topOverscrollTimer) {
        clearTimeout(topOverscrollTimer);
        topOverscrollTimer = null;
      } else if (!isTop && bottomOverscrollTimer) {
        clearTimeout(bottomOverscrollTimer);
        bottomOverscrollTimer = null;
      }

      el.classList.remove('bb-overscroll-active');
      void el.offsetHeight;
      el.classList.add('bb-overscroll-active');

      const timer = setTimeout(() => {
        el.classList.remove('bb-overscroll-active');
        if (isTop) {
          topOverscrollTimer = null;
        } else {
          bottomOverscrollTimer = null;
        }
      }, 760);

      if (isTop) {
        topOverscrollTimer = timer;
      } else {
        bottomOverscrollTimer = timer;
      }
    }

    function goToIndex(nextIndex, { instant = false } = {}) {
      if (!wallOpen || slots.length === 0) return;
      if (nextIndex < 0) {
        triggerOverscroll('top');
        return;
      }
      if (nextIndex >= slots.length) {
        triggerOverscroll('bottom');
        return;
      }

      const clamped = nextIndex;
      const prevSlot = slots[activeIndex];
      const changed = clamped !== activeIndex;

      if (changed && prevSlot && prevSlot.state === 'loaded') {
        restoreBackgroundPosts({ syncFromBodyEl: prevSlot.bodyEl });
        stashSlotIds(prevSlot);
      }

      activeIndex = clamped;
      cachedLastIndex = activeIndex;
      saveWallCache();
      clearOverscrollFeedback();

      if (instant) {
        trackEl.classList.add('bb-wall-no-anim');
      } else {
        trackEl.classList.remove('bb-wall-no-anim');
      }
      trackEl.style.transform = `translate3d(0, calc(${-activeIndex} * (var(--bb-wall-card-h) + var(--bb-wall-gap))), 0)`;
      if (instant) {
        void trackEl.offsetHeight;
        trackEl.classList.remove('bb-wall-no-anim');
      }

      slots.forEach((slot, idx) => {
        const isActive = idx === activeIndex;
        slot.slotEl.classList.toggle('bb-wall-slot--active', isActive);
        slot.cardEl.classList.toggle('bb-wall-card--active', isActive);
        slot.cardEl.classList.toggle('bb-wall-card--prev', idx === activeIndex - 1);
        slot.cardEl.classList.toggle('bb-wall-card--next', idx === activeIndex + 1);
        slot.slotEl.setAttribute('aria-hidden', isActive ? 'false' : 'true');
      });

      prevEdgeBtn.classList.toggle('bb-visible', activeIndex > 0);
      nextEdgeBtn.classList.toggle('bb-visible', activeIndex < slots.length - 1);

      const sessionId = wallSessionId;
      const currentSlot = slots[activeIndex];
      if (currentSlot.state === 'loaded') {
        activateLoadedSlot(currentSlot, sessionId);
      } else {
        void ensureSlotLoaded(activeIndex, sessionId);
      }

      // Lazy preload only adjacent neighbors (prev & next)
      if (activeIndex - 1 >= 0) void ensureSlotLoaded(activeIndex - 1, sessionId);
      if (activeIndex + 1 < slots.length) void ensureSlotLoaded(activeIndex + 1, sessionId);
    }

    function buildHeaderTagsEl(item, index) {
      const container = document.createElement('div');
      container.className = 'bb-wall-header-tags';
      container.setAttribute('aria-label', '通知類型標籤');

      const MAX_VISIBLE_TAGS = 4;
      const visibleEvents = item.events.slice(0, MAX_VISIBLE_TAGS);
      const hiddenEvents = item.events.slice(MAX_VISIBLE_TAGS);

      for (const ev of visibleEvents) {
        const isJumpable = Boolean(ev.commentId);
        const tag = document.createElement(isJumpable ? 'button' : 'span');
        if (isJumpable) tag.type = 'button';
        tag.className = `bb-wall-header-tag bb-wall-tone-${ev.meta.tone}${isJumpable ? ' bb-wall-header-tag--jump' : ''}`;
        tag.textContent = ev.meta.label;
        tag.title = ev.date ? `${ev.message || ev.meta.label}（${ev.date}）` : (ev.message || ev.meta.label);

        if (isJumpable) {
          tag.addEventListener('click', (e) => {
            e.stopPropagation();
            const targetSlot = slots[index];
            if (targetSlot && activeIndex === index) {
              focusCommentInSlot(targetSlot, ev.commentId);
            }
          });
        }
        container.appendChild(tag);
      }

      if (hiddenEvents.length > 0) {
        const moreTag = document.createElement('span');
        moreTag.className = 'bb-wall-header-tag bb-wall-tone-more';
        moreTag.textContent = `+${hiddenEvents.length}`;
        moreTag.title = hiddenEvents.map((e) => `[${e.meta.label}] ${e.message}`).join('\n');
        container.appendChild(moreTag);
      }

      return container;
    }

    function renderWallCards(mergedItems, { initialIndex = 0 } = {}) {
      items = mergedItems;
      slots = [];
      activeIndex = 0;
      trackEl.innerHTML = '';

      const total = mergedItems.length;
      const frag = document.createDocumentFragment();

      mergedItems.forEach((item, idx) => {
        const slotEl = document.createElement('div');
        slotEl.className = 'bb-notice-wall-slot';
        slotEl.dataset.bbWallSlot = String(idx);

        // Preserve exact .bb-notice-dialog-card size & structure; place tags after title & counter left of open-link
        const cardEl = document.createElement('div');
        cardEl.className = 'bb-notice-dialog-card bb-wall-card';
        cardEl.innerHTML = `
          <div class="bb-notice-dialog-header">
            <div class="bb-wall-header-main">
              <div class="bb-notice-dialog-title"></div>
            </div>
            <div class="bb-notice-dialog-actions">
              <span class="bb-wall-header-counter">${idx + 1} / ${total}</span>
              <a class="bb-notice-dialog-ext" target="_blank" rel="noopener">新分頁開啟 ↗</a>
              <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
            </div>
          </div>
          <div class="bb-notice-dialog-body">${buildWallSkeletonHTML()}</div>
          <button type="button" class="bb-wall-peek-cover" aria-label="切換至此通知卡片"></button>
        `;

        const headerMainEl = cardEl.querySelector('.bb-wall-header-main');
        headerMainEl.appendChild(buildHeaderTagsEl(item, idx));

        const titleEl = cardEl.querySelector('.bb-notice-dialog-title');
        titleEl.textContent = item.fallbackTitle;
        titleEl.title = item.fallbackTitle;

        const extLinkEl = cardEl.querySelector('.bb-notice-dialog-ext');
        extLinkEl.href = item.openUrl;

        const closeBtn = cardEl.querySelector('.bb-modal-close');
        const peekCover = cardEl.querySelector('.bb-wall-peek-cover');
        const bodyEl = cardEl.querySelector('.bb-notice-dialog-body');

        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeWall();
        });
        peekCover.addEventListener('click', (e) => {
          e.stopPropagation();
          goToIndex(idx);
        });

        slotEl.appendChild(cardEl);
        frag.appendChild(slotEl);

        slots.push({
          index: idx,
          item,
          slotEl,
          cardEl,
          titleEl,
          bodyEl,
          state: 'idle',
          postIds: [],
          stashedIds: [],
          stashedSnbs: [],
          idsStashed: false,
          hydrated: false,
          scrollApplied: false
        });
      });

      trackEl.appendChild(frag);
      const startIdx = Math.max(0, Math.min(total - 1, initialIndex));
      goToIndex(startIdx, { instant: true });
    }

    function renderStatusCard({ title, message, subtext, showRetry = false }) {
      items = [];
      slots = [];
      activeIndex = 0;
      trackEl.classList.add('bb-wall-no-anim');
      trackEl.style.transform = 'translate3d(0, 0, 0)';
      prevEdgeBtn.classList.remove('bb-visible');
      nextEdgeBtn.classList.remove('bb-visible');
      clearOverscrollFeedback();

      trackEl.innerHTML = `
        <div class="bb-notice-wall-slot">
          <div class="bb-notice-dialog-card bb-wall-card bb-wall-card--active bb-wall-card--status">
            <div class="bb-notice-dialog-header">
              <div class="bb-notice-dialog-title"></div>
              <div class="bb-notice-dialog-actions">
                <a class="bb-notice-dialog-ext" href="${ALL_NOTICES_URL}" target="_blank" rel="noopener">查看全部通知 ↗</a>
                <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
              </div>
            </div>
            <div class="bb-notice-dialog-body bb-wall-status-body">
              <div class="bb-wall-status-box">
                <div class="bb-wall-status-icon" aria-hidden="true">🔔</div>
                <div class="bb-wall-status-msg"></div>
                <div class="bb-wall-status-sub"></div>
                <div class="bb-wall-status-actions">
                  ${showRetry ? '<button type="button" class="bb-wall-status-btn bb-wall-retry-btn">重新整理</button>' : ''}
                  <a class="bb-wall-status-btn bb-wall-status-btn--primary" href="${ALL_NOTICES_URL}" target="_blank" rel="noopener">前往查看全部通知 ↗</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;

      trackEl.querySelector('.bb-notice-dialog-title').textContent = title;
      trackEl.querySelector('.bb-wall-status-msg').textContent = message;
      trackEl.querySelector('.bb-wall-status-sub').textContent = subtext;
      trackEl.querySelector('.bb-modal-close')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeWall();
      });
      trackEl.querySelector('.bb-wall-retry-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        void openWall({ forceFetch: true });
      });
    }

    function renderInitialLoadingCard() {
      items = [];
      slots = [];
      activeIndex = 0;
      trackEl.classList.add('bb-wall-no-anim');
      trackEl.style.transform = 'translate3d(0, 0, 0)';
      prevEdgeBtn.classList.remove('bb-visible');
      nextEdgeBtn.classList.remove('bb-visible');
      clearOverscrollFeedback();

      trackEl.innerHTML = `
        <div class="bb-notice-wall-slot">
          <div class="bb-notice-dialog-card bb-wall-card bb-wall-card--active">
            <div class="bb-notice-dialog-header">
              <div class="bb-notice-dialog-title">載入未讀通知中…</div>
              <div class="bb-notice-dialog-actions">
                <a class="bb-notice-dialog-ext" href="${ALL_NOTICES_URL}" target="_blank" rel="noopener">查看全部通知 ↗</a>
                <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
              </div>
            </div>
            <div class="bb-notice-dialog-body">${buildWallSkeletonHTML()}</div>
          </div>
        </div>
      `;
      trackEl.querySelector('.bb-modal-close')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeWall();
      });
    }

    function closeWall() {
      if (!wallOpen) return;
      const activeSlot = slots[activeIndex];
      restoreBackgroundPosts({
        syncFromBodyEl: activeSlot && activeSlot.state === 'loaded' ? activeSlot.bodyEl : null
      });
      wallSessionId++;
      wallOpen = false;
      backdrop.classList.remove('bb-open');
      prevEdgeBtn.classList.remove('bb-visible');
      nextEdgeBtn.classList.remove('bb-visible');
      clearOverscrollFeedback();
      trackEl.innerHTML = '';
      items = [];
      slots = [];
      activeIndex = 0;
      syncPillVisibility();
    }

    async function openWall({ forceFetch = false } = {}) {
      // Close single-floor notice preview dialog if open
      const singleDialogClose = document.querySelector(
        '.bb-notice-dialog-backdrop.bb-open:not(.bb-notice-wall-backdrop) .bb-modal-close'
      );
      if (singleDialogClose) singleDialogClose.click();

      const useCachedResume = !forceFetch && !hasFreshUnreadToFetch() && cachedWallItems.length > 0 && !cachedDismissed;
      const badgeState = readUnreadBadgeState();
      const sessionId = ++wallSessionId;
      wallOpen = true;
      pillBtn.classList.remove('bb-visible');
      backdrop.classList.add('bb-open');

      if (useCachedResume) {
        renderWallCards(cachedWallItems, { initialIndex: cachedLastIndex });
        return;
      }

      renderInitialLoadingCard();

      try {
        const res = await fetch(NOTIFICATION_API_URL, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json();
        if (sessionId !== wallSessionId || !wallOpen) return;

        // API call marks Bahamut's server-side unread bell as read; immediately sync native red badge + tab title/favicon
        if (badgeState.hasUnread) {
          consumedBadgeSignature = badgeState.signature;
        }
        window.dispatchEvent(new CustomEvent('bb:clear-notice-badge', { detail: { broadcast: true } }));

        const rawList = extractNotificationList(payload);
        const merged = parseAndMergeNotifications(rawList);

        if (merged.length === 0) {
          renderStatusCard({
            title: '未讀通知動態牆',
            message: '目前沒有未讀的單樓留言／推文通知',
            subtext: '其他類型通知（如文章新回應、投票結束、站內信或登入紀錄）可前往巴哈通知中心查看。'
          });
          return;
        }

        const combined = mergeIntoRecentCache(merged, { resetDismissed: true });
        renderWallCards(combined, { initialIndex: 0 });
      } catch (err) {
        if (sessionId !== wallSessionId || !wallOpen) return;
        renderStatusCard({
          title: '未讀通知動態牆',
          message: `無法載入未讀通知（${err?.message || '網路錯誤'}）`,
          subtext: '請確認目前為已登入狀態，或稍後重試。',
          showRetry: true
        });
      }
    }

    // --- Event bindings ---
    pillDismissEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      cachedDismissed = true;
      saveWallCache();
      syncPillVisibility();
    });

    pillDismissEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        cachedDismissed = true;
        saveWallCache();
        syncPillVisibility();
      }
    });

    pillBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void openWall();
    });

    function classifyBackdropZone(clientX, clientY) {
      const activeCard = slots[activeIndex]?.cardEl || trackEl.querySelector('.bb-wall-card--active');
      if (!activeCard) return 'side';
      const rect = activeCard.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right) return 'side';
      if (clientY < rect.top) return 'top';
      if (clientY > rect.bottom) return 'bottom';
      return 'card';
    }

    let mousedownOutsideZone = null;
    backdrop.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (e.target.closest('.bb-notice-dialog-card, .bb-wall-edge-btn')) {
        mousedownOutsideZone = null;
        return;
      }
      mousedownOutsideZone = classifyBackdropZone(e.clientX, e.clientY);
    });

    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      const startZone = mousedownOutsideZone;
      mousedownOutsideZone = null;
      if (!startZone || e.target.closest('.bb-notice-dialog-card, .bb-wall-edge-btn')) {
        return;
      }
      const endZone = classifyBackdropZone(e.clientX, e.clientY);
      if (startZone === 'side' && endZone === 'side') {
        closeWall();
        return;
      }
      if (slots.length === 0) return;
      if (startZone === 'top' && endZone === 'top') {
        goToIndex(activeIndex - 1);
      } else if (startZone === 'bottom' && endZone === 'bottom') {
        goToIndex(activeIndex + 1);
      }
    });

    backdrop.addEventListener(
      'wheel',
      (e) => {
        if (!wallOpen || slots.length === 0) return;
        if (e.target.closest('.bb-wall-card--active')) return;
        if (Math.abs(e.deltaY) < 4) return;
        e.preventDefault();
        const now = Date.now();
        if (now - lastWheelSwitchAt < 260) return;
        lastWheelSwitchAt = now;
        if (e.deltaY > 0) {
          goToIndex(activeIndex + 1);
        } else {
          goToIndex(activeIndex - 1);
        }
      },
      { passive: false }
    );

    document.addEventListener('keydown', (e) => {
      if (!wallOpen) return;
      if (e.key === 'Escape') {
        if (document.querySelector('dialog.dialogify[open]')) return;
        e.preventDefault();
        closeWall();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const activeEl = document.activeElement;
        if (
          activeEl &&
          (activeEl.tagName === 'TEXTAREA' ||
            activeEl.tagName === 'INPUT' ||
            activeEl.isContentEditable)
        ) {
          return;
        }
        if (slots.length > 0) {
          e.preventDefault();
          goToIndex(e.key === 'ArrowDown' ? activeIndex + 1 : activeIndex - 1);
        }
      }
    });
  }

  function pinElementToTop(target, targetTop, maxDurationMs = 6000) {
    if (!target) return;
    if (typeof activePinStop === 'function') {
      activePinStop();
    }

    let stopped = false;
    let stopTimer = null;
    let resizeObserver = null;

    const stopTracking = () => {
      if (stopped) return;
      stopped = true;
      if (activePinStop === stopTracking) {
        activePinStop = null;
      }
      if (stopTimer) clearTimeout(stopTimer);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('wheel', stopTracking);
      window.removeEventListener('touchstart', stopTracking);
      window.removeEventListener('pointerdown', stopTracking);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('load', onWindowLoad);
    };
    activePinStop = stopTracking;

    const onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) {
        stopTracking();
      }
    };

    const align = () => {
      if (stopped || !target.isConnected) return;
      const rect = target.getBoundingClientRect();
      const delta = rect.top - targetTop;
      if (Math.abs(delta) > 1) {
        window.scrollBy({ top: delta, behavior: 'instant' });
      }
    };

    const onWindowLoad = () => {
      align();
      setTimeout(align, 250);
    };

    window.addEventListener('wheel', stopTracking, { passive: true });
    window.addEventListener('touchstart', stopTracking, { passive: true });
    window.addEventListener('pointerdown', stopTracking, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });
    window.addEventListener('load', onWindowLoad, { once: true });

    const center = document.querySelector('.main-container__center') || document.body;
    if (typeof ResizeObserver === 'function' && center) {
      resizeObserver = new ResizeObserver(() => {
        align();
      });
      resizeObserver.observe(center);
      if (document.body && document.body !== center) {
        resizeObserver.observe(document.body);
      }
    }

    align();
    requestAnimationFrame(align);
    setTimeout(align, 150);
    stopTimer = setTimeout(stopTracking, maxDurationMs);
  }

  function fixInitialAnchorOffset() {
    const rawHash = location.hash ? decodeURIComponent(location.hash.slice(1)) : '';
    if (!rawHash) return false;

    const NAV_OFFSET = 96;
    const findTarget = () => {
      const byId = document.getElementById(rawHash);
      if (byId) return byId;
      const byPostId = /^\d+$/.test(rawHash) ? document.getElementById(`post_${rawHash}`) : null;
      if (byPostId) return byPostId;
      const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(rawHash) : rawHash.replace(/"/g, '\\"');
      const byName = document.querySelector(`a[name="${escaped}"]`);
      if (byName) {
        let next = byName.nextElementSibling;
        while (next && next.tagName === 'A' && !next.textContent.trim()) {
          next = next.nextElementSibling;
        }
        return next || byName;
      }
      return null;
    };

    const target = findTarget();
    if (!target) return false;

    pinElementToTop(target, NAV_OFFSET, 6000);
    return true;
  }

  function initReloadScrollAnchor() {
    const STORAGE_KEY_PREFIX = 'bb_scroll_anchor:';
    const getPageKey = () => `${STORAGE_KEY_PREFIX}${location.pathname}${location.search}`;

    function saveCurrentPostAnchor() {
      const pageKey = getPageKey();
      try {
        if (window.scrollY <= 20) {
          sessionStorage.removeItem(pageKey);
          return;
        }
        const posts = document.querySelectorAll('.main-container__center section.c-section[id^="post_"]');
        for (const post of posts) {
          const rect = post.getBoundingClientRect();
          if (rect.bottom > 96) {
            sessionStorage.setItem(
              pageKey,
              JSON.stringify({
                postId: post.id,
                top: Math.round(rect.top),
                ts: Date.now()
              })
            );
            return;
          }
        }
      } catch (_) {}
    }

    let saveTimer = null;
    window.addEventListener(
      'scroll',
      () => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(saveCurrentPostAnchor, 120);
      },
      { passive: true }
    );
    window.addEventListener('pagehide', saveCurrentPostAnchor);
    window.addEventListener('beforeunload', saveCurrentPostAnchor);

    // On reload (without a #hash jump), pin the exact post we were reading back to its exact viewport top
    const navEntry = performance.getEntriesByType?.('navigation')?.[0];
    const isReload = navEntry?.type === 'reload';
    if (!isReload || location.hash) return;

    try {
      const raw = sessionStorage.getItem(getPageKey());
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved?.postId || typeof saved.top !== 'number') return;
      if (Date.now() - (saved.ts || 0) > 10 * 60 * 1000) return;

      const target = document.getElementById(saved.postId);
      if (target) {
        pinElementToTop(target, saved.top, 6000);
      }
    } catch (_) {}
  }

  function initLatestFloorButton() {
    const jumpFloor = document.querySelector('.baha_quicktool .quicktool.jumpfloor');
    if (!jumpFloor) return;

    const latestBtn =
      jumpFloor.querySelector('button[data-gtm_type_name="到最新"]') ||
      Array.from(jumpFloor.querySelectorAll('button')).find((btn) => btn.textContent?.trim() === '最新');
    if (!latestBtn || latestBtn.dataset.bbLatestInit === '1') return;

    const PRESERVED_PARAMS = ['bsn', 'snA', 'subbsn', 's_author', 's_sort', 's_key', 's_type', 'gp', 'media'];

    function buildLatestUrl() {
      const current = new URLSearchParams(location.search);
      const params = new URLSearchParams();
      for (const key of PRESERVED_PARAMS) {
        const val = current.get(key);
        if (val) params.set(key, val);
      }
      if (!params.get('bsn')) {
        const bsn = document.querySelector('form[name="frm"] input[name="bsn"]')?.value || '';
        if (bsn) params.set('bsn', bsn);
      }
      if (!params.get('snA')) {
        const snA = document.querySelector('form[name="frm"] input[name="snA"]')?.value || '';
        if (snA) params.set('snA', snA);
      }
      if (!params.get('bsn') || !params.get('snA')) return '';
      params.set('last', '1');
      return `https://forum.gamer.com.tw/C.php?${params.toString()}`;
    }

    const initialUrl = buildLatestUrl();
    if (!initialUrl) return;

    latestBtn.dataset.bbLatestInit = '1';
    latestBtn.dataset.bbLatestUrl = initialUrl;
    latestBtn.removeAttribute('onclick');

    latestBtn.addEventListener(
      'click',
      (e) => {
        const url = buildLatestUrl();
        if (!url) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        latestBtn.dataset.bbLatestUrl = url;
        window.location.assign(url);
      },
      true
    );
  }

  function initCommentCharCounter() {
    const MAX_BYTES = 255;
    const WARN_BYTES = 210;
    const RADIUS = 10;
    const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const encoder = new TextEncoder();

    function getUtf8ByteLength(str) {
      if (!str) return 0;
      return encoder.encode(str).length;
    }

    function ensureRing(replyInput) {
      let ring = replyInput.querySelector('.bb-comment-ring');
      if (ring) return ring;

      ring = document.createElement('span');
      ring.className = 'bb-comment-ring';
      ring.dataset.state = 'normal';
      ring.setAttribute('aria-live', 'polite');

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'bb-comment-ring__svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');

      const track = document.createElementNS(SVG_NS, 'circle');
      track.setAttribute('class', 'bb-comment-ring__track');
      track.setAttribute('cx', '12');
      track.setAttribute('cy', '12');
      track.setAttribute('r', String(RADIUS));

      const bar = document.createElementNS(SVG_NS, 'circle');
      bar.setAttribute('class', 'bb-comment-ring__bar');
      bar.setAttribute('cx', '12');
      bar.setAttribute('cy', '12');
      bar.setAttribute('r', String(RADIUS));
      bar.setAttribute('stroke-dasharray', CIRCUMFERENCE.toFixed(3));
      bar.setAttribute('stroke-dashoffset', CIRCUMFERENCE.toFixed(3));

      svg.appendChild(track);
      svg.appendChild(bar);

      const num = document.createElement('span');
      num.className = 'bb-comment-ring__num';

      ring.appendChild(svg);
      ring.appendChild(num);

      const commentIcon = replyInput.querySelector('.comment_icon');
      if (commentIcon) {
        commentIcon.prepend(ring);
      } else {
        ring.classList.add('bb-comment-ring--standalone');
        replyInput.appendChild(ring);
      }
      return ring;
    }

    function updateCounter(textarea) {
      if (!(textarea instanceof HTMLTextAreaElement)) return;
      const replyInput = textarea.closest('.reply-input');
      if (!replyInput) return;

      const bytes = getUtf8ByteLength(textarea.value || '');
      if (bytes === 0) {
        const existing = replyInput.querySelector('.bb-comment-ring');
        if (existing) {
          existing.classList.remove('is-visible');
          existing.dataset.state = 'normal';
          existing.dataset.compact = '0';
          existing.removeAttribute('title');
          const numEl = existing.querySelector('.bb-comment-ring__num');
          if (numEl) numEl.textContent = '';
          const barEl = existing.querySelector('.bb-comment-ring__bar');
          if (barEl) barEl.style.strokeDashoffset = CIRCUMFERENCE.toFixed(3);
        }
        return;
      }

      const ring = ensureRing(replyInput);
      const barEl = ring.querySelector('.bb-comment-ring__bar');
      const numEl = ring.querySelector('.bb-comment-ring__num');

      const progress = Math.min(bytes / MAX_BYTES, 1);
      const offset = CIRCUMFERENCE * (1 - progress);
      let state = 'normal';
      let label = '';
      let tooltip = '';

      if (bytes <= MAX_BYTES) {
        const remaining = Math.floor((MAX_BYTES - bytes) / 3);
        state = bytes >= WARN_BYTES ? 'warn' : 'normal';
        label = String(remaining);
        tooltip = `剩餘約 ${remaining} 字（${bytes} / ${MAX_BYTES} bytes）`;
      } else {
        const over = Math.ceil((bytes - MAX_BYTES) / 3);
        state = 'over';
        label = `-${over}`;
        tooltip = `已超出約 ${over} 字（${bytes} / ${MAX_BYTES} bytes，超過上限無法送出）`;
      }

      ring.dataset.state = state;
      ring.dataset.compact = label.length >= 3 ? '1' : '0';
      ring.title = tooltip;
      if (barEl) barEl.style.strokeDashoffset = offset.toFixed(3);
      if (numEl) numEl.textContent = label;
      ring.classList.add('is-visible');
    }

    function onTargetTextarea(e) {
      const target = e.target;
      if (target instanceof HTMLTextAreaElement && target.classList.contains('content-edit')) {
        updateCounter(target);
      }
    }

    document.addEventListener('input', onTargetTextarea, true);
    document.addEventListener('change', onTargetTextarea, true);
    document.addEventListener('focusin', onTargetTextarea, true);
    document.addEventListener('focusout', onTargetTextarea, true);
    document.addEventListener(
      'keydown',
      (e) => {
        const target = e.target;
        if (!(target instanceof HTMLTextAreaElement) || !target.classList.contains('content-edit')) return;
        if (e.key === 'Enter' || e.key === 'Escape') {
          setTimeout(() => updateCounter(target), 80);
          setTimeout(() => updateCounter(target), 350);
        }
      },
      true
    );

    // Sync any pre-filled textareas (e.g. restored by browser bfcache)
    document.querySelectorAll('.reply-input textarea.content-edit').forEach((ta) => {
      if (ta.value) updateCounter(ta);
    });
  }

  function initEditPostReturnAnchor() {
    const EDIT_RETURN_KEY = 'bb_edit_return_target';
    const EDIT_RETURN_TTL_MS = 30 * 60 * 1000;
    const PRESERVED_PARAMS = ['bsn', 'snA', 'subbsn', 's_author', 's_sort', 's_key', 's_type', 'gp', 'media'];

    function getCurrentThreadParams() {
      const sp = new URLSearchParams(location.search);
      const bsn = sp.get('bsn') || document.querySelector('form[name="frm"] input[name="bsn"]')?.value || '';
      const snA = sp.get('snA') || document.querySelector('form[name="frm"] input[name="snA"]')?.value || '';
      const sAuthor = sp.get('s_author') || '';
      return { sp, bsn, snA, sAuthor };
    }

    function getRenderedPageNum() {
      const n = parseInt(document.querySelector('#BH-pagebtn .pagenow')?.textContent?.trim() || '', 10);
      if (Number.isFinite(n) && n > 0) return n;
      const urlPage = parseInt(new URLSearchParams(location.search).get('page') || '1', 10);
      return Number.isFinite(urlPage) && urlPage > 0 ? urlPage : 1;
    }

    function buildThreadPageUrl(pageNum, opts = {}) {
      const current = new URL(location.href);
      const next = new URL(current.pathname, current.origin);
      for (const key of PRESERVED_PARAMS) {
        const val = current.searchParams.get(key);
        if (val !== null && val !== '') next.searchParams.set(key, val);
      }
      if (opts.bsn) next.searchParams.set('bsn', String(opts.bsn));
      if (opts.snA) next.searchParams.set('snA', String(opts.snA));
      if (opts.sAuthor !== undefined) {
        if (opts.sAuthor) next.searchParams.set('s_author', opts.sAuthor);
        else next.searchParams.delete('s_author');
      }
      if (opts.gothis) {
        next.searchParams.delete('page');
        next.searchParams.set('gothis', String(opts.gothis));
      } else if (pageNum > 0) {
        next.searchParams.set('page', String(pageNum));
      }
      return next.toString();
    }

    // Track which post's option menu was last interacted with
    let lastInteractedPost = null;
    function recordPostInteraction(e) {
      const post = e.target?.closest?.('section.c-section[id^="post_"]');
      if (!post) return;
      const sn = post.id.replace(/^post_/, '');
      if (!sn) return;
      const page = parseInt(post.dataset.bbPage || '', 10) || getRenderedPageNum();
      lastInteractedPost = { sn, page, ts: Date.now() };
    }

    document.addEventListener('pointerdown', recordPostInteraction, true);
    document.addEventListener('click', recordPostInteraction, true);

    // Capture-phase click on "編輯文章" BEFORE Bahamut's forum_c.js reads location.search.get("page")
    document.addEventListener(
      'click',
      (e) => {
        const editLink = e.target?.closest?.('a[data-action="edit"]');
        if (!editLink) return;

        const { sp, bsn, snA, sAuthor } = getCurrentThreadParams();
        const directPost = editLink.closest('section.c-section[id^="post_"]');
        let sn = directPost ? directPost.id.replace(/^post_/, '') : '';
        let page = directPost ? parseInt(directPost.dataset.bbPage || '', 10) || getRenderedPageNum() : 0;

        if (!sn && lastInteractedPost && Date.now() - lastInteractedPost.ts < 60 * 1000) {
          sn = lastInteractedPost.sn;
          page = lastInteractedPost.page;
        }
        if (!page) {
          page = getRenderedPageNum();
        }

        // Patch location.search with the true page so Bahamut's own edit handler doesn't fall back to page=1
        if (page > 0 && sp.get('page') !== String(page)) {
          try {
            history.replaceState(null, '', buildThreadPageUrl(page));
          } catch (_) {}
        }

        if (bsn && snA && sn) {
          try {
            sessionStorage.setItem(
              EDIT_RETURN_KEY,
              JSON.stringify({
                bsn: String(bsn),
                snA: String(snA),
                sn: String(sn),
                page,
                sAuthor,
                ts: Date.now(),
                redirected: false
              })
            );
          } catch (_) {}
        }
      },
      true
    );

    // Handle returning to C.php after finishing an edit
    try {
      const raw = sessionStorage.getItem(EDIT_RETURN_KEY);
      if (!raw) return false;
      const rec = JSON.parse(raw);
      if (!rec?.bsn || !rec?.snA || !rec?.sn) {
        sessionStorage.removeItem(EDIT_RETURN_KEY);
        return false;
      }
      if (Date.now() - (rec.ts || 0) > EDIT_RETURN_TTL_MS) {
        sessionStorage.removeItem(EDIT_RETURN_KEY);
        return false;
      }

      const { bsn, snA } = getCurrentThreadParams();
      if (String(bsn) !== String(rec.bsn) || String(snA) !== String(rec.snA)) {
        return false;
      }

      const ref = document.referrer || '';
      const fromEditPage = !ref || /\/post1\.php|\/post2\.php|\/post\/\d+\/edit\//i.test(ref);
      if (!fromEditPage && !rec.redirected) {
        return false;
      }

      const targetPost = document.getElementById(`post_${rec.sn}`);
      if (targetPost) {
        sessionStorage.removeItem(EDIT_RETURN_KEY);
        targetPost.classList.remove('bb-new-post-highlight');
        void targetPost.offsetWidth;
        targetPost.classList.add('bb-new-post-highlight');
        pinElementToTop(targetPost, NAV_OFFSET, 4500);
        return true;
      }

      // Target post is not on the page Bahamut redirected us to (e.g. bounced to page 1)
      if (!rec.redirected) {
        const currentPage = getRenderedPageNum();
        rec.redirected = true;
        sessionStorage.setItem(EDIT_RETURN_KEY, JSON.stringify(rec));

        const targetUrl =
          rec.page > 0 && rec.page !== currentPage
            ? buildThreadPageUrl(rec.page, { bsn: rec.bsn, snA: rec.snA, sAuthor: rec.sAuthor })
            : !rec.sAuthor
              ? buildThreadPageUrl(0, { bsn: rec.bsn, snA: rec.snA, gothis: rec.sn })
              : '';

        if (targetUrl && targetUrl !== location.href) {
          location.replace(targetUrl);
          return true;
        }
      }

      sessionStorage.removeItem(EDIT_RETURN_KEY);
      return false;
    } catch (_) {
      return false;
    }
  }

  function initYouTubePlayIndicator() {
    const YT_ORIGIN_RE = /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com$/i;
    const YT_IFRAME_SELECTOR = 'iframe[src*="youtube.com/embed/"], iframe[src*="youtube-nocookie.com/embed/"]';
    const ARROW_UP_SVG =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';
    const ARROW_DOWN_SVG =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M19 12l-7 7-7-7"/></svg>';
    const YT_ICON_SVG =
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.95C17.93 4.78 12 4.78 12 4.78s-5.93 0-7.64.46A2.75 2.75 0 0 0 2.42 7.2C1.96 8.91 1.96 12.5 1.96 12.5s0 3.59.46 5.3a2.75 2.75 0 0 0 1.94 1.95c1.71.46 7.64.46 7.64.46s5.93 0 7.64-.46a2.75 2.75 0 0 0 1.94-1.95c.46-1.71.46-5.3.46-5.3s0-3.59-.46-5.31ZM10 15.54V9.46l5.2 3.04-5.2 3.04Z"/></svg>';
    const PAUSE_ICON_SVG =
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';

    let nextYtId = 0;
    const ytEntries = new Map();
    let activeEntry = null;
    let pillEl = null;
    let arrowEl = null;
    let textEl = null;
    let mainBtnEl = null;
    let currentDir = null;
    let updateScheduled = false;

    function resolveFloorLabel(iframe) {
      const post = iframe.closest('section.c-section[id^="post_"]');
      if (!post) return '';
      const raw =
        post.querySelector('.bb-x-floor-badge')?.textContent?.trim() ||
        post.querySelector('.c-post__header__author .floor')?.textContent?.trim() ||
        '';
      return raw.replace(/\s+/g, ' ');
    }

    function ensurePill() {
      if (pillEl) return pillEl;

      pillEl = document.createElement('div');
      pillEl.className = 'bb-yt-pill bb-yt-pill--top';
      pillEl.setAttribute('role', 'region');
      pillEl.setAttribute('aria-label', 'YouTube 播放位置提示');

      mainBtnEl = document.createElement('button');
      mainBtnEl.type = 'button';
      mainBtnEl.className = 'bb-yt-pill-main';

      arrowEl = document.createElement('span');
      arrowEl.className = 'bb-yt-pill-arrow';
      arrowEl.innerHTML = ARROW_UP_SVG;

      const iconEl = document.createElement('span');
      iconEl.className = 'bb-yt-pill-icon';
      iconEl.innerHTML = YT_ICON_SVG;

      textEl = document.createElement('span');
      textEl.className = 'bb-yt-pill-text';
      textEl.textContent = '正在播放 YouTube';

      mainBtnEl.append(arrowEl, iconEl, textEl);
      mainBtnEl.addEventListener('click', () => {
        if (!activeEntry || !activeEntry.iframe.isConnected) return;
        const target = activeEntry.iframe.closest('.videoWrapper') || activeEntry.iframe;
        const rect = target.getBoundingClientRect();
        const targetTop = Math.max(96, Math.round((window.innerHeight - rect.height) / 2));
        pinElementToTop(target, targetTop, 1800);
        const post = activeEntry.iframe.closest('section.c-section[id^="post_"]');
        if (post) {
          post.classList.remove('bb-new-post-highlight');
          void post.offsetWidth;
          post.classList.add('bb-new-post-highlight');
        }
        requestAnimationFrame(updatePill);
      });

      const pauseBtn = document.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.className = 'bb-yt-pill-pause';
      pauseBtn.title = '暫停播放';
      pauseBtn.setAttribute('aria-label', '暫停播放');
      pauseBtn.innerHTML = PAUSE_ICON_SVG;
      pauseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!activeEntry || !activeEntry.iframe.isConnected) return;
        const targetEntry = activeEntry;
        const pauseIds = new Set([targetEntry.ytWidgetId, targetEntry.id].filter((v) => v !== null && v !== undefined));
        for (const pid of pauseIds) {
          try {
            targetEntry.iframe.contentWindow?.postMessage(
              JSON.stringify({
                event: 'command',
                func: 'pauseVideo',
                args: [],
                id: pid,
                channel: 'widget'
              }),
              '*'
            );
          } catch (_) {}
        }
        targetEntry.playing = false;
        targetEntry.lastPausedTs = Date.now();
        targetEntry.lastCurrentTime = null;
        targetEntry.tickStreak = 0;
        pickActiveEntry();
        updatePill();
      });

      pillEl.append(mainBtnEl, pauseBtn);
      document.body.appendChild(pillEl);
      return pillEl;
    }

    function pickActiveEntry() {
      let best = null;
      for (const [id, entry] of ytEntries.entries()) {
        if (!entry.iframe.isConnected) {
          ytEntries.delete(id);
          continue;
        }
        if (entry.playing && (!best || entry.lastActiveTs > best.lastActiveTs)) {
          best = entry;
        }
      }
      activeEntry = best;
    }

    function updatePill() {
      updateScheduled = false;
      if (activeEntry && !activeEntry.iframe.isConnected) {
        pickActiveEntry();
      }

      if (!activeEntry || !activeEntry.playing || document.fullscreenElement) {
        if (pillEl) pillEl.classList.remove('bb-visible');
        return;
      }

      const rect = activeEntry.iframe.getBoundingClientRect();
      const topBound = 88;
      const bottomBound = window.innerHeight;

      let dir = null;
      if (rect.bottom <= topBound + 20) {
        dir = 'top';
      } else if (rect.top >= bottomBound - 20) {
        dir = 'bottom';
      }

      if (!dir) {
        if (pillEl) pillEl.classList.remove('bb-visible');
        return;
      }

      ensurePill();

      const floor = activeEntry.floor || resolveFloorLabel(activeEntry.iframe);
      activeEntry.floor = floor;
      const title = activeEntry.title || '';
      const label = floor
        ? title
          ? `${floor} · ${title}`
          : `${floor} 正在播放 YouTube`
        : title
          ? `正在播放 · ${title}`
          : '正在播放 YouTube';

      textEl.textContent = label;
      mainBtnEl.title = dir === 'top' ? `回到上方：${label}` : `前往下方：${label}`;

      if (currentDir !== dir) {
        currentDir = dir;
        pillEl.classList.toggle('bb-yt-pill--top', dir === 'top');
        pillEl.classList.toggle('bb-yt-pill--bottom', dir === 'bottom');
        arrowEl.innerHTML = dir === 'top' ? ARROW_UP_SVG : ARROW_DOWN_SVG;
      }

      if (dir === 'bottom') {
        const watchPillVisible = Boolean(document.querySelector('.bb-watch-new-pill.bb-visible'));
        pillEl.classList.toggle('bb-yt-pill--stacked', watchPillVisible);
      } else {
        pillEl.classList.remove('bb-yt-pill--stacked');
      }

      pillEl.classList.add('bb-visible');
    }

    function scheduleUpdate() {
      if (!activeEntry || updateScheduled) return;
      updateScheduled = true;
      requestAnimationFrame(updatePill);
    }

    function sendListeningHandshake(entry) {
      if (!entry.iframe.isConnected || entry.ready) {
        if (entry.handshakeTimer) {
          clearInterval(entry.handshakeTimer);
          entry.handshakeTimer = null;
        }
        return;
      }
      try {
        entry.iframe.contentWindow?.postMessage(
          JSON.stringify({ event: 'listening', id: entry.id, channel: 'widget' }),
          '*'
        );
      } catch (_) {}
    }

    function startHandshakePolling(entry) {
      if (entry.ready || !entry.iframe.isConnected) return;
      sendListeningHandshake(entry);
      if (entry.handshakeTimer) return;
      let attempts = 0;
      entry.handshakeTimer = setInterval(() => {
        attempts++;
        if (entry.ready || !entry.iframe.isConnected || attempts > 40) {
          clearInterval(entry.handshakeTimer);
          entry.handshakeTimer = null;
          return;
        }
        sendListeningHandshake(entry);
      }, 300);
    }

    function stopHandshakePolling(entry) {
      if (entry.handshakeTimer) {
        clearInterval(entry.handshakeTimer);
        entry.handshakeTimer = null;
      }
    }

    function subscribePlayerEvents(entry) {
      if (entry.subscribed || !entry.iframe.isConnected) return;
      entry.subscribed = true;
      try {
        entry.iframe.contentWindow?.postMessage(
          JSON.stringify({
            event: 'command',
            func: 'addEventListener',
            args: ['onStateChange'],
            id: entry.ytWidgetId ?? entry.id,
            channel: 'widget'
          }),
          '*'
        );
      } catch (_) {}
    }

    function activateYouTubeIframe(entry) {
      if (!entry.iframe.isConnected) return;
      if (!entry.activated) {
        entry.activated = true;
        const iframe = entry.iframe;
        const rawSrc = iframe.getAttribute('src') || '';
        try {
          const u = new URL(rawSrc, location.href);
          const hadLazy = iframe.getAttribute('loading') === 'lazy';
          const needsApi = u.searchParams.get('enablejsapi') !== '1';
          if (hadLazy) {
            iframe.removeAttribute('loading');
          }
          if (needsApi || hadLazy) {
            u.searchParams.set('enablejsapi', '1');
            u.searchParams.set('origin', location.origin);
            iframe.src = u.toString();
          }
        } catch (_) {}
      }
      if (!entry.ready) {
        startHandshakePolling(entry);
      }
    }

    const handshakeObserver =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(
            (entries) => {
              for (const ioEntry of entries) {
                const id = ioEntry.target?.dataset?.bbYtId;
                const entry = id ? ytEntries.get(id) : null;
                if (!entry) continue;
                if (ioEntry.isIntersecting) {
                  activateYouTubeIframe(entry);
                } else {
                  stopHandshakePolling(entry);
                }
              }
            },
            { rootMargin: '400px 0px' }
          )
        : null;

    function wireYouTubeIframe(iframe) {
      if (!(iframe instanceof HTMLIFrameElement)) return;
      if (iframe.dataset.bbYtId) return;

      const rawSrc = iframe.getAttribute('src') || '';
      if (!/youtube(?:-nocookie)?\.com\/embed\//i.test(rawSrc)) return;

      const id = `bb-yt-${++nextYtId}`;
      iframe.dataset.bbYtId = id;

      const entry = {
        id,
        ytWidgetId: null,
        iframe,
        playing: false,
        activated: false,
        ready: false,
        subscribed: false,
        handshakeTimer: null,
        lastPausedTs: 0,
        lastCurrentTime: null,
        lastCurrentTimeTs: 0,
        tickStreak: 0,
        title: '',
        floor: resolveFloorLabel(iframe),
        lastActiveTs: 0
      };
      ytEntries.set(id, entry);

      iframe.addEventListener('load', () => {
        if (entry.activated && !entry.ready) startHandshakePolling(entry);
      });
      const wrapper = iframe.closest('.videoWrapper');
      if (wrapper) {
        wrapper.addEventListener('pointerenter', () => activateYouTubeIframe(entry), { passive: true });
      }
      const rect = iframe.getBoundingClientRect();
      const alreadyNearViewport = rect.bottom >= -400 && rect.top <= window.innerHeight + 400;
      if (alreadyNearViewport) {
        activateYouTubeIframe(entry);
      }
      if (handshakeObserver) {
        handshakeObserver.observe(iframe);
      } else if (!alreadyNearViewport) {
        activateYouTubeIframe(entry);
      }
    }

    function scanYouTubeIframes(root = document) {
      root.querySelectorAll(YT_IFRAME_SELECTOR).forEach(wireYouTubeIframe);
    }

    function applyState(entry, state, title) {
      if (!entry) return;
      entry.ready = true;
      stopHandshakePolling(entry);
      subscribePlayerEvents(entry);
      if (title && typeof title === 'string') {
        entry.title = title.trim();
      }
      if (state === 1) {
        entry.playing = true;
        entry.lastActiveTs = Date.now();
        activeEntry = entry;
        updatePill();
      } else if (state === 0 || state === 2 || state === -1) {
        entry.playing = false;
        entry.lastPausedTs = Date.now();
        entry.lastCurrentTime = null;
        entry.tickStreak = 0;
        if (activeEntry === entry) {
          pickActiveEntry();
        }
        updatePill();
      }
    }

    window.addEventListener('message', (e) => {
      if (!YT_ORIGIN_RE.test(e.origin)) return;
      let data = e.data;
      if (typeof data === 'string') {
        if (!data.startsWith('{')) return;
        try {
          data = JSON.parse(data);
        } catch (_) {
          return;
        }
      }
      if (!data || typeof data !== 'object') return;

      let entry = data.id ? ytEntries.get(String(data.id)) : null;
      if (!entry && e.source) {
        for (const candidate of ytEntries.values()) {
          if (candidate.iframe.contentWindow === e.source) {
            entry = candidate;
            break;
          }
        }
      }
      if (!entry) return;

      if (data.event !== 'alreadyInitialized' && data.id !== undefined && data.id !== null) {
        entry.ytWidgetId = data.id;
      }

      if (data.event === 'onReady' || data.event === 'initialDelivery' || data.event === 'alreadyInitialized') {
        entry.ready = true;
        stopHandshakePolling(entry);
        subscribePlayerEvents(entry);
        if (data.info && typeof data.info === 'object') {
          const title = data.info.videoData?.title || null;
          if (title) entry.title = title;
          if (typeof data.info.playerState === 'number') {
            applyState(entry, data.info.playerState, title);
          }
        }
        return;
      }

      if (data.event === 'onStateChange' && typeof data.info === 'number') {
        applyState(entry, data.info, null);
        return;
      }

      if (data.event === 'infoDelivery' && data.info && typeof data.info === 'object') {
        const title = data.info.videoData?.title || null;
        if (title) entry.title = title;
        if (typeof data.info.playerState === 'number') {
          applyState(entry, data.info.playerState, title);
        } else if (typeof data.info.currentTime === 'number') {
          const now = Date.now();
          const prevTime = entry.lastCurrentTime;
          const prevTs = entry.lastCurrentTimeTs;
          entry.lastCurrentTime = data.info.currentTime;
          entry.lastCurrentTimeTs = now;
          if (!entry.playing && now - entry.lastPausedTs > 2000 && prevTime !== null && now - prevTs < 1200) {
            if (data.info.currentTime > prevTime + 0.05) {
              entry.tickStreak = (entry.tickStreak || 0) + 1;
              if (entry.tickStreak >= 3) {
                applyState(entry, 1, title);
              }
            } else {
              entry.tickStreak = 0;
            }
          }
        }
      }
    });

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    document.addEventListener('fullscreenchange', updatePill);
    document.addEventListener('webkitfullscreenchange', updatePill);

    scanYouTubeIframes(document);

    const center = document.querySelector('.main-container__center');
    if (center) {
      const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.target instanceof HTMLIFrameElement) {
            wireYouTubeIframe(m.target);
          } else if (m.type === 'childList') {
            for (const node of m.addedNodes) {
              if (!(node instanceof Element)) continue;
              if (node instanceof HTMLIFrameElement) {
                wireYouTubeIframe(node);
              } else {
                scanYouTubeIframes(node);
              }
            }
          }
        }
      });
      mo.observe(center, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    }
  }

  function init() {
    initStickyHeaderSwap();
    initTwitterCardsOnPage();
    initQuickReplyModal();
    initLatestFloorButton();
    initAutoPager();
    initNoticePreviewDialog();
    initUnreadNotificationWall();
    initCommentCharCounter();
    initYouTubePlayIndicator();
    const handledEditReturn = initEditPostReturnAnchor();
    const handledHash = handledEditReturn ? true : fixInitialAnchorOffset();
    if (!handledHash) {
      initReloadScrollAnchor();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
