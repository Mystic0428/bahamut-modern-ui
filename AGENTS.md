# Browser Extension Engineering Harness (Agent Instructions)

Every AI agent working in this repository **must** follow these universal engineering rules automatically:

## 1. Evidence-First DOM & CSS (Never Guess Host Styles or Behavior)
- Before writing CSS overrides or injecting DOM elements into a host website, inspect the **live host page's actual DOM structure, bounding rects, and `getComputedStyle()`** of the target and adjacent native elements using:
  ```powershell
  node harness/live_verify.mjs --url "<target-url>" --inspect "<css-selector>"
  ```
  (or Chrome DevTools MCP).
- Prefer inheriting native host classes and sizing over overriding layout properties (`top`, `bottom`, `padding`, `line-height`, `width`, `height`). When an override is necessary, verify it against the measured native sibling geometry.
- **Inspect host JS side-effects before coding**: Whenever a feature interacts with or replaces a native host workflow (e.g., notifications, quick reply, comments, lightbox), inspect the host's actual JS (e.g., `navigation.js`, `top_bar.js`, `forum_c.js`) first and account for all native side-effects (DOM badges, tab title/favicon, cross-tab `SharedWorker`/channels, stacking `z-index` against native popovers).

## 2. Three-State Delivery Gate (`PASS / FAIL / BLOCKED`) — No Offline-Only Claims
- Running `node --check` is **syntax verification only** and **never** counts as functional completion.
- Before declaring any task done or pushing to remote, you **must** run the fresh-load browser gate:
  ```powershell
  node harness/gate.mjs --url "<target-url>" --strict --screenshot harness/.artifacts/verify.png
  ```
- Exit codes:
  - `0` (`PASS`): Static lint, fresh unpacked extension load, popup check, CLS threshold, runtime error check, and any custom lifecycle script all passed.
  - `1` (`FAIL`): A defect was detected — fix it before delivering.
  - `2` (`BLOCKED`): Browser/network/auth prevented live verification — report `BLOCKED` honestly and **never** claim `PASS`.

## 3. Temporal, Timing & Lifecycle Verification (No-Mock Rule)
- **Injection timing**: Elements affecting initial viewport layout (headers, toolbars, placeholders) must not introduce late layout shifts (`CLS`) or visible delayed pop-in after `DOMContentLoaded`. Verify with the built-in `PerformanceObserver('layout-shift')` telemetry in `harness/live_verify.mjs`.
- **No-Mock Rule for Host & Third-Party Components**: When a feature interacts with host-native widgets or third-party embeds (e.g., YouTube `<iframe>`, comment box, editor, popovers), **never** claim `PASS` by injecting fake DOM nodes or dispatching synthetic `MessageEvent`s on an unrelated page. Always test against a **real target URL containing the actual component** using real CDP input via `--e2e-script` (`realClick`, `realKey`, `evalJs`, `screenshot` in `harness/live_verify.mjs` / `harness/gate.mjs`).
- **Full interactive lifecycle & post-fix regression**: For every added or modified interactive control (buttons, popovers, dialogs, floating pills, toggles), run a feature-relevant verification script (`--e2e-script` or `--eval-script`) that exercises the **entire** chain — and **re-run the full chain after every bug fix**, not just the patched branch:
  1. Initial render state & geometry alignment with native siblings.
  2. Open / play / trigger action & expected visible state.
  3. Close / pause / toggle-off action — **sampling mid-transition at multiple intervals (e.g. `50ms`, `150ms`, `400ms`, `1500ms`)** to catch animation-phase glitches, delayed re-triggers, or state flashes.
  4. Rapid repeat clicks, click-to-jump / dismiss actions, and switching between adjacent native/custom controls.
  5. Live DOM re-query safety (never hold stale detached element references across `document_start` → `load` mutations).
- **Gate script relevance**: The `--e2e-script` or `--eval-script` passed to `harness/gate.mjs` must verify the feature(s) actually changed in the current task (never substitute an unrelated legacy script just to get a green exit code).

## 4. Browser Isolation vs. User's Real Chrome (MCP Protocol)
- **Default to headless isolated harness**: Always run `harness/live_verify.mjs` and `harness/gate.mjs` in default headless mode (`--headless=new`). **Never** launch ad-hoc headed Chromium windows that pop up over the user's desktop.
- **When to use Chrome DevTools MCP (user's real Chrome)**: Use Chrome DevTools MCP when verification requires the user's real session state (logged-in pages, 18+ boards such as `bsn=60076`, user theme cookies, or a specific URL the user reported).
- **Mandatory reload handshake before MCP testing**: Before testing or diagnosing in the user's real Chrome via MCP, verify that the loaded extension matches the current workspace build (e.g., expected version/DOM/CSS markers). If the user's Chrome is still running an older unpacked version, **stop and ask the user to click Reload (↻) on `chrome://extensions/` and refresh the target tab** before continuing MCP verification — never silently fall back without telling the user or claim MCP verified stale code.

## 5. Visual Self-Audit Before Delivery
- Capture screenshots of key visual states (default, hover, open, mid-transition) via `--screenshot` (or Chrome DevTools MCP) and **inspect them with `read_file`** before declaring completion.
- Confirm visual alignment, icon size & visual weight consistency with native neighbors, no broken borders, and no text clipping.

## 6. Single Source of Truth & Branch Discipline
- Avoid duplicating metadata (such as version numbers) across HTML/JS when `chrome.runtime.getManifest()` provides it at runtime.
- Never commit unverified changes directly to `master`/`main`; develop on a feature branch and keep commits clean (do not commit `harness/.artifacts/`).
- **Autonomous local commits**: After finishing and verifying changes on a feature branch, commit them locally on the current feature branch automatically with a clear commit message — do **not** stop to ask the user whether to commit (only ask before pushing to remote or merging into `master`/`main`).
