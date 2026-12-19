# Doc-Stream-Exporter (`v2.1.3`) — Engineering Verification & Independent Audit Guide

This document provides deterministic, reproducible verification evidence for engineers, browser-store reviewers, and automated AI code auditors evaluating `Doc-Stream-Exporter`.

---

## 1. Reproducible Local Verification Commands

Run on Node.js 20+ from a clean checkout:

```bash
cd doc-stream-exporter
npm ci
npm audit --audit-level=high
npm run check
npm test
npm run pack
unzip -l dist/doc-stream-exporter.zip
```

### Live-Verified `v2.1.3` Results
- **`npm audit --audit-level=high`:** `0` vulnerabilities.
- **`npm run check`:** Passes `node --check` + `scripts/check-no-sequences.js` (`0` forbidden comma-sequence operators across `17` runtime JS files).
- **`npm test`:** **`200 / 200` passing, `0` failed, `0` skipped** (`node:test` + `jsdom`).
- **`npm run pack`:** Enforces 100% byte-for-byte mirror parity with `Doc-Stream-Exporter-v2.0.0-chrome-install/` and builds a pure **`23`-entry** runtime archive (`dist/doc-stream-exporter.zip`) with **`0` leaked non-runtime files**.
- **Online GitHub Actions Ledger:** Every push to `main` and every PR executes `.github/workflows/ci.yml` on Ubuntu + Node 20 and writes a live **Verification Summary Card** (including the exact SHA-256 digest of `dist/doc-stream-exporter.zip`) to the GitHub Actions run summary.

---

## 2. Historical `v2.0.5` Chromium / X11 Baseline Proofs (Honest Scope — `N-04`)

- [`docs/proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md`](proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md) and the screenshots/walkthrough GIF in `docs/proof/` document the **`v2.0.5` real-Chromium/X11 baseline** (`128/128` tests at tag `v2.0.5`, commit `374a84b`).
- Those `v2.0.5` captures are preserved as historical baseline evidence and are **not** claimed as real-Chromium visual runs of `v2.1.0`–`v2.1.3`. All `v2.1.3` multi-platform adapters, curation invariants, `N-01` normalization fixes, and security boundaries (`+72` tests → **`200/200`** total) are verified by automated Node 20 + `jsdom` suites and GitHub Actions CI.

---

## 3. Enforced Security, Privacy & Data-Integrity Invariants

| Invariant Domain | Enforced Rule | Automated Proof |
|:---|:---|:---|
| **MV3 Permissions** | `3` static permissions (`storage`, `identity`, `scripting` — `tabs` removed), `12` static `host_permissions` untouched, `5` user-gesture-gated `optional_host_permissions`. | `tests/adapters.slice2.test.js`, `tests/platforms.classify.test.js`, `tests/adapters.slice5.aimode.test.js` |
| **14-Script Order & Mirror Parity** | `manifest.json` (`content_scripts[0].js`) matches `background.js` (`CONTENT_SCRIPT_FILES`) across all 14 scripts; `scripts/pack.sh` verifies byte-for-byte parity with `Doc-Stream-Exporter-v2.0.0-chrome-install/`. | `tests/adapters.slice2.test.js` (Contract 1 & 8), `scripts/pack.sh` |
| **DOM XSS & Redirect Safety** | Zero `innerHTML`, `outerHTML`, `eval`, or inline `on*=` handlers; client-only URL unwrapping rejects `javascript:`, `data:`, and `vbscript:`. | `tests/adapters.slice5.aimode.test.js`, `content/ui.js`, `content/archive-ui.js` |
| **Service Worker Sender & Fetch Guards** | `dsx:list-eligible-tabs`, `dsx:activate-tabs`, `dsx:register-platform`, and `dsx:ai-index` restricted to extension pages; `google.com` messages accepted only on classified AI Mode URLs (`udm=50`, `/ai`, `/aimode`); `dsx:fetch` blocks `www.google.com` and `generativelanguage.googleapis.com`. | `tests/curate.importers.slice4.test.js`, `tests/adapters.slice5.aimode.test.js` |
| **Session-Only Gemini API Key** | Stored strictly in `chrome.storage.session`, sent via `x-goog-api-key` header only, with mandatory per-run user consent (`AI_CONSENT_REQUIRED`). | `tests/curate.importers.slice4.test.js` (Slices 4.3, 4.10, 4.12) |
| **Normalization & Adapter Routing (`N-01`)** | Distinct canonical platform IDs and assistant author labels across all 5 platforms + `import`; `DSX.captureFullConversation()` routes via `DSX.getAdapter()`; `check-no-sequences.js` guards runtime JS. | `tests/normalize.platform-labels.v211.test.js` (Tests `#49`–`#52`) |
| **Durable Queue & Curation Integrity** | `dsx_project_archive_v1` IndexedDB v1 (`keyPath: 'url'`), `assertStoredRunning` fencing, `exportedAt` stamped strictly inside download callback, `DOC_LIMIT = 900000`, non-destructive `include \| archive \| exclude` (zero delete buttons), and 20,000-iteration URL fuzzer. | `tests/project.*.test.js`, `tests/curate.importers.slice4.test.js` |
| **Store-ZIP Purity** | `dist/doc-stream-exporter.zip` contains strictly `23` runtime entries (`0` `tests/`, `docs/`, `.github/`, `scripts/`, `node_modules/`, `BUILD_LEDGER.md`, or `.git/` files). | `scripts/pack.sh`, `.github/workflows/ci.yml` |

---

## 4. Optional Google Search AI Mode Permission Disclosure (`N-02`)

> Google Search AI Mode (optional, off by default): requested only when the user clicks "Enable Google AI Mode". It reads the AI Mode answer on the page to export it locally. It does not alter normal Google Search and sends nothing to the developer. The permission covers www.google.com; the extension's UI activates only on udm=50, /ai and /aimode pages.

---

## 5. Known Limitations & Honest Engineering Scope (`v2.1.3`)

1. **`N-05` — Google Search AI Mode Is Single-Page Export Only:** `P.begin` in `content/project.js` keys batch queue items on `origin + pathname`. Because Google Search AI Mode sessions share `https://www.google.com/search` (`?udm=50&mtid=...`), AI Mode supports single-page export and single-thread Archive Review only (`P.resolveGoogleAiModeKey` is unused by `P.begin`).
2. **`N-06` — Best-Effort Obfuscated Google AI Mode Selectors:** Extraction relies on observed obfuscated Google DOM classes/attributes (`CKgc1d`, `n6owBd`, `Z3UdVc`, `WBgIic`, etc.) that may change without notice; omitted history widgets emit `[Widget omitted]`.
3. **`N-03` — Isolated-World `installSpaGate` History Hook:** `installSpaGate` observes history state from the content script's isolated world rather than injecting page-world script; main-world-only Google Search transitions into AI Mode may require reloading the AI Mode tab once.
