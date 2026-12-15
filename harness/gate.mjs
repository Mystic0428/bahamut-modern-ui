#!/usr/bin/env node
/**
 * Unified 3-State Delivery Gate for MV3 Chrome Extensions.
 *
 * Exit codes:
 *   0 = PASS
 *   1 = FAIL
 *   2 = BLOCKED
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLint } from './lint.mjs';
import { runLiveVerify } from './live_verify.mjs';

function parseArgs(argv) {
  const args = {
    url: null,
    strict: false,
    clsMax: 0.01,
    waitMs: 1500,
    evalScript: null,
    e2eScript: null,
    screenshot: null,
    headed: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') args.url = argv[++i];
    else if (a === '--strict') args.strict = true;
    else if (a === '--cls-max') args.clsMax = Number(argv[++i]);
    else if (a === '--wait-ms') args.waitMs = Number(argv[++i]);
    else if (a === '--eval-script') args.evalScript = argv[++i];
    else if (a === '--e2e-script') args.e2eScript = argv[++i];
    else if (a === '--screenshot') args.screenshot = argv[++i];
    else if (a === '--headed') args.headed = true;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  console.log('=== [1/3] Static Lint & Artifact Identity ===');
  const lint = runLint();
  if (!lint.ok) {
    for (const e of lint.errors) console.error('  FAIL:', e);
    console.log('\nGATE RESULT: FAIL (static-lint)');
    process.exit(1);
  }
  console.log(
    `  PASS: version=${lint.version} | JS=${lint.jsChecked} CSS=${lint.cssChecked} | sha256=${lint.artifactSha256.slice(0, 16)}...`
  );

  console.log('=== [2/3] Fresh-Load Extension Boot & Popup Check ===');
  const popupRes = await runLiveVerify({ popup: true, waitMs: 600, headed: args.headed });
  if (popupRes.status === 'BLOCKED') {
    console.error(`  BLOCKED: ${popupRes.reason} — ${popupRes.message}`);
    console.log('\nGATE RESULT: BLOCKED (extension-boot)');
    process.exit(2);
  }
  if (popupRes.status !== 'PASS') {
    for (const f of popupRes.failures || []) console.error('  FAIL:', f);
    console.log('\nGATE RESULT: FAIL (popup-check)');
    process.exit(1);
  }
  console.log(`  PASS: extId=${popupRes.extensionId} | 0 popup runtime errors`);

  console.log('=== [3/3] Live Target Page Verification (CLS + Timing + Lifecycle) ===');
  if (!args.url) {
    if (args.strict) {
      console.error('  BLOCKED: --strict requires --url <target-url> for live host verification.');
      console.log('\nGATE RESULT: BLOCKED (missing-live-url)');
      process.exit(2);
    }
    console.log('  SKIPPED/BLOCKED (no --url provided; pass --url <URL> --strict for delivery)');
    console.log('\nGATE RESULT: PASS (offline+popup-only)');
    process.exit(0);
  }

  const liveRes = await runLiveVerify({
    url: args.url,
    clsMax: args.clsMax,
    waitMs: args.waitMs,
    evalScript: args.evalScript,
    e2eScript: args.e2eScript,
    screenshot: args.screenshot,
    headed: args.headed,
  });

  if (liveRes.status === 'BLOCKED') {
    console.error(`  BLOCKED: ${liveRes.reason} — ${liveRes.message}`);
    console.log('\nGATE RESULT: BLOCKED (live-target-unreachable)');
    process.exit(2);
  }
  const clsLabel = liveRes.clsReportOnly ? 'B.php report only' : `max=${args.clsMax}`;
  if (liveRes.status !== 'PASS') {
    console.error(`  CLS=${liveRes.cls} (${clsLabel}) | shifts=${liveRes.shiftCount} | extErrors=${liveRes.extErrors.length}`);
    for (const f of liveRes.failures || []) console.error('  FAIL:', f);
    if (!liveRes.clsReportOnly && liveRes.topShifts?.length) {
      console.error('  Top layout shifts:', JSON.stringify(liveRes.topShifts.slice(0, 4)));
    }
    console.log('\nGATE RESULT: FAIL (live-verification)');
    process.exit(1);
  }

  console.log(
    `  PASS: CLS=${liveRes.cls} (${clsLabel}) | DCL=${liveRes.domContentLoadedMs}ms load=${liveRes.loadMs}ms | extErrors=0` +
      (liveRes.screenshotPath ? ` | screenshot=${liveRes.screenshotPath}` : '')
  );
  console.log('\nGATE RESULT: PASS');
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Unexpected gate error:', err);
    process.exit(2);
  });
}
