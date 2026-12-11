(() => {
  'use strict';

  const AUTO_PAGER_KEY = 'bb_auto_pager';
  const NOTICE_PREVIEW_KEY = 'bb_notice_preview';

  function readSetting(storageKey, callback) {
    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.get({ [storageKey]: true }, (res) => {
        callback(res[storageKey] !== false);
      });
    } else {
      const saved = localStorage.getItem(storageKey);
      callback(saved === null ? true : saved === 'true');
    }
  }

  function writeSetting(storageKey, eventName, enabled) {
    try {
      localStorage.setItem(storageKey, String(enabled));
    } catch (_) {}

    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.set({ [storageKey]: enabled });
    }
    window.dispatchEvent(new CustomEvent(eventName, { detail: { enabled } }));
  }

  function createMemberPopoverToggle({ id, storageKey, eventName, label, title, iconPath }) {
    const li = document.createElement('li');
    li.className = 'member-popover__item';
    li.innerHTML = `
      <a id="${id}" href="javascript:;" class="member-popover__link" title="${title}">
        <label class="member-popover__toggle-label">
          <input type="checkbox" class="member-popover__checkbox" id="${id}Input">
          <div class="member-popover__icon bb-popover-svg-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="${iconPath}"/>
            </svg>
          </div>
          <span class="member-popover__link-text">${label}</span>
          <span class="member-popover__btn-box">
            <span class="member-popover__btn"></span>
          </span>
        </label>
      </a>
    `;

    const link = li.querySelector(`#${id}`);
    const checkbox = li.querySelector(`#${id}Input`);

    readSetting(storageKey, (enabled) => {
      checkbox.checked = enabled;
    });

    // Keep popover open when toggling (prevent bubbling to body click handler)
    li.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    link.addEventListener('click', (e) => {
      e.preventDefault();
      checkbox.checked = !checkbox.checked;
      writeSetting(storageKey, eventName, checkbox.checked);
    });

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'sync' && changes[storageKey]) {
          checkbox.checked = changes[storageKey].newValue !== false;
        }
      });
    }

    return li;
  }

  function injectMemberPopoverToggles() {
    const darkSwitch = document.getElementById('darkSwitch');
    const darkItem = darkSwitch?.closest('li.member-popover__item');
    if (!darkItem) return;

    let anchorItem = darkItem;

    if (!document.getElementById('bbAutoPagerSwitch')) {
      const autoPagerLi = createMemberPopoverToggle({
        id: 'bbAutoPagerSwitch',
        storageKey: AUTO_PAGER_KEY,
        eventName: 'bb:autopager-setting',
        label: '自動載入換頁',
        title: '開啟：上下滑動自動載入前後頁；關閉：顯示原本頁數切換',
        iconPath: 'M12 3l4 4h-3v4h-2V7H8l4-4zm0 18l-4-4h3v-4h2v4h3l-4 4z'
      });
      anchorItem.insertAdjacentElement('afterend', autoPagerLi);
      anchorItem = autoPagerLi;
    } else {
      anchorItem = document.getElementById('bbAutoPagerSwitch').closest('li.member-popover__item') || anchorItem;
    }

    if (!document.getElementById('bbNoticePreviewSwitch')) {
      const noticePreviewLi = createMemberPopoverToggle({
        id: 'bbNoticePreviewSwitch',
        storageKey: NOTICE_PREVIEW_KEY,
        eventName: 'bb:notice-preview-setting',
        label: '通知快速預覽',
        title: '開啟：點擊單樓通知以彈窗快速預覽；關閉：一律另開新分頁',
        iconPath: 'M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'
      });
      anchorItem.insertAdjacentElement('afterend', noticePreviewLi);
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

  function injectBoardsDialogButton() {
    if (document.getElementById('bbBoardsNavBtn')) return;

    const chatItem = document.querySelector('li.main-nav__item.bahamut-now');
    if (!chatItem) return;

    // 1. Insert classic boards icon button right after Chat ("聊天")
    const navLi = document.createElement('li');
    navLi.className = 'main-nav__item bb-boards-nav-item';
    navLi.innerHTML = `
      <button type="button" id="bbBoardsNavBtn" class="main-nav__btn bb-boards-nav-btn" aria-label="我的看板">
        <div class="tool__icon bb-boards-nav-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M21.41 11.58l-9-9C12.05 2.22 11.55 2 11 2H4c-1.1 0-2 .9-2 2v7c0 .55.22 1.05.59 1.42l9 9c.36.36.86.58 1.41.58s1.05-.22 1.41-.59l7-7c.37-.36.59-.86.59-1.41s-.23-1.06-.59-1.42zM5.5 7C4.67 7 4 6.33 4 5.5S4.67 4 5.5 4 7 4.67 7 5.5 6.33 7 5.5 7z"/>
          </svg>
        </div>
        <span class="text-tooltip">看板</span>
      </button>
    `;
    chatItem.insertAdjacentElement('afterend', navLi);

    // 2. Create reusable Boards Dialog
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
    const navBtn = navLi.querySelector('#bbBoardsNavBtn');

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

    function openBoardsDialog() {
      cachedHistory = extractBoardsFromSidebar('.main-sidebar__left .boardHistory');
      cachedFavorites = extractBoardsFromSidebar('.main-sidebar__left .favoriteBoard');
      searchInput.value = '';
      renderBoards('');
      backdrop.classList.add('bb-open');
      requestAnimationFrame(() => {
        searchInput.focus();
      });
    }

    function closeBoardsDialog() {
      backdrop.classList.remove('bb-open');
    }

    navBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (backdrop.classList.contains('bb-open')) {
        closeBoardsDialog();
      } else {
        openBoardsDialog();
      }
    });

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeBoardsDialog();
    });

    let mousedownOnBackdrop = false;
    backdrop.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      mousedownOnBackdrop = e.target === backdrop;
    });
    backdrop.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mousedownOnBackdrop && e.target === backdrop) {
        closeBoardsDialog();
      }
      mousedownOnBackdrop = false;
    });

    // Lock background page wheel scroll while dialog is open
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
        closeBoardsDialog();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.classList.contains('bb-open')) {
        closeBoardsDialog();
      }
    });
  }

  function initGlobal() {
    injectMemberPopoverToggles();
    injectBoardsDialogButton();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGlobal, { once: true });
  } else {
    initGlobal();
  }
})();
