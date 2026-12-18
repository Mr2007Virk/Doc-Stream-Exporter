# Doc Stream Exporter

<p align="center">
  <img src="assets/doc_stream_logo.png" alt="Doc Stream Exporter Logo" width="180">
</p>

A Chrome extension for exporting supported AI chat conversations and their attached files.

## Choose what you need

This repository intentionally keeps two separate folders for two different audiences:

- **[Full source project](doc-stream-exporter/)** — the complete project for developers and anyone who wants to inspect how the extension works. Includes source files, development resources, scripts, and tests.
- **[Chrome installation folder](Doc-Stream-Exporter-v2.0.0-chrome-install/)** — a clean, ready-to-load copy for people who simply want to use the extension.

These folders are intentionally separate. The source project is for inspection and development; the installation folder is for direct use. Neither folder is a temporary copy waiting to be consolidated.

## Install in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Select **Load unpacked**.
4. Choose `Doc-Stream-Exporter-v2.0.0-chrome-install/` (the folder that directly contains `manifest.json`).

Do not select the repository root.

## Development

For setup, configuration, feature details, and development commands, open the [full source project README](doc-stream-exporter/README.md).

---

## Verified Achievement Proof (Live Baseline Cross-Check + Vercel Labs Desktop E2E)

- **Full Verification Dossier:** [`docs/proof/ACHIEVEMENT_PROOF.md`](docs/proof/ACHIEVEMENT_PROOF.md)
- **Recorded Vercel Labs (`agent-desktop` + `agent-browser`) CLI Ledger:** [`docs/proof/VERCEL_LABS_USAGE_LOG.md`](docs/proof/VERCEL_LABS_USAGE_LOG.md)
- **196/196 Automated Tests Passing (`v2.1.1`)** + **Real Unpacked MV3 Extension Tested on X11 Desktop** + **100% SHA-256 Baseline Attachment Parity**.

![Walkthrough](docs/proof/00_end_to_end_simulation_walkthrough.gif)

| Real MV3 Toolbar Popup | ChatGPT Clean Project Picker |
|:---:|:---:|
| ![Popup](docs/proof/01_toolbar_popup_verified.png) | ![Picker](docs/proof/02_chatgpt_project_picker_clean.png) |

| ChatGPT Multi-Chat Archive Ready | Gemini Dual-Archive Review |
|:---:|:---:|
| ![Complete](docs/proof/03_chatgpt_collection_complete.png) | ![Gemini](docs/proof/04_gemini_archive_review_verified.png) |

### `v2.1.1` Mock-Page Verification in Real Chromium (Chrome 160)

- **Automated Test Suite (`v2.1.1`):** `196/196` passing (`0` failed, `0` high vulnerabilities, `100%` source/install parity).
- **Full Layer 4 Report (including initial S7 harness navigation race + re-run):** [`docs/proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md`](docs/proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md)
- *Note: All automated Layer 4 results and screenshots are **mock-page verification in real Chromium (Chrome 160)** against locally routed mock HTML pages, not live ChatGPT or Gemini.*

| Blocked Start on Unexported Queue (Mock Page, Real Chromium — Chrome 160) | Progress-Card `Cancelling…` (Mock Page, Real Chromium — Chrome 160) |
|---|---|
| ![Blocked Start — mock-page verification in real Chromium (Chrome 160)](docs/proof/v2.0.5/verify_02_blocked_unexported_mock.png) | ![Progress Card Cancelling — mock-page verification in real Chromium (Chrome 160)](docs/proof/v2.0.5/verify_04_progress_cancelling_mock.png) |

## What's New in v2.1.1 (196/196 Verified Tests)

- **Multi-Platform Capture (`dsx.normalized/1`):** Supports **ChatGPT** (chats, Projects, shares), **Claude** (`claude.ai/chat/*` & `/project/*` via strict browser-session API with Artifacts v1/v2 & `files_v2`, plus `/share/*`), **Consumer Gemini** (`gemini.google.com` & `share.gemini.google`), and **Gemini Enterprise** (`vertexaisearch.cloud.google.com` nested Shadow-DOM).
- **Single-Tab Resumable API Queue (`P.runApi`):** Collects Claude Project conversations from a single tab with `600-899 ms` pacing, `Retry-After` handling, and structured pause recovery (`AUTH`, `RATE_LIMIT`, `ORG_FORBIDDEN`, `NETWORK`, `STORAGE`).
- **Pre-Export ChatCurate Studio & Offline Importers:** Adaptive/time/size message bundling, `0 / +-1 / +-2 / bundle` keyword & canonical-link sieving, local **WhatsApp `.txt`** and **Claude `.json`** file importers, and non-destructive `include / archive / exclude` dispositions (zero remote deletes).
- **Session-Isolated Optional AI Link Indexing:** Optional Gemini link categorization using `chrome.storage.session` (`TRUSTED_CONTEXTS`), `x-goog-api-key` headers, user-gesture host permission (`generativelanguage.googleapis.com`), and mandatory per-run consent.

## What's New in v2.1.1 (196/196 Verified Tests)

- **Google Search AI Mode (`udm=50`, `/ai`, `/aimode`):** Opt-in, strictly DOM-only exporter with zero impact on normal Google Search, dual-layout turn & table/code extraction, client-only redirect citation unwrapping, streaming-settle detection, and `#dsx-turn=` collision protection.
- **Unified 5-Platform Coverage:** ChatGPT, Claude, Consumer Gemini, Gemini Enterprise, and Google Search AI Mode (plus built-in ChatCurate Studio and offline WhatsApp `.txt` / Claude `.json` importers).
