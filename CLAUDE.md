# Claude Code Instructions

Follow `AGENTS.md` in full for every task in this repository.

Key commands:
- Inspect live host DOM/styles: `node harness/live_verify.mjs --url "<url>" --inspect "<selector>"`
- Static lint + artifact hash: `node harness/lint.mjs`
- Full strict delivery gate: `node harness/gate.mjs --url "<url>" --strict --screenshot harness/.artifacts/verify.png`
