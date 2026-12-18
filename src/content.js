(() => {
  'use strict';

  const INIT_ATTR = 'data-bb-quick-reply-init';
  const PAGER_INIT_ATTR = 'data-bb-autopager-init';
  const STORAGE_KEY = 'bb_auto_pager';
  const MY_POSTS_LAST_FLOOR_KEY = 'bb_my_posts_last_floor';
  const MAX_GAP_PAGES_AFTER_POST = 5;
  const NAV_OFFSET = 96;
  let activePinStop = null;

  const {
    resolveMyUserId,
    buildSmallAvatarUrl,
    renderTwitterPost,
    attachModalWheelLock,
    readCachedBooleanSetting,
    writeCachedBooleanSetting,
    readBooleanSetting
  } = globalThis.BetterBahaShared || {};

  function initTwitterCardsOnPage() {
    document.querySelectorAll('.main-container__center section.c-section[id^="post_"]').forEach((postEl) => {
      renderTwitterPost(postEl, { layout: 'card' });
    });
    window.dispatchEvent(new CustomEvent('bb:bind-comment-sort'));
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

    // "看我的文" ⇄ "看全部" toggle right below "回文" (same-tab navigation, so browser Back works)
    function readThreadIds() {
      const sp = new URLSearchParams(location.search);
      return {
        bsn: sp.get('bsn') || document.querySelector('form[name="frm"] input[name="bsn"]')?.value || '',
        snA: sp.get('snA') || document.querySelector('form[name="frm"] input[name="snA"]')?.value || '',
        subbsn: sp.get('subbsn') || ''
      };
    }

    function buildMyPostsUrl(userId, jumpToLastFloor = true) {
      const { bsn, snA, subbsn } = readThreadIds();
      if (!bsn || !snA || !userId) return '';
      const params = new URLSearchParams({ bsn, snA });
      if (subbsn) params.set('subbsn', subbsn);
      params.set('s_author', userId);
      if (jumpToLastFloor) {
        params.set('last', '1');
        return `https://forum.gamer.com.tw/C.php?${params.toString()}#down`;
      }
      return `https://forum.gamer.com.tw/C.php?${params.toString()}`;
    }

    // The post the user is reading: the first one crossing a "reading line" a quarter down the
    // viewport (below the sticky nav), so a sliver peeking under the nav is not picked.
    function findAnchorPostSn() {
      const posts = document.querySelectorAll('.main-container__center section.c-section[id^="post_"]');
      const readingLine = Math.max(160, window.innerHeight * 0.25);
      let lastAbove = '';
      for (const post of posts) {
        const sn = post.id.replace(/^post_/, '');
        if (post.getBoundingClientRect().bottom > readingLine) return sn;
        lastAbove = sn;
      }
      return lastAbove;
    }

    function buildThreadUrl(extraParams = {}, hash = '') {
      const { bsn, snA, subbsn } = readThreadIds();
      if (!bsn || !snA) return '';
      const params = new URLSearchParams();
      for (const [key, val] of Object.entries(extraParams)) params.set(key, val);
      params.set('bsn', bsn);
      params.set('snA', snA);
      if (subbsn) params.set('subbsn', subbsn);
      return `https://forum.gamer.com.tw/C.php?${params.toString()}${hash ? `#${hash}` : ''}`;
    }

    // Resolve which full-thread page holds a floor. C.php?sn=<post> renders that page (verified
    // live: `to=` jumps to the page bottom, `gothis` does not cross pages), but `sn` must not stay
    // in the address bar: native pager links echo every query param and the server lets `sn`
    // override `page`, so every page link would bounce back to the same page.
    async function resolveFullThreadPage(sn) {
      const res = await fetch(buildThreadUrl({ sn }), { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      if (!doc.getElementById(`post_${sn}`)) throw new Error('floor not found');
      const page = parseInt(doc.querySelector('#BH-pagebtn .pagenow')?.textContent?.trim() || '1', 10);
      return Number.isFinite(page) && page > 0 ? page : 1;
    }

    function applyMyPostsBtnState(btn, userId, jumpToLastFloor) {
      const url = buildMyPostsUrl(userId, jumpToLastFloor);
      if (url) btn.href = url;
      btn.setAttribute(
        'title',
        jumpToLastFloor ? `看我的文・跳到最後一樓（${userId}）` : `看我的文（${userId}）`
      );
    }

    const MY_POSTS_ICON = '<path d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2.5c-3.33 0-10 1.67-10 5V22h20v-2.5c0-3.33-6.67-5-10-5z"/>';
    const ALL_POSTS_ICON = '<path d="M4 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5zm0-6c-.83 0-1.5.67-1.5 1.5S3.17 7.5 4 7.5 5.5 6.83 5.5 6 4.83 4.5 4 4.5zm0 12c-.83 0-1.5.68-1.5 1.5s.68 1.5 1.5 1.5 1.5-.68 1.5-1.5-.67-1.5-1.5-1.5zM7 19h14v-2H7v2zm0-6h14v-2H7v2zm0-7v2h14V7H7z"/>';

    const myUserId = resolveMyUserId();
    const filterAuthor = (new URLSearchParams(location.search).get('s_author') || '').trim();
    const canToggle = filterAuthor ? Boolean(buildThreadUrl()) : Boolean(buildMyPostsUrl(myUserId, true));
    if (canToggle && !quickTool.querySelector('.bb-my-posts-btn')) {
      const myPostsBtn = document.createElement('a');
      myPostsBtn.className = 'quicktool iconbtn bb-my-posts-btn';
      myPostsBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">${filterAuthor ? ALL_POSTS_ICON : MY_POSTS_ICON}</svg>
        <span class="bb-btn-label">${filterAuthor ? '看全部' : '看我的文'}</span>
      `;
      triggerBtn.insertAdjacentElement('afterend', myPostsBtn);

      if (filterAuthor) {
        // Filtered view (own or someone else's posts): toggle back to the whole thread.
        const isMine = Boolean(myUserId) && filterAuthor.toLowerCase() === myUserId.toLowerCase();
        myPostsBtn.classList.add('bb-my-posts-active');
        myPostsBtn.setAttribute('aria-pressed', 'true');
        myPostsBtn.setAttribute('title', isMine ? '看全部（目前只顯示我的文）' : `看全部（目前只顯示 ${filterAuthor} 的文）`);
        // Middle-click / Ctrl+click fall back to the plain thread URL (never carries `sn`).
        myPostsBtn.href = buildThreadUrl();
        const labelEl = myPostsBtn.querySelector('.bb-btn-label');
        let navigating = false;
        myPostsBtn.addEventListener('click', async (e) => {
          if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          if (navigating) return;
          navigating = true;
          myPostsBtn.setAttribute('aria-busy', 'true');
          if (labelEl) labelEl.textContent = '前往中…';
          const sn = findAnchorPostSn();
          let target = buildThreadUrl();
          if (/^\d+$/.test(sn)) {
            try {
              const page = await resolveFullThreadPage(sn);
              target = buildThreadUrl({ page: String(page) }, sn);
            } catch (_) {}
          }
          location.assign(target);
        });
      } else {
        myPostsBtn.setAttribute('aria-pressed', 'false');
        applyMyPostsBtnState(myPostsBtn, myUserId, true);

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
      const scrolledPastTop = window.scrollY > 0;
      fixedHeader.classList.toggle('bb-show', scrolledPastTop);
      if (cMenu) {
        cMenu.classList.toggle('is-scroll', scrolledPastTop);
      }
    }

    updateSwap();
    window.addEventListener('scroll', updateSwap, { passive: true });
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
