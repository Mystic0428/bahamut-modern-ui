(() => {
  'use strict';

  if (window.__bbImageUploaderInit) return;
  window.__bbImageUploaderInit = true;

  const CORE = globalThis.BahaImageUploaderCore;
  if (!CORE) return;

  const {
    SETTINGS_KEY,
    DEFAULT_SETTINGS,
    HISTORY_PAGE_SIZE,
    ACCEPTED_TYPES,
    MAX_WIDTH,
    UPLOAD_INTERVAL,
    RETRY_DELAY,
    COPIED_RESET_DELAY,
    normalizeSettings,
    formatTime,
    formatSize,
    escapeHtml,
    extractImageSources,
    parseBsn,
    createHistoryStore,
    uploadToBaha
  } = CORE;

  const OPEN_ICON =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  const IMAGE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';

  const historyStore = createHistoryStore();
  let settings = { ...DEFAULT_SETTINGS };
  let lastTarget = null;
  let pendingPaste = null;
  let historyBackdrop = null;
  let lightboxEl = null;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function attachWheelLock(modalRoot) {
    if (typeof globalThis.BetterBahaShared?.attachModalWheelLock === 'function') {
      globalThis.BetterBahaShared.attachModalWheelLock(modalRoot);
      return;
    }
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
            if (atTop || atBottom) e.preventDefault();
            return;
          }
          el = el.parentElement;
        }
        e.preventDefault();
      },
      { passive: false }
    );
  }

  // ---------- Settings sync ----------
  function applySettings(next) {
    settings = normalizeSettings(next);
    if (!settings.enabled) {
      hideOverlay();
      pendingPaste?.close();
    }
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
    try {
      chrome.storage.sync.get({ [SETTINGS_KEY]: DEFAULT_SETTINGS }, (res) => {
        if (!chrome.runtime?.lastError) {
          applySettings(res?.[SETTINGS_KEY]);
        }
      });
    } catch (_) {}
    chrome.storage.onChanged?.addListener((changes, areaName) => {
      if (areaName === 'sync' && changes[SETTINGS_KEY]) {
        applySettings(changes[SETTINGS_KEY].newValue);
      }
    });
  }

  // ---------- Clipboard helper (Clipboard API + execCommand fallback) ----------
  async function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  // ---------- Synchronous MAIN-world bridge for bahaRte & Forum.Editor ----------
  let bridgeSeq = 0;

  function callPageBridge(eventName, detail) {
    const requestId = `bb_img_${++bridgeSeq}_${Date.now()}`;
    let response = null;
    const onResponse = (ev) => {
      if (ev?.detail?.requestId === requestId) {
        response = ev.detail;
      }
    };
    window.addEventListener('bb:img-rte-response', onResponse);
    try {
      window.dispatchEvent(new CustomEvent(eventName, { detail: { ...detail, requestId } }));
    } finally {
      window.removeEventListener('bb:img-rte-response', onResponse);
    }
    return response;
  }

  function queryRte({ requireVisible = true } = {}) {
    if (!document.getElementById('editor')) return null;
    const res = callPageBridge('bb:img-rte-query', {});
    if (!res?.available) return null;
    if (requireVisible && !res.visible) return null;
    return res;
  }

  function insertIntoRte(url) {
    const res = callPageBridge('bb:img-rte-insert', { url });
    return Boolean(res?.ok);
  }

  // ---------- Target resolution ----------
  function targetFromElement(element) {
    if (!(element instanceof HTMLTextAreaElement) || element.readOnly || element.disabled) return null;
    if (element.id === 'source' && queryRte({ requireVisible: false })) return { kind: 'rte' };
    return { kind: 'textarea', el: element };
  }

  function resolveTarget() {
    if (lastTarget?.kind === 'rte' && queryRte({ requireVisible: true })) {
      return { kind: 'rte' };
    }
    if (lastTarget?.kind === 'textarea' && lastTarget.el.isConnected && !lastTarget.el.readOnly && !lastTarget.el.disabled) {
      return lastTarget;
    }
    if (queryRte({ requireVisible: true })) return { kind: 'rte' };
    const comment = document.querySelector('.reply-input textarea:not([readonly]):not([disabled])');
    return comment ? { kind: 'textarea', el: comment } : null;
  }

  function describeTarget(target) {
    if (!target) return '目前沒有開啟的編輯框，上傳後會自動複製網址';
    if (target.kind === 'rte') return '上傳後將插入到文章編輯框';
    return target.el.closest('.reply-input') ? '上傳後將插入到留言框' : '上傳後將插入到目前的輸入框';
  }

  function bsnForTarget(target) {
    const fromTarget = target?.kind === 'textarea' ? target.el.dataset.bsn : '';
    return parseBsn(fromTarget, location.search);
  }

  function insertText(textarea, text) {
    textarea.focus();
    textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, 'end');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function insertImage(target, url) {
    try {
      if (target?.kind === 'rte') {
        return insertIntoRte(url);
      }
      if (target?.kind === 'textarea' && target.el.isConnected && !target.el.readOnly && !target.el.disabled) {
        insertText(target.el, target.el.closest('.reply-input') ? `${url} ` : `${url}\n`);
        return true;
      }
    } catch (_) {}
    return false;
  }

  // ---------- Image preparation (>1920px resize & format conversion) ----------
  async function prepareImage(blob) {
    const type = (blob?.type || '').toLowerCase();
    let bitmap;
    try {
      bitmap = await createImageBitmap(blob);
    } catch (_) {
      if (ACCEPTED_TYPES.includes(type)) return { blob, width: 0, height: 0 };
      throw new Error('不支援的圖片格式');
    }
    const { width, height } = bitmap;
    const needConvert = !ACCEPTED_TYPES.includes(type);
    const needResize = width > MAX_WIDTH && type !== 'image/gif';
    if (!needConvert && !needResize) {
      bitmap.close();
      return { blob, width, height };
    }

    const scale = needResize ? MAX_WIDTH / width : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const output = await new Promise((resolve) =>
      canvas.toBlob(resolve, needConvert ? 'image/png' : type, 0.92)
    );
    if (!output) throw new Error('圖片轉檔失敗');
    if (!needConvert && output.size >= blob.size) return { blob, width, height };
    return { blob: output, width: canvas.width, height: canvas.height };
  }

  // ---------- Serialized Upload Queue ----------
  const queue = [];
  let queueRunning = false;
  let batch = null;

  function enqueue(sources, target, via) {
    if (!batch) {
      batch = { total: 0, done: 0, failed: 0, errors: [], copied: [], historyFailed: 0 };
    }
    sources.forEach((source) => queue.push({ ...source, target, via }));
    batch.total += sources.length;
    showProgress();
    if (!queueRunning) void runQueue();
  }

  async function runQueue() {
    queueRunning = true;
    let first = true;
    while (queue.length) {
      const job = queue.shift();
      if (!first) await sleep(UPLOAD_INTERVAL);
      first = false;
      showProgress();
      try {
        const { blob, width, height } = await prepareImage(job.file);
        const bsn = bsnForTarget(job.target);
        let url;
        try {
          url = await uploadToBaha(blob, bsn);
        } catch (error) {
          if (/請先登入/.test(error?.message || '')) throw error;
          await sleep(RETRY_DELAY);
          url = await uploadToBaha(blob, bsn);
        }

        let saved = true;
        try {
          await historyStore.add({
            url,
            time: Date.now(),
            size: blob.size,
            width,
            height,
            bsn,
            page: location.href,
            via: job.via,
            from: ''
          });
        } catch (_) {
          saved = false;
          batch.historyFailed++;
        }

        const inserted = insertImage(job.target, url);
        if (!inserted || !saved) batch.copied.push(url);
        batch.done++;
      } catch (error) {
        batch.failed++;
        batch.errors.push(error?.message || String(error));
      }
    }
    queueRunning = false;
    await finishBatch();
  }

  // ---------- Toast ----------
  let toast = null;
  let toastTimer = null;

  function showToast(html, { error = false, duration = 0 } = {}) {
    if (!document.body) return;
    if (!toast || !toast.isConnected) {
      toast = document.createElement('div');
      toast.className = 'bb-img-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    clearTimeout(toastTimer);
    toast.classList.toggle('bb-img-toast--error', Boolean(error));
    toast.innerHTML = html;
    toast.hidden = false;
    toast.querySelector('[data-bb-img-history]')?.addEventListener('click', (event) => {
      if (event.isTrusted !== true) return;
      void openHistory({ trusted: true });
    });
    if (duration) {
      toastTimer = setTimeout(() => {
        if (toast) toast.hidden = true;
      }, duration);
    }
  }

  function showProgress() {
    const current = Math.min(batch.done + batch.failed + 1, batch.total);
    showToast(`<span class="bb-img-spinner" aria-hidden="true"></span><span class="bb-img-toast-text">圖片上傳中 ${current} / ${batch.total}</span>`);
  }

  async function finishBatch() {
    if (!batch) return;
    const { done, failed, errors, copied, historyFailed } = batch;
    batch = null;

    let clipboardFailed = false;
    if (copied.length) {
      const ok = await copyToClipboard(copied.join('\n'));
      if (!ok) clipboardFailed = true;
    }

    const parts = [];
    if (done) parts.push(`已處理 ${done} 張`);
    if (historyFailed) parts.push(`${historyFailed} 張上傳成功但無法儲存紀錄`);
    if (copied.length) {
      parts.push(
        clipboardFailed ? '無法插入或儲存的圖片網址請從下方手動複製' : '無法插入或儲存的圖片網址已複製'
      );
    }
    if (failed) parts.push(`失敗 ${failed} 張：${escapeHtml([...new Set(errors)].join('、'))}`);

    const fallback = clipboardFailed
      ? `<textarea readonly aria-label="待保留的圖片網址">${escapeHtml(copied.join('\n'))}</textarea>`
      : '';

    showToast(
      `<span class="bb-img-toast-text">${parts.join('，')}</span><button type="button" data-bb-img-history>上傳紀錄</button>${fallback}`,
      {
        error: failed > 0 || historyFailed > 0 || clipboardFailed,
        duration: clipboardFailed ? 0 : failed || historyFailed ? 10000 : 5000
      }
    );
  }

  // ---------- Drag-and-Drop Overlay ----------
  let overlay = null;
  let lastDragOver = 0;
  let overlayWatchdog = null;

  const isFileDrag = (dt) => Boolean(dt) && [...(dt.types || [])].includes('Files');

  function showOverlay() {
    if (!settings.enabled || !document.body) return;
    if (!overlay || !overlay.isConnected) {
      overlay = document.createElement('div');
      overlay.className = 'bb-img-overlay';
      overlay.innerHTML = `
        <div class="bb-img-overlay__box">
          <div class="bb-img-overlay__icon">${IMAGE_ICON}</div>
          <div class="bb-img-overlay__title">把圖片拉進來以上傳</div>
          <div class="bb-img-overlay__sub"></div>
        </div>
      `;
      overlay.addEventListener('dragover', (event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        lastDragOver = Date.now();
      });
      overlay.addEventListener('drop', (event) => {
        event.preventDefault();
        event.stopPropagation();
        hideOverlay();
        if (!settings.enabled || event.isTrusted !== true) return;
        const sources = extractImageSources(event.dataTransfer);
        if (!sources.length) {
          showToast('<span class="bb-img-toast-text">沒有可以上傳的圖片</span>', { error: true, duration: 4000 });
          return;
        }
        enqueue(sources, resolveTarget(), 'drop');
      });
      document.body.appendChild(overlay);
    }
    const sub = overlay.querySelector('.bb-img-overlay__sub');
    if (sub) sub.textContent = `可一次拖曳多張・${describeTarget(resolveTarget())}`;
    overlay.hidden = false;
    lastDragOver = Date.now();
    clearInterval(overlayWatchdog);
    overlayWatchdog = setInterval(() => {
      if (Date.now() - lastDragOver > 400) hideOverlay();
    }, 150);
  }

  function hideOverlay() {
    clearInterval(overlayWatchdog);
    overlayWatchdog = null;
    if (overlay) overlay.hidden = true;
  }

  // ---------- Lightbox ----------
  function closeLightbox() {
    if (lightboxEl) {
      lightboxEl.remove();
      lightboxEl = null;
    }
  }

  function openLightbox(url) {
    closeLightbox();
    if (!document.body) return;
    const lb = document.createElement('div');
    lb.className = 'bb-img-lightbox';
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', '圖片放大預覽');

    const img = document.createElement('img');
    img.src = url;
    img.alt = '';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bb-img-lightbox__close';
    closeBtn.title = '關閉預覽 (Esc)';
    closeBtn.setAttribute('aria-label', '關閉預覽');
    closeBtn.textContent = '✕';

    let mousedownOnBg = false;
    lb.addEventListener('mousedown', (event) => {
      event.stopPropagation();
      mousedownOnBg = event.target === lb;
    });
    lb.addEventListener('click', (event) => {
      event.stopPropagation();
      if (mousedownOnBg && event.target === lb) closeLightbox();
      mousedownOnBg = false;
    });
    closeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      closeLightbox();
    });
    attachWheelLock(lb);

    lb.append(img, closeBtn);
    document.body.appendChild(lb);
    lightboxEl = lb;
  }

  // ---------- History Dialog ----------
  function closeHistory() {
    closeLightbox();
    if (!historyBackdrop) return;
    const target = historyBackdrop;
    historyBackdrop = null;
    target.classList.remove('bb-open');
    setTimeout(() => {
      if (target.isConnected) target.remove();
    }, 180);
  }

  async function openHistory({ trusted = false } = {}) {
    if (!trusted || !document.body) return;
    pendingPaste?.close();
    closeLightbox();
    document.querySelectorAll('.bb-img-history-backdrop').forEach((el) => el.remove());
    historyBackdrop = null;

    const backdrop = document.createElement('div');
    backdrop.className = 'bb-img-modal-backdrop bb-img-history-backdrop';
    backdrop.innerHTML = `
      <div class="bb-img-modal" role="dialog" aria-modal="true" aria-labelledby="bb-img-history-title">
        <div class="bb-img-modal__header">
          <div class="bb-img-modal__title-group">
            <span class="bb-img-modal__title-icon">${IMAGE_ICON}</span>
            <h2 id="bb-img-history-title">圖片上傳紀錄</h2>
            <span class="bb-img-modal__count">0 張</span>
          </div>
          <div class="bb-img-modal__actions">
            <button type="button" class="bb-img-btn" data-action="export">匯出 JSON</button>
            <button type="button" class="bb-img-btn bb-img-btn--danger" data-action="clear">清除全部</button>
            <button type="button" class="bb-img-modal__close" title="關閉 (Esc)" aria-label="關閉">✕</button>
          </div>
        </div>
        <div class="bb-img-modal__body">
          <div class="bb-img-grid"></div>
          <button type="button" class="bb-img-btn bb-img-more" data-action="more" hidden>載入更多</button>
        </div>
        <div class="bb-img-modal__footer">
          <span class="bb-img-modal__hint">點擊縮圖可放大預覽；編輯框開啟時可直接插入，否則自動複製網址</span>
          <button type="button" class="bb-img-btn" data-action="done">關閉</button>
        </div>
      </div>
    `;

    attachWheelLock(backdrop);
    document.body.appendChild(backdrop);
    historyBackdrop = backdrop;

    requestAnimationFrame(() => {
      if (historyBackdrop === backdrop) {
        backdrop.classList.add('bb-open');
      }
    });

    const grid = backdrop.querySelector('.bb-img-grid');
    const moreButton = backdrop.querySelector('.bb-img-more');
    const countEl = backdrop.querySelector('.bb-img-modal__count');
    const exportBtn = backdrop.querySelector('[data-action="export"]');
    const clearBtn = backdrop.querySelector('[data-action="clear"]');
    const closeBtn = backdrop.querySelector('.bb-img-modal__close');
    const doneBtn = backdrop.querySelector('[data-action="done"]');

    let list = [];
    let shown = 0;

    const renderCount = () => {
      countEl.textContent = `${list.length} 張`;
      if (exportBtn) exportBtn.disabled = list.length === 0;
      if (clearBtn) clearBtn.disabled = list.length === 0;
    };

    const renderMore = () => {
      const slice = list.slice(shown, shown + HISTORY_PAGE_SIZE);
      const frag = document.createDocumentFragment();
      slice.forEach((item) => {
        const card = document.createElement('div');
        card.className = 'bb-img-card';

        const thumb = document.createElement('div');
        thumb.className = 'bb-img-card__thumb';

        const img = document.createElement('img');
        img.loading = 'lazy';
        img.src = item.url;
        img.alt = '';
        img.title = '點擊放大預覽';
        img.addEventListener('click', (event) => {
          if (event.isTrusted !== true) return;
          openLightbox(item.url);
        });

        const openLink = document.createElement('a');
        openLink.className = 'bb-img-card__open';
        openLink.href = item.url;
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
        openLink.title = '在新分頁開啟';
        openLink.setAttribute('aria-label', '在新分頁開啟');
        openLink.innerHTML = OPEN_ICON;
        thumb.append(img, openLink);

        const meta = document.createElement('div');
        meta.className = 'bb-img-card__meta';
        const dims = item.width ? `${item.width}×${item.height}・` : '';
        meta.textContent = `${formatTime(item.time)}・${dims}${formatSize(item.size || 0)}${item.via === 'drop' ? '・拖曳' : '・貼上'}`;
        if (item.from) meta.title = `來源：${item.from}`;

        const actions = document.createElement('div');
        actions.className = 'bb-img-card__actions';
        let copiedTimer = null;

        [
          ['insert', '插入', 'bb-img-btn bb-img-btn--soft'],
          ['copy', '複製網址', 'bb-img-btn'],
          ['delete', '刪除', 'bb-img-btn bb-img-btn--danger']
        ].forEach(([action, label, cls]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = cls;
          button.dataset.cardAction = action;
          button.textContent = label;
          button.addEventListener('click', async (event) => {
            if (event.isTrusted !== true) return;
            if (action === 'insert') {
              const target = resolveTarget();
              if (insertImage(target, item.url)) {
                closeHistory();
              } else {
                const ok = await copyToClipboard(item.url);
                showToast(
                  `<span class="bb-img-toast-text">${ok ? '找不到開啟的編輯框，網址已複製' : '找不到開啟的編輯框，請改點「複製網址」'}</span>`,
                  { error: !ok, duration: 3200 }
                );
              }
            } else if (action === 'copy') {
              const ok = await copyToClipboard(item.url);
              if (ok) {
                button.textContent = '✓ 已複製';
                button.classList.add('bb-img-btn--done');
                clearTimeout(copiedTimer);
                copiedTimer = setTimeout(() => {
                  button.textContent = label;
                  button.classList.remove('bb-img-btn--done');
                }, COPIED_RESET_DELAY);
              } else {
                showToast('<span class="bb-img-toast-text">複製失敗，請點右上角在新分頁開啟</span>', {
                  error: true,
                  duration: 3200
                });
              }
            } else {
              if (!window.confirm('確定要從上傳紀錄中刪除這張圖片嗎？\n\n只會從紀錄中移除，不會刪除巴哈圖床上的圖片本身，已經發表的文章與留言也不受影響。')) {
                return;
              }
              try {
                list = await historyStore.remove(item.url);
                shown = Math.max(0, shown - 1);
                card.remove();
                renderCount();
                if (!list.length) renderMore();
              } catch (_) {
                showToast('<span class="bb-img-toast-text">刪除紀錄失敗，請稍後再試</span>', {
                  error: true,
                  duration: 3200
                });
              }
            }
          });
          actions.appendChild(button);
        });

        card.append(thumb, meta, actions);
        frag.appendChild(card);
      });
      grid.appendChild(frag);
      shown = Math.min(shown + HISTORY_PAGE_SIZE, list.length);
      moreButton.hidden = shown >= list.length;
      if (!list.length) {
        grid.innerHTML =
          '<p class="bb-img-empty">還沒有上傳紀錄。可在巴哈哈啦區貼上或拖曳圖片；貼在編輯框以外的位置會先本機預覽確認。</p>';
      }
    };

    let mousedownOnBackdrop = false;
    backdrop.addEventListener('mousedown', (event) => {
      event.stopPropagation();
      mousedownOnBackdrop = event.target === backdrop;
    });
    backdrop.addEventListener('click', (event) => {
      event.stopPropagation();
      if (mousedownOnBackdrop && event.target === backdrop) closeHistory();
      mousedownOnBackdrop = false;
    });

    closeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      closeHistory();
    });
    doneBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      closeHistory();
    });

    moreButton.addEventListener('click', (event) => {
      if (event.isTrusted !== true) return;
      renderMore();
    });

    exportBtn.addEventListener('click', async (event) => {
      if (event.isTrusted !== true) return;
      const latest = await historyStore.load().catch(() => list);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(latest, null, 2)], { type: 'application/json' })
      );
      link.download = `baha-upload-history-${Date.now()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });

    clearBtn.addEventListener('click', async (event) => {
      if (event.isTrusted !== true) return;
      if (!window.confirm('確定要清除全部上傳紀錄？圖片本身不會被刪除。')) return;
      try {
        await historyStore.clear();
        list = [];
        shown = 0;
        grid.innerHTML = '';
        renderCount();
        renderMore();
      } catch (_) {
        showToast('<span class="bb-img-toast-text">清除紀錄失敗，請稍後再試</span>', {
          error: true,
          duration: 3200
        });
      }
    });

    try {
      list = await historyStore.load();
    } catch (_) {
      list = [];
    }
    if (historyBackdrop !== backdrop) return;
    renderCount();
    renderMore();
  }

  // ---------- Global Paste Preview Dialog ----------
  function previewPaste(sources, target) {
    if (!document.body) return;
    if (pendingPaste) {
      pendingPaste.add(sources);
      return;
    }
    document.querySelectorAll('.bb-img-preview-backdrop').forEach((el) => el.remove());

    const backdrop = document.createElement('div');
    backdrop.className = 'bb-img-modal-backdrop bb-img-preview-backdrop';
    backdrop.innerHTML = `
      <div class="bb-img-modal bb-img-modal--preview" role="dialog" aria-modal="true" aria-labelledby="bb-img-preview-title">
        <div class="bb-img-modal__header">
          <div class="bb-img-modal__title-group">
            <span class="bb-img-modal__title-icon">${IMAGE_ICON}</span>
            <h2 id="bb-img-preview-title">確認上傳圖片</h2>
            <span class="bb-img-modal__count">0 張</span>
          </div>
          <div class="bb-img-modal__actions">
            <button type="button" class="bb-img-modal__close" title="關閉 (Esc)" aria-label="關閉">✕</button>
          </div>
        </div>
        <div class="bb-img-modal__body">
          <p class="bb-img-preview-note" data-preview-note></p>
          <div class="bb-img-grid"></div>
        </div>
        <div class="bb-img-modal__footer">
          <span class="bb-img-modal__hint">可繼續貼上新增圖片，或移除不想上傳的項目</span>
          <div class="bb-img-modal__actions">
            <button type="button" class="bb-img-btn" data-action="cancel">取消</button>
            <button type="button" class="bb-img-btn bb-img-btn--primary" data-action="upload">確認上傳</button>
          </div>
        </div>
      </div>
    `;

    backdrop.querySelector('[data-preview-note]').textContent =
      `圖片尚未上傳。${describeTarget(target)}。`;
    const grid = backdrop.querySelector('.bb-img-grid');
    const countEl = backdrop.querySelector('.bb-img-modal__count');
    const uploadButton = backdrop.querySelector('[data-action="upload"]');
    const cancelButton = backdrop.querySelector('[data-action="cancel"]');
    const closeBtn = backdrop.querySelector('.bb-img-modal__close');

    let items = [];
    let closed = false;

    const updateCount = () => {
      countEl.textContent = `${items.length} 張`;
      uploadButton.disabled = items.length === 0;
    };

    const close = () => {
      if (closed) return;
      closed = true;
      items.forEach((item) => URL.revokeObjectURL(item.url));
      items = [];
      pendingPaste = null;
      backdrop.classList.remove('bb-open');
      setTimeout(() => {
        if (backdrop.isConnected) backdrop.remove();
      }, 180);
    };

    const add = (incoming) => {
      incoming.forEach((source) => {
        const item = { source, url: URL.createObjectURL(source.file) };
        items.push(item);

        const card = document.createElement('div');
        card.className = 'bb-img-card';

        const thumb = document.createElement('div');
        thumb.className = 'bb-img-card__thumb';

        const img = document.createElement('img');
        img.src = item.url;
        img.alt = source.file.name || '待上傳圖片';
        img.title = '點擊放大預覽';
        img.addEventListener('click', (event) => {
          if (event.isTrusted !== true) return;
          openLightbox(item.url);
        });
        thumb.appendChild(img);

        const meta = document.createElement('div');
        meta.className = 'bb-img-card__meta';
        meta.textContent = `${source.file.name || '剪貼簿圖片'}・${formatSize(source.file.size || 0)}`;

        const actions = document.createElement('div');
        actions.className = 'bb-img-card__actions';
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'bb-img-btn bb-img-btn--danger';
        removeBtn.dataset.previewRemove = '1';
        removeBtn.textContent = '移除';
        removeBtn.addEventListener('click', (event) => {
          if (event.isTrusted !== true || closed || !items.includes(item)) return;
          items = items.filter((entry) => entry !== item);
          URL.revokeObjectURL(item.url);
          card.remove();
          updateCount();
        });
        actions.appendChild(removeBtn);

        card.append(thumb, meta, actions);
        grid.appendChild(card);
      });
      updateCount();
    };

    uploadButton.addEventListener('click', (event) => {
      if (event.isTrusted !== true || closed || !items.length) return;
      const selected = items.map((item) => item.source);
      close();
      enqueue(selected, target, 'paste');
    });

    cancelButton.addEventListener('click', (event) => {
      event.stopPropagation();
      close();
    });
    closeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      close();
    });

    let mousedownOnBackdrop = false;
    backdrop.addEventListener('mousedown', (event) => {
      event.stopPropagation();
      mousedownOnBackdrop = event.target === backdrop;
    });
    backdrop.addEventListener('click', (event) => {
      event.stopPropagation();
      if (mousedownOnBackdrop && event.target === backdrop) close();
      mousedownOnBackdrop = false;
    });
    attachWheelLock(backdrop);

    pendingPaste = { add, close };
    add(sources);
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => {
      if (!closed) {
        backdrop.classList.add('bb-open');
        cancelButton.focus();
      }
    });
  }

  // ---------- Event Handlers ----------
  function handlePaste(event, frameTarget) {
    if (!settings.enabled || event?.isTrusted !== true) return;
    const sources = extractImageSources(event.clipboardData);
    if (!sources.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const directTarget = frameTarget || targetFromElement(event.target);
    if (directTarget) {
      enqueue(sources, directTarget, 'paste');
    } else {
      previewPaste(sources, resolveTarget());
    }
  }

  function handleDragEnter(event) {
    if (!settings.enabled) return;
    if (event?.isTrusted === true && isFileDrag(event.dataTransfer)) {
      showOverlay();
    }
  }

  function handleKeydown(event) {
    if (event.key !== 'Escape') return;
    if (document.querySelector('dialog.dialogify[open]')) return;
    if (lightboxEl) {
      event.preventDefault();
      event.stopPropagation();
      closeLightbox();
    } else if (pendingPaste) {
      event.preventDefault();
      event.stopPropagation();
      pendingPaste.close();
    } else if (historyBackdrop) {
      event.preventDefault();
      event.stopPropagation();
      closeHistory();
    }
  }

  window.addEventListener('paste', (event) => handlePaste(event, null), true);
  window.addEventListener('dragenter', handleDragEnter, true);
  window.addEventListener('keydown', handleKeydown, true);
  document.addEventListener(
    'focusin',
    (event) => {
      const target = targetFromElement(event.target);
      if (target) lastTarget = target;
    },
    true
  );

  // Hook iframe#editor (both C.php quick-reply modal and post1.php / post2.php)
  function hookEditorFrames() {
    document.querySelectorAll('iframe#editor').forEach((frame) => {
      const attach = () => {
        let doc;
        try {
          doc = frame.contentDocument;
        } catch (_) {
          return;
        }
        if (!doc?.documentElement || doc.documentElement.dataset.bbImgHooked) return;
        doc.documentElement.dataset.bbImgHooked = '1';
        const win = frame.contentWindow;
        if (!win) return;
        win.addEventListener('paste', (event) => handlePaste(event, { kind: 'rte' }), true);
        win.addEventListener('dragenter', handleDragEnter, true);
        win.addEventListener('keydown', handleKeydown, true);
        win.addEventListener('focus', () => {
          lastTarget = { kind: 'rte' };
        });
      };
      attach();
      if (!frame.dataset.bbImgLoadBound) {
        frame.dataset.bbImgLoadBound = '1';
        frame.addEventListener('load', attach);
      }
    });
  }

  hookEditorFrames();
  setInterval(hookEditorFrames, 1200);

  // Popup -> Page message: open page-level Upload History Dialog
  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg?.type === 'bb:open-img-history-dialog' && sender?.id === chrome.runtime.id) {
        void openHistory({ trusted: true })
          .then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
    });
  }
})();
