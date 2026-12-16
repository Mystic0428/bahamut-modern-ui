(() => {
  'use strict';

  if (window.__bbPageBridgeInit) return;
  window.__bbPageBridgeInit = true;

  const isPostPage = /^\/(?:C|Co)\.php$/i.test(location.pathname);

  const FALLBACK_CO_ASSETS = {
    forumC: 'https://i2.bahamut.com.tw/js/forum_c.js',
    sticker: 'https://i2.bahamut.com.tw/js/plugins/sticker.js',
    bahaGifCss: 'https://i2.bahamut.com.tw/css/plugins/baha_gif.css'
  };

  function validateBahamutAssetUrl(url, fallback) {
    if (typeof url === 'string' && url.trim()) {
      try {
        const parsed = new URL(url.trim(), location.href);
        if (parsed.origin === 'https://i2.bahamut.com.tw') {
          return parsed.toString();
        }
      } catch (_) {}
    }
    return fallback;
  }

  function loadStylesheetOnce(url, matchSubstr) {
    if (!url) return;
    const existing = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some(
      (l) => typeof l.href === 'string' && l.href.includes(matchSubstr)
    );
    if (existing) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    (document.head || document.documentElement).appendChild(link);
  }

  // Share only in-flight requests. A later preview can retry each missing dependency.
  const pendingScripts = new Map();
  const failedScripts = new WeakSet();

  function loadScriptOnce(url, matchSubstr, isReady, { async = false, onReady } = {}) {
    if (isReady()) return Promise.resolve(true);
    if (pendingScripts.has(matchSubstr)) return pendingScripts.get(matchSubstr);

    const existing = Array.from(document.scripts).find(
      s => !failedScripts.has(s) && s.src.includes(matchSubstr)
    );
    const script = existing || document.createElement('script');
    const request = new Promise(resolve => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        script.removeEventListener('load', loaded);
        script.removeEventListener('error', finish);
        const ready = isReady();
        if (!ready) {
          failedScripts.add(script);
          if (!existing) script.remove();
        }
        resolve(ready);
      };
      const loaded = () => {
        if (isReady() || !onReady) finish();
        else onReady(finish);
      };
      const timer = setTimeout(finish, 10000);
      script.addEventListener('load', loaded, { once: true });
      script.addEventListener('error', finish, { once: true });
      if (!existing) {
        script.src = url;
        script.async = async;
        (document.head || document.documentElement).appendChild(script);
      } else if (onReady) {
        onReady(finish);
      }
    }).finally(() => pendingScripts.delete(matchSubstr));
    pendingScripts.set(matchSubstr, request);
    return request;
  }

  function ensureCoAssetsLoaded(coAssets) {
    const forumCUrl = validateBahamutAssetUrl(coAssets?.forumC, FALLBACK_CO_ASSETS.forumC);
    const stickerUrl = validateBahamutAssetUrl(coAssets?.sticker, FALLBACK_CO_ASSETS.sticker);
    const bahaGifCssUrl = validateBahamutAssetUrl(coAssets?.bahaGifCss, FALLBACK_CO_ASSETS.bahaGifCss);

    loadStylesheetOnce(bahaGifCssUrl, 'baha_gif.css');

    return Promise.all([
      loadScriptOnce(forumCUrl, '/js/forum_c.js', () => Boolean(window.Forum?.C)),
      loadScriptOnce(stickerUrl, '/js/plugins/sticker.js', () => Boolean(window.Bahamut?.Sticker))
    ]);
  }

  function getCommentSnC(item) {
    if (!item) return null;
    const directMatch = item.id?.match(/^Commendcontent_(\d+)$/);
    if (directMatch) return Number(directMatch[1]);
    const inner = item.querySelector?.('[id^="Commendcontent_"]');
    const innerMatch = inner?.id?.match(/^Commendcontent_(\d+)$/);
    return innerMatch ? Number(innerMatch[1]) : null;
  }

  function sortCommentList(commendList, desc, replyFooter) {
    if (!commendList) return;
    const items = Array.from(commendList.querySelectorAll(':scope > .c-reply__item'));
    if (items.length > 1) {
      const withSnC = items.map((el) => ({ el, snC: getCommentSnC(el) }));
      const allHaveSnC = withSnC.every((x) => Number.isFinite(x.snC));
      if (allHaveSnC) {
        withSnC
          .sort((a, b) => (desc ? b.snC - a.snC : a.snC - b.snC))
          .forEach(({ el }) => commendList.appendChild(el));
      } else if (Boolean(desc) !== Boolean(replyFooter?._bbSortDesc)) {
        items.reverse().forEach((item) => commendList.appendChild(item));
      }
    }
    if (replyFooter) {
      replyFooter._bbSortDesc = Boolean(desc);
    }
  }

  function bindCommentSortControl(postEl, { appendToTarget = null, syncMoreReply = false } = {}) {
    const replyFooter = postEl?.querySelector('.c-post__footer.c-reply');
    if (!replyFooter) return false;

    const commendList = replyFooter.querySelector('[id^="Commendlist_"]');
    const sortReplyBtn = postEl.querySelector('.bb-x-comments-header .sort-reply, .c-reply__head .sort-reply');
    const sortReplyText = sortReplyBtn?.querySelector('.sort-reply-text');
    if (!commendList || !sortReplyBtn || typeof window.tippy !== 'function') return false;

    if (sortReplyBtn._bbSortBound) return true;
    sortReplyBtn._bbSortBound = true;

    if (typeof replyFooter._bbSortDesc !== 'boolean') {
      const labelText = sortReplyText?.textContent || '';
      if (labelText.includes('從新到舊')) {
        replyFooter._bbSortDesc = true;
      } else if (labelText.includes('從舊到新')) {
        replyFooter._bbSortDesc = false;
      } else {
        replyFooter._bbSortDesc = window.Cookies?.get?.('ckFORUM_commentSort') === 'true';
      }
    }

    if (sortReplyBtn._tippy) {
      try { sortReplyBtn._tippy.destroy(); } catch (_) {}
    }

    // Prevent clicks from bubbling to Bahamut's native #BH-master tippy delegate
    sortReplyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    const getTheme = () =>
      document.documentElement.getAttribute('data-theme') === 'dark' ||
      Boolean(window.Util?.Theme?.Dark?.applying?.())
        ? 'dark'
        : 'light';

    window.tippy(sortReplyBtn, {
      allowHTML: true,
      placement: 'bottom-end',
      interactive: true,
      theme: getTheme(),
      trigger: 'click',
      zIndex: 9999,
      appendTo: () => appendToTarget || document.body,
      content: '',
      onShow(instance) {
        instance.setProps({ theme: getTheme() });

        const menu = document.createElement('div');
        menu.className = 'dropdown-menu';
        const ul = document.createElement('ul');

        const options = [
          { label: '從舊到新', desc: false },
          { label: '從新到舊', desc: true }
        ];

        for (const opt of options) {
          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = 'javascript:;';
          a.textContent = opt.label;
          a.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();

            if (opt.desc) {
              window.Cookies?.set?.('ckFORUM_commentSort', true, {
                expires: 365,
                domain: 'forum.gamer.com.tw'
              });
            } else {
              window.Cookies?.remove?.('ckFORUM_commentSort', {
                domain: 'forum.gamer.com.tw'
              });
            }

            sortCommentList(commendList, opt.desc, replyFooter);

            if (sortReplyText) {
              sortReplyText.textContent = `排序：${opt.label}`;
            }
            instance.hide();
          });
          li.appendChild(a);
          ul.appendChild(li);
        }

        menu.appendChild(ul);
        instance.setContent(menu);
      }
    });

    if (syncMoreReply) {
      const moreReplyBtn = replyFooter.querySelector('.c-reply__head .more-reply');
      if (moreReplyBtn && !moreReplyBtn._bbSortSyncBound) {
        moreReplyBtn._bbSortSyncBound = true;
        moreReplyBtn.addEventListener('click', () => {
          const isDesc = window.Cookies?.get?.('ckFORUM_commentSort') === 'true';
          replyFooter._bbSortDesc = isDesc;
          if (sortReplyText) {
            sortReplyText.textContent = isDesc ? '排序：從新到舊' : '排序：從舊到新';
          }
        });
      }
    }

    return true;
  }

  function bindMainPageCommentSorts() {
    document.querySelectorAll('.main-container__center section.c-section[id^="post_"]').forEach((postEl) => {
      try {
        bindCommentSortControl(postEl, { syncMoreReply: true });
      } catch (_) {}
    });
  }

  function hydrateCommentListScoped(listEl, C) {
    if (!listEl || !C) return;
    try {
      const comments = listEl.querySelectorAll('.reply-content__article > span.comment_content:not([data-formatted="yes"]), .comment_content:not([data-formatted="yes"])');
      if (comments.length > 0 && typeof C.commentFormatter === 'function') {
        C.commentFormatter(comments);
      }
    } catch (_) {}
    try {
      if (document.getElementById('replyMenu')) {
        C.bindReplyMenuTippy?.(listEl);
      }
    } catch (_) {}
    try { C.bindCommentGpBpListTippy?.(listEl); } catch (_) {}
    try { C.bindCommentDateTippy?.(listEl); } catch (_) {}
    try { window.GamerCard?.bind?.('.bb-notice-dialog-body'); } catch (_) {}
  }

  function bindDialogCommentControls(container, postEl, C) {
    const replyFooter = postEl.querySelector('.c-post__footer.c-reply');
    if (!replyFooter || replyFooter._bbDialogControlsBound) return;
    replyFooter._bbDialogControlsBound = true;

    const dialogBackdrop = container.closest('.bb-notice-dialog-backdrop') || document.body;
    const commendList = replyFooter.querySelector('[id^="Commendlist_"]');
    const moreReplyBtn = replyFooter.querySelector('.c-reply__head .more-reply');
    const hideReplyBtn = replyFooter.querySelector('.c-reply__head .hide-reply');
    const sortReplyBtn = postEl.querySelector('.bb-x-comments-header .sort-reply, .c-reply__head .sort-reply');
    const sortReplyText = sortReplyBtn?.querySelector('.sort-reply-text');
    const oldReplyBox = replyFooter.querySelector('.c-reply__head .old-reply');
    const oldReplyLink = oldReplyBox?.querySelector('a');
    const textarea = replyFooter.querySelector('.reply-input textarea.content-edit');

    // Resolve bsn & snB without colliding with main-page IDs
    let bsn = textarea?.dataset?.bsn || new URL(location.href).searchParams.get('bsn') || '';
    let snB = textarea?.dataset?.snb || '';
    const extendOnclick = moreReplyBtn?.getAttribute('onclick') || oldReplyLink?.getAttribute('onclick') || '';
    const extendMatch = extendOnclick.match(/extendComment\(\s*(\d+)\s*,\s*(\d+)/);
    if (extendMatch) {
      bsn = extendMatch[1];
      snB = extendMatch[2];
    } else if (!snB && commendList?.id) {
      snB = commendList.id.replace(/^Commendlist_/, '');
    }

    if (commendList) {
      replyFooter._bbInitialCommentsHtml = commendList.innerHTML;
      replyFooter._bbExpanded = false;
      replyFooter._bbInitialSortDesc = window.Cookies?.get?.('ckFORUM_commentSort') === 'true';
      replyFooter._bbSortDesc = replyFooter._bbInitialSortDesc;
    }

    // 1. Scoped expand / load older comments
    let isLoadingMore = false;
    async function expandComments(e) {
      e.preventDefault();
      e.stopPropagation();
      if (isLoadingMore || !commendList || !bsn || !snB) return;
      isLoadingMore = true;

      if (!replyFooter._bbExpanded) {
        replyFooter._bbInitialCommentsHtml = commendList.innerHTML;
      }

      const isDesc = window.Cookies?.get?.('ckFORUM_commentSort') === 'true';
      replyFooter._bbSortDesc = isDesc;
      if (sortReplyText) {
        sortReplyText.textContent = isDesc ? '排序：從新到舊' : '排序：從舊到新';
      }

      if (moreReplyBtn) {
        moreReplyBtn.style.display = 'none';
        moreReplyBtn.classList.add('is-hide');
      }
      if (hideReplyBtn) {
        hideReplyBtn.classList.remove('is-hide');
        hideReplyBtn.style.display = '';
      }
      sortReplyBtn?.classList.add('open');

      try {
        const nextSnC = oldReplyBox?.getAttribute('next') || '';
        const params = new URLSearchParams({
          bsn: String(bsn),
          snB: String(snB),
          returnHtml: '1'
        });
        if (nextSnC && nextSnC !== '0') {
          params.set('next_snC', nextSnC);
        }

        const res = await fetch(`/ajax/moreCommend.php?${params.toString()}`, {
          method: 'GET',
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' }
        });
        const data = await res.json();

        const htmlStr = Array.isArray(data?.html)
          ? data.html.join('')
          : typeof data?.html === 'string'
            ? data.html
            : '';

        if (htmlStr) {
          commendList.innerHTML = htmlStr;
          hydrateCommentListScoped(commendList, C);
        }

        if (oldReplyBox) {
          if (data?.next_snC) {
            oldReplyBox.setAttribute('next', String(data.next_snC));
            oldReplyBox.style.display = '';
          } else {
            oldReplyBox.setAttribute('next', '0');
            oldReplyBox.style.display = 'none';
          }
        }
        replyFooter._bbExpanded = true;
      } catch (_) {
        // Restore buttons on failure
        if (!replyFooter._bbExpanded) {
          if (moreReplyBtn) {
            moreReplyBtn.classList.remove('is-hide');
            moreReplyBtn.style.display = '';
          }
          if (hideReplyBtn) {
            hideReplyBtn.classList.add('is-hide');
            hideReplyBtn.style.display = 'none';
          }
          sortReplyBtn?.classList.remove('open');
        }
      } finally {
        isLoadingMore = false;
      }
    }

    if (moreReplyBtn) {
      moreReplyBtn.removeAttribute('onclick');
      moreReplyBtn.addEventListener('click', expandComments);
    }
    if (oldReplyLink) {
      oldReplyLink.removeAttribute('onclick');
      oldReplyLink.addEventListener('click', expandComments);
    }

    // 2. Scoped collapse comments
    if (hideReplyBtn) {
      hideReplyBtn.removeAttribute('onclick');
      hideReplyBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!commendList) return;

        if (typeof replyFooter._bbInitialCommentsHtml === 'string') {
          commendList.innerHTML = replyFooter._bbInitialCommentsHtml;
          if (Boolean(replyFooter._bbSortDesc) !== Boolean(replyFooter._bbInitialSortDesc)) {
            sortCommentList(commendList, Boolean(replyFooter._bbSortDesc), replyFooter);
          }
          hydrateCommentListScoped(commendList, C);
        }

        if (moreReplyBtn) {
          moreReplyBtn.classList.remove('is-hide');
          moreReplyBtn.style.display = '';
        }
        hideReplyBtn.classList.add('is-hide');
        hideReplyBtn.style.display = 'none';
        if (oldReplyBox) {
          oldReplyBox.removeAttribute('next');
          oldReplyBox.style.display = 'none';
        }
        sortReplyBtn?.classList.remove('open');
        replyFooter._bbExpanded = false;
      });
    }

    // 3. Scoped comment sort dropdown
    bindCommentSortControl(postEl, { appendToTarget: dialogBackdrop });

    // 4. Direct image upload button handler (works reliably inside dialog + uses post's own bsn)
    const insertImgBtn = replyFooter.querySelector('.c-reply__editor .comment_icon a[title="插入圖片"]');
    if (insertImgBtn && !insertImgBtn._bbInsertImgBound) {
      insertImgBtn._bbInsertImgBound = true;
      insertImgBtn.removeAttribute('onclick');
      insertImgBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (window.User?.Login?.requireLoginIframe && !window.User.Login.requireLoginIframe()) {
          return;
        }

        const targetTextarea = insertImgBtn.closest('.reply-input')?.querySelector('textarea.content-edit');
        const targetBsn = +(targetTextarea?.dataset?.bsn || bsn || new URL(location.href).searchParams.get('bsn') || 0);

        if (window.Bahamut?.TruthImage && targetTextarea) {
          const truth = new window.Bahamut.TruthImage({
            action: window.Bahamut.TruthImage.ACTION_FORUM_INSERT,
            bsn: targetBsn
          });
          truth.setEditor(targetTextarea);
          truth.showDialog();
        } else if (typeof C?.insertImage === 'function') {
          C.insertImage(insertImgBtn);
        }
      });
    }
  }

  function ensureDialogStickerDelegate(container) {
    if (!container || container._bbStickerInit) return;
    if (!window.Bahamut?.Sticker || !window.jQuery) return;
    container._bbStickerInit = true;

    const dialogBackdrop = container.closest('.bb-notice-dialog-backdrop') || document.body;
    try {
      new window.Bahamut.Sticker(
        '.gif_box',
        (ref) => ({
          insertType: window.Bahamut.Sticker.INSERT_TYPE_URL,
          editor: window.jQuery(ref).parents('.reply-input').find('.content-edit').get(0)
        }),
        {
          delegateTargets: container,
          appendTo: dialogBackdrop,
          onInsert: (tippyRef, url) => {
            try {
              const editor = window.jQuery(tippyRef).parents('.reply-input').find('.content-edit').get(0);
              editor?.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (_) {}
            try {
              window.Forum?.Common?.insertStickerGa4Event?.('C頁', tippyRef, url);
            } catch (_) {}
          }
        }
      );
    } catch (_) {
      container._bbStickerInit = false;
    }
  }

  const TWITTER_WIDGETS_SRC = 'https://platform.twitter.com/widgets.js';
  const pendingTwitterTargets = new WeakSet();

  async function hydrateTwitterEmbeds(roots) {
    const targets = roots.filter(root =>
      root?.isConnected && !pendingTwitterTargets.has(root) && root.querySelector('blockquote.twitter-tweet')
    );
    if (!targets.length) return;
    targets.forEach(root => pendingTwitterTargets.add(root));
    try {
      const ready = await loadScriptOnce(
        TWITTER_WIDGETS_SRC,
        'platform.twitter.com/widgets.js',
        () => typeof window.twttr?.widgets?.load === 'function',
        { async: true, onReady: done => window.twttr?.ready?.(done) }
      );
      if (!ready) return;
      for (const root of targets) {
        if (!root.isConnected || !root.querySelector('blockquote.twitter-tweet')) continue;
        try { window.twttr.widgets.load(root); } catch (_) {}
      }
    } finally {
      targets.forEach(root => pendingTwitterTargets.delete(root));
    }
  }

  // Hydrate dynamically inserted posts in the page world.
  window.addEventListener('bb:hydrate-posts', (event) => {
    const postIds = event?.detail?.postIds;
    const containerSelector = event?.detail?.containerSelector;
    const coAssets = event?.detail?.coAssets || null;

    const resolveTargets = () => {
      const postEls = [];
      let container = null;
      if (containerSelector) {
        container = document.querySelector(containerSelector);
        if (container) {
          postEls.push(...container.querySelectorAll('section.c-section[id^="post_"]'));
        }
      } else if (Array.isArray(postIds) && postIds.length > 0) {
        for (const id of postIds) {
          const el = document.getElementById(id);
          if (el) postEls.push(el);
        }
      }
      return { container, postEls };
    };

    const initial = resolveTargets();
    if (initial.postEls.length === 0) return;

    const isNoticeDialog = Boolean(initial.container && initial.container.classList.contains('bb-notice-dialog-body'));
    hydrateTwitterEmbeds(isNoticeDialog ? [initial.container] : initial.postEls);

    const runHydration = () => {
      const { container, postEls } = resolveTargets();
      if (postEls.length === 0) return;
      if (isNoticeDialog && (!container || !container.isConnected)) return;

      const C = window.Forum?.C;
      const Common = window.Forum?.Common;

      if (isNoticeDialog) {
        ensureDialogStickerDelegate(container);
        const pswpScope = containerSelector || '.bb-notice-dialog-body';
        if (typeof Common?.initPhotoSwipe === 'function') {
          try { Common.initPhotoSwipe(`${pswpScope} .c-article__content`); } catch (_) {}
          try { Common.initPhotoSwipe(`${pswpScope} .c-reply`); } catch (_) {}
        }
        try { window.GamerCard?.bind?.(pswpScope); } catch (_) {}
      }

      for (const postEl of postEls) {
        if (C) {
          try {
            const comments = postEl.querySelectorAll('.comment_content:not([data-formatted="yes"])');
            if (comments.length > 0 && typeof C.commentFormatter === 'function') {
              C.commentFormatter(comments);
            }
          } catch (_) {}

          try {
            // Ensure Bahamut's .reply-input warning tippy exists BEFORE initCommentInput runs,
            // otherwise q(this, 85) throws on missing _tippy and blocks native R(this) auto-resize.
            if (typeof window.tippy === 'function') {
              const dialogBackdrop = isNoticeDialog
                ? container.closest('.bb-notice-dialog-backdrop') || document.body
                : null;
              postEl.querySelectorAll('.reply-input').forEach((el) => {
                if (!el._tippy) {
                  window.tippy(el, {
                    trigger: 'manual',
                    arrow: true,
                    hideOnClick: 'toggle',
                    ...(dialogBackdrop ? { appendTo: () => dialogBackdrop } : {})
                  });
                }
              });
            }
          } catch (_) {}

          try {
            const inputs = postEl.querySelectorAll('.reply-input > .content-edit');
            if (inputs.length > 0 && typeof C.initCommentInput === 'function') {
              C.initCommentInput(inputs);
            }
          } catch (_) {}

          try {
            if (typeof C.bindReplyMenuTippy === 'function' && document.getElementById('replyMenu')) {
              C.bindReplyMenuTippy(postEl);
            }
          } catch (_) {}
        }

        if (isNoticeDialog) {
          try {
            bindDialogCommentControls(container, postEl, C);
          } catch (_) {}
        } else if (C) {
          try {
            bindCommentSortControl(postEl, { syncMoreReply: true });
          } catch (_) {}
        }

        if (!isNoticeDialog && !postEl.dataset.bbPswpBound && typeof Common?.initPhotoSwipe === 'function' && postEl.id) {
          postEl.dataset.bbPswpBound = '1';
          const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(postEl.id) : postEl.id;
          try { Common.initPhotoSwipe(`#${escapedId} .c-article__content`); } catch (_) {}
          try { Common.initPhotoSwipe(`#${escapedId} .c-reply`); } catch (_) {}
        }
      }

      // Idempotent global tippy & honor binders (they filter by :not([aria-expanded]) / honors-done)
      if (C) {
        try { C.showHonor?.(); } catch (_) {}
        try { if (document.getElementById('optionMenu')) C.bindOptionMenuTippy?.(); } catch (_) {}
        try { if (document.getElementById('postInfo')) C.bindPostInfoTippy?.(); } catch (_) {}
        try { C.bindGpBpListTippy?.(); } catch (_) {}
        try { C.bindCommentGpBpListTippy?.(); } catch (_) {}
        try { C.bindCommentDateTippy?.(); } catch (_) {}
      }
    };

    if (isNoticeDialog && (!window.Forum?.C || !window.Bahamut?.Sticker)) {
      ensureCoAssetsLoaded(coAssets).then(runHydration);
    } else {
      runHydration();
    }
  });

  // 1b. Hide open Tippy instances inside a notice preview / wall backdrop (called from isolated world)
  window.addEventListener('bb:hide-dialog-tippies', (event) => {
    const selector = event?.detail?.backdropSelector;
    const backdrop = selector ? document.querySelector(selector) : null;
    const roots = new Set();
    if (backdrop) {
      backdrop.querySelectorAll('[data-tippy-root]').forEach((r) => roots.add(r));
      backdrop.querySelectorAll('[aria-expanded="true"]').forEach((el) => {
        try {
          el._tippy?.hide?.();
        } catch (_) {}
      });
    }
    document.querySelectorAll('[data-tippy-root]').forEach((r) => {
      if (r.querySelector('.baha_gif, .add-gif_box')) {
        roots.add(r);
      }
    });
    for (const root of roots) {
      try {
        root._tippy?.hide?.();
      } catch (_) {}
    }
  });

  // 2. Refresh hidden CSRF/double-post tokens on document.frm from newly fetched C.php HTML
  function applyFormTokens(tokens) {
    const frm = document.forms?.frm || document.querySelector('form[name="frm"]');
    if (!frm || !tokens) return;
    if (tokens.code && frm.elements?.code) {
      frm.elements.code.value = tokens.code;
    }
    if (tokens.pwd && frm.elements?.pwd) {
      frm.elements.pwd.value = tokens.pwd;
    }
  }

  if (isPostPage) {
    window.addEventListener('bb:refresh-form-tokens', (event) => {
      applyFormTokens(event?.detail);
    });
  }

  // 3. Intercept document.frm.submit() so posting does NOT force a full page reload
  function extractRedirectToCPage(html, finalUrl) {
    if (finalUrl && /\/C\.php/i.test(finalUrl)) {
      return finalUrl;
    }

    // Check <meta http-equiv="refresh" content="...;url=...">
    const metaMatch = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"'>\s]+)/i);
    if (metaMatch && /C\.php/i.test(metaMatch[1])) {
      return new URL(metaMatch[1].replace(/&amp;/g, '&'), location.href).toString();
    }

    // Check JS redirect: location.href = 'C.php?...' or location.replace('C.php?...')
    const jsMatch = html.match(/(?:window\.)?location(?:\.href\s*=|\.replace\()\s*['"]([^'"]*C\.php[^'"]*)['"]/i);
    if (jsMatch) {
      return new URL(jsMatch[1].replace(/&amp;/g, '&'), location.href).toString();
    }

    return null;
  }

  function extractErrorMessage(html) {
    const alertMatch = html.match(/(?:Dialogify\.)?alert\(\s*['"]([^'"]+)['"]\s*\)/);
    if (alertMatch) return alertMatch[1];

    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const msgEl = doc.querySelector('.MSG-list8C, .BH-lbox, .c-section__main p');
      const text = msgEl?.textContent?.trim();
      if (text && text.length < 300) return text;
    } catch (_) {}

    return '發文失敗，請稍後再試。';
  }

  function clearEditorAfterPost() {
    try {
      const rte = window.bahaRte;
      if (rte) {
        rte.onpost = 0;
        if (typeof rte.setRteContent === 'function') {
          rte.setRteContent('<div><br></div>');
        } else if (rte.doc?.body) {
          rte.doc.body.innerHTML = '<div><br></div>';
        }
        if (rte.source) {
          rte.source.value = '';
        }
        try { rte.toolbar?.refreshContent?.(); } catch (_) {}
      }
    } catch (_) {}

    const source = document.getElementById('source');
    if (source) source.value = '';
  }

  function installNoReloadPost() {
    const frm = document.forms?.frm || document.querySelector('form[name="frm"]');
    if (!frm || frm._bbNoReloadInstalled) return;
    frm._bbNoReloadInstalled = true;

    frm.submit = async function bbAjaxSubmit() {
      window.dispatchEvent(new CustomEvent('bb:post-submitting'));

      try {
        const formData = new FormData(frm);
        const params = new URLSearchParams();
        for (const [k, v] of formData.entries()) {
          params.append(k, String(v));
        }

        const res = await fetch(frm.action, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
          },
          body: params.toString()
        });

        const html = await res.text();
        const targetUrl = extractRedirectToCPage(html, res.url);

        if (!res.ok || !targetUrl) {
          const errMsg = extractErrorMessage(html);
          if (window.bahaRte) window.bahaRte.onpost = 0;
          window.dispatchEvent(new CustomEvent('bb:post-failed', { detail: { message: errMsg } }));
          if (window.Dialogify?.alert) {
            window.Dialogify.alert(errMsg);
          } else {
            window.alert(errMsg);
          }
          return;
        }

        // If fetch already landed on C.php, immediately refresh tokens from it
        if (/\/C\.php/i.test(res.url)) {
          try {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const newFrm = doc.querySelector('form[name="frm"]');
            if (newFrm) {
              applyFormTokens({
                code: newFrm.querySelector('input[name="code"]')?.value,
                pwd: newFrm.querySelector('input[name="pwd"]')?.value
              });
            }
          } catch (_) {}
        }

        clearEditorAfterPost();
        window.dispatchEvent(new CustomEvent('bb:post-succeeded', { detail: { targetUrl } }));
      } catch (err) {
        if (window.bahaRte) window.bahaRte.onpost = 0;
        const msg = `發文連線失敗：${err?.message || '網路錯誤'}`;
        window.dispatchEvent(new CustomEvent('bb:post-failed', { detail: { message: msg } }));
        if (window.Dialogify?.alert) {
          window.Dialogify.alert(msg);
        } else {
          window.alert(msg);
        }
      }
    };
  }

  function openNativePhotoSwipe(src) {
    if (!src || typeof src !== 'string') return;
    const pswpEl = document.querySelector('.pswp');
    if (pswpEl && typeof window.PhotoSwipe === 'function' && typeof window.PhotoSwipeUI_Default === 'function') {
      const items = [{ src, w: 0, h: 0 }];
      const options = {
        index: 0,
        captionEl: false,
        bgOpacity: 0.85,
        showHideOpacity: true,
        history: false,
        errorMsg: '<div class="pswp__error-msg">圖片無法載入</div>',
        shareEl: false
      };
      const gallery = new window.PhotoSwipe(pswpEl, window.PhotoSwipeUI_Default, items, options);
      gallery.listen('gettingData', function (_index, item) {
        if (item.onLoading === undefined && (item.w < 1 || item.h < 1)) {
          item.onLoading = true;
          const img = new Image();
          img.onload = function () {
            item.w = this.width;
            item.h = this.height;
            gallery.invalidateCurrItems();
            gallery.updateSize(true);
          };
          img.onerror = function () {
            item.w = 1;
            item.h = 1;
            gallery.invalidateCurrItems();
            gallery.updateSize(true);
          };
          img.src = item.src;
        }
      });
      gallery.init();
      return;
    }
    window.open(src, '_blank', 'noopener,noreferrer');
  }

  const blockedBackInSession = new Set();
  let blkDialogHideTimer = null;

  function ensureBlkDialogHideStyle() {
    let style = document.getElementById('bb-blk-hide-dialog-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'bb-blk-hide-dialog-style';
      style.textContent = 'dialog.dialogify { display: none !important; }';
      document.head.appendChild(style);
    }
    return style;
  }

  function closeOpenDialogifyDialogs() {
    document.querySelectorAll('dialog.dialogify[open]').forEach((dialog) => {
      try { dialog.close(); } catch (_) {}
      try { dialog.remove(); } catch (_) {}
    });
  }

  function handleBlacklistBlockBack(detail) {
    const currentUid = typeof detail?.currentUid === 'string' ? detail.currentUid.trim() : '';
    const targetUid = typeof detail?.targetUid === 'string' ? detail.targetUid.trim() : '';
    if (!currentUid || !targetUid) return;

    if (currentUid.toLowerCase() === targetUid.toLowerCase()) return;
    const targetKey = currentUid.toLowerCase() + ':' + targetUid.toLowerCase();
    if (blockedBackInSession.has(targetKey)) return;
    if (typeof window.GamerCard?.friendAdd !== 'function') return;

    blockedBackInSession.add(targetKey);
    ensureBlkDialogHideStyle();

    try {
      window.GamerCard.friendAdd(currentUid, targetUid, 2);
    } catch (_) {
      blockedBackInSession.delete(targetKey);
    }

    // Single resettable timer prevents rapid back-to-back calls from racing on style removal
    if (blkDialogHideTimer) {
      clearTimeout(blkDialogHideTimer);
    }
    blkDialogHideTimer = setTimeout(() => {
      blkDialogHideTimer = null;
      closeOpenDialogifyDialogs();
      document.getElementById('bb-blk-hide-dialog-style')?.remove();
    }, 1500);
  }

  function initPageBridge() {
    if (!isPostPage) return;
    installNoReloadPost();
    bindMainPageCommentSorts();
  }

  if (isPostPage) {
    window.addEventListener('bb:bind-comment-sort', bindMainPageCommentSorts);
    window.addEventListener('bb:blk-block-back', (event) => {
      handleBlacklistBlockBack(event?.detail);
    });
  }
  window.addEventListener('bb:open-photoswipe', (event) => {
    openNativePhotoSwipe(event?.detail?.src);
  });
  function broadcastTopBarSyncLight0() {
    // Always use a fresh one-shot MessageChannel + top_bar.html iframe:
    // Bahamut's top_bar.js SharedWorker prunes ports via a 1s pingAll() timeout whenever a tab is backgrounded/throttled,
    // so caching a long-lived MessagePort silently drops syncTab messages after the tab sleeps.
    try {
      const channel = new MessageChannel();
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      iframe.src = 'https://api.gamer.com.tw/worker/top_bar.html?v=2022111501';
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        try { channel.port1.close(); } catch (_) {}
        try { iframe.remove(); } catch (_) {}
      };
      iframe.onload = () => {
        try {
          iframe.contentWindow.postMessage('BahamutTopBarInit', 'https://api.gamer.com.tw', [channel.port2]);
          channel.port1.postMessage({ action: 'syncTab', data: { type: 'light_0' } });
        } catch (_) {}
        setTimeout(cleanup, 1500);
      };
      iframe.onerror = cleanup;
      document.body.appendChild(iframe);
      setTimeout(cleanup, 5000);
    } catch (_) {}
  }

  window.addEventListener('bb:clear-notice-badge', (event) => {
    try {
      const shouldBroadcast = event?.detail?.broadcast !== false;
      const icon = document.querySelector('.main-nav .tool__icon.icon-notice');
      const parent = icon?.parentElement;
      const badge = parent?.querySelector('.notification-badge');
      const subBadge = parent?.querySelector('.subscription-badge');
      const popoverBadges = document.querySelectorAll('.notice-popover .notification-badge');
      if (badge) {
        badge.style.display = 'none';
        badge.textContent = '0';
        badge.setAttribute('value', '0');
      }
      if (popoverBadges[0]) {
        popoverBadges[0].style.display = 'none';
        popoverBadges[0].textContent = '0';
      }
      if (subBadge && popoverBadges[1] && Number(popoverBadges[1].textContent) > 0) {
        subBadge.style.display = '';
      }
      if (window.Bahamut && typeof window.Bahamut.NotificationNotice === 'function') {
        new window.Bahamut.NotificationNotice(0).titleNotice().faviconNotice();
      }
      // Broadcast light_0 to Bahamut's native SharedWorker so ALL other *.gamer.com.tw tabs clear their (N) title & red badge immediately
      if (shouldBroadcast) {
        broadcastTopBarSyncLight0();
      }
    } catch (_) {}
  });

  const BAHA_IMG_HOSTS = /(?:^|\.)(?:bahamut\.com\.tw|gamer\.com\.tw)$/i;
  function isSafeBahaImageUrl(value) {
    if (typeof value !== 'string' || !/^https:\/\/[^\s"'<>[\]\\]+$/.test(value)) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && BAHA_IMG_HOSTS.test(url.hostname);
    } catch (_) {
      return false;
    }
  }

  function escapeImgAttr(value) {
    return String(value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  function resolveMainWorldRte() {
    const editorEl = document.getElementById('editor');
    if (!editorEl || !window.bahaRte?.doc) return null;
    const replyModal = editorEl.closest('.bb-reply-modal');
    const visible = replyModal ? replyModal.classList.contains('bb-open') : true;
    return { rte: window.bahaRte, editorEl, visible };
  }

  window.addEventListener('bb:img-rte-query', (event) => {
    const requestId = event?.detail?.requestId;
    if (!requestId) return;
    const info = resolveMainWorldRte();
    window.dispatchEvent(
      new CustomEvent('bb:img-rte-response', {
        detail: {
          requestId,
          available: Boolean(info),
          visible: Boolean(info?.visible),
          isPlainText: Boolean(info?.rte?.isPlainText)
        }
      })
    );
  });

  window.addEventListener('bb:img-rte-insert', (event) => {
    const requestId = event?.detail?.requestId;
    const url = event?.detail?.url;
    if (!requestId) return;

    let ok = false;
    try {
      const info = resolveMainWorldRte();
      if (info && isSafeBahaImageUrl(url)) {
        const { rte, editorEl } = info;
        const postTips = editorEl.closest('.c-quick-reply')?.querySelector('#postTips');
        if (postTips && getComputedStyle(postTips).display !== 'none') {
          postTips.style.display = 'none';
        }
        if (rte.isPlainText && rte.source) {
          const src = rte.source;
          src.focus();
          src.setRangeText(`[img=${url}]\n`, src.selectionStart, src.selectionEnd, 'end');
          src.dispatchEvent(new Event('input', { bubbles: true }));
          ok = true;
        } else if (rte.win && rte.doc?.body) {
          rte.win.focus();
          const selection = rte.win.getSelection();
          if (selection && !selection.rangeCount) {
            const range = rte.doc.createRange();
            range.selectNodeContents(rte.doc.body);
            range.collapse(false);
            selection.addRange(range);
          }
          ok = Boolean(rte.doc.execCommand('insertHTML', false, `<img src="${escapeImgAttr(url)}"><br>`));
        }
        if (ok) {
          try { window.Forum?.Editor?.detectThumbnail?.(); } catch (_) {}
        }
      }
    } catch (_) {
      ok = false;
    }

    window.dispatchEvent(
      new CustomEvent('bb:img-rte-response', {
        detail: { requestId, ok }
      })
    );
  });

  if (isPostPage) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initPageBridge, { once: true });
    } else {
      initPageBridge();
    }
    window.addEventListener('load', bindMainPageCommentSorts, { once: true });
  }
})();
