(() => {
  'use strict';

  if (window.__bbNoticePreviewInit) return;
  window.__bbNoticePreviewInit = true;

  const S = globalThis.BetterBahaShared;
  if (!S) return;

  const NOTICE_PREVIEW_KEY = 'bb_notice_preview';
  const INTERACTIVE_POPOVER_SELECTOR = '.baha_gif, .add-gif_box, .dropdown-menu, .tippy-option-menu';
  const INTERACTIVE_EVENT_TARGET_SELECTOR =
    '.bb-notice-dialog-card, .bb-wall-edge-btn, .bb-wall-left-peek-cover, .bb-wall-reply-right-tab, [data-tippy-root], .tippy-box, .baha_gif, .add-gif_box';

  function extractReplyThreadTitle(msgText) {
    const clean = String(msgText || '').replace(/\s+/g, ' ').trim();
    const match = clean.match(/^在\s+(.+?)\s+中有了新的回應[。.]?$/);
    return (match && match[1] ? match[1].trim() : clean) || '最新回應';
  }

  function eventHitsSelector(event, selector) {
    if (!event) return false;
    const target = event.target;
    if (target && typeof target.closest === 'function' && target.closest(selector)) {
      return true;
    }
    if (typeof event.composedPath === 'function') {
      const path = event.composedPath();
      for (const node of path) {
        if (node && node.nodeType === 1 && typeof node.matches === 'function' && node.matches(selector)) {
          return true;
        }
      }
    }
    return false;
  }

  function isTippyBoxOpen(box) {
    if (!box || !box.isConnected) return false;
    if (box.getAttribute('data-state') === 'hidden') return false;
    const cs = getComputedStyle(box);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return true;
  }

  function findOpenInteractiveTippies(rootBackdrop) {
    const openRoots = new Set();
    if (rootBackdrop) {
      rootBackdrop.querySelectorAll('[data-tippy-root]').forEach((root) => {
        const box = root.querySelector('.tippy-box');
        if (!isTippyBoxOpen(box)) return;
        if (box.querySelector(INTERACTIVE_POPOVER_SELECTOR)) {
          openRoots.add(root);
        }
      });
    }
    document.querySelectorAll('[data-tippy-root]').forEach((root) => {
      if (openRoots.has(root)) return;
      const box = root.querySelector('.tippy-box');
      if (!isTippyBoxOpen(box)) return;
      if (box.querySelector('.baha_gif, .add-gif_box')) {
        openRoots.add(root);
      }
    });
    return Array.from(openRoots);
  }

  function hasOpenInteractivePopover(rootBackdrop) {
    if (document.querySelector('dialog.dialogify[open]')) return true;
    return findOpenInteractiveTippies(rootBackdrop).length > 0;
  }

  function hideOpenPopoversInBackdrop(rootBackdrop, backdropSelector) {
    if (backdropSelector) {
      window.dispatchEvent(
        new CustomEvent('bb:hide-dialog-tippies', { detail: { backdropSelector } })
      );
    }
    const remaining = findOpenInteractiveTippies(rootBackdrop);
    for (const root of remaining) {
      const box = root.querySelector('.tippy-box');
      if (box) {
        box.setAttribute('data-state', 'hidden');
      }
      try {
        root._tippy?.hide?.();
      } catch (_) {}
      if (root.isConnected) {
        root.remove();
      }
    }
  }
  const {
    renderTwitterPost,
    attachModalWheelLock,
    readBooleanSetting,
    buildSplitSkeletonHTML,
    makeStashedId,
    escapeSelectorId,
    ensureCoTemplatesFromDoc,
    extractCoAssetUrls
  } = S;

  function initNoticePreviewDialog() {
    const noticePopover = document.querySelector('.notice-popover');
    if (!noticePopover || noticePopover.hasAttribute('data-bb-notice-dialog-init')) return Boolean(noticePopover);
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

    const quarantinedBgPosts = [];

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
          el.id = makeStashedId(origId, '__bb_bg_');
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

    const SINGLE_DIALOG_SELECTOR = '.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop)';

    function openDialog(urlStr, fallbackTitle) {
      hideOpenPopoversInBackdrop(backdrop, SINGLE_DIALOG_SELECTOR);
      restoreQuarantinedBackgroundPosts({ syncComments: true, clearDialog: true });
      titleEl.textContent = fallbackTitle || '載入通知中…';
      extLinkEl.href = urlStr;
      bodyEl.classList.remove('bb-multi-post');
      bodyEl.innerHTML = buildSplitSkeletonHTML();
      backdrop.classList.add('bb-open');
    }

    function closeDialog() {
      hideOpenPopoversInBackdrop(backdrop, SINGLE_DIALOG_SELECTOR);
      restoreQuarantinedBackgroundPosts({ syncComments: true, clearDialog: true });
      backdrop.classList.remove('bb-open');
      activeRequestId++;
    }

    attachModalWheelLock(backdrop);

    // Close on click (not mousedown) so the click event doesn't fall through to body
    // and trigger Bahamut's global click handler that closes .notice-popover!
    let mousedownOnBackdrop = false;
    let suppressBackdropClickForPopover = false;

    window.addEventListener(
      'mousedown',
      (e) => {
        if (!backdrop.classList.contains('bb-open')) return;
        suppressBackdropClickForPopover = false;
        if (!backdrop.contains(e.target)) return;
        if (eventHitsSelector(e, INTERACTIVE_EVENT_TARGET_SELECTOR)) return;
        if (hasOpenInteractivePopover(backdrop)) {
          suppressBackdropClickForPopover = true;
        }
      },
      true
    );

    backdrop.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (suppressBackdropClickForPopover) {
        mousedownOnBackdrop = false;
        hideOpenPopoversInBackdrop(backdrop, SINGLE_DIALOG_SELECTOR);
        return;
      }
      if (eventHitsSelector(e, INTERACTIVE_EVENT_TARGET_SELECTOR)) {
        mousedownOnBackdrop = false;
        return;
      }
      mousedownOnBackdrop = e.target === backdrop;
    });

    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      if (suppressBackdropClickForPopover) {
        suppressBackdropClickForPopover = false;
        mousedownOnBackdrop = false;
        return;
      }
      if (
        mousedownOnBackdrop &&
        e.target === backdrop &&
        !eventHitsSelector(e, INTERACTIVE_EVENT_TARGET_SELECTOR)
      ) {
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
        if (hasOpenInteractivePopover(backdrop)) {
          e.preventDefault();
          hideOpenPopoversInBackdrop(backdrop, SINGLE_DIALOG_SELECTOR);
          return;
        }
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
        ensureCoTemplatesFromDoc(doc);
        const coAssets = extractCoAssetUrls(doc);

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

        const thread = S.readThreadSource(doc, fetchUrl);
        const frag = document.createDocumentFragment();
        for (const post of postsToShow) {
          const imported = document.importNode(post, true);
          S.previewThreads.set(imported, thread);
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
            detail: {
              containerSelector: '.bb-notice-dialog-backdrop:not(.bb-notice-wall-backdrop) .bb-notice-dialog-body',
              coAssets
            }
          })
        );
        watchDialogCommentsForSync();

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

    // Intercept left-clicks on single-floor Co.php links and ForumReply C.php links inside .notice-popover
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

      if (parsed.origin !== 'https://forum.gamer.com.tw') {
        return;
      }

      const fullNoticeMsg =
        link.querySelector('.member-service__msg')?.textContent?.trim() ||
        link.textContent?.trim() ||
        '';

      if (/^\/C\.php$/i.test(parsed.pathname)) {
        const bsn = parsed.searchParams.get('bsn');
        const snA = parsed.searchParams.get('snA');
        const isReplyNotice =
          parsed.searchParams.get('last') === '1' || /新的回應/.test(fullNoticeMsg);
        if (!bsn || !snA || !isReplyNotice) return;

        e.preventDefault();
        e.stopPropagation();

        const fetchUrl = `https://forum.gamer.com.tw/C.php?bsn=${encodeURIComponent(bsn)}&snA=${encodeURIComponent(snA)}&last=1`;
        window.dispatchEvent(
          new CustomEvent('bb:open-reply-wall', {
            detail: {
              bsn,
              snA,
              fetchUrl,
              openUrl: parsed.toString(),
              threadTitle: extractReplyThreadTitle(fullNoticeMsg)
            }
          })
        );
        return;
      }

      if (!/^\/Co\.php$/i.test(parsed.pathname)) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      // Keep .notice-popover open in the background so user can continue browsing notifications
      const fallbackTitle = fullNoticeMsg.slice(0, 60) || '通知內容';
      const isGroupedNewComment = /有了新的留言/.test(fullNoticeMsg);
      const isNewCommentNotice = /留言/.test(fullNoticeMsg);
      loadNoticeIntoDialog(parsed.toString(), fallbackTitle, {
        forceScrollBottom: isGroupedNewComment,
        scrollCommentsToBottom: isNewCommentNotice || !parsed.hash
      });
    });

    return true;
  }

  function initUnreadNotificationWall() {
    if (document.querySelector('.bb-unread-wall-pill')) return;

    const NOTIFICATION_API_URL = 'https://api.gamer.com.tw/common/v1/navigation_notification.php?type=0';
    const ALL_NOTICES_URL = 'https://home.gamer.com.tw/notifylist.php?t=A';
    const MEGAPHONE_SVG_HTML = `
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12.6826 3.77795C12.4053 3.60103 12.0562 3.5819 11.7597 3.72535L5.53397 6.70913H2.4163C1.89031 6.70913 1.45996 7.13948 1.45996 7.66547V16.3442C1.45996 16.8702 1.89031 17.3006 2.4163 17.3006H5.53397L11.7597 20.2844C11.8888 20.3465 12.0323 20.38 12.171 20.38C12.3479 20.38 12.5248 20.3322 12.6826 20.2318C12.9599 20.0548 13.1273 19.7536 13.1273 19.4237V4.58606C13.1273 4.25612 12.9599 3.95009 12.6826 3.77795V3.77795Z"/>
        <path d="M18.9524 12.1716C18.9524 10.1908 17.7727 8.41649 15.9542 7.64483C15.4528 7.43348 14.8778 7.6694 14.6664 8.16582C14.4551 8.66716 14.691 9.24222 15.1874 9.45357C16.2835 9.91558 16.9863 10.9821 16.9863 12.1716C16.9863 13.361 16.2933 14.403 15.2218 14.87C14.7254 15.0862 14.4993 15.6662 14.7156 16.1626C14.8778 16.5312 15.2366 16.7524 15.615 16.7524C15.7477 16.7524 15.8804 16.7278 16.0082 16.6689C17.7924 15.8874 18.9474 14.118 18.9474 12.1667L18.9524 12.1716Z"/>
        <path d="M17.9988 5.34954C17.4975 5.13819 16.9224 5.37411 16.7111 5.87053C16.4997 6.37187 16.7307 6.94693 17.2321 7.15828C19.2522 8.0135 20.5596 9.98443 20.5596 12.1815C20.5596 14.3785 19.2816 16.3052 17.3009 17.1752C16.8045 17.3914 16.5784 17.9714 16.7946 18.4678C16.9568 18.8364 17.3156 19.0576 17.6941 19.0576C17.8268 19.0576 17.9595 19.033 18.0873 18.9741C20.7807 17.7895 22.5256 15.1256 22.5256 12.1815C22.5256 9.23734 20.7463 6.51441 17.9988 5.34954Z"/>
      </svg>
    `;
    const REPLY_THREAD_SVG_HTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
        <path d="M8 9h8"></path>
        <path d="M8 13h5"></path>
      </svg>
    `;
    const ALLOWED_SWITCH_META = {
      ForumComment: { label: '新留言', tone: 'comment' },
      ForumCommentReply: { label: '回覆留言', tone: 'reply' },
      ForumCommentTag: { label: '提及你', tone: 'tag' },
      ForumGp: { label: '獲得推', tone: 'gp' },
      ForumCommentGp: { label: '留言獲推', tone: 'comment-gp' },
      ForumReply: { label: '新回應', tone: 'thread-reply' }
    };

    // 1. Floating trigger pill (top-right by default, freely draggable)
    const pillBtn = document.createElement('button');
    pillBtn.type = 'button';
    pillBtn.className = 'bb-unread-wall-pill';
    pillBtn.setAttribute('aria-label', '開啟未讀通知動態牆');
    pillBtn.innerHTML = `
      <span class="bb-unread-wall-pill-icon" aria-hidden="true">${MEGAPHONE_SVG_HTML}</span>
      <span class="bb-unread-wall-pill-text"></span>
      <span class="bb-unread-wall-pill-dismiss" role="button" tabindex="0" title="收起" aria-label="收起最近通知">✕</span>
    `;
    document.body.appendChild(pillBtn);
    const pillTextEl = pillBtn.querySelector('.bb-unread-wall-pill-text');
    const pillDismissEl = pillBtn.querySelector('.bb-unread-wall-pill-dismiss');

    // --- Free drag & cross-tab position persistence ---
    const PILL_POS_STORAGE_KEY = 'bb_unread_wall_pill_pos_v1';
    const PILL_DRAG_THRESHOLD_PX = 5;
    let savedPillPos = null;
    let pillPositionLoaded = false;
    let pillDragState = null;
    let suppressNextPillClick = false;
    let suppressPillClickTimer = null;

    function normalizePillPos(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const anchorX = raw.anchorX === 'left' || raw.anchorX === 'right' ? raw.anchorX : null;
      const offsetX = Number(raw.offsetX);
      const top = Number(raw.top);
      if (!anchorX || !Number.isFinite(offsetX) || !Number.isFinite(top)) return null;
      return {
        anchorX,
        offsetX: Math.max(0, Math.round(offsetX)),
        top: Math.max(0, Math.round(top))
      };
    }

    // Gap between the pill and the bar above it in the default (never dragged) position.
    const PILL_DEFAULT_GAP_PX = 12;
    const PILL_EDGE_MARGIN_PX = 8;

    function getPillHorizontalBounds(width) {
      const viewportW = document.documentElement.clientWidth || window.innerWidth;
      const minLeft = PILL_EDGE_MARGIN_PX;
      const maxLeft = Math.max(minLeft, viewportW - width - PILL_EDGE_MARGIN_PX);
      return { minLeft, maxLeft, viewportW };
    }

    // `left` is the pill's (already horizontally clamped) x position: a sticky bar only blocks the
    // pill when they overlap horizontally. The board menu bar (#BH-menu-path) is centered and
    // narrower than wide viewports, so beside it the pill may sit right under the main nav.
    function getPillViewportBounds(width, height, left) {
      const margin = PILL_EDGE_MARGIN_PX;
      const { minLeft, maxLeft, viewportW } = getPillHorizontalBounds(width);
      const viewportH = document.documentElement.clientHeight || window.innerHeight;
      const pillLeft = Number.isFinite(left) ? left : maxLeft;
      const pillRight = pillLeft + width;
      let topObstacleBottom = 0;
      // `.c-fixed-header--scroll` is the sticky thread-title bar that replaces #BH-menu-path
      // once the page is scrolled (same centered span, 44–84px).
      for (const sel of ['.main-nav', '#BH-menu-path', '.c-fixed-header--scroll']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.right <= pillLeft || r.left >= pillRight) continue;
        if (r.height > 0 && r.bottom > 0 && r.bottom <= 160) {
          topObstacleBottom = Math.max(topObstacleBottom, Math.round(r.bottom));
        }
      }
      const minTop = Math.max(52, topObstacleBottom + margin);
      const maxTop = Math.max(minTop, viewportH - height - margin);
      return { minLeft, maxLeft, minTop, maxTop, viewportW, viewportH };
    }

    function applySavedPillPosition() {
      const width = pillBtn.offsetWidth || Math.round(pillBtn.getBoundingClientRect().width) || 160;
      const height = pillBtn.offsetHeight || Math.round(pillBtn.getBoundingClientRect().height) || 36;
      const { minLeft, maxLeft, viewportW } = getPillHorizontalBounds(width);
      if (!savedPillPos) {
        // Default: top-right (CSS right: 20px), just below whatever bar is actually above it.
        const defaultLeft = Math.max(minLeft, viewportW - width - 20);
        const { minTop } = getPillViewportBounds(width, height, defaultLeft);
        pillBtn.style.left = '';
        pillBtn.style.right = '';
        pillBtn.style.top = `${minTop - PILL_EDGE_MARGIN_PX + PILL_DEFAULT_GAP_PX}px`;
        return;
      }
      const rawLeft =
        savedPillPos.anchorX === 'right'
          ? viewportW - width - savedPillPos.offsetX
          : savedPillPos.offsetX;
      const clampedLeft = Math.max(minLeft, Math.min(maxLeft, Math.round(rawLeft)));
      const { minTop, maxTop } = getPillViewportBounds(width, height, clampedLeft);
      const clampedTop = Math.max(minTop, Math.min(maxTop, Math.round(savedPillPos.top)));
      pillBtn.style.left = `${clampedLeft}px`;
      pillBtn.style.right = 'auto';
      pillBtn.style.top = `${clampedTop}px`;
    }

    function savePillPosition(pos) {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        try {
          chrome.storage.local.set({ [PILL_POS_STORAGE_KEY]: pos });
        } catch (_) {}
      }
    }

    function loadPillPosition() {
      let settled = false;
      const finishLoad = (rawPos) => {
        if (settled) return;
        settled = true;
        savedPillPos = normalizePillPos(rawPos);
        pillPositionLoaded = true;
        if (!pillDragState) {
          syncPillVisibility();
        }
      };

      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        try {
          chrome.storage.local.get({ [PILL_POS_STORAGE_KEY]: null }, (res) => {
            if (chrome.runtime?.lastError) {
              finishLoad(null);
              return;
            }
            finishLoad(res?.[PILL_POS_STORAGE_KEY] ?? null);
          });
          return;
        } catch (_) {
          finishLoad(null);
          return;
        }
      }
      finishLoad(null);
    }

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && Object.prototype.hasOwnProperty.call(changes, PILL_POS_STORAGE_KEY)) {
          savedPillPos = normalizePillPos(changes[PILL_POS_STORAGE_KEY].newValue);
          pillPositionLoaded = true;
          if (!pillDragState) {
            syncPillVisibility();
          }
        }
      });
    }

    window.addEventListener('resize', () => {
      if (pillPositionLoaded && !pillDragState) {
        applySavedPillPosition();
      }
    });

    pillBtn.addEventListener('dragstart', (e) => {
      e.preventDefault();
    });

    pillBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.bb-unread-wall-pill-dismiss')) return;
      const rect = pillBtn.getBoundingClientRect();
      const inlineLeft = parseFloat(pillBtn.style.left);
      const inlineTop = parseFloat(pillBtn.style.top);
      const startLeft = Number.isFinite(inlineLeft)
        ? inlineLeft
        : pillBtn.offsetParent === null
          ? pillBtn.offsetLeft
          : Math.round(rect.left);
      const startTop = Number.isFinite(inlineTop)
        ? inlineTop
        : pillBtn.offsetParent === null
          ? pillBtn.offsetTop
          : Math.round(rect.top);
      pillDragState = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startLeft,
        startTop,
        width: pillBtn.offsetWidth || Math.round(rect.width) || 160,
        height: pillBtn.offsetHeight || Math.round(rect.height) || 36,
        dragging: false,
        lastLeft: startLeft,
        lastTop: startTop
      };
      try {
        pillBtn.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    pillBtn.addEventListener('pointermove', (e) => {
      if (!pillDragState || e.pointerId !== pillDragState.pointerId) return;
      const dx = e.clientX - pillDragState.startClientX;
      const dy = e.clientY - pillDragState.startClientY;
      if (!pillDragState.dragging) {
        if (Math.hypot(dx, dy) < PILL_DRAG_THRESHOLD_PX) return;
        pillDragState.dragging = true;
        pillBtn.classList.add('bb-dragging');
      }
      const { minLeft, maxLeft } = getPillHorizontalBounds(pillDragState.width);
      const nextLeft = Math.max(minLeft, Math.min(maxLeft, Math.round(pillDragState.startLeft + dx)));
      const { minTop, maxTop } = getPillViewportBounds(pillDragState.width, pillDragState.height, nextLeft);
      const nextTop = Math.max(minTop, Math.min(maxTop, Math.round(pillDragState.startTop + dy)));
      pillDragState.lastLeft = nextLeft;
      pillDragState.lastTop = nextTop;
      pillBtn.style.left = `${nextLeft}px`;
      pillBtn.style.right = 'auto';
      pillBtn.style.top = `${nextTop}px`;
    });

    function finishPillDrag(e, { cancelled = false } = {}) {
      if (!pillDragState || (e && e.pointerId !== pillDragState.pointerId)) return;
      const state = pillDragState;
      pillDragState = null;
      try {
        if (pillBtn.hasPointerCapture(state.pointerId)) {
          pillBtn.releasePointerCapture(state.pointerId);
        }
      } catch (_) {}
      pillBtn.classList.remove('bb-dragging');

      if (!state.dragging) return;

      suppressNextPillClick = true;
      if (suppressPillClickTimer) clearTimeout(suppressPillClickTimer);
      suppressPillClickTimer = setTimeout(() => {
        suppressNextPillClick = false;
        suppressPillClickTimer = null;
      }, 0);

      if (cancelled) {
        applySavedPillPosition();
        return;
      }

      const width = pillBtn.offsetWidth || state.width;
      const height = pillBtn.offsetHeight || state.height;
      const { minLeft, maxLeft, viewportW } = getPillHorizontalBounds(width);
      const finalLeft = Math.max(minLeft, Math.min(maxLeft, Math.round(state.lastLeft)));
      const { minTop, maxTop } = getPillViewportBounds(width, height, finalLeft);
      const finalTop = Math.max(minTop, Math.min(maxTop, Math.round(state.lastTop)));
      const distLeft = finalLeft;
      const distRight = Math.max(0, viewportW - (finalLeft + width));
      const nextPos =
        distLeft <= distRight
          ? { anchorX: 'left', offsetX: Math.round(distLeft), top: finalTop }
          : { anchorX: 'right', offsetX: Math.round(distRight), top: finalTop };
      savedPillPos = nextPos;
      applySavedPillPosition();
      savePillPosition(nextPos);
    }

    pillBtn.addEventListener('pointerup', (e) => finishPillDrag(e, { cancelled: false }));
    pillBtn.addEventListener('pointercancel', (e) => finishPillDrag(e, { cancelled: true }));

    // 2. Wall backdrop & dual-pane stage (primary vertical wall + slide-in ForumReply floor carousel)
    const backdrop = document.createElement('div');
    backdrop.className = 'bb-notice-dialog-backdrop bb-notice-wall-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', '未讀通知動態牆');
    backdrop.innerHTML = `
      <div class="bb-notice-wall-stage">
        <div class="bb-wall-primary-pane">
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
        <button type="button" class="bb-wall-left-peek-cover" aria-label="返回通知列表">
          <span class="bb-wall-left-peek-pill">← 返回通知</span>
        </button>
        <div class="bb-wall-reply-pane" aria-hidden="true">
          <button type="button" class="bb-wall-edge-btn bb-wall-edge-btn--prev bb-reply-edge-btn--prev" aria-label="切換上一樓">↑ 點擊切換上一樓</button>
          <div class="bb-wall-overscroll bb-wall-overscroll--top bb-reply-overscroll--top" aria-live="polite">
            <span class="bb-wall-overscroll-label">已經是本頁第一樓</span>
          </div>
          <div class="bb-wall-reply-track"></div>
          <div class="bb-wall-overscroll bb-wall-overscroll--bottom bb-reply-overscroll--bottom" aria-live="polite">
            <span class="bb-wall-overscroll-label">已經是最新樓層</span>
          </div>
          <button type="button" class="bb-wall-edge-btn bb-wall-edge-btn--next bb-reply-edge-btn--next" aria-label="切換下一樓">↓ 點擊切換下一樓</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    attachModalWheelLock(backdrop);

    const trackEl = backdrop.querySelector('.bb-notice-wall-track');
    const prevEdgeBtn = backdrop.querySelector('.bb-wall-primary-pane .bb-wall-edge-btn--prev');
    const nextEdgeBtn = backdrop.querySelector('.bb-wall-primary-pane .bb-wall-edge-btn--next');
    const topOverscrollEl = backdrop.querySelector('.bb-wall-primary-pane .bb-wall-overscroll--top');
    const bottomOverscrollEl = backdrop.querySelector('.bb-wall-primary-pane .bb-wall-overscroll--bottom');

    const leftPeekCover = backdrop.querySelector('.bb-wall-left-peek-cover');
    const replyPaneEl = backdrop.querySelector('.bb-wall-reply-pane');
    const replyTrackEl = backdrop.querySelector('.bb-wall-reply-track');
    const replyPrevEdgeBtn = backdrop.querySelector('.bb-reply-edge-btn--prev');
    const replyNextEdgeBtn = backdrop.querySelector('.bb-reply-edge-btn--next');
    const replyTopOverscrollEl = backdrop.querySelector('.bb-reply-overscroll--top');
    const replyBottomOverscrollEl = backdrop.querySelector('.bb-reply-overscroll--bottom');

    prevEdgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      goToIndex(activeIndex - 1);
    });
    nextEdgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      goToIndex(activeIndex + 1);
    });
    leftPeekCover.addEventListener('click', (e) => {
      e.stopPropagation();
      closeReplyPane();
    });
    replyPrevEdgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      goToReplyFloorIndex(replyActiveIndex - 1);
    });
    replyNextEdgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      goToReplyFloorIndex(replyActiveIndex + 1);
    });

    const WALL_BACKDROP_SELECTOR = '.bb-notice-wall-backdrop';
    const WALL_CACHE_KEY = 'bb_unread_wall_cache_v2';
    const WALL_CACHE_MAX_ITEMS = 10;
    let wallOwner = '';
    let sawAccountCookie = false;
    let wallSyncChannel = null;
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
    let replyOpen = false;
    let replyStandalone = false;
    let replySessionId = 0;
    let replySlots = [];
    let replyActiveIndex = 0;
    let replyTopOverscrollTimer = null;
    let replyBottomOverscrollTimer = null;
    let replyCleanupTimer = null;
    const quarantinedBgPosts = [];

    function normalizeCachedWallItem(item) {
      if (!item || typeof item !== 'object') return null;
      const events = Array.isArray(item.events)
        ? item.events.map((ev) => ({
            ...ev,
            isNew: ev?.isNew === true
          }))
        : [];
      const isNew =
        typeof item.isNew === 'boolean'
          ? item.isNew
          : events.some((ev) => ev.isNew === true);
      const kind = item.kind === 'forum-reply' ? 'forum-reply' : 'single-floor';
      return {
        ...item,
        kind,
        events,
        isNew
      };
    }

    function markWallItemAsOld(item) {
      const normalized = normalizeCachedWallItem(item);
      if (!normalized) return null;
      return {
        ...normalized,
        events: normalized.events.map((ev) => ({ ...ev, isNew: false })),
        isNew: false
      };
    }

    function buildWallItemsSignature(list) {
      if (!Array.isArray(list)) return '';
      return list
        .map((it) => {
          const evSig = (it?.events || [])
            .map((ev) => `${ev?.type || ''}:${ev?.commentId || ''}:${ev?.isNew === true ? 1 : 0}`)
            .join(',');
          return `${it?.key || ''}|${it?.latestDate || ''}|${it?.isNew === true ? 1 : 0}|${evSig}`;
        })
        .join('||');
    }

    function saveWallCache() {
      if (!wallOwner) return;
      try {
        if (cachedWallItems.length === 0 || cachedDismissed) {
          sessionStorage.removeItem(WALL_CACHE_KEY);
          return;
        }
        sessionStorage.setItem(
          WALL_CACHE_KEY,
          JSON.stringify({ owner: wallOwner, items: cachedWallItems, lastIndex: cachedLastIndex })
        );
      } catch (_) {}
    }

    function loadWallCache() {
      try {
        const raw = sessionStorage.getItem(WALL_CACHE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!wallOwner || parsed?.owner !== wallOwner) {
          sessionStorage.removeItem(WALL_CACHE_KEY);
          return;
        }
        if (Array.isArray(parsed.items) && parsed.items.length > 0) {
          cachedWallItems = parsed.items.slice(0, WALL_CACHE_MAX_ITEMS).map(normalizeCachedWallItem).filter(Boolean);
          cachedLastIndex = Math.max(0, Math.min(cachedWallItems.length - 1, Number(parsed.lastIndex) || 0));
          cachedDismissed = false;
        }
      } catch (_) {}
    }

    // The native navigation fills in the account asynchronously. Never attribute
    // the previous document's notifications to a newly signed-in account.
    function readWallOwner() {
      const navUid = document.querySelector('.main-nav .member-popover__account')?.textContent.trim().toLowerCase();
      const cookieUid = /(?:^|;\s*)BAHAID=[^;]+/.test(document.cookie) ? S.resolveMyUserId().toLowerCase() : '';
      if (cookieUid) sawAccountCookie = true;
      if (sawAccountCookie && !cookieUid) return '';
      if (navUid && cookieUid && navUid !== cookieUid) return '';
      const uid = navUid || cookieUid;
      return /^[a-z0-9_]+$/.test(uid) ? uid : '';
    }

    function refreshWallOwner() {
      const uid = readWallOwner();
      if (uid === wallOwner) return;
      wallSyncChannel?.close();
      wallSyncChannel = null;
      if (wallOwner) {
        try { sessionStorage.removeItem(WALL_CACHE_KEY); } catch (_) {}
      }
      wallOwner = uid;
      cachedWallItems = [];
      cachedLastIndex = 0;
      cachedDismissed = false;
      consumedBadgeSignature = null;
      closeWall();
      if (uid) {
        loadWallCache();
        if (typeof BroadcastChannel === 'function') {
          wallSyncChannel = new BroadcastChannel('bb-unread-wall-sync:' + uid);
          wallSyncChannel.addEventListener('message', receiveWallSync);
        }
      }
      syncPillVisibility();
    }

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

    function revealPillIfReady() {
      if (wallOpen || !pillPositionLoaded) {
        pillBtn.classList.remove('bb-visible');
        return;
      }
      const wasVisible = pillBtn.classList.contains('bb-visible');
      if (!pillDragState) {
        applySavedPillPosition();
      }
      if (!wasVisible) {
        void pillBtn.offsetWidth;
      }
      pillBtn.classList.add('bb-visible');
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
        revealPillIfReady();
        return;
      }

      if (wallOwner && cachedWallItems.length > 0 && !cachedDismissed) {
        pillBtn.classList.add('bb-unread-wall-pill--recent');
        pillTextEl.textContent = `最近通知 (${cachedLastIndex + 1}/${cachedWallItems.length})`;
        pillBtn.setAttribute('aria-label', `重新開啟最近通知（第 ${cachedLastIndex + 1} / ${cachedWallItems.length} 則）`);
        revealPillIfReady();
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

    function mergeIntoRecentCache(newItems) {
      const byKey = new Map();
      for (const item of newItems) {
        const normalized = normalizeCachedWallItem(item);
        if (normalized?.key && !byKey.has(normalized.key)) {
          byKey.set(normalized.key, normalized);
        }
      }
      for (const oldItem of cachedWallItems) {
        if (oldItem?.key && !byKey.has(oldItem.key)) {
          const downgraded = markWallItemAsOld(oldItem);
          if (downgraded) {
            byKey.set(downgraded.key, downgraded);
          }
        }
      }
      cachedWallItems = Array.from(byKey.values()).slice(0, WALL_CACHE_MAX_ITEMS);
      cachedLastIndex = 0;
      if (cachedWallItems.length > 0) {
        cachedDismissed = false;
      }
      saveWallCache();
      if (wallSyncChannel && cachedWallItems.length > 0) {
        try {
          wallSyncChannel.postMessage({ type: 'wall-synced', items: cachedWallItems });
        } catch (_) {}
      }
      return cachedWallItems;
    }

    function receiveWallSync(event) {
      refreshWallOwner();
      if (!wallOwner || event.currentTarget !== wallSyncChannel) return;
      const msg = event.data;
      if (msg?.type !== 'wall-synced' || !Array.isArray(msg.items) || !msg.items.length) return;
      cachedWallItems = msg.items.map(normalizeCachedWallItem).filter(Boolean).slice(0, WALL_CACHE_MAX_ITEMS);
      cachedLastIndex = 0;
      saveWallCache();
      window.dispatchEvent(new CustomEvent('bb:clear-notice-badge', { detail: { broadcast: false } }));
      syncPillVisibility();
    }

    function inferSwitchNameFromNativeItem(li, url, msgText) {
      const btnName = li.querySelector('button[data-notification-name]')?.getAttribute('data-notification-name');
      if (btnName && Object.prototype.hasOwnProperty.call(ALLOWED_SWITCH_META, btnName)) {
        return btnName;
      }
      if (/\/C\.php/i.test(url) && /新的回應/.test(msgText)) return 'ForumReply';
      if (/回覆了你的留言|回覆.*留言/.test(msgText)) return 'ForumCommentReply';
      if (/提到了你|提及|標記/.test(msgText)) return 'ForumCommentTag';
      if (/推了.*留言|留言.*推/.test(msgText)) return 'ForumCommentGp';
      if (/獲得.*推/.test(msgText)) return 'ForumGp';
      if (/留言/.test(msgText) || /#comment\d+|#Commendlist_/i.test(url)) return 'ForumComment';
      return '';
    }

    function syncCacheFromNativeNotificationTab() {
      refreshWallOwner();
      if (!wallOwner) return;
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

      const nextItems = parsed.slice(0, WALL_CACHE_MAX_ITEMS);
      const changed = buildWallItemsSignature(nextItems) !== buildWallItemsSignature(cachedWallItems);

      if (!changed) return;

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
        noticeTabObserver.observe(tabEl, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class']
        });
        syncCacheFromNativeNotificationTab();
      }
    }

    try { sessionStorage.removeItem('bb_unread_wall_cache_v1'); } catch (_) {}
    loadPillPosition();
    refreshWallOwner();
    if (!wallOwner && document.readyState === 'complete') loadWallCache();
    window.addEventListener('load', () => {
      refreshWallOwner();
      if (!wallOwner) loadWallCache();
      if (pillPositionLoaded && !pillDragState) {
        applySavedPillPosition();
      }
    }, { once: true });
    window.addEventListener('pageshow', refreshWallOwner);
    window.addEventListener('focus', refreshWallOwner);
    document.addEventListener('visibilitychange', refreshWallOwner);
    window.cookieStore?.addEventListener('change', refreshWallOwner);
    attachBadgeObserver();
    attachNativeNoticeTabObserver();
    const navEl = document.querySelector('.main-nav');
    if (navEl) {
      const navObserver = new MutationObserver(() => {
        refreshWallOwner();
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
      if (payload?.error) throw new Error('通知服務回傳錯誤');
      const list = payload?.data?.list;
      if (!Array.isArray(list) || list.some(item =>
        typeof item?.url !== 'string' || !URL.canParse(item.url) || typeof item.new !== 'boolean'
      )) throw new Error('通知資料格式異常');
      return list;
    }

    function parseSupportedNoticeTarget(item) {
      if (!item) return null;
      const switchName = item?.switch?.name;
      if (!switchName || !Object.prototype.hasOwnProperty.call(ALLOWED_SWITCH_META, switchName)) {
        return null;
      }
      if (!item.url || typeof item.url !== 'string') return null;

      let parsed;
      try {
        parsed = new URL(item.url, 'https://forum.gamer.com.tw/');
      } catch (_) {
        return null;
      }
      if (parsed.origin !== 'https://forum.gamer.com.tw') {
        return null;
      }

      if (switchName === 'ForumReply') {
        if (!/^\/C\.php$/i.test(parsed.pathname)) return null;
        const bsn = parsed.searchParams.get('bsn');
        const snA = parsed.searchParams.get('snA');
        if (!bsn || !snA) return null;
        return { kind: 'forum-reply', switchName, parsed, bsn, snA };
      }

      if (!/^\/Co\.php$/i.test(parsed.pathname)) {
        return null;
      }

      const bsn = parsed.searchParams.get('bsn');
      const sn = parsed.searchParams.get('sn');
      if (!bsn || !sn) return null;
      return { kind: 'single-floor', switchName, parsed, bsn, sn };
    }

    function countUnsupportedNewNotifications(rawList) {
      if (!Array.isArray(rawList)) return 0;
      let count = 0;
      for (const item of rawList) {
        if (!item || item.new !== true) continue;
        if (!parseSupportedNoticeTarget(item)) {
          count++;
        }
      }
      return count;
    }

    function parseAndMergeNotifications(rawList, { onlyNew = true } = {}) {
      const byKey = new Map();

      for (const item of rawList) {
        if (!item || (onlyNew && item.new !== true)) continue;
        const target = parseSupportedNoticeTarget(item);
        if (!target) continue;
        const { kind, switchName, parsed, bsn, sn, snA } = target;
        const messageText = stripHtmlToText(item.message || '');
        const isNew = item.new === true;

        if (kind === 'forum-reply') {
          const replyKey = `reply:${bsn}:${snA}`;
          const threadTitle = extractReplyThreadTitle(messageText);
          const fetchUrl = `https://forum.gamer.com.tw/C.php?bsn=${encodeURIComponent(bsn)}&snA=${encodeURIComponent(snA)}&last=1`;
          const eventObj = {
            type: switchName,
            meta: ALLOWED_SWITCH_META[switchName],
            message: messageText,
            date: typeof item.date === 'string' ? item.date.trim() : '',
            image: typeof item.image === 'string' ? item.image : '',
            notificationKey: item.notificationKey || '',
            url: parsed.toString(),
            commentId: null,
            isNew
          };

          let group = byKey.get(replyKey);
          if (!group) {
            group = {
              kind: 'forum-reply',
              key: replyKey,
              bsn,
              snA,
              fetchUrl,
              openUrl: parsed.toString(),
              threadTitle,
              events: [],
              highlightCommentIds: [],
              hasGroupedNewComment: false,
              isNew: false,
              latestDate: eventObj.date,
              fallbackTitle: threadTitle
            };
            byKey.set(replyKey, group);
          }

          group.events.push(eventObj);
          if (isNew) {
            group.isNew = true;
          }
          continue;
        }

        const floorKey = `${bsn}:${sn}`;
        const hash = parsed.hash || '';
        const commentMatch = hash.match(/^#comment(\d+)$/i);
        const commentId = commentMatch ? commentMatch[1] : null;

        const eventObj = {
          type: switchName,
          meta: ALLOWED_SWITCH_META[switchName],
          message: messageText,
          date: typeof item.date === 'string' ? item.date.trim() : '',
          image: typeof item.image === 'string' ? item.image : '',
          notificationKey: item.notificationKey || '',
          url: parsed.toString(),
          commentId,
          isNew
        };

        let group = byKey.get(floorKey);
        if (!group) {
          group = {
            kind: 'single-floor',
            key: floorKey,
            bsn,
            sn,
            fetchUrl: `https://forum.gamer.com.tw/Co.php?bsn=${encodeURIComponent(bsn)}&sn=${encodeURIComponent(sn)}`,
            openUrl: parsed.toString(),
            events: [],
            highlightCommentIds: [],
            hasGroupedNewComment: false,
            isNew: false,
            latestDate: eventObj.date,
            fallbackTitle: messageText.slice(0, 64) || '未讀通知'
          };
          byKey.set(floorKey, group);
        }

        group.events.push(eventObj);
        if (isNew) {
          group.isNew = true;
        }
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

      return Array.from(byKey.values());
    }

    // --- DOM ID quarantine for background page & inactive wall slots ---
    function stashSlotIds(slot, prefixOverride = null) {
      if (!slot || slot.idsStashed || !slot.bodyEl) return;
      const stashedIds = [];
      const stashedSnbs = [];
      const prefix = prefixOverride || `__bb_w${slot.index}_`;

      for (const el of slot.bodyEl.querySelectorAll('[id]')) {
        const origId = el.id;
        if (!origId) continue;
        stashedIds.push({ el, id: origId });
        el.id = makeStashedId(origId, prefix);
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
          const dialogPost = syncFromBodyEl.querySelector(`#${escapeSelectorId(entry.originalPostId)}`);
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
        const bgPost = center.querySelector(`section.c-section[id="${escapeSelectorId(postId)}"]`);
        if (!bgPost) continue;

        const stashedIds = [];
        for (const el of [bgPost, ...bgPost.querySelectorAll('[id]')]) {
          const origId = el.id;
          if (!origId) continue;
          stashedIds.push({ el, id: origId });
          el.id = makeStashedId(origId, '__bb_bg_');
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

        const dialogPost = slot.bodyEl?.querySelector(`#${escapeSelectorId(postId)}`);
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
      const targetEl = slot.bodyEl.querySelector(`#Commendcontent_${escapeSelectorId(commentId)}`);
      if (!targetEl) return false;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      targetEl.classList.remove('bb-comment-highlight');
      void targetEl.offsetWidth;
      targetEl.classList.add('bb-comment-highlight');
      return true;
    }

    function activateLoadedSlot(slot, sessionId) {
      if (!slot || slot.state !== 'loaded' || sessionId !== wallSessionId) return;

      for (const other of slots) {
        if (other !== slot && other.state === 'loaded') {
          stashSlotIds(other);
        }
      }

      restoreSlotIds(slot);
      quarantineBackgroundForSlot(slot);

      if (!slot.hydrated) {
        slot.hydrated = true;
        window.dispatchEvent(
          new CustomEvent('bb:hydrate-posts', {
            detail: {
              containerSelector: `.bb-notice-wall-slot[data-bb-wall-slot="${slot.index}"] .bb-notice-dialog-body`,
              coAssets: slot.coAssets || null
            }
          })
        );
      }

      if (!slot.scrollApplied) {
        slot.scrollApplied = true;
        requestAnimationFrame(() => {
          if (sessionId !== wallSessionId || activeIndex !== slot.index) return;
          const commentIds = slot.item.highlightCommentIds || [];
          let scrolledToComment = false;
          for (const cid of commentIds) {
            const el = slot.bodyEl.querySelector(`#Commendcontent_${escapeSelectorId(cid)}`);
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
      if (!slot || slot.state === 'loading' || slot.state === 'loaded' || slot.state === 'ready-entry') return;
      if (slot.item?.kind === 'forum-reply') {
        slot.state = 'ready-entry';
        return;
      }
      slot.state = 'loading';

      try {
        const res = await fetch(slot.item.fetchUrl, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        if (sessionId !== wallSessionId) return;

        const doc = new DOMParser().parseFromString(html, 'text/html');
        ensureCoTemplatesFromDoc(doc);
        slot.coAssets = extractCoAssetUrls(doc);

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
        const thread = S.readThreadSource(doc, slot.item.fetchUrl);
        const postIds = [];
        for (const post of posts) {
          const imported = document.importNode(post, true);
          S.previewThreads.set(imported, thread);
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

    // --- Right Slide-In ForumReply Floor Carousel ---
    function computeInitialReplyFloorIndex(posts, myUid) {
      if (!Array.isArray(posts) || posts.length === 0) return 0;
      const normalizedMe = String(myUid || '').trim().toLowerCase();
      if (normalizedMe) {
        let myLastIdx = -1;
        for (let i = 0; i < posts.length; i++) {
          const uid = (posts[i]?.querySelector('.userid')?.textContent || '').trim().toLowerCase();
          if (uid && uid === normalizedMe) {
            myLastIdx = i;
          }
        }
        if (myLastIdx >= 0) {
          return myLastIdx + 1 < posts.length ? myLastIdx + 1 : posts.length - 1;
        }
      }
      return posts.length - 1;
    }

    function clearReplyOverscrollFeedback() {
      if (replyTopOverscrollTimer) {
        clearTimeout(replyTopOverscrollTimer);
        replyTopOverscrollTimer = null;
      }
      if (replyBottomOverscrollTimer) {
        clearTimeout(replyBottomOverscrollTimer);
        replyBottomOverscrollTimer = null;
      }
      replyTopOverscrollEl.classList.remove('bb-overscroll-active');
      replyBottomOverscrollEl.classList.remove('bb-overscroll-active');
    }

    function triggerReplyOverscroll(edge) {
      if (!wallOpen || !replyOpen || replySlots.length === 0) return;
      const isTop = edge === 'top';
      const el = isTop ? replyTopOverscrollEl : replyBottomOverscrollEl;
      const otherEl = isTop ? replyBottomOverscrollEl : replyTopOverscrollEl;

      otherEl.classList.remove('bb-overscroll-active');
      if (isTop && replyTopOverscrollTimer) {
        clearTimeout(replyTopOverscrollTimer);
        replyTopOverscrollTimer = null;
      } else if (!isTop && replyBottomOverscrollTimer) {
        clearTimeout(replyBottomOverscrollTimer);
        replyBottomOverscrollTimer = null;
      }

      el.classList.remove('bb-overscroll-active');
      void el.offsetHeight;
      el.classList.add('bb-overscroll-active');

      const timer = setTimeout(() => {
        el.classList.remove('bb-overscroll-active');
        if (isTop) {
          replyTopOverscrollTimer = null;
        } else {
          replyBottomOverscrollTimer = null;
        }
      }, 760);

      if (isTop) {
        replyTopOverscrollTimer = timer;
      } else {
        replyBottomOverscrollTimer = timer;
      }
    }

    function activateReplyFloorSlot(slot, rSessionId) {
      if (!slot || rSessionId !== replySessionId || !replyOpen) return;

      for (const other of replySlots) {
        if (other !== slot) {
          stashSlotIds(other, `__bb_r${other.index}_`);
        }
      }

      restoreSlotIds(slot);
      quarantineBackgroundForSlot(slot);

      if (!slot.hydrated) {
        slot.hydrated = true;
        window.dispatchEvent(
          new CustomEvent('bb:hydrate-posts', {
            detail: {
              containerSelector: `.bb-reply-wall-slot[data-bb-reply-slot="${slot.index}"] .bb-notice-dialog-body`,
              coAssets: slot.coAssets || null
            }
          })
        );
      }
    }

    function goToReplyFloorIndex(nextIndex, { instant = false } = {}) {
      if (!wallOpen || !replyOpen || replySlots.length === 0) return;
      if (nextIndex < 0) {
        triggerReplyOverscroll('top');
        return;
      }
      if (nextIndex >= replySlots.length) {
        triggerReplyOverscroll('bottom');
        return;
      }

      const prevSlot = replySlots[replyActiveIndex];
      const changed = nextIndex !== replyActiveIndex;

      if (changed) {
        hideOpenPopoversInBackdrop(backdrop, WALL_BACKDROP_SELECTOR);
      }

      if (changed && prevSlot) {
        restoreBackgroundPosts({ syncFromBodyEl: prevSlot.bodyEl });
        stashSlotIds(prevSlot, `__bb_r${prevSlot.index}_`);
      }

      replyActiveIndex = nextIndex;
      clearReplyOverscrollFeedback();

      if (instant) {
        replyTrackEl.classList.add('bb-wall-no-anim');
      } else {
        replyTrackEl.classList.remove('bb-wall-no-anim');
      }
      replyTrackEl.style.transform = `translate3d(0, calc(${-replyActiveIndex} * (var(--bb-wall-card-h) + var(--bb-wall-gap))), 0)`;
      if (instant) {
        void replyTrackEl.offsetHeight;
        replyTrackEl.classList.remove('bb-wall-no-anim');
      }

      replySlots.forEach((slot, idx) => {
        const isActive = idx === replyActiveIndex;
        slot.slotEl.classList.toggle('bb-wall-slot--active', isActive);
        slot.cardEl.classList.toggle('bb-wall-card--active', isActive);
        slot.cardEl.classList.toggle('bb-wall-card--prev', idx === replyActiveIndex - 1);
        slot.cardEl.classList.toggle('bb-wall-card--next', idx === replyActiveIndex + 1);
        slot.slotEl.setAttribute('aria-hidden', isActive ? 'false' : 'true');
      });

      const hasPrev = replyActiveIndex > 0;
      const hasNext = replyActiveIndex < replySlots.length - 1;
      replyPrevEdgeBtn.classList.toggle('bb-visible', hasPrev);
      replyNextEdgeBtn.classList.toggle('bb-visible', hasNext);

      activateReplyFloorSlot(replySlots[replyActiveIndex], replySessionId);
    }

    function renderReplyLoadingCard(title, openUrl) {
      replySlots = [];
      replyActiveIndex = 0;
      replyTrackEl.classList.add('bb-wall-no-anim');
      replyTrackEl.style.transform = 'translate3d(0, 0, 0)';
      replyPrevEdgeBtn.classList.remove('bb-visible');
      replyNextEdgeBtn.classList.remove('bb-visible');
      clearReplyOverscrollFeedback();

      replyTrackEl.innerHTML = `
        <div class="bb-notice-wall-slot bb-reply-wall-slot">
          <div class="bb-notice-dialog-card bb-wall-card bb-reply-floor-card bb-wall-card--active">
            <div class="bb-notice-dialog-header">
              <div class="bb-notice-dialog-title"></div>
              <div class="bb-notice-dialog-actions">
                <a class="bb-notice-dialog-ext" target="_blank" rel="noopener">查看全文 ↗</a>
                <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
              </div>
            </div>
            <div class="bb-notice-dialog-body">${buildSplitSkeletonHTML()}</div>
          </div>
        </div>
      `;

      const titleEl = replyTrackEl.querySelector('.bb-notice-dialog-title');
      titleEl.textContent = title || '載入最新回應中…';
      titleEl.title = title || '';
      const extEl = replyTrackEl.querySelector('.bb-notice-dialog-ext');
      extEl.href = openUrl || ALL_NOTICES_URL;
      replyTrackEl.querySelector('.bb-modal-close')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeWall();
      });
    }

    function renderReplyErrorCard(title, openUrl, message) {
      replySlots = [];
      replyActiveIndex = 0;
      replyTrackEl.classList.add('bb-wall-no-anim');
      replyTrackEl.style.transform = 'translate3d(0, 0, 0)';
      replyPrevEdgeBtn.classList.remove('bb-visible');
      replyNextEdgeBtn.classList.remove('bb-visible');
      clearReplyOverscrollFeedback();

      replyTrackEl.innerHTML = `
        <div class="bb-notice-wall-slot bb-reply-wall-slot">
          <div class="bb-notice-dialog-card bb-wall-card bb-reply-floor-card bb-wall-card--active">
            <div class="bb-notice-dialog-header">
              <div class="bb-notice-dialog-title"></div>
              <div class="bb-notice-dialog-actions">
                <a class="bb-notice-dialog-ext" target="_blank" rel="noopener">查看全文 ↗</a>
                <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
              </div>
            </div>
            <div class="bb-notice-dialog-body">
              <div class="bb-notice-dialog-loading"></div>
            </div>
          </div>
        </div>
      `;

      const titleEl = replyTrackEl.querySelector('.bb-notice-dialog-title');
      titleEl.textContent = title || '最新回應';
      titleEl.title = title || '';
      const extEl = replyTrackEl.querySelector('.bb-notice-dialog-ext');
      extEl.href = openUrl || ALL_NOTICES_URL;
      replyTrackEl.querySelector('.bb-notice-dialog-loading').textContent =
        message || '找不到對應的文章樓層，請點右上角「查看全文 ↗」查看。';
      replyTrackEl.querySelector('.bb-modal-close')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeWall();
      });
    }

    function renderReplyFloorCards(posts, doc, item, rSessionId) {
      if (rSessionId !== replySessionId || !replyOpen) return;

      const coAssets = extractCoAssetUrls(doc);
      const thread = S.readThreadSource(doc, item.fetchUrl);
      const resolvedTitle =
        posts[0]?.querySelector('.c-post__header__title')?.textContent?.trim() ||
        item.threadTitle ||
        item.fallbackTitle ||
        '最新回應';
      const openUrl = item.openUrl || item.fetchUrl;
      const initialIdx = computeInitialReplyFloorIndex(posts, wallOwner || S.resolveMyUserId());

      replySlots = [];
      replyActiveIndex = 0;
      replyTrackEl.innerHTML = '';

      const frag = document.createDocumentFragment();
      posts.forEach((post, idx) => {
        const slotEl = document.createElement('div');
        slotEl.className = 'bb-notice-wall-slot bb-reply-wall-slot';
        slotEl.dataset.bbReplySlot = String(idx);

        const cardEl = document.createElement('div');
        cardEl.className = 'bb-notice-dialog-card bb-wall-card bb-reply-floor-card';
        cardEl.innerHTML = `
          <div class="bb-notice-dialog-header">
            <div class="bb-notice-dialog-title"></div>
            <div class="bb-notice-dialog-actions">
              <a class="bb-notice-dialog-ext" target="_blank" rel="noopener">查看全文 ↗</a>
              <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
            </div>
          </div>
          <div class="bb-notice-dialog-body"></div>
          <button type="button" class="bb-wall-peek-cover" aria-label="切換至此樓層卡片"></button>
        `;

        const titleEl = cardEl.querySelector('.bb-notice-dialog-title');
        titleEl.textContent = resolvedTitle;
        titleEl.title = resolvedTitle;

        const extLinkEl = cardEl.querySelector('.bb-notice-dialog-ext');
        extLinkEl.href = openUrl;

        const closeBtn = cardEl.querySelector('.bb-modal-close');
        const peekCover = cardEl.querySelector('.bb-wall-peek-cover');
        const bodyEl = cardEl.querySelector('.bb-notice-dialog-body');

        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeWall();
        });
        peekCover.addEventListener('click', (e) => {
          e.stopPropagation();
          goToReplyFloorIndex(idx);
        });

        const imported = document.importNode(post, true);
        S.previewThreads.set(imported, thread);
        imported.querySelectorAll('img.lazyload[data-src], iframe.lazyload[data-src]').forEach((el) => {
          el.src = el.getAttribute('data-src');
          el.classList.remove('lazyload');
          el.classList.add('lazyloaded');
        });
        renderTwitterPost(imported, {
          layout: 'split',
          fallbackFloorHref: openUrl,
          openInNewTab: true
        });
        bodyEl.appendChild(imported);

        slotEl.appendChild(cardEl);
        frag.appendChild(slotEl);

        const slotObj = {
          index: idx,
          slotEl,
          cardEl,
          bodyEl,
          postIds: imported.id ? [imported.id] : [],
          stashedIds: [],
          stashedSnbs: [],
          idsStashed: false,
          hydrated: false,
          coAssets
        };
        stashSlotIds(slotObj, `__bb_r${idx}_`);
        replySlots.push(slotObj);
      });

      replyTrackEl.appendChild(frag);
      goToReplyFloorIndex(initialIdx, { instant: true });
    }

    async function openReplyPane(item, { standalone = false } = {}) {
      if (!item?.fetchUrl) return;
      refreshWallOwner();

      if (replyCleanupTimer) {
        clearTimeout(replyCleanupTimer);
        replyCleanupTimer = null;
      }

      if (standalone) {
        const singleDialogClose = document.querySelector(
          '.bb-notice-dialog-backdrop.bb-open:not(.bb-notice-wall-backdrop) .bb-modal-close'
        );
        if (singleDialogClose) singleDialogClose.click();
        if (wallOpen && !replyStandalone) {
          closeWall();
        }
        wallOpen = true;
        replyOpen = true;
        replyStandalone = true;
        pillBtn.classList.remove('bb-visible');
        backdrop.classList.add('bb-wall-reply-no-anim', 'bb-open', 'bb-wall-reply-open', 'bb-wall-reply-standalone');
        replyPaneEl.setAttribute('aria-hidden', 'false');
        void backdrop.offsetWidth;
        backdrop.classList.remove('bb-wall-reply-no-anim');
      } else {
        if (!wallOpen) return;
        hideOpenPopoversInBackdrop(backdrop, WALL_BACKDROP_SELECTOR);
        const activePrimary = slots[activeIndex];
        if (activePrimary && activePrimary.state === 'loaded') {
          restoreBackgroundPosts({ syncFromBodyEl: activePrimary.bodyEl });
          stashSlotIds(activePrimary);
        }
        replyOpen = true;
        replyStandalone = false;
        backdrop.classList.remove('bb-wall-reply-standalone');
        backdrop.classList.add('bb-wall-reply-open');
        replyPaneEl.setAttribute('aria-hidden', 'false');
      }

      const rSessionId = ++replySessionId;
      const openUrl = item.openUrl || item.fetchUrl;
      const title = item.threadTitle || item.fallbackTitle || '最新回應';
      renderReplyLoadingCard(title, openUrl);

      try {
        const res = await fetch(item.fetchUrl, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        if (rSessionId !== replySessionId || !replyOpen || !wallOpen) return;

        const doc = new DOMParser().parseFromString(html, 'text/html');
        ensureCoTemplatesFromDoc(doc);
        const posts = Array.from(doc.querySelectorAll('section.c-section[id^="post_"]'));
        if (posts.length === 0) {
          renderReplyErrorCard(title, openUrl, '找不到對應的文章樓層，請點右上角「查看全文 ↗」查看。');
          return;
        }

        renderReplyFloorCards(posts, doc, item, rSessionId);
      } catch (err) {
        if (rSessionId !== replySessionId || !replyOpen || !wallOpen) return;
        renderReplyErrorCard(
          title,
          openUrl,
          `載入失敗（${err?.message || '網路錯誤'}），請點右上角「查看全文 ↗」查看。`
        );
      }
    }

    function closeReplyPane({ instant = false } = {}) {
      if (!replyOpen) return;
      if (replyStandalone) {
        closeWall();
        return;
      }

      hideOpenPopoversInBackdrop(backdrop, WALL_BACKDROP_SELECTOR);
      const activeReply = replySlots[replyActiveIndex];
      if (activeReply) {
        restoreBackgroundPosts({ syncFromBodyEl: activeReply.bodyEl });
        stashSlotIds(activeReply, `__bb_r${activeReply.index}_`);
      }

      replySessionId++;
      replyOpen = false;
      replyPrevEdgeBtn.classList.remove('bb-visible');
      replyNextEdgeBtn.classList.remove('bb-visible');
      clearReplyOverscrollFeedback();
      replyPaneEl.setAttribute('aria-hidden', 'true');
      backdrop.classList.remove('bb-wall-reply-open');

      const clearDom = () => {
        if (replyOpen) return;
        replyTrackEl.innerHTML = '';
        replySlots = [];
        replyActiveIndex = 0;
        replyCleanupTimer = null;
      };
      if (replyCleanupTimer) {
        clearTimeout(replyCleanupTimer);
        replyCleanupTimer = null;
      }
      if (instant) {
        clearDom();
      } else {
        replyCleanupTimer = setTimeout(clearDom, 360);
      }

      const activePrimary = slots[activeIndex];
      if (activePrimary && activePrimary.state === 'loaded' && wallOpen) {
        activateLoadedSlot(activePrimary, wallSessionId);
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

      if (changed) {
        hideOpenPopoversInBackdrop(backdrop, WALL_BACKDROP_SELECTOR);
      }

      if (changed && prevSlot && prevSlot.state === 'loaded') {
        restoreBackgroundPosts({ syncFromBodyEl: prevSlot.bodyEl });
        stashSlotIds(prevSlot);
      }

      activeIndex = clamped;
      const historyIndex = cachedWallItems.findIndex(item => item.key === slots[activeIndex].item.key);
      if (historyIndex >= 0) cachedLastIndex = historyIndex;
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

      const hasPrev = activeIndex > 0;
      const hasNext = activeIndex < slots.length - 1;
      const prevIsOld = hasPrev && slots[activeIndex - 1]?.item?.isNew !== true;
      const nextIsOld = hasNext && slots[activeIndex + 1]?.item?.isNew !== true;
      prevEdgeBtn.classList.toggle('bb-visible', hasPrev);
      prevEdgeBtn.classList.toggle('bb-wall-edge-btn--old', prevIsOld);
      nextEdgeBtn.classList.toggle('bb-visible', hasNext);
      nextEdgeBtn.classList.toggle('bb-wall-edge-btn--old', nextIsOld);

      const sessionId = wallSessionId;
      const currentSlot = slots[activeIndex];
      if (currentSlot.state === 'loaded') {
        activateLoadedSlot(currentSlot, sessionId);
      } else {
        void ensureSlotLoaded(activeIndex, sessionId);
      }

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
        const isNewTag = ev.isNew === true;
        const toneClass = isNewTag
          ? `bb-wall-tone-${ev.meta.tone}`
          : 'bb-wall-tone-read bb-wall-header-tag--old';
        const tag = document.createElement(isJumpable ? 'button' : 'span');
        if (isJumpable) tag.type = 'button';
        tag.className = `bb-wall-header-tag ${toneClass}${isJumpable ? ' bb-wall-header-tag--jump' : ''}`;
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

    function buildOtherNoticeBarEl({ otherNewCount, hasNewSingleFloor }) {
      const bar = document.createElement('div');
      bar.className = 'bb-wall-other-notice-bar';
      bar.setAttribute('role', 'status');
      bar.setAttribute('aria-live', 'polite');
      bar.innerHTML = `
        <span class="bb-wall-other-notice-icon" aria-hidden="true">${MEGAPHONE_SVG_HTML}</span>
        <span class="bb-wall-other-notice-text"></span>
        <a class="bb-wall-other-notice-link" href="${ALL_NOTICES_URL}" target="_blank" rel="noopener">查看全部通知 ↗</a>
        <button type="button" class="bb-wall-other-notice-close" title="關閉提示" aria-label="關閉提示">✕</button>
      `;
      const textEl = bar.querySelector('.bb-wall-other-notice-text');
      textEl.textContent = hasNewSingleFloor
        ? `另有 ${otherNewCount} 則其他類型未讀通知（如站內信／系統通知）`
        : `本次未讀通知為其他類型（共 ${otherNewCount} 則，如站內信／系統通知），以下顯示最近通知`;
      bar.querySelector('.bb-wall-other-notice-close')?.addEventListener('click', (e) => {
        e.stopPropagation();
        bar.remove();
      });
      return bar;
    }

    function renderWallCards(mergedItems, { initialIndex = 0, otherNewCount = 0, hasNewSingleFloor = true } = {}) {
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

        const isForumReply = item.kind === 'forum-reply';
        const cardEl = document.createElement('div');
        cardEl.className = `bb-notice-dialog-card bb-wall-card${isForumReply ? ' bb-wall-card--reply-entry' : ''}`;
        cardEl.innerHTML = `
          <div class="bb-notice-dialog-header">
            <div class="bb-wall-header-main">
              <div class="bb-notice-dialog-title"></div>
            </div>
            <div class="bb-notice-dialog-actions">
              <span class="bb-wall-header-counter">${idx + 1} / ${total}</span>
              <a class="bb-notice-dialog-ext" target="_blank" rel="noopener">${isForumReply ? '查看全文 ↗' : '新分頁開啟 ↗'}</a>
              <button type="button" class="bb-modal-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
            </div>
          </div>
          <div class="bb-notice-dialog-body${isForumReply ? ' bb-wall-reply-entry-body' : ''}">${isForumReply ? '' : buildSplitSkeletonHTML()}</div>
          <button type="button" class="bb-wall-peek-cover" aria-label="切換至此通知卡片"></button>
        `;

        if (idx === 0 && otherNewCount > 0) {
          const bodyNode = cardEl.querySelector('.bb-notice-dialog-body');
          cardEl.insertBefore(buildOtherNoticeBarEl({ otherNewCount, hasNewSingleFloor }), bodyNode);
        }

        const headerMainEl = cardEl.querySelector('.bb-wall-header-main');
        headerMainEl.appendChild(buildHeaderTagsEl(item, idx));

        const titleEl = cardEl.querySelector('.bb-notice-dialog-title');
        titleEl.textContent = isForumReply ? (item.threadTitle || item.fallbackTitle) : item.fallbackTitle;
        titleEl.title = titleEl.textContent;

        const extLinkEl = cardEl.querySelector('.bb-notice-dialog-ext');
        extLinkEl.href = item.openUrl;

        const closeBtn = cardEl.querySelector('.bb-modal-close');
        const peekCover = cardEl.querySelector('.bb-wall-peek-cover');
        const bodyEl = cardEl.querySelector('.bb-notice-dialog-body');

        if (isForumReply) {
          const entryBox = document.createElement('div');
          entryBox.className = 'bb-wall-reply-entry-box';
          entryBox.innerHTML = `
            <div class="bb-wall-reply-entry-icon" aria-hidden="true">${REPLY_THREAD_SVG_HTML}</div>
            <div class="bb-wall-reply-entry-meta">
              <span class="bb-wall-reply-entry-badge">最新回應通知</span>
              ${item.latestDate ? '<span class="bb-wall-reply-entry-time"></span>' : ''}
            </div>
            <h3 class="bb-wall-reply-entry-title"></h3>
            <p class="bb-wall-reply-entry-desc">這則通知是文章最新回應，點選展開載入最後一頁樓層卡片</p>
            <div class="bb-wall-reply-entry-actions">
              <button type="button" class="bb-wall-reply-open-btn">點選觀看 →</button>
              <a class="bb-wall-reply-ext-btn" target="_blank" rel="noopener">查看全文 ↗</a>
            </div>
          `;
          const entryTimeEl = entryBox.querySelector('.bb-wall-reply-entry-time');
          if (entryTimeEl) entryTimeEl.textContent = item.latestDate;
          entryBox.querySelector('.bb-wall-reply-entry-title').textContent = item.threadTitle || item.fallbackTitle;
          const entryExtLink = entryBox.querySelector('.bb-wall-reply-ext-btn');
          entryExtLink.href = item.openUrl;
          entryExtLink.addEventListener('click', (e) => {
            e.stopPropagation();
          });
          entryBox.querySelector('.bb-wall-reply-open-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            void openReplyPane(item, { standalone: false });
          });
          entryBox.addEventListener('click', (e) => {
            if (e.target.closest('a')) return;
            e.stopPropagation();
            void openReplyPane(item, { standalone: false });
          });
          bodyEl.appendChild(entryBox);
        }

        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeWall();
        });
        peekCover.addEventListener('click', (e) => {
          e.stopPropagation();
          goToIndex(idx);
        });

        slotEl.appendChild(cardEl);

        if (isForumReply) {
          const rightTabBtn = document.createElement('button');
          rightTabBtn.type = 'button';
          rightTabBtn.className = 'bb-wall-reply-right-tab';
          rightTabBtn.title = '展開最新回應樓層預覽';
          rightTabBtn.setAttribute('aria-label', '展開最新回應樓層預覽');
          rightTabBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          `;
          rightTabBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            void openReplyPane(item, { standalone: false });
          });
          slotEl.appendChild(rightTabBtn);
        }

        frag.appendChild(slotEl);

        slots.push({
          index: idx,
          item,
          slotEl,
          cardEl,
          titleEl,
          bodyEl,
          state: isForumReply ? 'ready-entry' : 'idle',
          postIds: [],
          stashedIds: [],
          stashedSnbs: [],
          idsStashed: false,
          hydrated: false,
          scrollApplied: false,
          coAssets: null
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
      prevEdgeBtn.classList.remove('bb-visible', 'bb-wall-edge-btn--old');
      nextEdgeBtn.classList.remove('bb-visible', 'bb-wall-edge-btn--old');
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
                <div class="bb-wall-status-icon" aria-hidden="true">${MEGAPHONE_SVG_HTML}</div>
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
      prevEdgeBtn.classList.remove('bb-visible', 'bb-wall-edge-btn--old');
      nextEdgeBtn.classList.remove('bb-visible', 'bb-wall-edge-btn--old');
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
            <div class="bb-notice-dialog-body">${buildSplitSkeletonHTML()}</div>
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
      hideOpenPopoversInBackdrop(backdrop, WALL_BACKDROP_SELECTOR);
      const activeReply = replyOpen ? replySlots[replyActiveIndex] : null;
      const activeSlot = slots[activeIndex];
      restoreBackgroundPosts({
        syncFromBodyEl: activeReply
          ? activeReply.bodyEl
          : (activeSlot && activeSlot.state === 'loaded' ? activeSlot.bodyEl : null)
      });
      if (replyCleanupTimer) {
        clearTimeout(replyCleanupTimer);
        replyCleanupTimer = null;
      }
      wallSessionId++;
      replySessionId++;
      wallOpen = false;
      replyOpen = false;
      replyStandalone = false;
      backdrop.classList.remove('bb-open', 'bb-wall-reply-open', 'bb-wall-reply-standalone');
      replyPaneEl.setAttribute('aria-hidden', 'true');
      prevEdgeBtn.classList.remove('bb-visible', 'bb-wall-edge-btn--old');
      nextEdgeBtn.classList.remove('bb-visible', 'bb-wall-edge-btn--old');
      replyPrevEdgeBtn.classList.remove('bb-visible');
      replyNextEdgeBtn.classList.remove('bb-visible');
      clearOverscrollFeedback();
      clearReplyOverscrollFeedback();
      trackEl.innerHTML = '';
      replyTrackEl.innerHTML = '';
      items = [];
      slots = [];
      replySlots = [];
      activeIndex = 0;
      replyActiveIndex = 0;
      syncPillVisibility();
    }

    async function openWall({ forceFetch = false } = {}) {
      refreshWallOwner();
      const singleDialogClose = document.querySelector(
        '.bb-notice-dialog-backdrop.bb-open:not(.bb-notice-wall-backdrop) .bb-modal-close'
      );
      if (singleDialogClose) singleDialogClose.click();

      const useCachedResume = wallOwner && !forceFetch && !hasFreshUnreadToFetch() && cachedWallItems.length > 0 && !cachedDismissed;
      const badgeState = readUnreadBadgeState();
      if (replyOpen) {
        closeReplyPane({ instant: true });
      }
      replyStandalone = false;
      backdrop.classList.remove('bb-wall-reply-open', 'bb-wall-reply-standalone');
      replyPaneEl.setAttribute('aria-hidden', 'true');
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
        refreshWallOwner();
        if (sessionId !== wallSessionId || !wallOpen) return;

        const rawList = extractNotificationList(payload);
        const newSingleFloor = parseAndMergeNotifications(rawList, { onlyNew: true });
        const otherNewCount = countUnsupportedNewNotifications(rawList);

        if (badgeState.hasUnread) {
          consumedBadgeSignature = badgeState.signature;
        }
        window.dispatchEvent(new CustomEvent('bb:clear-notice-badge', { detail: { broadcast: true } }));

        if (newSingleFloor.length > 0) {
          const recent = mergeIntoRecentCache(newSingleFloor);
          // Only history is capped. Keep every unread floor in this open wall.
          renderWallCards(newSingleFloor.length > recent.length ? newSingleFloor : recent, {
            initialIndex: 0,
            otherNewCount,
            hasNewSingleFloor: true
          });
          return;
        }

        // Zero unread single-floor notices (already read elsewhere, or unread was non-single-floor):
        // Fall back to recent read single-floor notices from API + existing cache instead of blocking with an empty dialog.
        const recentSingleFloor = parseAndMergeNotifications(rawList, { onlyNew: false });
        const fallbackItems = mergeIntoRecentCache(recentSingleFloor);

        if (fallbackItems.length > 0) {
          renderWallCards(fallbackItems, {
            initialIndex: 0,
            otherNewCount,
            hasNewSingleFloor: false
          });
          return;
        }

        renderStatusCard({
          title: '未讀通知動態牆',
          message: '目前沒有可預覽的留言／回應／推文通知',
          subtext: '其他類型通知（如投票結束、站內信或登入紀錄）可前往巴哈通知中心查看。'
        });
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
      if (suppressNextPillClick) {
        suppressNextPillClick = false;
        if (suppressPillClickTimer) {
          clearTimeout(suppressPillClickTimer);
          suppressPillClickTimer = null;
        }
        return;
      }
      if (e.target.closest('.bb-unread-wall-pill-dismiss')) return;
      void openWall();
    });

    function classifyBackdropZone(clientX, clientY) {
      const activeCard = replyOpen
        ? (replySlots[replyActiveIndex]?.cardEl || replyTrackEl.querySelector('.bb-wall-card--active'))
        : (slots[activeIndex]?.cardEl || trackEl.querySelector('.bb-wall-card--active'));
      if (!activeCard) return 'side';
      const rect = activeCard.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right) return 'side';
      if (clientY < rect.top) return 'top';
      if (clientY > rect.bottom) return 'bottom';
      return 'card';
    }

    let mousedownOutsideZone = null;
    let suppressBackdropActionForPopover = false;

    window.addEventListener(
      'mousedown',
      (e) => {
        if (!wallOpen) return;
        suppressBackdropActionForPopover = false;
        if (!backdrop.contains(e.target)) return;
        if (eventHitsSelector(e, INTERACTIVE_EVENT_TARGET_SELECTOR)) return;
        if (hasOpenInteractivePopover(backdrop)) {
          suppressBackdropActionForPopover = true;
        }
      },
      true
    );

    backdrop.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (suppressBackdropActionForPopover) {
        mousedownOutsideZone = null;
        hideOpenPopoversInBackdrop(backdrop, WALL_BACKDROP_SELECTOR);
        return;
      }
      if (eventHitsSelector(e, INTERACTIVE_EVENT_TARGET_SELECTOR)) {
        mousedownOutsideZone = null;
        return;
      }
      mousedownOutsideZone = classifyBackdropZone(e.clientX, e.clientY);
    });

    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      const startZone = mousedownOutsideZone;
      mousedownOutsideZone = null;
      if (suppressBackdropActionForPopover) {
        suppressBackdropActionForPopover = false;
        return;
      }
      if (!startZone || eventHitsSelector(e, INTERACTIVE_EVENT_TARGET_SELECTOR)) {
        return;
      }
      const endZone = classifyBackdropZone(e.clientX, e.clientY);
      if (startZone === 'side' && endZone === 'side') {
        if (replyOpen && !replyStandalone) {
          closeReplyPane();
        } else {
          closeWall();
        }
        return;
      }
      if (replyOpen) {
        if (replySlots.length === 0) return;
        if (startZone === 'top' && endZone === 'top') {
          goToReplyFloorIndex(replyActiveIndex - 1);
        } else if (startZone === 'bottom' && endZone === 'bottom') {
          goToReplyFloorIndex(replyActiveIndex + 1);
        }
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
        if (!wallOpen) return;
        const activeLen = replyOpen ? replySlots.length : slots.length;
        if (activeLen === 0) return;
        if (eventHitsSelector(e, '.bb-wall-card--active, [data-tippy-root], .tippy-box, .baha_gif, .add-gif_box')) {
          return;
        }
        if (hasOpenInteractivePopover(backdrop)) {
          return;
        }
        if (Math.abs(e.deltaY) < 4) return;
        e.preventDefault();
        const now = Date.now();
        if (now - lastWheelSwitchAt < 260) return;
        lastWheelSwitchAt = now;
        if (replyOpen) {
          if (e.deltaY > 0) {
            goToReplyFloorIndex(replyActiveIndex + 1);
          } else {
            goToReplyFloorIndex(replyActiveIndex - 1);
          }
          return;
        }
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
        if (hasOpenInteractivePopover(backdrop)) {
          e.preventDefault();
          hideOpenPopoversInBackdrop(backdrop, WALL_BACKDROP_SELECTOR);
          return;
        }
        e.preventDefault();
        if (replyOpen && !replyStandalone) {
          closeReplyPane();
        } else {
          closeWall();
        }
        return;
      }
      const activeEl = document.activeElement;
      const isEditing =
        activeEl &&
        (activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'INPUT' ||
          activeEl.isContentEditable);
      if (isEditing) return;

      if (e.key === 'ArrowLeft' && replyOpen && !replyStandalone) {
        e.preventDefault();
        closeReplyPane();
        return;
      }

      if (e.key === 'ArrowRight' && !replyOpen) {
        const curSlot = slots[activeIndex];
        if (curSlot?.item?.kind === 'forum-reply') {
          e.preventDefault();
          void openReplyPane(curSlot.item, { standalone: false });
        }
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (replyOpen) {
          if (replySlots.length > 0) {
            e.preventDefault();
            goToReplyFloorIndex(e.key === 'ArrowDown' ? replyActiveIndex + 1 : replyActiveIndex - 1);
          }
        } else if (slots.length > 0) {
          e.preventDefault();
          goToIndex(e.key === 'ArrowDown' ? activeIndex + 1 : activeIndex - 1);
        }
      }
    });

    window.addEventListener('bb:open-reply-wall', (e) => {
      const detail = e?.detail;
      if (!detail || !detail.fetchUrl) return;
      void openReplyPane(detail, { standalone: true });
    });
  }

  function initNoticeModules() {
    if (!initNoticePreviewDialog()) {
      const obs = new MutationObserver(() => {
        if (initNoticePreviewDialog()) {
          obs.disconnect();
        }
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
    }
    initUnreadNotificationWall();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNoticeModules, { once: true });
  } else {
    initNoticeModules();
  }
})();
