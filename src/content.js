(() => {
  'use strict';

  const INIT_ATTR = 'data-bb-quick-reply-init';
  const PAGER_INIT_ATTR = 'data-bb-autopager-init';
  const STORAGE_KEY = 'bb_auto_pager';
  const NOTICE_PREVIEW_KEY = 'bb_notice_preview';
  const MAX_GAP_PAGES_AFTER_POST = 5;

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

    const username = usernameEl?.textContent?.trim() || '勇者';
    const userid = useridEl?.textContent?.trim() || '';
    const profileHref = usernameEl?.getAttribute('href') || (userid ? `https://home.gamer.com.tw/${userid}` : 'javascript:;');
    const floorText = floorEl?.textContent?.trim() || '';
    const floorHref = resolveFloorHref(postEl, floorEl, options.fallbackFloorHref);
    const fallbackAvatar = sideAvatarImg?.getAttribute('data-src') || sideAvatarImg?.getAttribute('src') || '';
    const avatarUrl = buildSmallAvatarUrl(userid, fallbackAvatar);

    const xHeader = document.createElement('div');
    xHeader.className = 'bb-x-header';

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
      handleLink.textContent = `@${userid}`;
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
    xHeader.appendChild(avatarLink);
    xHeader.appendChild(metaDiv);

    // Right side of header: native GP/BP (.postcount) + clickable floor badge
    const rightGroup = document.createElement('div');
    rightGroup.className = 'bb-x-header-right';

    if (postCountEl) {
      postCountEl.classList.add('bb-x-postcount');
      rightGroup.appendChild(postCountEl);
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
      rightGroup.appendChild(floorElOut);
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

  // Unified post component shared by both main-page cards ('card') and quick-preview dialog ('split')
  function renderTwitterPost(postEl, options = {}) {
    const layout = options.layout || 'card';
    if (!postEl || postEl.dataset.bbPostLayout === layout) return;

    const mainPost = postEl.querySelector('.c-section__main.c-post');
    const postBody = mainPost?.querySelector('.c-post__body');
    const postFooter = mainPost?.querySelector('.c-post__footer.c-reply');
    if (!mainPost || !postBody) return;

    postEl.dataset.bbPostLayout = layout;
    const xHeader = buildTwitterHeader(postEl, options);

    if (layout === 'split') {
      const leftPane = document.createElement('div');
      leftPane.className = 'bb-x-left';
      leftPane.appendChild(xHeader);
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
    if (titleEl) {
      const titleBar = document.createElement('div');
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
      mainPost.insertBefore(titleBar, postBody);
    }

    const wrap = document.createElement('div');
    wrap.className = 'bb-x-card-body-wrap';
    wrap.appendChild(xHeader);
    mainPost.insertBefore(wrap, postBody);
    wrap.appendChild(postBody);

    if (postFooter) {
      const info = buildCommentsHeaderForFooter(postFooter);
      if (info && (info.totalCount > 0 || info.hasSort)) {
        postFooter.insertBefore(info.commentsHeader, postFooter.firstChild);
      }
    }
  }

  function initTwitterCardsOnPage() {
    document.querySelectorAll('.main-container__center section.c-section[id^="post_"]').forEach((postEl) => {
      renderTwitterPost(postEl, { layout: 'card' });
    });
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

  function readBooleanSetting(storageKey, callback) {
    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.get({ [storageKey]: true }, (res) => {
        callback(res[storageKey] !== false);
      });
    } else {
      const saved = localStorage.getItem(storageKey);
      callback(saved === null ? true : saved === 'true');
    }
  }

  function readAutoPagerSetting(callback) {
    readBooleanSetting(STORAGE_KEY, callback);
  }

  function initQuickReplyModal() {
    const quickReply = document.querySelector('.c-quick-reply');
    const quickTool = document.querySelector('.baha_quicktool');
    if (!quickReply || !quickTool) return;

    const replySection = quickReply.closest('section.c-section');
    if (!replySection || replySection.hasAttribute(INIT_ATTR)) return;
    replySection.setAttribute(INIT_ATTR, 'true');

    // Mark section as our modal container (kept in-place in DOM so iframe#editor never reloads)
    replySection.classList.add('bb-reply-modal');
    replySection.setAttribute('role', 'dialog');
    replySection.setAttribute('aria-modal', 'true');
    replySection.setAttribute('aria-label', '快速回覆');

    // Inject modal header at the top of .c-quick-reply
    const header = document.createElement('div');
    header.className = 'bb-modal-header';
    header.innerHTML = `
      <div class="bb-modal-title">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1.003 1.003 0 0 0 0-1.42l-2.34-2.34a1.003 1.003 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.84-1.82z"/>
        </svg>
        <span>快速回覆</span>
      </div>
      <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
    `;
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

    function buildMyPostsUrl(userId) {
      const sp = new URLSearchParams(location.search);
      const bsn = sp.get('bsn') || document.querySelector('form[name="frm"] input[name="bsn"]')?.value || '';
      const snA = sp.get('snA') || document.querySelector('form[name="frm"] input[name="snA"]')?.value || '';
      if (!bsn || !snA || !userId) return '';
      const params = new URLSearchParams({ bsn, snA });
      const subbsn = sp.get('subbsn');
      if (subbsn) params.set('subbsn', subbsn);
      params.set('s_author', userId);
      return `https://forum.gamer.com.tw/C.php?${params.toString()}`;
    }

    const myUserId = resolveMyUserId();
    const myPostsUrl = buildMyPostsUrl(myUserId);
    if (myPostsUrl && !quickTool.querySelector('.bb-my-posts-btn')) {
      const myPostsBtn = document.createElement('a');
      myPostsBtn.className = 'quicktool iconbtn bb-my-posts-btn';
      myPostsBtn.href = myPostsUrl;
      myPostsBtn.target = '_blank';
      myPostsBtn.rel = 'noopener';
      myPostsBtn.setAttribute('title', `看我的文（${myUserId}，另開新分頁）`);
      myPostsBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2.5c-3.33 0-10 1.67-10 5V22h20v-2.5c0-3.33-6.67-5-10-5z"/>
        </svg>
        <span class="bb-btn-label">看我的文</span>
      `;
      triggerBtn.insertAdjacentElement('afterend', myPostsBtn);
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
    if (initialPosts.length === 0) return;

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

    // Insert top bar right before the first post (or its anchor <a name="...">)
    const firstPost = initialPosts[0];
    const firstAnchor =
      firstPost.previousElementSibling?.tagName === 'A' && firstPost.previousElementSibling.getAttribute('name')
        ? firstPost.previousElementSibling
        : firstPost;

    const topBar = createBar('bb-pager-top');
    center.insertBefore(topBar, firstAnchor);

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
      const res = await fetch(urlStr, { credentials: 'include' });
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
          center.insertBefore(frag, bottomBar);
          hydratePosts(newPostIds);
        }

        maxLoadedPage = targetPage;
        hasNextPage = hasNext;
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
      postEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
          targetSn = u.searchParams.get('gothis') || (u.hash ? u.hash.replace('#', '') : null);
        } catch (_) {}
      }

      const allNewPostIds = [];

      try {
        // Step 1: Re-fetch current maxLoadedPage to pick up newly added tail posts on this same page
        const tailRes = await fetchPage(maxLoadedPage);
        if (tailRes.nodesToInsert.length > 0) {
          const frag = document.createDocumentFragment();
          for (const node of tailRes.nodesToInsert) {
            frag.appendChild(node);
          }
          center.insertBefore(frag, bottomBar);
          hydratePosts(tailRes.newPostIds);
          allNewPostIds.push(...tailRes.newPostIds);
        }

        hasNextPage = tailRes.hasNext;
        const latestPageNum = tailRes.lastPageNum;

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
                center.insertBefore(frag, bottomBar);
                hydratePosts(pageRes.newPostIds);
                allNewPostIds.push(...pageRes.newPostIds);
              }
              maxLoadedPage = nextPage;
              hasNextPage = pageRes.hasNext;
            }
          } else {
            // Far behind the latest page: jump-append the latest page directly instead of fetching huge gaps
            const latestUrl = targetUrl || buildPageUrl(latestPageNum);
            const latestRes = await fetchPageByUrl(latestUrl, latestPageNum);
            if (latestRes.nodesToInsert.length > 0) {
              const frag = document.createDocumentFragment();
              frag.appendChild(createDivider(`第 ${latestRes.resolvedPage} 頁（最新回覆）`, latestRes.resolvedPage));
              for (const node of latestRes.nodesToInsert) {
                frag.appendChild(node);
              }
              center.insertBefore(frag, bottomBar);
              hydratePosts(latestRes.newPostIds);
              allNewPostIds.push(...latestRes.newPostIds);
            }
            maxLoadedPage = latestRes.resolvedPage;
            hasNextPage = latestRes.hasNext;
          }
        }
      } catch (err) {
        isSyncingPost = false;
        renderBottomBar(err?.message || '同步失敗');
        return;
      }

      isSyncingPost = false;
      renderBottomBar();

      // Scroll smoothly to the newly posted floor
      let targetPostEl = targetSn ? document.getElementById(`post_${targetSn}`) : null;
      if (!targetPostEl && allNewPostIds.length > 0) {
        targetPostEl = document.getElementById(allNewPostIds[allNewPostIds.length - 1]);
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

    function setAutoPagerEnabled(enabled) {
      autoPagerEnabled = Boolean(enabled);
      document.body.classList.add('bb-pager-ready');
      if (autoPagerEnabled && pageBtn) {
        document.body.classList.add('bb-autopager-active');
        bottomObserver.observe(bottomBar);
      } else {
        document.body.classList.remove('bb-autopager-active');
        bottomObserver.disconnect();
      }
    }

    readAutoPagerSetting((enabled) => {
      setAutoPagerEnabled(enabled);
    });

    window.addEventListener('bb:autopager-setting', (event) => {
      setAutoPagerEnabled(event?.detail?.enabled !== false);
    });

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'sync' && changes[STORAGE_KEY]) {
          setAutoPagerEnabled(changes[STORAGE_KEY].newValue !== false);
        }
      });
    }

    // Top auto-load when scrolling up to top (or wheeling up while already at top)
    let lastScrollY = window.scrollY;
    let urlSyncScheduled = false;

    function syncActivePageUrl() {
      urlSyncScheduled = false;
      if (!autoPagerEnabled) return;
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
        if (!autoPagerEnabled) return;
        if (e.deltaY < 0 && window.scrollY <= 10 && Date.now() >= prevCooldownUntil && hasPrevPage && !isLoadingPrev) {
          loadPrevPage();
        }
      },
      { passive: true }
    );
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

    function openDialog(urlStr, fallbackTitle) {
      titleEl.textContent = fallbackTitle || '載入通知中…';
      extLinkEl.href = urlStr;
      bodyEl.classList.remove('bb-multi-post');
      bodyEl.innerHTML = buildSplitSkeletonHTML();
      backdrop.classList.add('bb-open');
    }

    function closeDialog() {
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

    async function loadNoticeIntoDialog(urlStr, fallbackTitle) {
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

        bodyEl.innerHTML = '';
        bodyEl.appendChild(frag);
        bodyEl.scrollTop = 0;

        // Hydrate comments, stickers, tippy menus, and comment input via page-bridge.js
        window.dispatchEvent(
          new CustomEvent('bb:hydrate-posts', {
            detail: { containerSelector: '.bb-notice-dialog-body' }
          })
        );

        // Scroll to & highlight the target comment inside the right pane if URL had a hash
        if (hash) {
          requestAnimationFrame(() => {
            const commentMatch = hash.match(/^#comment(\d+)$/i);
            let targetEl = null;
            if (commentMatch) {
              targetEl = bodyEl.querySelector(`#Commendcontent_${commentMatch[1]}`);
            } else {
              try {
                targetEl = bodyEl.querySelector(hash);
              } catch (_) {}
            }
            if (targetEl) {
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              if (commentMatch) {
                targetEl.classList.add('bb-comment-highlight');
              }
            }
          });
        }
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
      const fallbackTitle = link.querySelector('.member-service__msg')?.textContent?.trim()?.slice(0, 60) || '通知內容';
      loadNoticeIntoDialog(parsed.toString(), fallbackTitle);
    });
  }

  function pinElementToTop(target, targetTop, maxDurationMs = 6000) {
    if (!target) return;

    let stopped = false;
    let stopTimer = null;
    let resizeObserver = null;

    const stopTracking = () => {
      if (stopped) return;
      stopped = true;
      if (stopTimer) clearTimeout(stopTimer);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('wheel', stopTracking);
      window.removeEventListener('touchstart', stopTracking);
      window.removeEventListener('pointerdown', stopTracking);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('load', onWindowLoad);
    };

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
      return byName?.nextElementSibling || byName || null;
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

  function init() {
    initStickyHeaderSwap();
    initTwitterCardsOnPage();
    initQuickReplyModal();
    initAutoPager();
    initNoticePreviewDialog();
    const handledHash = fixInitialAnchorOffset();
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
