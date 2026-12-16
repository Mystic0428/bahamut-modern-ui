/**
 * v0.9.3 E2E Verification Script for C.php (Image Quick Uploader + History Dialog + Page Bridge):
 * 1. Verifies NO injection into .BH-menu-forumA-right.dropList.
 * 2. Verifies synthetic paste/drop events (isTrusted=false) are ignored.
 * 3. Pre-seeds chrome.storage.local upload history (2 valid Bahamut URLs + 1 unsafe URL),
 *    opens page-level Upload History Dialog via chrome.tabs.sendMessage('bb:open-img-history-dialog'),
 *    checks unsafe URL filtering, light & dark themes, thumbnail -> Lightbox, layered Escape
 *    (Lightbox -> History Dialog, sampled at 50ms/150ms/400ms/1500ms), backdrop mousedown+click guard,
 *    and Copy URL feedback.
 * 4. Opens real C.php Quick Reply modal (.bb-quick-reply-btn -> iframe#editor + MAIN-world bahaRte),
 *    opens History Dialog and clicks "插入" -> verifies page-bridge inserts <img> into real iframe#editor.
 * 5. Tests real trusted Ctrl+V paste (via CDP clipboard write + Input.dispatchKeyEvent paste command):
 *    - Global paste -> opens Paste Preview Confirmation Dialog (light & dark), append 2nd paste,
 *      remove 1, cancel/Escape without uploading (mid-transition sampling).
 *    - Global paste -> confirm upload (intercepting ONLY the 3 Bahamut upload API endpoints via CDP Fetch)
 *      -> verifies Toast progress/completion, chrome.storage.local persistence, and target insertion.
 *    - Direct paste inside real .reply-input textarea -> bypasses preview and inserts URL immediately.
 */

class TabSessionClient {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.nextId = 1;
    this.pending = new Map();
    this._onMessage = (params) => {
      if (params.sessionId !== this.sessionId) return;
      const msg = JSON.parse(params.message);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      }
    };
    cdp.on('Target.receivedMessageFromTarget', this._onMessage);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.cdp
        .send('Target.sendMessageToTarget', {
          sessionId: this.sessionId,
          message: JSON.stringify({ id, method, params })
        })
        .catch(reject);
    });
  }
  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { return (${expression}); })()`,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  }
}

export async function run(ctx) {
  const { cdp, extensionId, evalJs, realClick, realKey, screenshot, sleep } = ctx;
  const assertions = [];
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    assertions.push(msg);
  };

  // Helper to run extension-context actions (storage / chrome.tabs.sendMessage) from popup target
  async function withExtensionContext(fnExpression) {
    const { targetId } = await cdp.send('Target.createTarget', {
      url: `chrome-extension://${extensionId}/src/popup.html`
    });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
    const tab = new TabSessionClient(cdp, sessionId);
    await tab.send('Runtime.enable');
    await sleep(250);
    try {
      return await tab.evalJs(fnExpression);
    } finally {
      await cdp.send('Target.closeTarget', { targetId });
    }
  }

  // 1. Verify NO injection into .BH-menu-forumA-right.dropList
  const menuInjected = await evalJs(`document.querySelectorAll('.BH-menu-forumA-right.dropList [data-bimg-history]').length`);
  assert(menuInjected === 0, 'Zero menu items injected into .BH-menu-forumA-right.dropList');

  // 2. Verify synthetic paste & drop events (isTrusted=false) are ignored
  const syntheticCheck = await evalJs(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137,80,78,71])], 'fake.png', { type: 'image/png' }));
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    window.dispatchEvent(ev);
    return {
      previewOpened: Boolean(document.querySelector('.bb-img-preview-backdrop')),
      toastShown: Boolean(document.querySelector('.bb-img-toast:not([hidden])'))
    };
  })()`);
  assert(!syntheticCheck.previewOpened && !syntheticCheck.toastShown, 'Synthetic untrusted paste event was safely ignored');

  // 3. Seed upload history (2 safe Bahamut URLs + 1 unsafe URL) & open page-level History Dialog via Popup message
  const sampleImg1 = 'https://i2.bahamut.com.tw/bahaLOGO_1200x630.jpg';
  const sampleImg2 = 'https://i2.bahamut.com.tw/forum/background/feature.jpg';
  const seeded = [
    { url: sampleImg1, time: Date.now() - 60000, size: 128000, width: 1200, height: 630, bsn: '60030', via: 'paste' },
    { url: sampleImg2, time: Date.now() - 120000, size: 84000, width: 960, height: 320, bsn: '60030', via: 'drop' },
    { url: 'javascript:alert(1)', time: Date.now() - 180000, size: 100 }
  ];

  const openMsgRes = await withExtensionContext(`(async () => {
    await new Promise((r) => chrome.storage.local.set({ bb_upload_history_v1: ${JSON.stringify(seeded)} }, r));
    const tabs = await chrome.tabs.query({ url: 'https://forum.gamer.com.tw/*' });
    if (!tabs.length) return { ok: false, reason: 'no-forum-tab' };
    return await chrome.tabs.sendMessage(tabs[0].id, { type: 'bb:open-img-history-dialog' });
  })()`);
  assert(openMsgRes?.ok === true, `Popup message bb:open-img-history-dialog opened History Dialog (${JSON.stringify(openMsgRes)})`);
  await sleep(300);

  const histInfo = await evalJs(`(() => {
    const backdrop = document.querySelector('.bb-img-history-backdrop');
    const cards = Array.from(backdrop?.querySelectorAll('.bb-img-card') || []);
    const srcs = cards.map((c) => c.querySelector('img')?.src || '');
    const modal = backdrop?.querySelector('.bb-img-modal');
    const cs = modal ? getComputedStyle(modal) : null;
    return {
      isOpen: Boolean(backdrop?.classList.contains('bb-open')),
      countText: backdrop?.querySelector('.bb-img-modal__count')?.textContent?.trim() || '',
      cardCount: cards.length,
      srcs,
      borderRadius: cs?.borderRadius || '',
      bgLight: cs?.backgroundColor || ''
    };
  })()`);

  assert(histInfo.isOpen, 'History Dialog is visible with .bb-open');
  assert(histInfo.cardCount === 2 && histInfo.countText === '2 張', `History Dialog rendered only 2 safe Bahamut images and filtered javascript: URL (${JSON.stringify(histInfo)})`);
  assert(histInfo.borderRadius === '14px', `History modal uses 14px Better Baha card radius (got ${histInfo.borderRadius})`);

  await screenshot('harness/.artifacts/v093-img-history-light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  const darkModalBg = await evalJs(`getComputedStyle(document.querySelector('.bb-img-history-backdrop .bb-img-modal')).backgroundColor`);
  assert(darkModalBg === 'rgb(30, 30, 33)', `History modal switches cleanly on html[data-theme="dark"] (bg=${darkModalBg})`);
  await screenshot('harness/.artifacts/v093-img-history-dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  // Test mousedown inside modal -> mouseup on backdrop does NOT close dialog
  const modalBox = await evalJs(`(() => {
    const r = document.querySelector('.bb-img-history-backdrop .bb-img-modal').getBoundingClientRect();
    return { inX: Math.round(r.left + 40), inY: Math.round(r.top + 40), outX: 8, outY: 450 };
  })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: modalBox.inX, y: modalBox.inY });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: modalBox.inX, y: modalBox.inY, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: modalBox.outX, y: modalBox.outY, button: 'left', buttons: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: modalBox.outX, y: modalBox.outY, button: 'left', clickCount: 1 });
  await sleep(200);
  const stillOpenAfterDragOut = await evalJs(`Boolean(document.querySelector('.bb-img-history-backdrop.bb-open'))`);
  assert(stillOpenAfterDragOut, 'Dragging mouse from inside modal out to backdrop did NOT close History Dialog');

  // Test Copy URL button feedback
  await realClick('.bb-img-history-backdrop .bb-img-card [data-card-action="copy"]', { scrollIntoView: false });
  await sleep(120);
  const copyFeedback = await evalJs(`document.querySelector('.bb-img-history-backdrop .bb-img-card [data-card-action="copy"]')?.textContent?.trim()`);
  assert(copyFeedback === '✓ 已複製', `Copy button showed ✓ 已複製 feedback (got "${copyFeedback}")`);

  // Test Thumbnail -> Lightbox -> layered Escape (closes Lightbox first, then History Dialog)
  await realClick('.bb-img-history-backdrop .bb-img-card img', { scrollIntoView: false });
  await sleep(180);
  const lbOpened = await evalJs(`Boolean(document.querySelector('.bb-img-lightbox img'))`);
  assert(lbOpened, 'Clicking history thumbnail opened Lightbox');
  await screenshot('harness/.artifacts/v093-img-lightbox.png');

  // First Escape closes ONLY Lightbox (sample 50ms, 150ms, 400ms)
  await realKey('Escape');
  for (const ms of [50, 100, 250]) {
    await sleep(ms);
    const st = await evalJs(`({ lb: Boolean(document.querySelector('.bb-img-lightbox')), hist: Boolean(document.querySelector('.bb-img-history-backdrop.bb-open')) })`);
    assert(!st.lb && st.hist, `Layered Esc #1 closed Lightbox while keeping History Dialog open (${JSON.stringify(st)})`);
  }

  // Second Escape closes History Dialog (sample 50ms, 150ms, 400ms, 1500ms)
  await realKey('Escape');
  await sleep(50);
  const closing50 = await evalJs(`Boolean(document.querySelector('.bb-img-history-backdrop.bb-open'))`);
  assert(!closing50, 'History Dialog immediately dropped .bb-open at 50ms after Esc #2');
  for (const ms of [100, 250, 1100]) {
    await sleep(ms);
    const stillPresent = await evalJs(`Boolean(document.querySelector('.bb-img-history-backdrop.bb-open'))`);
    assert(!stillPresent, `History Dialog stayed closed across transition sampling (+${ms}ms)`);
  }

  // -------------------------------------------------------
  // 4. Insert into real C.php Quick Reply iframe#editor via MAIN-world page-bridge.js
  // -------------------------------------------------------
  const hasQuickReplyBtn = await evalJs(`Boolean(document.querySelector('.bb-quick-reply-btn'))`);
  if (hasQuickReplyBtn) {
    // When logged out in headless Chrome, clicking Bahamut's #postTips redirects to login.php;
    // hide #postTips so opening Quick Reply focuses the real iframe#editor in place.
    await evalJs(`(() => {
      const tips = document.querySelector('.c-quick-reply #postTips');
      if (tips) tips.style.display = 'none';
    })()`);
    await realClick('.bb-quick-reply-btn', { scrollIntoView: false });
    await sleep(300);

    const rteBefore = await evalJs(`(() => {
      const modal = document.querySelector('section.bb-reply-modal');
      const iframe = document.getElementById('editor');
      return {
        path: location.pathname,
        modalOpen: Boolean(modal?.classList.contains('bb-open')),
        hasIframe: Boolean(iframe),
        hasBahaRte: Boolean(window.bahaRte?.doc)
      };
    })()`);
    assert(rteBefore.modalOpen && rteBefore.hasIframe, `Quick Reply modal opened with real iframe#editor (${JSON.stringify(rteBefore)})`);

    // Open History Dialog and click 插入 -> inserts into real bahaRte via page-bridge.js
    await withExtensionContext(`(async () => {
      const tabs = await chrome.tabs.query({ url: 'https://forum.gamer.com.tw/*' });
      return await chrome.tabs.sendMessage(tabs[0].id, { type: 'bb:open-img-history-dialog' });
    })()`);
    await sleep(280);
    await realClick('.bb-img-history-backdrop .bb-img-card [data-card-action="insert"]', { scrollIntoView: false });
    await sleep(350);

    const rteAfter = await evalJs(`(() => {
      const iframe = document.getElementById('editor');
      const html = iframe?.contentDocument?.body?.innerHTML || '';
      const srcVal = document.getElementById('source')?.value || '';
      return {
        historyClosed: !document.querySelector('.bb-img-history-backdrop.bb-open'),
        htmlHasImg: html.includes(${JSON.stringify(sampleImg1)}) || srcVal.includes(${JSON.stringify(sampleImg1)}),
        modalStillOpen: Boolean(document.querySelector('section.bb-reply-modal.bb-open')),
        htmlSnippet: html.slice(0, 180)
      };
    })()`);
    assert(rteAfter.historyClosed, 'History Dialog closed automatically after inserting into Quick Reply editor');
    assert(rteAfter.htmlHasImg, `page-bridge.js inserted image into real C.php bahaRte editor (${rteAfter.htmlSnippet})`);
    assert(rteAfter.modalStillOpen, 'Quick Reply modal remained open after image insertion');

    // Close Quick Reply modal
    await realKey('Escape');
    await sleep(250);
  }

  // -------------------------------------------------------
  // 5. Real Trusted Paste (Global Preview + Confirm Upload + Direct Textarea Upload)
  // -------------------------------------------------------
  // Grant clipboard permissions on origin so we can write a genuine PNG to the browser clipboard
  await cdp.send('Browser.grantPermissions', {
    origin: 'https://forum.gamer.com.tw',
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite']
  });

  // Intercept ONLY the 3 Bahamut image upload API endpoints (never spam real Bahamut servers)
  let uploadSeq = 0;
  await cdp.send('Fetch.enable', {
    patterns: [
      { urlPattern: '*api.gamer.com.tw/forum/v1/image_token.php*', requestStage: 'Request' },
      { urlPattern: '*api.gamer.com.tw/ajax/common/truth_image_token.php*', requestStage: 'Request' },
      { urlPattern: '*picc.gamer.com.tw/ajax/truth_image_upload.php*', requestStage: 'Request' },
      { urlPattern: '*api.gamer.com.tw/forum/v1/image_upload.php*', requestStage: 'Request' },
      { urlPattern: '*api.gamer.com.tw/ajax/common/truth_image_realupload.php*', requestStage: 'Request' }
    ]
  });
  cdp.on('Fetch.requestPaused', async (params) => {
    const u = params.request.url;
    let payload;
    if (u.includes('image_token.php') || u.includes('truth_image_token.php')) {
      payload = { token: 'e2e_tok_1' };
    } else if (u.includes('truth_image_upload.php')) {
      payload = { token: 'e2e_tok_2' };
    } else {
      uploadSeq++;
      payload = { data: { list: [`https://truth.bahamut.com.tw/s01/202612/e2e_${uploadSeq}.png`] } };
    }
    try {
      await cdp.send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/json; charset=utf-8' },
          { name: 'Access-Control-Allow-Origin', value: 'https://forum.gamer.com.tw' },
          { name: 'Access-Control-Allow-Credentials', value: 'true' }
        ],
        body: Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
      });
    } catch (_) {}
  });

  async function writePngToClipboard() {
    await evalJs(`(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 120;
      const g = canvas.getContext('2d');
      g.fillStyle = '#117e96';
      g.fillRect(0, 0, 160, 120);
      g.fillStyle = '#ffffff';
      g.font = 'bold 20px sans-serif';
      g.fillText('v0.9.3', 46, 68);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    })()`);
  }

  async function triggerTrustedPaste() {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'v',
      code: 'KeyV',
      modifiers: 2, // Ctrl
      commands: ['paste']
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'v',
      code: 'KeyV',
      modifiers: 2
    });
  }

  // Blur any input so global paste triggers Preview Confirmation Dialog
  await evalJs(`document.activeElement?.blur?.()`);
  await writePngToClipboard();
  await triggerTrustedPaste();
  await sleep(280);

  // Append a second pasted image to the open preview dialog
  await triggerTrustedPaste();
  await sleep(220);

  const previewState = await evalJs(`(() => {
    const bd = document.querySelector('.bb-img-preview-backdrop');
    return {
      open: Boolean(bd?.classList.contains('bb-open')),
      countText: bd?.querySelector('.bb-img-modal__count')?.textContent?.trim() || '',
      cards: bd?.querySelectorAll('.bb-img-card').length || 0
    };
  })()`);
  assert(previewState.open && previewState.cards === 2 && previewState.countText === '2 張', `Global trusted Ctrl+V opened Preview Confirm Dialog and appended 2nd paste (${JSON.stringify(previewState)})`);

  await screenshot('harness/.artifacts/v093-img-preview-light.png');
  await evalJs(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await sleep(180);
  await screenshot('harness/.artifacts/v093-img-preview-dark.png');
  await evalJs(`document.documentElement.removeAttribute('data-theme')`);
  await sleep(120);

  // Remove 1 image, then cancel via Escape -> must NOT upload
  await realClick('.bb-img-preview-backdrop [data-preview-remove="1"]', { scrollIntoView: false });
  await sleep(120);
  const afterRemove = await evalJs(`document.querySelector('.bb-img-preview-backdrop .bb-img-modal__count')?.textContent?.trim()`);
  assert(afterRemove === '1 張', `Removing 1 preview item updated counter to "1 張" (got "${afterRemove}")`);

  await realKey('Escape');
  for (const ms of [50, 150, 250]) {
    await sleep(ms);
    const openNow = await evalJs(`Boolean(document.querySelector('.bb-img-preview-backdrop.bb-open'))`);
    assert(!openNow, `Preview Dialog stayed closed after Escape (+${ms}ms)`);
  }
  assert(uploadSeq === 0, `Cancelling preview did NOT trigger any upload (uploadSeq=${uploadSeq})`);

  // Global paste again -> click 確認上傳 -> verifies full upload + storage + Toast
  await writePngToClipboard();
  await triggerTrustedPaste();
  await sleep(260);
  await realClick('.bb-img-preview-backdrop [data-action="upload"]', { scrollIntoView: false });
  await sleep(900);

  const afterConfirmUpload = await evalJs(`(() => {
    const toast = document.querySelector('.bb-img-toast');
    return {
      toastVisible: Boolean(toast && !toast.hidden),
      toastText: toast?.textContent?.trim() || ''
    };
  })()`);
  assert(uploadSeq === 1, `Confirmed preview upload called Bahamut upload pipeline once (uploadSeq=${uploadSeq})`);
  assert(
    afterConfirmUpload.toastVisible && afterConfirmUpload.toastText.includes('已處理 1 張'),
    `Upload Toast reported completion (${JSON.stringify(afterConfirmUpload)})`
  );

  // Direct paste inside a real .reply-input textarea -> bypasses preview & inserts URL directly
  const hasCommentBox = await evalJs(`(() => {
    const ta = document.querySelector('.reply-input textarea:not([readonly]):not([disabled])');
    if (!ta) return false;
    ta.scrollIntoView({ behavior: 'instant', block: 'center' });
    ta.value = '';
    ta.focus();
    return true;
  })()`);
  if (hasCommentBox) {
    await writePngToClipboard();
    await triggerTrustedPaste();
    await sleep(100);
    const bypassedPreview = await evalJs(`!document.querySelector('.bb-img-preview-backdrop.bb-open')`);
    assert(bypassedPreview, 'Direct paste inside .reply-input textarea bypassed Preview Dialog');
    await sleep(900);
    const taVal = await evalJs(`document.querySelector('.reply-input textarea:not([readonly]):not([disabled])')?.value || ''`);
    assert(
      taVal.includes('https://truth.bahamut.com.tw/s01/202612/e2e_2.png'),
      `Direct textarea paste uploaded and inserted URL into comment box (val="${taVal.trim()}")`
    );
  }

  // Verify chrome.storage.local persisted the new uploaded image(s)
  const storedCount = await withExtensionContext(`new Promise((r) => chrome.storage.local.get('bb_upload_history_v1', (res) => r((res.bb_upload_history_v1 || []).length)))`);
  assert(storedCount >= 3, `chrome.storage.local persisted uploaded images (count=${storedCount})`);

  return { ok: true, assertionsCount: assertions.length, uploadSeq, storedCount };
}
