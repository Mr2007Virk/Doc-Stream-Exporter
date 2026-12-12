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
- **101/101 Automated Tests Passing** + **Real Unpacked MV3 Extension Tested on X11 Desktop** + **100% SHA-256 Baseline Attachment Parity**.

![Walkthrough](docs/proof/00_end_to_end_simulation_walkthrough.gif)

| Real MV3 Toolbar Popup | ChatGPT Clean Project Picker |
|:---:|:---:|
| ![Popup](docs/proof/01_toolbar_popup_verified.png) | ![Picker](docs/proof/02_chatgpt_project_picker_clean.png) |

| ChatGPT Multi-Chat Archive Ready | Gemini Dual-Archive Review |
|:---:|:---:|
| ![Complete](docs/proof/03_chatgpt_collection_complete.png) | ![Gemini](docs/proof/04_gemini_archive_review_verified.png) |
