(() => {
  'use strict';

  const STORAGE_KEY = 'bb_auto_pager';
  const SWITCH_ID = 'bbAutoPagerSwitch';

  function readSetting(callback) {
    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.get({ [STORAGE_KEY]: true }, (res) => {
        callback(res[STORAGE_KEY] !== false);
      });
    } else {
      const saved = localStorage.getItem(STORAGE_KEY);
      callback(saved === null ? true : saved === 'true');
    }
  }

  function writeSetting(enabled) {
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch (_) {}

    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.set({ [STORAGE_KEY]: enabled });
    }
    window.dispatchEvent(new CustomEvent('bb:autopager-setting', { detail: { enabled } }));
  }

  function injectAutoPagerToggle() {
    if (document.getElementById(SWITCH_ID)) return;

    const darkSwitch = document.getElementById('darkSwitch');
    const darkItem = darkSwitch?.closest('li.member-popover__item');
    if (!darkItem) return;

    const li = document.createElement('li');
    li.className = 'member-popover__item';
    li.innerHTML = `
      <a id="${SWITCH_ID}" href="javascript:;" class="member-popover__link" title="開啟：上下滑動自動載入前後頁；關閉：顯示原本頁數切換">
        <label class="member-popover__toggle-label">
          <input type="checkbox" class="member-popover__checkbox" id="${SWITCH_ID}Input">
          <div class="member-popover__icon bb-popover-svg-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M12 3l4 4h-3v4h-2V7H8l4-4zm0 18l-4-4h3v-4h2v4h3l-4 4z"/>
            </svg>
          </div>
          <span class="member-popover__link-text">自動載入換頁</span>
          <span class="member-popover__btn-box">
            <span class="member-popover__btn"></span>
          </span>
        </label>
      </a>
    `;

    darkItem.insertAdjacentElement('afterend', li);

    const link = li.querySelector(`#${SWITCH_ID}`);
    const checkbox = li.querySelector(`#${SWITCH_ID}Input`);

    readSetting((enabled) => {
      checkbox.checked = enabled;
    });

    // Keep popover open when toggling (prevent bubbling to body click handler)
    li.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    link.addEventListener('click', (e) => {
      e.preventDefault();
      checkbox.checked = !checkbox.checked;
      writeSetting(checkbox.checked);
    });

    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'sync' && changes[STORAGE_KEY]) {
          checkbox.checked = changes[STORAGE_KEY].newValue !== false;
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectAutoPagerToggle, { once: true });
  } else {
    injectAutoPagerToggle();
  }
})();
