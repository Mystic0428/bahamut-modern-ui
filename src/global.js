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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectMemberPopoverToggles, { once: true });
  } else {
    injectMemberPopoverToggles();
  }
})();
