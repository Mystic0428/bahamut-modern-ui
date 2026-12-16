(() => {
  'use strict';

  // Synchronously flag collapsed B.php Now! chatroom at document_start so bpage.css
  // reserves the collapsed height instead of 560px when user has collapsed it.
  if (location.hostname === 'forum.gamer.com.tw' && /^\/B\.php$/i.test(location.pathname)) {
    try {
      const bsn = new URLSearchParams(location.search).get('bsn');
      if (bsn && /^\d+$/.test(bsn) && localStorage.getItem(`FORUM_IM_${bsn}`)) {
        document.documentElement?.classList.add('bb-bpage-chat-collapsed');
      }
    } catch (_) {}
  }

  function bindNativeTooltip(btn) {
    if (!btn || btn.dataset.bbTooltipBound === '1') return;
    btn.dataset.bbTooltipBound = '1';

    const showTip = () => {
      const tip = btn.querySelector('.text-tooltip');
      if (!tip) return;
      tip.style.display = 'block';
      tip.style.visibility = 'visible';
      tip.style.opacity = '1';
    };

    const hideTip = () => {
      const tip = btn.querySelector('.text-tooltip');
      if (!tip) return;
      tip.style.display = 'none';
      tip.style.visibility = 'hidden';
      tip.style.opacity = '0';
    };

    btn.addEventListener('mouseenter', showTip);
    btn.addEventListener('mouseleave', hideTip);
    btn.addEventListener('click', hideTip);
  }

  function hideAllTooltips() {
    document.querySelectorAll('.main-nav .text-tooltip').forEach((tip) => {
      tip.style.display = 'none';
      tip.style.visibility = 'hidden';
      tip.style.opacity = '0';
    });
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && el.offsetHeight > 0;
  }

  function isInlineHidden(el) {
    if (!el) return true;
    const inlineDisplay = (el.style.display || '').trim().toLowerCase();
    if (inlineDisplay === 'none') return true;
    if (inlineDisplay && inlineDisplay !== 'none') return false;
    try {
      return getComputedStyle(el).display === 'none';
    } catch (_) {
      return false;
    }
  }

  function extractBoardsFromSidebar(selector) {
    const container = document.querySelector(selector);
    if (!container) return [];
    const seen = new Set();
    const list = [];
    container.querySelectorAll('a[href*="B.php"]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      const name = a.textContent?.trim()?.replace(/\s+/g, ' ') || '';
      if (!href || !name || seen.has(href)) return;
      seen.add(href);
      const imgEl = a.querySelector('img');
      const img = imgEl?.getAttribute('src') || imgEl?.getAttribute('data-src') || '';
      list.push({ name, href, img });
    });
    return list;
  }

  // =========================================================
  // Boards Dialog (lazy-created once document.body exists)
  // =========================================================
  let boardsDialogController = null;

  function ensureBoardsDialog() {
    if (boardsDialogController) return boardsDialogController;
    if (!document.body) return null;

    const backdrop = document.createElement('div');
    backdrop.className = 'bb-boards-dialog-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', '我的看板');
    backdrop.innerHTML = `
      <div class="bb-boards-dialog-card">
        <div class="bb-boards-dialog-header">
          <div class="bb-boards-dialog-title">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21.41 11.58l-9-9C12.05 2.22 11.55 2 11 2H4c-1.1 0-2 .9-2 2v7c0 .55.22 1.05.59 1.42l9 9c.36.36.86.58 1.41.58s1.05-.22 1.41-.59l7-7c.37-.36.59-.86.59-1.41s-.23-1.06-.59-1.42zM5.5 7C4.67 7 4 6.33 4 5.5S4.67 4 5.5 4 7 4.67 7 5.5 6.33 7 5.5 7z"/>
            </svg>
            <span>我的看板</span>
          </div>
          <div class="bb-boards-dialog-search-wrap">
            <input type="search" class="bb-boards-dialog-search" placeholder="篩選看板…" autocomplete="off" />
          </div>
          <div class="bb-boards-dialog-actions">
            <a class="bb-boards-dialog-home" href="https://forum.gamer.com.tw/" target="_blank" rel="noopener">哈啦區 ↗</a>
            <button type="button" class="bb-boards-dialog-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
          </div>
        </div>
        <div class="bb-boards-dialog-body"></div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const searchInput = backdrop.querySelector('.bb-boards-dialog-search');
    const bodyEl = backdrop.querySelector('.bb-boards-dialog-body');
    const closeBtn = backdrop.querySelector('.bb-boards-dialog-close');

    let cachedHistory = [];
    let cachedFavorites = [];

    function renderBoardCard(board) {
      const a = document.createElement('a');
      a.className = 'bb-board-item';
      a.href = board.href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = board.name;

      const thumb = document.createElement('div');
      thumb.className = 'bb-board-thumb';
      if (board.img) {
        const img = document.createElement('img');
        img.src = board.img;
        img.alt = board.name;
        img.loading = 'lazy';
        thumb.appendChild(img);
      } else {
        thumb.textContent = board.name.slice(0, 1);
      }

      const label = document.createElement('span');
      label.className = 'bb-board-name';
      label.textContent = board.name;

      a.appendChild(thumb);
      a.appendChild(label);
      return a;
    }

    function renderBoards(query = '') {
      const q = query.trim().toLowerCase();
      const filterList = (arr) => (q ? arr.filter((b) => b.name.toLowerCase().includes(q)) : arr);

      const history = filterList(cachedHistory);
      const favorites = filterList(cachedFavorites);

      bodyEl.innerHTML = '';

      if (history.length === 0 && favorites.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'bb-boards-empty';
        empty.textContent = q ? `找不到符合「${query.trim()}」的看板` : '目前沒有可顯示的看板（請先登入或於哈啦區追蹤看板）';
        bodyEl.appendChild(empty);
        return;
      }

      if (history.length > 0) {
        const sec = document.createElement('div');
        sec.className = 'bb-boards-section';
        const heading = document.createElement('div');
        heading.className = 'bb-boards-section-title';
        heading.textContent = `最近閱覽 (${history.length})`;
        const grid = document.createElement('div');
        grid.className = 'bb-boards-grid bb-boards-grid--recent';
        history.forEach((b) => grid.appendChild(renderBoardCard(b)));
        sec.appendChild(heading);
        sec.appendChild(grid);
        bodyEl.appendChild(sec);
      }

      if (favorites.length > 0) {
        const sec = document.createElement('div');
        sec.className = 'bb-boards-section';
        const heading = document.createElement('div');
        heading.className = 'bb-boards-section-title';
        heading.textContent = `我的哈啦板 (${favorites.length})`;
        const grid = document.createElement('div');
        grid.className = 'bb-boards-grid';
        favorites.forEach((b) => grid.appendChild(renderBoardCard(b)));
        sec.appendChild(heading);
        sec.appendChild(grid);
        bodyEl.appendChild(sec);
      }
    }

    function open() {
      cachedHistory = extractBoardsFromSidebar('.main-sidebar__left .boardHistory');
      cachedFavorites = extractBoardsFromSidebar('.main-sidebar__left .favoriteBoard');
      searchInput.value = '';
      renderBoards('');
      backdrop.classList.add('bb-open');
      document.querySelector('#bbBoardsNavBtn .bb-boards-nav-icon')?.classList.add('is-active');
      requestAnimationFrame(() => {
        searchInput.focus();
      });
    }

    function close() {
      backdrop.classList.remove('bb-open');
      document.querySelector('#bbBoardsNavBtn .bb-boards-nav-icon')?.classList.remove('is-active');
    }

    function isOpen() {
      return backdrop.classList.contains('bb-open');
    }

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });

    let mousedownOnBackdrop = false;
    backdrop.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      mousedownOnBackdrop = e.target === backdrop;
    });
    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mousedownOnBackdrop && e.target === backdrop) {
        close();
      }
      mousedownOnBackdrop = false;
    });

    backdrop.addEventListener(
      'wheel',
      (e) => {
        const cs = getComputedStyle(bodyEl);
        const scrollable =
          bodyEl.contains(e.target) &&
          (cs.overflowY === 'auto' || cs.overflowY === 'scroll') &&
          bodyEl.scrollHeight > bodyEl.clientHeight + 1;
        if (scrollable) {
          const atTop = bodyEl.scrollTop <= 0 && e.deltaY < 0;
          const atBottom = bodyEl.scrollTop + bodyEl.clientHeight >= bodyEl.scrollHeight - 1 && e.deltaY > 0;
          if (atTop || atBottom) e.preventDefault();
          return;
        }
        e.preventDefault();
      },
      { passive: false }
    );

    searchInput.addEventListener('input', () => {
      renderBoards(searchInput.value);
    });

    bodyEl.addEventListener('click', (e) => {
      const link = e.target.closest('a.bb-board-item');
      if (link) {
        close();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) {
        close();
      }
    });

    boardsDialogController = { open, close, isOpen };
    return boardsDialogController;
  }

  function closeBoardsDialogIfOpen() {
    if (boardsDialogController?.isOpen()) {
      boardsDialogController.close();
    }
  }

  // =========================================================
  // Notice / Subscribe Popover Split Controller
  // =========================================================
  let isInternalNoticeClick = false;
  let isPopoverClosing = false;
  let popoverObserverBound = false;
  let noticeIconObserverBound = false;
  let subBadgeObserverBound = false;

  function ensureNoticePopoverHeading(popover, mode) {
    if (!popover) return;
    popover.dataset.bbMode = mode;
    let heading = popover.querySelector(':scope > .bb-notice-popover-heading');
    if (!heading) {
      heading = document.createElement('div');
      heading.className = 'member-service__heading bb-notice-popover-heading';
      popover.insertBefore(heading, popover.firstChild);
    }
    heading.textContent = mode === 'subscribe' ? '訂閱' : '通知';
  }

  function setActiveClass(el, active) {
    if (!el) return;
    const has = el.classList.contains('is-active');
    if (active && !has) el.classList.add('is-active');
    else if (!active && has) el.classList.remove('is-active');
  }

  function syncTopbarActiveIcons() {
    const popover = document.querySelector('.main-nav .notice-popover');
    const noticeIcon = document.querySelector('.main-nav .tool__icon.icon-notice');
    const subIcon = document.querySelector('#bbSubscribeNavBtn .bb-subscribe-nav-icon');
    if (!popover) return;

    const visible = isElementVisible(popover);
    if (!visible) {
      isPopoverClosing = false;
      setActiveClass(subIcon, false);
      return;
    }

    if (isPopoverClosing) {
      setActiveClass(noticeIcon, false);
      setActiveClass(subIcon, false);
      return;
    }

    if (popover.dataset.bbMode === 'subscribe') {
      setActiveClass(noticeIcon, false);
      setActiveClass(subIcon, true);
    } else if (popover.dataset.bbMode === 'notice') {
      setActiveClass(subIcon, false);
      setActiveClass(noticeIcon, true);
    }
  }

  function syncSubscribeBadge() {
    const srcBadge = document.querySelector('.notice-popover .notice-popover__item[data-target="#subscribeTab"] .notification-badge');
    const dstBadge = document.querySelector('#bbSubscribeNavBtn .bb-subscribe-badge');
    if (!srcBadge || !dstBadge) return;

    const text = (srcBadge.textContent || '').trim();
    const num = Number(text);
    const srcHidden = isInlineHidden(srcBadge);
    if (!srcHidden && num > 0) {
      if (dstBadge.textContent !== text) dstBadge.textContent = text;
      if (dstBadge.getAttribute('value') !== text) dstBadge.setAttribute('value', text);
      if (dstBadge.style.display !== '') dstBadge.style.display = '';
    } else {
      if (dstBadge.textContent !== '') dstBadge.textContent = '';
      if (dstBadge.hasAttribute('value')) dstBadge.removeAttribute('value');
      if (dstBadge.style.display !== 'none') dstBadge.style.display = 'none';
    }
  }

  function bindPopoverObservers() {
    const popover = document.querySelector('.main-nav .notice-popover');
    if (popover && !popoverObserverBound) {
      popoverObserverBound = true;
      const obs = new MutationObserver(() => {
        if (!isElementVisible(popover)) {
          isPopoverClosing = false;
        }
        syncTopbarActiveIcons();
      });
      obs.observe(popover, { attributes: true, attributeFilter: ['style', 'class'] });
    }

    const noticeIcon = document.querySelector('.main-nav .tool__icon.icon-notice');
    if (noticeIcon && !noticeIconObserverBound) {
      noticeIconObserverBound = true;
      const obs = new MutationObserver(() => {
        syncTopbarActiveIcons();
      });
      obs.observe(noticeIcon, { attributes: true, attributeFilter: ['class'] });
    }

    const srcBadge = document.querySelector('.notice-popover .notice-popover__item[data-target="#subscribeTab"] .notification-badge');
    if (srcBadge && !subBadgeObserverBound) {
      subBadgeObserverBound = true;
      syncSubscribeBadge();
      const obs = new MutationObserver(syncSubscribeBadge);
      obs.observe(srcBadge, { attributes: true, childList: true, characterData: true, subtree: true });
    }
  }

  function closeOtherNativePopovers() {
    closeBoardsDialogIfOpen();

    const chatPopover = document.querySelector('.main-nav .chat-popover');
    if (isElementVisible(chatPopover)) {
      document.querySelector('.main-nav .bahamut-now')?.click();
    }

    const memberPopover = document.querySelector('.main-nav .member-popover');
    if (isElementVisible(memberPopover)) {
      document.querySelector('.main-nav .main-nav__dropdown')?.click();
    }
  }

  function closeNoticePopover(popover) {
    if (!popover) return;
    isPopoverClosing = true;
    // Keep popover.dataset.bbMode and heading untouched during slideUp to prevent mid-transition flash
    document.querySelector('.main-nav .tool__icon.icon-notice')?.classList.remove('is-active');
    document.querySelector('#bbSubscribeNavBtn .bb-subscribe-nav-icon')?.classList.remove('is-active');

    const noticeLi = document.querySelector('li.main-nav__item.notification');
    if (noticeLi) {
      isInternalNoticeClick = true;
      noticeLi.click();
      isInternalNoticeClick = false;
    }

    // Fallback in case Bahamut's logged-in click handler isn't bound (e.g. logged-out edge case)
    setTimeout(() => {
      if (isPopoverClosing && popover.isConnected && isElementVisible(popover)) {
        // Check if jQuery slideUp is already animating height (inline overflow: hidden)
        const isAnimating = popover.style.overflow === 'hidden' && popover.style.height !== '';
        if (!isAnimating) {
          popover.style.display = 'none';
          isPopoverClosing = false;
          syncTopbarActiveIcons();
        }
      }
    }, 30);
  }

  function bindNoticeCaptureHandler(noticeLi) {
    if (!noticeLi || noticeLi.dataset.bbNoticeSplitBound === '1') return;
    noticeLi.dataset.bbNoticeSplitBound = '1';

    noticeLi.addEventListener(
      'click',
      (e) => {
        if (isInternalNoticeClick) return;
        hideAllTooltips();
        bindPopoverObservers();

        const popover = document.querySelector('.main-nav .notice-popover');
        if (!popover) return;

        closeBoardsDialogIfOpen();

        const openNow = isElementVisible(popover) && !isPopoverClosing;
        const mode = popover.dataset.bbMode || 'notice';

        if (openNow && mode === 'subscribe') {
          // Switch directly from 訂閱 -> 通知 without closing popover
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();

          isPopoverClosing = false;
          ensureNoticePopoverHeading(popover, 'notice');
          document.querySelector('#bbSubscribeNavBtn .bb-subscribe-nav-icon')?.classList.remove('is-active');
          document.querySelector('.main-nav .tool__icon.icon-notice')?.classList.add('is-active');

          const noticeTab = popover.querySelector('#notificationTab');
          if (noticeTab) noticeTab.style.display = 'none';
          popover.querySelector('.notice-popover__item[data-target="#notificationTab"]')?.click();
          requestAnimationFrame(syncTopbarActiveIcons);
          return;
        }

        if (openNow && mode === 'notice') {
          // Toggle off: keep data-bb-mode intact during slideUp so there is no mid-animation flash
          isPopoverClosing = true;
          document.querySelector('#bbSubscribeNavBtn .bb-subscribe-nav-icon')?.classList.remove('is-active');
          return;
        }

        // Opening from closed (or mid-close) into 通知 mode
        isPopoverClosing = false;
        ensureNoticePopoverHeading(popover, 'notice');
        document.querySelector('#bbSubscribeNavBtn .bb-subscribe-nav-icon')?.classList.remove('is-active');
        requestAnimationFrame(syncTopbarActiveIcons);
      },
      true
    );
  }

  // =========================================================
  // Topbar Button Injection (runs immediately at document_start)
  // =========================================================
  function syncSubscribeVisibility(noticeLi, subLi) {
    if (!noticeLi || !subLi) return;
    const targetDisplay = isInlineHidden(noticeLi) ? 'none' : '';
    if (subLi.style.display !== targetDisplay) {
      subLi.style.display = targetDisplay;
    }
  }

  function injectSubscribeButton() {
    const noticeLi = document.querySelector('li.main-nav__item.notification');
    if (!noticeLi) return false;

    bindNoticeCaptureHandler(noticeLi);
    bindPopoverObservers();

    let subLi = document.querySelector('li.main-nav__item.bb-subscribe-nav-item');
    if (!subLi) {
      subLi = document.createElement('li');
      subLi.className = 'main-nav__item bb-subscribe-nav-item';
      subLi.innerHTML = `
        <button type="button" id="bbSubscribeNavBtn" class="main-nav__btn bb-subscribe-nav-btn" aria-label="訂閱">
          <div class="tool__icon bb-subscribe-nav-icon" aria-hidden="true"></div>
          <div class="text-tooltip">訂閱</div>
          <data style="display:none;" class="notification-badge nav-notification-badge bb-subscribe-badge"></data>
        </button>
      `;
      syncSubscribeVisibility(noticeLi, subLi);
      noticeLi.insertAdjacentElement('afterend', subLi);

      const visObs = new MutationObserver(() => {
        syncSubscribeVisibility(noticeLi, subLi);
      });
      visObs.observe(noticeLi, { attributes: true, attributeFilter: ['style', 'class'] });

      const subBtn = subLi.querySelector('#bbSubscribeNavBtn');
      bindNativeTooltip(subBtn);

      subBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        hideAllTooltips();
        bindPopoverObservers();

        const popover = document.querySelector('.main-nav .notice-popover');
        if (!popover) return;

        const openNow = isElementVisible(popover) && !isPopoverClosing;
        if (openNow && popover.dataset.bbMode === 'subscribe') {
          closeNoticePopover(popover);
          return;
        }

        // Open or switch to 訂閱 mode
        isPopoverClosing = false;
        closeOtherNativePopovers();
        ensureNoticePopoverHeading(popover, 'subscribe');
        document.querySelector('.main-nav .tool__icon.icon-notice')?.classList.remove('is-active');
        subLi.querySelector('.bb-subscribe-nav-icon')?.classList.add('is-active');

        const subTab = popover.querySelector('#subscribeTab');
        if (subTab) subTab.style.display = 'none';
        popover.querySelector('.notice-popover__item[data-target="#subscribeTab"]')?.click();
        requestAnimationFrame(syncTopbarActiveIcons);
      });
    } else {
      syncSubscribeVisibility(noticeLi, subLi);
    }

    syncSubscribeBadge();
    return true;
  }

  function injectBoardsButton() {
    const chatItem = document.querySelector('li.main-nav__item.bahamut-now');
    if (!chatItem) return false;

    if (!document.getElementById('bbBoardsNavBtn')) {
      const navLi = document.createElement('li');
      navLi.className = 'main-nav__item bb-boards-nav-item';
      navLi.innerHTML = `
        <button type="button" id="bbBoardsNavBtn" class="main-nav__btn bb-boards-nav-btn" aria-label="我的看板">
          <div class="tool__icon bb-boards-nav-icon" aria-hidden="true"></div>
          <span class="text-tooltip">看板</span>
        </button>
      `;
      chatItem.insertAdjacentElement('afterend', navLi);

      const navBtn = navLi.querySelector('#bbBoardsNavBtn');
      bindNativeTooltip(navBtn);

      navBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        hideAllTooltips();

        const dlg = ensureBoardsDialog();
        if (!dlg) return;

        if (dlg.isOpen()) {
          dlg.close();
        } else {
          const popover = document.querySelector('.main-nav .notice-popover');
          if (isElementVisible(popover)) {
            closeNoticePopover(popover);
          }
          const chatPopover = document.querySelector('.main-nav .chat-popover');
          if (isElementVisible(chatPopover)) {
            document.querySelector('.main-nav .bahamut-now')?.click();
          }
          const memberPopover = document.querySelector('.main-nav .member-popover');
          if (isElementVisible(memberPopover)) {
            document.querySelector('.main-nav .main-nav__dropdown')?.click();
          }
          dlg.open();
        }
      });
    }

    return true;
  }

  // =========================================================
  // Detected Blacklist Dialog (Page-Level Spacious Modal)
  // Triggered from Popup "偵測到 N 人" underlined link
  // =========================================================
  let blkListDialogController = null;

  function ensureBlacklistListDialog() {
    if (blkListDialogController) return blkListDialogController;
    if (!document.body) return null;

    const BLK_CORE = globalThis.BahaBlacklistCore;
    if (!BLK_CORE) return null;

    const backdrop = document.createElement('div');
    backdrop.className = 'bb-blk-list-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', '已偵測到的黑名單');
    backdrop.innerHTML = `
      <div class="bb-blk-list-card">
        <div class="bb-blk-list-header">
          <div class="bb-blk-list-title">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="6"></circle>
              <line x1="3.75" y1="3.75" x2="12.25" y2="12.25"></line>
            </svg>
            <span>已偵測到的黑名單</span>
            <span class="bb-blk-list-count">0</span>
          </div>
          <div class="bb-blk-list-search-wrap">
            <input type="search" class="bb-blk-list-search" placeholder="搜尋帳號、暱稱、看板或文章標題…" autocomplete="off" />
          </div>
          <button type="button" class="bb-blk-list-close" title="關閉 (Esc)" aria-label="關閉">✕</button>
        </div>
        <div class="bb-blk-list-body"></div>
        <div class="bb-blk-list-footer">
          <span class="bb-blk-list-hint">點擊帳號可開啟小屋，點擊來源可開啟討論串</span>
          <button type="button" class="bb-blk-list-done">關閉</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const countEl = backdrop.querySelector('.bb-blk-list-count');
    const searchWrap = backdrop.querySelector('.bb-blk-list-search-wrap');
    const searchInput = backdrop.querySelector('.bb-blk-list-search');
    const bodyEl = backdrop.querySelector('.bb-blk-list-body');
    const closeBtn = backdrop.querySelector('.bb-blk-list-close');
    const doneBtn = backdrop.querySelector('.bb-blk-list-done');

    let latestCache = {};

    function renderList() {
      const fullList = BLK_CORE.getBlockedList(latestCache);
      const query = (searchInput.value || '').trim().toLowerCase();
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

      countEl.textContent = String(fullList.length);
      searchWrap.hidden = fullList.length === 0;
      bodyEl.textContent = '';

      if (fullList.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'bb-blk-list-empty';
        empty.textContent = '目前尚未偵測到任何將你加入黑名單的使用者。';
        bodyEl.appendChild(empty);
        return;
      }

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'bb-blk-list-empty';
        empty.textContent = `找不到符合「${searchInput.value.trim()}」的黑名單紀錄。`;
        bodyEl.appendChild(empty);
        return;
      }

      const frag = document.createDocumentFragment();
      for (const item of filtered) {
        const card = document.createElement('article');
        card.className = 'bb-blk-list-item';

        const top = document.createElement('div');
        top.className = 'bb-blk-list-item-top';

        const who = document.createElement('div');
        who.className = 'bb-blk-list-who';

        if (item.nick) {
          const nickEl = document.createElement('span');
          nickEl.className = 'bb-blk-list-nick';
          nickEl.textContent = item.nick;
          nickEl.title = item.nick;
          who.appendChild(nickEl);
        }

        const uidLink = document.createElement('a');
        uidLink.className = 'bb-blk-list-uid';
        uidLink.href = `https://home.gamer.com.tw/${encodeURIComponent(item.uid)}`;
        uidLink.target = '_blank';
        uidLink.rel = 'noopener noreferrer';
        uidLink.textContent = item.uid;
        uidLink.title = `開啟 ${item.uid} 的巴哈小屋`;
        who.appendChild(uidLink);

        const times = document.createElement('div');
        times.className = 'bb-blk-list-times';
        const firstStr = BLK_CORE.formatTime(item.detectedAt);
        const lastStr = BLK_CORE.formatTime(item.lastCheckedAt);
        times.textContent =
          firstStr === lastStr
            ? `偵測時間：${firstStr}`
            : `首次偵測：${firstStr}　·　最後確認：${lastStr}`;

        top.appendChild(who);
        top.appendChild(times);
        card.appendChild(top);

        const whereWrap = document.createElement('div');
        whereWrap.className = 'bb-blk-list-where';

        if (item.where && (item.where.title || item.where.url)) {
          if (item.where.board) {
            const boardEl = document.createElement('span');
            boardEl.className = 'bb-blk-list-board';
            boardEl.textContent = item.where.board;
            whereWrap.appendChild(boardEl);
          }

          const linkText = item.where.title || item.where.url;
          if (item.where.url) {
            const linkEl = document.createElement('a');
            linkEl.className = 'bb-blk-list-link';
            linkEl.href = item.where.url;
            linkEl.target = '_blank';
            linkEl.rel = 'noopener noreferrer';
            linkEl.textContent = `${linkText} ↗`;
            linkEl.title = linkText;
            whereWrap.appendChild(linkEl);
          } else if (linkText) {
            const titleEl = document.createElement('span');
            titleEl.className = 'bb-blk-list-link';
            titleEl.textContent = linkText;
            whereWrap.appendChild(titleEl);
          }
        } else {
          const legacyEl = document.createElement('span');
          legacyEl.className = 'bb-blk-list-legacy';
          legacyEl.textContent = '舊版快取紀錄（尚未記錄偵測文章，下次於文章遇見將自動補齊）';
          whereWrap.appendChild(legacyEl);
        }

        card.appendChild(whereWrap);
        frag.appendChild(card);
      }

      bodyEl.appendChild(frag);
    }

    function isOpen() {
      return backdrop.classList.contains('bb-open');
    }

    function close() {
      backdrop.classList.remove('bb-open');
    }

    function open() {
      closeBoardsDialogIfOpen();
      searchInput.value = '';
      refreshOwner();
      backdrop.classList.add('bb-open');
      renderList();
      bodyEl.scrollTop = 0;
      if (!searchWrap.hidden) requestAnimationFrame(() => searchInput.focus());
    }

    searchInput.addEventListener('input', renderList);

    let mousedownOnBackdrop = false;
    backdrop.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      mousedownOnBackdrop = e.target === backdrop;
    });
    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mousedownOnBackdrop && e.target === backdrop) close();
      mousedownOnBackdrop = false;
    });
    backdrop.addEventListener(
      'wheel',
      (e) => {
        if (!bodyEl.contains(e.target)) {
          e.preventDefault();
        }
      },
      { passive: false }
    );

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });
    doneBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) {
        close();
      }
    });

    const refreshOwner = BLK_CORE.watchPageCache((uid, next) => {
      latestCache = next || {};
      if (!next) {
        close();
        searchInput.value = '';
        bodyEl.replaceChildren();
        countEl.textContent = '0';
      } else if (isOpen()) {
        renderList();
      }
    });

    blkListDialogController = { open, close, isOpen };
    return blkListDialogController;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'bb:open-blk-list-dialog') {
      const ctrl = ensureBlacklistListDialog();
      if (ctrl) {
        ctrl.open();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
      return true;
    }
  });

  function tryInjectAll() {
    const hasSub = injectSubscribeButton();
    const hasBoards = injectBoardsButton();
    if (document.body) {
      ensureBoardsDialog();
      bindPopoverObservers();
    }
    return hasSub && hasBoards;
  }

  // Immediate attempt + MutationObserver at document_start so buttons appear before first paint
  tryInjectAll();

  const rootObserver = new MutationObserver(() => {
    tryInjectAll();
    if (
      document.getElementById('bbSubscribeNavBtn') &&
      document.getElementById('bbBoardsNavBtn') &&
      document.querySelector('.main-nav .notice-popover')
    ) {
      bindPopoverObservers();
      if (document.readyState !== 'loading') {
        rootObserver.disconnect();
      }
    }
  });

  if (document.documentElement) {
    rootObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        tryInjectAll();
        rootObserver.disconnect();
      },
      { once: true }
    );
  } else {
    rootObserver.disconnect();
  }
})();
