# Doc-Stream-Exporter (`v2.1.3`)

[![Extension checks](https://github.com/Mr2007Virk/Doc-Stream-Exporter/actions/workflows/ci.yml/badge.svg)](https://github.com/Mr2007Virk/Doc-Stream-Exporter/actions/workflows/ci.yml)

**Local-first Manifest V3 browser extension for structured conversation archiving, non-destructive curation, and portable ZIP / Markdown / JSON / Google Drive / GitHub export across ChatGPT, Claude, Gemini, Gemini Enterprise, and Google Search AI Mode.**

---

## Engineering Dossiers & Independent Proof-of-Work

- **[Engineering Verification & Independent AI Audit Guide (`docs/VERIFICATION.md`)](docs/VERIFICATION.md)** — Reproducible 4-command verification, enforced MV3 security/storage invariants, live **`200/200`** test breakdown, and honest Known Limitations.
- **[Public Platform Discoveries & Browser Engineering Field Guide (`docs/PLATFORM_DISCOVERIES.md`)](docs/PLATFORM_DISCOVERIES.md)** — Sanitized browser-engineering findings (labeled as observed client behavior) across ChatGPT trees, Claude API-first workspaces, Vertex open Shadow-DOM traversal, Google Search AI Mode (`udm=50`) dormancy/DOM extraction, and crash-safe IndexedDB queues.

---

## What's New in `v2.1.3` (Consolidating `v2.1.0`–`v2.1.3`)

- **5-Platform Capture + Offline Importers:** Supports **ChatGPT** (`chatgpt.com`), **Claude** (`claude.ai`, strictly API-first on `/chat/` & `/project/`, DOM fallback isolated to `/share/`), **Consumer Gemini & Share** (`gemini.google.com`, `share.gemini.google`), **Gemini Enterprise** (`vertexaisearch.cloud.google.com` nested open Shadow-DOM walker), **Google Search AI Mode** (`www.google.com/search?udm=50`, `/ai`, `/aimode` — optional, off-by-default, 100% DOM-only single-page export), plus offline **WhatsApp `.txt`** and **Claude `.json`** importers.
- **P0 Data-Correctness & Routing Fixes (`v2.1.3`):** Fixed `N-01` JavaScript comma-operator regressions in `content/normalize.js` so every platform receives its exact canonical `source.platform` ID and assistant author label, wired `DSX.captureFullConversation()` to `DSX.getAdapter()` for Google Search AI Mode, and added a zero-dependency `check-no-sequences` static guard to `npm run check`.
- **Non-Destructive Curation Studio (`include` / `archive` / `exclude`):** Deterministic conversation bundling, context-window sieve, URL canonicalization (verified by a 20,000-iteration idempotency fuzzer), Personal Knowledge preservation across excluded `P3`/`P4` threads, **zero delete buttons**, and optional session-only Gemini API indexing (`chrome.storage.session` + per-run consent).
- **Live-Verified Engineering Suite:** **`200 / 200` automated tests passing (`0` failed, `0` skipped)** on Node.js 20+, `0` high/critical npm audit vulnerabilities, and a pure `23`-file runtime-only Store ZIP (`dist/doc-stream-exporter.zip`).

---

## Optional Google Search AI Mode Permission Disclosure (`N-02`)

> Google Search AI Mode (optional, off by default): requested only when the user clicks "Enable Google AI Mode". It reads the AI Mode answer on the page to export it locally. It does not alter normal Google Search and sends nothing to the developer. The permission covers www.google.com; the extension's UI activates only on udm=50, /ai and /aimode pages.

---

## Architecture & Enforced Engineering Invariants

| Layer | Enforced Invariant |
|:---|:---|
| **MV3 Permissions** | Static `permissions` (`storage`, `identity`, `scripting` — `tabs` removed) and `12` static `host_permissions` untouched; `5` `optional_host_permissions` requested strictly inside user-click gestures. |
| **Script Parity & Pure ZIP** | Exact 14-file content-script load order matches between `manifest.json` and `background.js`; runtime files mirror byte-for-byte into `Doc-Stream-Exporter-v2.0.0-chrome-install/`; `dist/doc-stream-exporter.zip` ships runtime files only. |
| **XSS & Network Isolation** | Zero `innerHTML`, `eval`, or inline `on*=` handlers; Google AI Mode makes **zero network calls** and unwraps `/url?q=` client-side only while rejecting `javascript:`, `data:`, and `vbscript:` URLs. |
| **Session-Only AI Key** | Optional Gemini API key lives strictly in `chrome.storage.session` (`x-goog-api-key` header only, never `local`/`sync`, never URL query) and requires explicit per-run consent. |
| **Queue & Curation Safety** | `dsx_project_archive_v1` IndexedDB v1 (`keyPath: 'url'`), `assertStoredRunning` cross-tab fencing, `exportedAt` stamped strictly inside successful download callback, `DOC_LIMIT = 900000`, and non-destructive `include \| archive \| exclude` curation. |

---

## Honest Scope & Known Limitations (`N-03`, `N-05`, `N-06`)

- **Google Search AI Mode Is Single-Page Export Only (`N-05`):** Because `project.js` batch queues key items on `origin + pathname` and AI Mode sessions share `/search?udm=50&mtid=...`, AI Mode supports single-page thread export and single-page Archive Review only (no multi-chat batch queue).
- **Best-Effort AI Mode DOM Selectors (`N-06`):** Google Search AI Mode extraction relies on observed, obfuscated Google CSS/DOM attributes (`CKgc1d`, `n6owBd`, `Z3UdVc`, `WBgIic`, etc.) that Google may change without notice; unsupported history widgets emit `[Widget omitted]`.
- **Isolated-World SPA Gate (`N-03`):** `installSpaGate` observes history changes from the content script's isolated world; if Google Search enters AI Mode via a main-world-only transition without firing a content-visible navigation event, reload the AI Mode tab once to mount the panel.

---

## Verify Locally in 4 Commands

```bash
cd doc-stream-exporter
npm ci
npm run check
npm test
npm run pack
```

---

## Historical `v2.0.5` Baseline Visual & Layer-4 Proofs (`N-04` Honest Version Label)

The embedded walkthrough and screenshots below document the **`v2.0.5` baseline release** (`128/128` tests at tag `v2.0.5`, commit `374a84b`). For `v2.1.3` automated verification (`200/200` tests + live GitHub Actions SHA-256 summary), see [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

- **`v2.0.5` Layer-4 Verification Report:** [`docs/proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md`](docs/proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md)

![v2.0.5 End-to-End Baseline Walkthrough](docs/proof/00_end_to_end_simulation_walkthrough.gif)

| `v2.0.5` Baseline Proof Capture | Embedded Preview |
|:---|:---|
| Toolbar Popup (`v2.0.5` baseline) | ![Toolbar Popup](docs/proof/01_toolbar_popup_verified.png) |
| ChatGPT Project Picker (`v2.0.5` baseline) | ![Project Picker](docs/proof/02_chatgpt_project_picker_clean.png) |
| Collection Complete (`v2.0.5` baseline) | ![Collection Complete](docs/proof/03_chatgpt_collection_complete.png) |
| Gemini Archive Review (`v2.0.5` baseline) | ![Gemini Archive Review](docs/proof/04_gemini_archive_review_verified.png) |
| Export Dialog (`v2.0.5` baseline) | ![Export Dialog](docs/proof/05_gemini_export_dialog_verified.png) |
| Layer-4 Queue State Guards (`v2.0.5` baseline) | [`verify_01`](docs/proof/v2.0.5/verify_01_archive_ready_mock.png) · [`verify_02`](docs/proof/v2.0.5/verify_02_blocked_unexported_mock.png) · [`verify_03`](docs/proof/v2.0.5/verify_03_paused_resume_cancel_mock.png) · [`verify_04`](docs/proof/v2.0.5/verify_04_progress_cancelling_mock.png) |

---

## Unpacked Installation (Chrome / Edge Developer Mode)

1. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
2. Click **Load unpacked** and select `Doc-Stream-Exporter-v2.0.0-chrome-install/` (or unzip `doc-stream-exporter/dist/doc-stream-exporter.zip`).
3. Pin **Doc Stream Exporter** in the toolbar to manage eligible tabs and optional user-gesture host permissions.

## License

MIT — see [`LICENSE`](LICENSE).

---

## Privacy Policy, Store Listing & Trademark Notice
- **Privacy Policy (including optional user-keyed Gemini link-indexing disclosure):** [`docs/PRIVACY_POLICY.md`](docs/PRIVACY_POLICY.md)
- **Store Listing & Wildcard Justifications:** [`docs/STORE_LISTING.md`](docs/STORE_LISTING.md)
- **Store Reviewer Test Instructions (Chrome & Edge):** [`docs/SUBMISSION_NOTES.md`](docs/SUBMISSION_NOTES.md)
- **Non-Affiliation Disclaimer:** Doc Stream Exporter is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by OpenAI, Google, or Anthropic**.
