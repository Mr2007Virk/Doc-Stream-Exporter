# Doc-Stream-Exporter — Public Platform Discoveries & Browser Engineering Field Guide

> **Research & Observation Notice (Strictly Sanitized):**
> All web-application routes, DOM structures, Shadow-DOM boundaries, and browser-session payload shapes documented below represent **observed client behavior** in standard user-authenticated browser tabs as of `v2.1.2`. None of these internal web-client structures are official vendor SDK contracts; they may change without notice. This document contains **zero** personal identifiers, organization UUIDs, conversation IDs, credentials, or private workspace paths.

---

## 1. Why We Published This Field Guide

Most browser extensions ship runtime scripts without documenting the real-world browser and DOM constraints uncovered while building them. Publishing these sanitized engineering notes gives:
1. **Developers & Researchers** a citable reference for local-first Manifest V3 AI conversation archiving.
2. **Security Reviewers & Auditing AIs** transparent architectural context for every permission, adapter boundary, and fallback rule in `Doc-Stream-Exporter`.

---

## 2. Cross-Platform Capture Matrix (`v2.1.2`)

| Platform | Observed Origin(s) | Capture Strategy | Batch Queue Support | Network Footprint During Capture |
|:---|:---|:---|:---|:---|
| **ChatGPT** | `chatgpt.com`, `chat.openai.com` | Browser-session conversation JSON tree (`mapping`) with rendered-DOM fallback | Yes (`/c/...` & Project `/g/g-p-.../c/...` folders) | Same-origin session read + authenticated attachment fetch (`415` fallback) |
| **Claude** | `claude.ai` *(optional host permission)* | **Strict API-first** browser-session tree on `/chat/` & `/project/`; rendered-DOM fallback isolated strictly to `/share/` | Yes (API-paced concurrency `1`, `600–899 ms` jitter, zero tab thrashing) | Same-origin session read; zero retries on `401`/`403` |
| **Consumer Gemini & Share** | `gemini.google.com`, `share.gemini.google` *(share optional)* | Rendered-DOM deep-scroll & message/attachment extraction | Yes (`gemini.google.com/app/...` sidebar discovery) | Zero private API calls; rendered DOM only |
| **Gemini Enterprise** | `vertexaisearch.cloud.google.com` *(optional host permission)* | Recursive cycle-safe **open Shadow-DOM** walker (`ucs-conversation` / `ucs-summary`) | Yes (Session link discovery) | Zero private API calls; rendered Shadow-DOM only |
| **Google Search AI Mode** | `www.google.com` (`udm=50`, `/ai`, `/aimode` — *optional host permission*) | **100% DOM-only** best-effort turn extractor with streaming-settle checkpoint & client-only URL unwrapping | **Single-page export only** (query-parameter URLs share `/search` pathname) | **Zero network calls** (`dsx:fetch` blocked for `google.com` in Service Worker) |

---

## 3. Platform-by-Platform Engineering Discoveries (Observed Client Behavior)

### 3.1 ChatGPT (`chatgpt.com`)
- **Active-Branch Tree Reconstruction:** Observed client session responses represent threads as a node `mapping` graph with a `current_node` leaf pointer. Walking upward from `current_node` reconstructs the exact active conversation path while counting sibling branches without mixing discarded regenerations into the exported transcript.
- **Standalone vs. Project Folder Routes:** Standalone threads resolve at `/c/{id}`, whereas Project threads mount under `/g/g-p-{slug}/c/{id}`. Sidebar folder discovery expands project controls and waits for asynchronous conversation link insertion.
- **Attachment `HTTP 415` Fallback:** Observed file download endpoints occasionally return `HTTP 415` for `?inline=false`; falling back to `?inline=true` or `/content` preserves raw binary attachment bytes and valid ZIP CRC32 checksums.
- **Screen-Reader Prefix Stripping:** In DOM fallback mode, adjacent `.sr-only` accessibility labels (`You said:`, `ChatGPT said:`) are stripped so exported Markdown stays clean.

### 3.2 Claude (`claude.ai`) — Strict API-First vs. `/share/` Boundary
- **Why Private Routes Never Silently Scrape the DOM:** Observed long Claude threads and `/project/` workspaces virtualize or collapse rich blocks (Artifacts, code diffs, workspace documents). Falling back to `scanPage()` on `/chat/` or `/project/` would silently export incomplete data. Therefore, `/chat/{id}` and `/project/{id}` are **strictly API-first** using the active browser session and never invoke `scanPage()`.
- **Workspace Organization Resolution (`lastActiveOrg`):** Observed multi-workspace accounts expose an organization list paired with a `lastActiveOrg` cookie; matching `lastActiveOrg` against verified memberships and caching `orgByConversation` avoids cross-org `403` loops.
- **Structured Block Normalization:** Observed conversation trees include versioned Artifacts (`v1`/`v2`), interactive widgets (`visualize:show_widget`), batched workspace docs (`Claude Docs:batch`), `files_v2`, `assets`, and `extracted_content`. Each maps into `dsx.normalized/1` while preserving unknown block types transparently.
- **Deterministic Error Discipline:** `401` pauses `AUTH` immediately (`0` retries); `403` pauses `ORG_FORBIDDEN` immediately (`0` retries); `429` honors numeric or HTTP-date `Retry-After` (or bounded `2s..32s` backoff) before pausing `RATE_LIMIT`; `404` fails only that single missing item via `failCurrent`. DOM fallback is restricted strictly to public `/share/{id}` pages with an explicit warning.

### 3.3 Consumer Gemini (`gemini.google.com` & `share.gemini.google`)
- **Nested Scroller & Virtualized Window Deduplication:** Observed Gemini pages scroll inside a nested history container within `<main>`. `findScrollableAncestor` locates that scroller, restores the user's original `scrollTop` in a `finally` block, and deduplicates recycled virtual-scroll windows without collapsing distinct ID-less messages that share identical 150-character prefixes.
- **Durable Auth-Loss Pause:** Observed session expirations redirect to `accounts.google.com` or render sign-in interstitials; the queue pauses durably at the current index (`{ code: 'AUTH' }`) rather than skipping uncaptured chats.

### 3.4 Gemini Enterprise (`vertexaisearch.cloud.google.com`)
- **Cycle-Safe Open Shadow-DOM Traversal:** Observed Vertex AI Search sessions encapsulate turns inside nested custom elements (`ucs-conversation`, `ucs-summary`) using open `shadowRoot` trees. `querySelectorAllDeep` traverses open shadow roots with a visited-root cycle guard.

### 3.5 Google Search AI Mode (`www.google.com/search?udm=50`, `/ai`, `/aimode`)
- **MV3 Match-Pattern Constraint & Strict Dormancy (`N-02`):** Because Chrome MV3 match patterns cannot filter on `?udm=50`, `https://www.google.com/*` is kept strictly as an off-by-default `optional_host_permission` gated behind `#btn-enable-google-ai`. On normal Google Search (`udm != 50`, `tbm=*`, `ibp=*`), `bootDsxMain()` mounts zero UI and zero `MutationObserver` instances, and the Service Worker rejects non-AI-Mode `google.com` senders.
- **Best-Effort Obfuscated DOM Classes (`N-06`):** Observed live and Search-history-reopened AI Mode views rely on obfuscated CSS/jsname hooks (`CKgc1d`, `n6owBd`, `kwdzO`, `Z3UdVc`, `WBgIic`) and omit some interactive widgets in history view (preserved as `[Widget omitted]`). Because Google may rotate obfuscated classes without notice, AI Mode capture is documented as **best-effort**.
- **Zero-Network Streaming Stability & Redirect Unwrapping:** Capture waits for the streaming Stop button to clear across consecutive stable DOM polls (`AbortSignal`-aware) and unwraps `/url?q=` and `/goto?url=` links client-side with `0` network calls while rejecting `javascript:`, `data:`, and `vbscript:` schemes.
- **Single-Page Scope (`N-05`) & Isolated-World SPA Gate (`N-03`):** Because `project.js` keys batch queues on `origin + pathname` and AI Mode sessions share `/search`, AI Mode is scoped to **single-page export only**. `installSpaGate` listens from the isolated content-script world, so main-world-only in-page Search transitions into AI Mode may require one tab reload.

---

## 4. Browser Security, Storage & Static-Analysis Lessons

1. **Blocking Silent JavaScript Comma Operators (`N-01` & `scripts/check-no-sequences.js`):** Expressions like `if (x === 'a', 'b')` pass `node --check` syntax checks while always evaluating truthy. Wiring `scripts/check-no-sequences.js` into `npm run check` permanently blocks stray sequence operators across all 17 runtime JS files with zero npm bloat.
2. **Session-Only Gemini Key Isolation (`chrome.storage.session`):** Optional indexing keys never touch `local` or `sync` storage, never appear in URL query strings (`x-goog-api-key` header only), and require fresh per-run consent (`AI_CONSENT_REQUIRED`).
3. **Crash-Safe IndexedDB Queues & Non-Destructive Curation:** `dsx_project_archive_v1` enforces transaction rollback, `assertStoredRunning` stale-tab fencing, `exportedAt` stamping strictly inside successful download callbacks, and zero-delete curation (`include` / `archive` / `exclude`).
