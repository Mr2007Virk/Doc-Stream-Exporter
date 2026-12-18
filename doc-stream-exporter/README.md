# Doc Stream Exporter (v2)

Chrome extension (Manifest V3, `v2.1.1`) that exports, curates, and archives ChatGPT, Claude, Consumer Gemini, and Gemini Enterprise conversations and attachments (plus offline WhatsApp `.txt` & Claude `.json` exports).

**What it does**

- Reads the conversation: on ChatGPT through its own API (full history, no scrolling); on Gemini, and as a fallback, by scrolling the page.
- Finds attached files (uploads, images, code-interpreter outputs) and lets you tick which ones to include.
- Output as **one combined document**, or split into numbered parts. Attached files can be saved as files, written into the document as text, or both.
- Saves to:
  - **This computer**: one `.txt`, or one `.zip` when files are included (a single download instead of many).
  - **Google Drive**: a Drive folder; the combined document becomes a real **Google Doc** (created with the Docs API). Private or "anyone with the link".
  - **GitHub**: one commit into a new or existing repo (private/public, branch, subfolder).
- Multiple accounts per service; you pick the account in the export window.

## Install

1. `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select this folder.
2. Open the extension's **Settings** (details → Extension options). Note the redirect URI shown there.
3. Reload any open ChatGPT/Gemini tabs.

Local export works immediately. Google and GitHub need one-time setup, because each needs its own OAuth app (this extension ships no shared credentials):

### Google Drive / Docs

1. [Google Cloud Console](https://console.cloud.google.com) → new project.
2. **APIs & Services → Library**: enable **Google Drive API** and **Google Docs API**.
3. **OAuth consent screen**: External, add your Google address under *Test users*.
4. **Credentials → Create credentials → OAuth client ID → Web application**.
   Add the redirect URI from the extension Settings page (`https://<extension-id>.chromiumapp.org/`) under *Authorized redirect URIs*.
5. Paste the Client ID into the extension Settings.

Scopes requested: `drive.file` (only files this extension creates) and `userinfo.email`.
The extension ID changes if you load the folder from a different path. If it does, update the redirect URI.

### GitHub

1. GitHub → Settings → Developer settings → **OAuth Apps → New OAuth App** (any homepage/callback URL).
2. Tick **Enable Device Flow**. Copy the **Client ID** into Settings (no secret needed).
3. In the export window choose GitHub → **Connect**; enter the shown code at github.com/login/device.
   Requested scope: `repo`.

## Use

Click the floating panel on ChatGPT/Gemini:

- **Export full conversation** (ChatGPT) or **Export whole thread** (Gemini): everything in one go.
- **Target an area…**: hover and click any region (↑/↓ widen or narrow, Esc cancels).
- **Browse page sections…**: pick from detected content areas.

Then in the dialog: choose sections and files, output format, destination, **Export**.

## Known limits (read these)

- ChatGPT's conversation and file endpoints are **unofficial** and can change. If "Find files" or a download fails, the failure is listed per file and the rest still exports.
- **Gemini has no conversation API**, so files are found from the page itself (links and images in messages). Files shown only as name chips with no URL cannot be fetched.
- Google access tokens last about 1 hour. The extension re-authorises silently, or opens the Google sign-in again.
- Tokens are stored in `chrome.storage.local` for this browser profile. Use **Disconnect** in Settings to remove them.
- Attachments larger than 40 MB are skipped for Drive/GitHub uploads (the local ZIP has no such cap, but memory use grows with size).
- A Google Doc holds roughly 1M characters; longer exports are split into several Docs automatically.
- To support more sites, add their URLs to `host_permissions` and `content_scripts.matches` in `manifest.json`.

## Development

```
npm install        # only needed for the jsdom UI test
npm run check      # syntax check every script
npm test           # unit tests + UI smoke test
npm run pack       # dist/doc-stream-exporter.zip
```

Layout: `shared.js` (text, ZIP, document assembly; used by both worlds) · `background.js` (auth, Drive/Docs, GitHub) · `content/` (scanner, adapters, exporter, UI) · `options.*` (settings).

## Upgrade Workflow Features (`upgrade/archive-workflow`)

- **Toolbar-First Activation (`popup.html`):** Click the pinned toolbar icon to open or hide the panel on the current tab, activate across selected open ChatGPT/Gemini tabs (injecting on demand if needed), or paste a ChatGPT Project / share link.
- **Section-First Project Collector & Share-Link Discovery:** Separates `Pinned`, `Projects` (with folder drill-down), `Recents`, and `Project Link View`, keeping your manual export order authoritative while offering an oldest-creation-date sort helper.
- **Dual Archive Outputs (Zero Auto-Deletion):**
  - `project-manifest.json` & `COLLECTION-REPORT.txt` — export order, completion status, and attachment counts.
  - `chronology-index.json` — chronological index sorted by verified source creation timestamps, marking missing creation dates explicitly as `unavailable` rather than substituting capture timestamps.
  - `archive-analysis.json` — transparent local `P1`–`P4` heuristic triage (`heuristicScore` + `uncertainty`, not semantic AI).
  - `personal-knowledge-archive.json` — standalone *"iron in the plastic"* Personal Knowledge Archive extracted from user-authored turns across all chats (including `P3`/`P4`).

### Known Limitations
- **Browser-Accessible DOM Only:** Only conversations and files accessible to your signed-in browser session in the rendered DOM can be captured; private project items hidden by ChatGPT/Gemini cannot be fetched.
- **Non-Link File Chips & Expiring URLs:** File chips rendered without a downloadable URL (`unfetchable-chip`) or expired signed links (`HTTP 403`) cannot be downloaded and are explicitly recorded as failed in `project-manifest.json` and `conversation.txt`.
- **Heuristic Classification:** `P1`–`P4` rankings and Personal Knowledge candidates use transparent local keyword/artifact rules, not a remote LLM. Always review before excluding items; the extension never deletes conversations on ChatGPT or Gemini.

---

## Verified Achievement Proof (Live Baseline Cross-Check + Vercel Labs Desktop E2E)

- **Full Verification Dossier:** [`../docs/proof/ACHIEVEMENT_PROOF.md`](../docs/proof/ACHIEVEMENT_PROOF.md)
- **Recorded Vercel Labs (`agent-desktop` + `agent-browser`) CLI Ledger:** [`../docs/proof/VERCEL_LABS_USAGE_LOG.md`](../docs/proof/VERCEL_LABS_USAGE_LOG.md)
- **196/196 Automated Tests Passing (`v2.1.1`)** + **Real Unpacked MV3 Extension Tested on X11 Desktop** + **100% SHA-256 Baseline Attachment Parity**.

![Walkthrough](../docs/proof/00_end_to_end_simulation_walkthrough.gif)

| Real MV3 Toolbar Popup | ChatGPT Clean Project Picker |
|:---:|:---:|
| ![Popup](../docs/proof/01_toolbar_popup_verified.png) | ![Picker](../docs/proof/02_chatgpt_project_picker_clean.png) |

| ChatGPT Multi-Chat Archive Ready | Gemini Dual-Archive Review |
|:---:|:---:|
| ![Complete](../docs/proof/03_chatgpt_collection_complete.png) | ![Gemini](../docs/proof/04_gemini_archive_review_verified.png) |

### `v2.1.1` Mock-Page Verification in Real Chromium (Chrome 160)

- **Automated Test Suite (`v2.1.1`):** `196/196` passing (`0` failed, `0` high vulnerabilities, `100%` source/install parity).
- **Full Layer 4 Report (including initial S7 harness navigation race + re-run):** [`../docs/proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md`](../docs/proof/v2.0.5/LAYER4_VERIFICATION_REPORT.md)
- *Note: All automated Layer 4 results and screenshots are **mock-page verification in real Chromium (Chrome 160)** against locally routed mock HTML pages, not live ChatGPT or Gemini.*

| Blocked Start on Unexported Queue (Mock Page, Real Chromium — Chrome 160) | Progress-Card `Cancelling…` (Mock Page, Real Chromium — Chrome 160) |
|---|---|
| ![Blocked Start — mock-page verification in real Chromium (Chrome 160)](../docs/proof/v2.0.5/verify_02_blocked_unexported_mock.png) | ![Progress Card Cancelling — mock-page verification in real Chromium (Chrome 160)](../docs/proof/v2.0.5/verify_04_progress_cancelling_mock.png) |

## What's New in v2.1.1 (196/196 Verified Tests)

- **Multi-Platform Capture (`dsx.normalized/1`):** Supports **ChatGPT** (chats, Projects, shares), **Claude** (`claude.ai/chat/*` & `/project/*` via strict browser-session API with Artifacts v1/v2 & `files_v2`, plus `/share/*`), **Consumer Gemini** (`gemini.google.com` & `share.gemini.google`), and **Gemini Enterprise** (`vertexaisearch.cloud.google.com` nested Shadow-DOM).
- **Single-Tab Resumable API Queue (`P.runApi`):** Collects Claude Project conversations from a single tab with `600-899 ms` pacing, `Retry-After` handling, and structured pause recovery (`AUTH`, `RATE_LIMIT`, `ORG_FORBIDDEN`, `NETWORK`, `STORAGE`).
- **Pre-Export ChatCurate Studio & Offline Importers:** Adaptive/time/size message bundling, `0 / +-1 / +-2 / bundle` keyword & canonical-link sieving, local **WhatsApp `.txt`** and **Claude `.json`** file importers, and non-destructive `include / archive / exclude` dispositions (zero remote deletes).
- **Session-Isolated Optional AI Link Indexing:** Optional Gemini link categorization using `chrome.storage.session` (`TRUSTED_CONTEXTS`), `x-goog-api-key` headers, user-gesture host permission (`generativelanguage.googleapis.com`), and mandatory per-run consent.

## What's New in v2.1.1 (196/196 Verified Tests)

- **Google Search AI Mode (`udm=50`, `/ai`, `/aimode`):** Opt-in, strictly DOM-only exporter with zero impact on normal Google Search, dual-layout turn & table/code extraction, client-only redirect citation unwrapping, streaming-settle detection, and `#dsx-turn=` collision protection.
- **Unified 5-Platform Coverage:** ChatGPT, Claude, Consumer Gemini, Gemini Enterprise, and Google Search AI Mode (plus built-in ChatCurate Studio and offline WhatsApp `.txt` / Claude `.json` importers).
