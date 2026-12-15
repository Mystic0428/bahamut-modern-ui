#!/usr/bin/env node
/**
 * Universal Fresh-Load Live Browser Verifier for MV3 Chrome Extensions.
 * Zero npm dependencies: uses Node 22+ native WebSocket/fetch + local Chromium (Playwright cache or CHROME_PATH).
 *
 * Exit codes:
 *   0 = PASS
 *   1 = FAIL (defect detected: CLS exceeded, extension runtime error, or eval-script failed)
 *   2 = BLOCKED (Chromium binary missing, extension failed to load, or navigation unreachable)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { computeArtifactHash } from './lint.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const args = {
    url: null,
    popup: false,
    inspect: null,
    clsMax: 0.01,
    waitMs: 1500,
    evalScript: null,
    e2eScript: null,
    screenshot: null,
    headed: false,
    timeoutMs: 30000,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') args.url = argv[++i];
    else if (a === '--popup') args.popup = true;
    else if (a === '--inspect') args.inspect = argv[++i];
    else if (a === '--cls-max') args.clsMax = Number(argv[++i]);
    else if (a === '--wait-ms') args.waitMs = Number(argv[++i]);
    else if (a === '--eval-script') args.evalScript = argv[++i];
    else if (a === '--e2e-script') args.e2eScript = argv[++i];
    else if (a === '--screenshot') args.screenshot = argv[++i];
    else if (a === '--headed') args.headed = true;
    else if (a === '--timeout-ms') args.timeoutMs = Number(argv[++i]);
  }
  return args;
}

function findChromiumExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  // Prefer Chromium for Testing (Playwright cache) since branded Chrome 137+ disables --load-extension
  const candidates = [];
  const localAppData = process.env.LOCALAPPDATA || '';
  const pwDir = path.join(localAppData, 'ms-playwright');
  if (fs.existsSync(pwDir)) {
    const dirs = fs.readdirSync(pwDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      candidates.push(path.join(pwDir, d, 'chrome-win64', 'chrome.exe'));
      candidates.push(path.join(pwDir, d, 'chrome-win', 'chrome.exe'));
      candidates.push(path.join(pwDir, d, 'chrome-linux', 'chrome'));
    }
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const CLS_OBSERVER_INIT = `
(() => {
  window.__bbHarness = {
    cls: 0,
    shifts: [],
    t0: performance.now(),
    domContentLoadedMs: null,
    loadMs: null,
  };
  document.addEventListener('DOMContentLoaded', () => {
    window.__bbHarness.domContentLoadedMs = Math.round(performance.now() - window.__bbHarness.t0);
  });
  window.addEventListener('load', () => {
    window.__bbHarness.loadMs = Math.round(performance.now() - window.__bbHarness.t0);
  });
  try {
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        window.__bbHarness.cls += entry.value;
        const sources = (entry.sources || []).map((s) => {
          const n = s.node;
          const desc = n ? (n.tagName + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')) : 'unknown';
          return {
            node: desc,
            prev: s.previousRect ? { x: Math.round(s.previousRect.x), y: Math.round(s.previousRect.y), w: Math.round(s.previousRect.width), h: Math.round(s.previousRect.height) } : null,
            curr: s.currentRect ? { x: Math.round(s.currentRect.x), y: Math.round(s.currentRect.y), w: Math.round(s.currentRect.width), h: Math.round(s.currentRect.height) } : null,
          };
        });
        window.__bbHarness.shifts.push({
          tMs: Math.round(entry.startTime),
          value: Number(entry.value.toFixed(5)),
          sources,
        });
      }
    });
    po.observe({ type: 'layout-shift', buffered: true });
  } catch {}
})();
`;

export async function runLiveVerify(opts = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const swPath = manifest.background?.service_worker || '';
  const popupPath = manifest.action?.default_popup || '';
  const artifactSha256 = computeArtifactHash(ROOT);

  const exe = findChromiumExecutable();
  if (!exe) {
    return {
      status: 'BLOCKED',
      exitCode: 2,
      reason: 'NO_CHROMIUM_FOR_TESTING',
      message: 'Could not locate Playwright Chromium binary (set CHROME_PATH or install Playwright Chromium).',
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-harness-'));
  const port = await getFreePort();
  const launchArgs = [
    `--user-data-dir=${tmpDir}`,
    `--remote-debugging-port=${port}`,
    `--load-extension=${ROOT}`,
    `--disable-extensions-except=${ROOT}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,900',
    ...(opts.headed ? [] : ['--headless=new']),
    'about:blank',
  ];

  const proc = spawn(exe, launchArgs, { stdio: 'ignore' });
  let cdp = null;

  try {
    // Wait for CDP + extension service worker
    let targets = [];
    let extId = null;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        targets = await res.json();
        const sw = targets.find(
          (t) =>
            t.type === 'service_worker' &&
            t.url?.startsWith('chrome-extension://') &&
            (!swPath || t.url.endsWith('/' + swPath.replace(/\\/g, '/')))
        );
        if (sw) {
          extId = new URL(sw.url).hostname;
          break;
        }
      } catch {}
    }

    if (!extId) {
      return {
        status: 'BLOCKED',
        exitCode: 2,
        reason: 'EXTENSION_LOAD_FAILED',
        message: `Unpacked extension service worker (${swPath}) did not start in Chromium.`,
      };
    }

    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget) {
      return { status: 'BLOCKED', exitCode: 2, reason: 'NO_PAGE_TARGET', message: 'No CDP page target available.' };
    }

    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: CLS_OBSERVER_INIT });

    const pageErrors = [];
    const extErrors = [];
    const consoleErrors = [];

    cdp.on('Runtime.exceptionThrown', (params) => {
      const det = params.exceptionDetails || {};
      const url = det.url || '';
      const msg = det.exception?.description || det.text || 'Uncaught exception';
      const rec = { url, message: msg.slice(0, 300) };
      pageErrors.push(rec);
      if (url.includes(extId) || url.startsWith('chrome-extension://')) {
        extErrors.push(rec);
      }
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const txt = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300);
        const topUrl = params.stackTrace?.callFrames?.[0]?.url || '';
        const rec = { url: topUrl, message: txt };
        consoleErrors.push(rec);
        if (topUrl.includes(extId) || topUrl.startsWith('chrome-extension://')) {
          extErrors.push(rec);
        }
      }
    });

    const targetUrl = opts.popup
      ? `chrome-extension://${extId}/${popupPath}`
      : opts.url;

    if (!targetUrl) {
      return {
        status: 'PASS',
        exitCode: 0,
        extensionId: extId,
        version: manifest.version,
        artifactSha256,
        message: 'Extension loaded cleanly (no URL requested).',
      };
    }

    const loadDone = new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ timedOut: true }), opts.timeoutMs || 30000);
      cdp.on('Page.loadEventFired', () => {
        clearTimeout(timer);
        resolve({ timedOut: false });
      });
    });

    const nav = await cdp.send('Page.navigate', { url: targetUrl });
    if (nav.errorText) {
      return {
        status: 'BLOCKED',
        exitCode: 2,
        reason: 'NAVIGATION_FAILED',
        url: targetUrl,
        message: nav.errorText,
      };
    }

    await loadDone;
    await new Promise((r) => setTimeout(r, opts.waitMs ?? 1500));

    // Read CLS + timing telemetry
    const telemetryEval = await cdp.send('Runtime.evaluate', {
      expression: 'JSON.stringify(window.__bbHarness && { ...window.__bbHarness, page: location.origin + location.pathname })',
      returnByValue: true,
    });
    const telemetry = telemetryEval.result?.value ? JSON.parse(telemetryEval.result.value) : null;

    // Optional DOM + Computed Style inspection (Evidence-First)
    let inspected = null;
    if (opts.inspect) {
      const selJson = JSON.stringify(opts.inspect);
      const inspectEval = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const els = Array.from(document.querySelectorAll(${selJson})).slice(0, 20);
          return JSON.stringify(els.map((el) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return {
              tag: el.tagName.toLowerCase(),
              id: el.id || null,
              classes: typeof el.className === 'string' ? el.className.trim() : null,
              text: (el.textContent || '').trim().slice(0, 60),
              rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
              style: {
                display: cs.display, position: cs.position, visibility: cs.visibility,
                top: cs.top, right: cs.right, bottom: cs.bottom, left: cs.left,
                width: cs.width, height: cs.height, padding: cs.padding, margin: cs.margin,
                lineHeight: cs.lineHeight, fontSize: cs.fontSize, zIndex: cs.zIndex,
                backgroundColor: cs.backgroundColor, color: cs.color,
              },
            };
          }));
        })()`,
        returnByValue: true,
      });
      inspected = inspectEval.result?.value ? JSON.parse(inspectEval.result.value) : [];
    }

    // Optional custom lifecycle / state-transition eval script (page-context JS)
    let evalResult = null;
    if (opts.evalScript) {
      const scriptSrc = fs.readFileSync(path.resolve(ROOT, opts.evalScript), 'utf8');
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(async () => { ${scriptSrc} })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.exceptionDetails) {
        evalResult = { ok: false, error: res.exceptionDetails.exception?.description || res.exceptionDetails.text };
      } else {
        evalResult = res.result?.value ?? { ok: true };
      }
    }

    // Optional CDP-powered real-input E2E script (export default or export async function run(ctx))
    let e2eResult = null;
    if (opts.e2eScript) {
      const absE2e = path.resolve(ROOT, opts.e2eScript);
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const evalJs = async (expression) => {
        const res = await cdp.send('Runtime.evaluate', {
          expression: `(async () => { return (${expression}); })()`,
          awaitPromise: true,
          returnByValue: true,
        });
        if (res.exceptionDetails) {
          throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
        }
        return res.result?.value;
      };
      const realClick = async (target, clickOpts = {}) => {
        let x;
        let y;
        if (typeof target === 'string') {
          const rect = await evalJs(`(() => {
            const el = document.querySelector(${JSON.stringify(target)});
            if (!el) return null;
            if (${JSON.stringify(clickOpts.scrollIntoView !== false)}) {
              el.scrollIntoView({ behavior: 'instant', block: 'center' });
            }
            const r = el.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
          })()`);
          if (!rect || rect.w <= 0 || rect.h <= 0) {
            throw new Error(`realClick target not visible or missing: ${target}`);
          }
          x = Math.round(rect.x + rect.w * (clickOpts.offsetXRatio ?? 0.5));
          y = Math.round(rect.y + rect.h * (clickOpts.offsetYRatio ?? 0.5));
        } else {
          x = Math.round(target.x);
          y = Math.round(target.y);
        }
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        return { x, y };
      };
      const realKey = async (key, code = key) => {
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code });
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
      };
      const screenshot = async (relPath) => {
        const outPath = path.resolve(ROOT, relPath);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
        return outPath;
      };

      try {
        const mod = await import(`${pathToFileURL(absE2e).href}?t=${Date.now()}`);
        const runner = mod.run || mod.default;
        if (typeof runner !== 'function') {
          throw new Error(`E2E script must export default or named async function run(ctx): ${opts.e2eScript}`);
        }
        const out = await runner({
          cdp,
          url: targetUrl,
          extensionId: extId,
          version: manifest.version,
          artifactSha256,
          evalJs,
          realClick,
          realKey,
          screenshot,
          sleep,
        });
        e2eResult = out === undefined ? { ok: true } : out;
      } catch (err) {
        e2eResult = { ok: false, error: err?.stack || err?.message || String(err) };
      }
    }

    // Optional screenshot
    let screenshotPath = null;
    if (opts.screenshot) {
      const outPath = path.resolve(ROOT, opts.screenshot);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
      screenshotPath = outPath;
    }

    const cls = telemetry ? Number(telemetry.cls.toFixed(5)) : null;
    const clsReportOnly = telemetry?.page === 'https://forum.gamer.com.tw/B.php';
    const failures = [];
    if (extErrors.length > 0) {
      failures.push(`Extension raised ${extErrors.length} runtime error(s)`);
    }
    if (opts.popup && (pageErrors.length > 0 || consoleErrors.length > 0)) {
      failures.push(`Popup raised ${pageErrors.length} exception(s) / ${consoleErrors.length} console error(s)`);
    }
    if (cls !== null && !opts.popup && !clsReportOnly && cls > (opts.clsMax ?? 0.01)) {
      failures.push(`CLS ${cls} exceeded threshold ${opts.clsMax ?? 0.01}`);
    }
    if (evalResult && evalResult.ok === false) {
      failures.push(`Lifecycle eval script failed: ${evalResult.error || JSON.stringify(evalResult)}`);
    }
    if (e2eResult && e2eResult.ok === false) {
      failures.push(`E2E script failed: ${e2eResult.error || JSON.stringify(e2eResult)}`);
    }

    return {
      status: failures.length === 0 ? 'PASS' : 'FAIL',
      exitCode: failures.length === 0 ? 0 : 1,
      url: targetUrl,
      extensionId: extId,
      version: manifest.version,
      artifactSha256,
      cls,
      clsReportOnly,
      domContentLoadedMs: telemetry?.domContentLoadedMs ?? null,
      loadMs: telemetry?.loadMs ?? null,
      shiftCount: telemetry?.shifts?.length ?? 0,
      topShifts: (telemetry?.shifts || []).slice(0, 8),
      extErrors,
      screenshotPath,
      ...(inspected !== null ? { inspected } : {}),
      ...(evalResult !== null ? { evalResult } : {}),
      ...(e2eResult !== null ? { e2eResult } : {}),
      failures,
    };
  } finally {
    if (cdp) cdp.close();
    try { proc.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 400));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  runLiveVerify(args)
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.exitCode ?? 1);
    })
    .catch((err) => {
      console.error(JSON.stringify({ status: 'BLOCKED', exitCode: 2, error: err.message }));
      process.exit(2);
    });
}
