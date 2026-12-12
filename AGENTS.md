# Browser Extension Engineering Harness (Agent Instructions)

Every AI agent working in this repository **must** follow these universal engineering rules automatically:

## 1. Evidence-First DOM & CSS (Never Guess Host Styles or Behavior)
- Before writing CSS overrides or injecting DOM elements into a host website, inspect the **live host page's actual DOM structure, bounding rects, and `getComputedStyle()`** of the target and adjacent native elements using:
  ```powershell
  node harness/live_verify.mjs --url "<target-url>" --inspect "<css-selector>"
  ```
  (or Chrome DevTools MCP).
- Prefer inheriting native host classes and sizing over overriding layout properties (`top`, `bottom`, `padding`, `line-height`, `width`, `height`). When an override is necessary, verify it against the measured native sibling geometry.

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

## 3. Temporal, Timing & Lifecycle Verification
- **Injection timing**: Elements affecting initial viewport layout (headers, toolbars, placeholders) must not introduce late layout shifts (`CLS`) or visible delayed pop-in after `DOMContentLoaded`. Verify with the built-in `PerformanceObserver('layout-shift')` telemetry in `harness/live_verify.mjs`.
- **Full interactive lifecycle**: For every added or modified interactive control (buttons, popovers, dialogs, toggles), write or run a verification script (`--eval-script`) that exercises:
  1. Initial render state & geometry alignment with native siblings.
  2. Open action & expected visible state.
  3. Close / toggle-off action — **sampling mid-transition at multiple intervals (e.g. `50ms`, `150ms`, `400ms`)** to catch animation-phase glitches or state flashes.
  4. Rapid repeat clicks and switching between adjacent native/custom controls.
  5. Live DOM re-query safety (never hold stale detached element references across `document_start` → `load` mutations).

## 4. Visual Self-Audit Before Delivery
- Capture screenshots of key visual states (default, hover, open, mid-transition) via `--screenshot` (or Chrome DevTools MCP) and **inspect them with `read_file`** before declaring completion.
- Confirm visual alignment, icon size & visual weight consistency with native neighbors, no broken borders, and no text clipping.

## 5. Single Source of Truth & Branch Discipline
- Avoid duplicating metadata (such as version numbers) across HTML/JS when `chrome.runtime.getManifest()` provides it at runtime.
- Never commit unverified changes directly to `master`/`main`; develop on a feature branch and keep commits clean (do not commit `harness/.artifacts/`).
