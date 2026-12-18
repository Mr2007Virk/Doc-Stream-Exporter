# Doc-Stream-Exporter v2.1.0 — Slice 4 Living Build & Adversarial Audit Ledger

## Step 0: Baseline Audit & Reference Parity Status
- **Base Commit:** `5db75ec` (`feat/v2.1.0-slice3-api-queue`, `171/171` passing, `0` failed, `0` skipped).
- **Target Branch:** `feat/v2.1.0-slice4-curation-importers`.
- **`git show --stat 5db75ec` Audit:** **CONFIRMED** — strictly 7 files (`content/{project,ui,main}.js` + 3 `Doc-Stream-Exporter-v2.0.0-chrome-install/` mirrors + `tests/project.runapi.slice3.test.js`).
- **Carried-Over Slice 3 Checks:**
  1. `UNSUPPORTED_PATH` / `SCHEMA_ERROR` item-level `P.failCurrent` with zero DOM fallback on Claude `/chat/` & `/project/`, never swallowing `AUTH`/`ORG_FORBIDDEN`/`RATE_LIMIT`/`NETWORK`: **CONFIRMED** (`content/project.js:1192-1206`).
  2. Mixed Claude `/chat/` + `/share/` guard in `planCollection` & `P.begin`: **CONFIRMED** (`content/main.js:729-745`, `content/project.js:718-723`).
  3. `checkPendingProjectImport` & `projectLink` multi-platform routing via `DSX.project.parseProjectLink`: **CONFIRMED** (`content/main.js:789, 837-856`; Section 4 also adds defense-in-depth validation inside `checkPendingProjectImport`).
  4. `typeof ticker.unref === 'function'` guard in `UI.progress.countdown`: **CONFIRMED** (`content/ui.js`).
- **ChatCurate Reference HTML (`ChatCurate-main/index.html`):** **UNVERIFIED** (external Drive link `1T5AcrE_jmqQfJRZN-l1sVIM9n-yzcH29` not attached inline; built strictly from `<locked_curation_defaults>`).

## Locked Module Interface Contracts (Sections 1–4)
1. **Section 1 (`content/curate.js` -> `DSX.curate`, Pure Zero-DOM Engine):**
   - `canonicalizeUrl(rawUrl, config?) -> string | null` (idempotent `f(f(u)) === f(u)`)
   - `bundle(conversations, config?) -> CuratedBundle[]` (`adaptive | time | size`, `maxGapMs=7200000`, `maxMessages=30`, `maxChars=24000`)
   - `sieve(bundles, conversations, config?) -> SieveResult` (`any | all`, `context: 0 | 1 | 2 | 'bundle'`, overlap-deduped & bundle-edge clamped)
   - `extractLinks(conversations, config?) -> CuratedLink[] | { links, matched, unmatched }`
   - `applyLabels(items, patch) -> items'` (quick labels + `noComment: true` atomic fast-track)
   - `batch(items, action, opts?) -> items'` (`invert` is an exact involution: `invert(invert(x)) === x`)
   - `counts(items) -> { include, archive, exclude, total }` (`include + archive + exclude === total`)
   - `toRecords(bundles, links, conversations, config?) -> CuratedRecordSet` (`manifest` retains 100% of items incl. `exclude`; zero delete APIs)
   - `ai.classify(links, opts) -> Promise<AiClassifyResult>` (zero direct `fetch`, zero key reads; delegates strictly via RPC `dsx:ai-index` iff `ai.enabled === true && consentAccepted === true`)
2. **Section 2 (`content/importers.js` -> `DSX.importers`, Pure Zero-DOM Parsers):**
   - `detectFormat(fileName, sampleText) -> 'whatsapp' | 'claude-export' | 'unknown'`
   - `parseWhatsApp(text, meta?) -> NormalizedConversation`
   - `parseClaudeExport(jsonOrText, meta?) -> NormalizedConversation[]`
3. **Section 3 (`manifest.json`, `background.js`, `popup.js` — Load Order & SW Security Boundary):**
   - Identical load order inserting `content/curate.js` and `content/importers.js` strictly after `content/normalize.js`.
   - `dsx:ai-index` SW handler storing/reading Gemini API key ONLY in `chrome.storage.session` by default, enforcing sender allowlist + `consentAcknowledged === true`.
4. **Section 4 (`content/archive-ui.js`, `exporter.js`, `dialog.js`, `main.js`, Harness & E2E Regression):**
   - Pre-export curation modal + local `.txt`/`.json` import trigger + per-run AI consent prompt; `DSX.exporter.renderCurated(records, 'md'|'txt'|'json')` + `curation-manifest.json` + `archive/` bundle; `curating -> exporting -> complete` phases.

## Section 1 Audit & Recorded Limitations (`content/curate.js`)
- **Status:** FROZEN (Exit Gate 1 Passed).
- **Recorded Limitations:**
  1. `ChatCurate-main/index.html` heuristic parity remains `UNVERIFIED` unless raw HTML is provided locally; `<locked_curation_defaults>` govern all defaults (`stripParams: ['utm_*','fbclid','gclid','si','ref','mc_cid','mc_eid']`, `preserveParams: ['v','t','q','list','index']`).
  2. Because `t` is a preserved functional parameter, `youtu.be/{id}?t=42` (`watch?v={id}&t=42`) and `youtube.com/shorts/{id}` (`watch?v={id}`) intentionally remain distinct canonical URLs so timestamped deep-links are never lost; identical timestamp-free variants unify into one entry.
  3. Null-timestamp messages never trigger false `time_gap` splits; they group with adjacent messages up to `maxMessages` or `maxChars`.
  4. `batch(items, 'invert')` swaps `'include' <-> 'exclude'` and keeps `'archive'` as a fixed point so `invert(invert(x)) === x` holds across all 3 valid dispositions.

## Section 2 Audit & Recorded Limitations (`content/importers.js`)
- **Status:** FROZEN (Exit Gate 2 Passed).
- **Recorded Limitations:**
  1. WhatsApp `.txt` exports do not carry timezone offsets; timestamps are normalized deterministically via `Date.UTC` so cross-timezone imports never drift across machines.
  2. Ambiguous WhatsApp dates where all day/month numbers are `<= 12` default to `DMY` (`DD/MM/YYYY`), with explicit `meta.dateOrder = 'MDY' | 'DMY' | 'YMD'` override when the caller specifies locale.
  3. `<Media omitted>` and `(file attached)` markers in single-file `.txt` exports intentionally emit `attachments: []` (with explicit `capture.warnings` and inline text markers) rather than inventing phantom 0-byte binary records.
  4. Claude export attachments lacking `extracted_content` in official JSON exports record metadata + `capture.warnings` without network fetches.

## Section 3 Audit & Recorded Limitations (`manifest.json`, `background.js`, `popup.js`)
- **Status:** FROZEN (Exit Gate 3 Passed).
- **Recorded Limitations:**
  1. `chrome.storage.session` clears automatically when the browser process exits (intended security guarantee so Gemini API keys never persist on disk unless `persistOptIn: true` is explicitly passed by a trusted extension page).
  2. `dsx:ai-set-session-key` rejects any message arriving from a content-script tab (`sender.tab`), ensuring untrusted page scripts can never inject or rotate session keys.
  3. `dsx:ai-index` caps per-call items at `100` (each truncated to `500` chars) and transmits the key via the `x-goog-api-key` HTTP header rather than `?key=` query strings so API keys never leak into URL logs.

## Section 4 Audit & Recorded Limitations (Connection Layer & E2E Proof)
- **Status:** FROZEN & CLOSED (Exit Gate 4 Passed — `176/176` tests green, `0` failed, `0` skipped).
- **Files Connected & Mirror-Synced:** `content/archive-ui.js`, `content/exporter.js`, `content/dialog.js`, `content/main.js`, `tests/helpers/collection-harness.js`, `tests/curate.importers.slice4.test.js` (`content/archive.js`, `tests/archive.test.js`, and `tests/triage.v3.test.js` 100% untouched).
- **Recorded Limitations:**
  1. Local `.txt` / `.json` file imports inside `DSX.archive.openCuration` remain strictly in-memory for curation and local bundle export — they never overwrite or collide with live `https://` records inside `dsx_project_archive_v1` IndexedDB.
  2. Package and manifest versions remain `"2.0.5"` per directive until the final post-Slice-4 v2.1.0 release audit.

## Final v2.1.0 Release Self-Audit (Step 0 & Section 1 Remediation)
- **Step 0 Baseline Audited:** `2329f59` (`feat/v2.1.0-slice4-curation-importers`, 21 files, 0 `P0` security/XSS/CSP defects).
- **Verified Findings & Section 1 Remediations:**
  - `F-01` (`P1`, RESOLVED): Added `#ai-session-key` (`type="password"`) and `#btn-enable-ai` to `popup.html` (+ mirror) with zero inline event handlers.
  - `F-02` (`P1`, RESOLVED): Added 8 permanent regression subtests (`Slice 4.6`-`Slice 4.13`) in `tests/curate.importers.slice4.test.js` (`176 -> 184` total tests).

## Section 2: Final v2.1.0 Release Packaging & Tag Closure
- **Release Version:** `2.1.0` (`package.json`, `manifest.json`, `Doc-Stream-Exporter-v2.0.0-chrome-install/manifest.json`, `README.md`).
- **Final Test Count:** `185/185` passing (`0` failed, `0` skipped).
- **Deferred Scope:** Slice 5 (`udm=50` Google Search AI Mode) explicitly excluded from `v2.1.0` (queued for `v2.1.1`).
- **ChatCurate External Parity:** Remains honestly logged as `UNVERIFIED` (`ChatCurate-main/index.html` absent; `<locked_curation_defaults>` enforced).

## Post-Claude Adversarial Fuzz & Security Seal (`v2.1.0`)
- Sealed all 5 fuzz/audit edge cases (`C.canonicalizeUrl` fixed-point idempotency + outer paren unwrap, fail-closed `isAllowedSender` + popup-only RPC split + `activateTabs` tab URL check, `.txt` link header typo, ambiguous WhatsApp DMY warning + accurate Curation Studio retention copy, and `README.md` `docs/proof/v2.0.5/` paths + `v2.1.0` feature overview).
- Added permanent `Slice 4.14` (20,000-iteration fuzzer + security & `makeZip` throw probes) -> `185/185` passing (`0` failed, `0` skipped).

## Slice 5 (v2.1.1) — Step 0 Live Google AI Mode Fixture Audit
- **Inspected Real Browser Snapshots (3 Uploaded JSON Fixtures):**
  1. `dsx-aimode-step0-conversation-2026-12-18T01-47-06.json` — Empty zero-state (`https://www.google.com/search?udm=50&aep=11`, `0` shadow hosts, `[data-xid="aim-zero-state"]`, `[data-xid="threads-list-root"]`).
  2. `dsx-aimode-step0-conversation-2026-12-18T01-50-11.json` — Live 3-turn thread (`?aep=11&q=...&mtid=DpEka-mUJomnhvcPwI6o6AE&mstk=...&csuir=1&udm=50`, Markdown table `table.nOQsj`, fenced Python block `.aiModeUiCodeBlock__Container`, inline citations `a.gQWhZ` / `a.PMDqCb`, RHS source cards `a.vIWmYe`).
  3. `dsx-aimode-step0-conversation-2026-12-18T01-51-55.json` — History-reopened 10-turn thread (`?udm=50&atvm=2&sxsrf=...&ved=...&mstk=...&mtid=5q_Xav3HNI-VhvcPoOiv4Ao&csuir=1&aep=26&q=...`, per-turn date `div.kwdzO`, 2 tables, direct HTTPS citation URLs).
- **Verified URL & DOM Ground-Truth Contracts:**
  - **Stable Thread ID Param:** `mtid` (`23`-char base64url token matching `div[data-session-thread-id]` and sidebar `button.qqMZif[data-thread-id]`).
  - **Volatile Params Stripped:** `sca_esv`, `sxsrf`, `ntc`, `cs`, `sa`, `ved`, `biw`, `bih`, `dpr`, `zs`, `aep`, `atvm`, `csuir`, `mstk`, `ei`, `oq`, `gs_lp`, `sclient`, `source`, `sourceid`, `prmd`, `ictx`, `hl`, `gl`, `ie`, `oe`, `uact`.
  - **Turn Selectors (Dual-Layout):** `[data-xid="aim-mars-turn-root"]` -> live turns wrap prompt (`span[jsname="y5v2y"]` / `h2.iMqumd`) + reply (`div.CKgc1d[data-scope-id="turn"]`) inside `div.tonYlb[jsname="RH7zg"]`, while history-reopened threads place both prompt (`span[jsname="y5v2y"]`, `div.kwdzO`) and reply (`div[data-container-id="main-col"][jsname="KFl8ub"]` + `[data-container-id="rhs-col"]`) directly inside `div.CKgc1d[data-scope-id="turn"]`.
  - **Streaming & Noise:** Active Stop button (`button[data-xid="ljhwxf"][aria-label="Stop"]:not(.Z3UdVc)`), `div.CKgc1d[data-scope-id="turn"]:not([data-complete="true"])`, `#goog-lr-2` live status; strip sr-only `[data-skip-highlighting]` (`[Highlight start]`/`[Highlight end]`) and `[aria-label="Feedback"]` survey regions.
  - **Sidebar Discovery Limitation:** History sidebar items (`button.qqMZif[data-thread-id]`) are SPA `<button>` elements without `<a href>`, so `discover()` stays scoped to the active thread (zero internal `AimThreadsService` RPC calls). Public share URLs were not generated in Step 0 (`share` button is an async dialog proxy `#shrproxy*`); `/ai/share/<id>` and `/aimode/share/<id>` path support included alongside `?udm=50`.

## Slice 5 Section 1 Audit — Permissions, Dynamic Registration & Classifier
- **Status:** FROZEN (Exit Gate 1 Passed).
- **Files Updated (+ Mirrored):** `manifest.json`, `content/platforms.js`, `background.js`, `popup.html`, `popup.js`.

## Slice 5 Section 2 Audit — DOM-Only googleAiMode Adapter
- **Status:** FROZEN (Exit Gate 2 Passed).
- **Files Updated (+ Mirrored):** `content/adapters.js`, `content/main.js`.
- **Verified Capabilities:**
  - Dormancy & SPA Gate: 0 UI nodes and 0 `MutationObserver`s on regular Google Search (`?q=...`, `?udm=2`), with automatic mount/teardown across `pushState` / `replaceState` / `popstate` transitions to/from `?udm=50`.
  - Dual-Layout Turn Extraction: Extracts both fresh live turns (`div.tonYlb[jsname="RH7zg"]`) and history-reopened turns (`div.CKgc1d[data-scope-id="turn"]` with `div.kwdzO` dates), preserving Markdown headings, pipe tables (`table.nOQsj`), fenced code blocks (`.aiModeUiCodeBlock__Container` + `.GlO4G` language), and `[Widget omitted: ...]` placeholders.
  - Zero-Fetch Client-Only Citation Unwrapping: Unwraps `/url?q=...` and `/goto?url=...` locally via `URLSearchParams`, rejects `javascript:` / `data:` / internal Shopping `ibp=oshop` links, and deduplicates per turn.
  - Streaming Stability, Abort, `AUTH` & `CHALLENGE` Gates: Bounded multi-poll stability check (`capture.complete = false` + truncation warning on timeout), `AbortSignal` / `Cancel` support, `AUTH` on Google sign-out, and non-retryable `CHALLENGE` on `/sorry/` / CAPTCHA.

## Slice 5 Section 3 - v2.1.1 Release Packaging & Tag Closure
- **Release Version:** `2.1.1` (`package.json`, `manifest.json`, `Doc-Stream-Exporter-v2.0.0-chrome-install/manifest.json`, `README.md`).
- **Final Verified Test Count:** `196/196` passing (`0` failed, `0` skipped).
- **Claude v2.1.0 Audit Backlog:** 100% closed (`F-01`, `F-05` `<=132`-char CWS description + popup AI disclosure, `F-10`, `F-15`).

## v2.1.2 — Audit Remediation, Static Sequence Guard & Public Verification Dossiers
- Resolved P0 `N-01` comma-operator bugs in `content/normalize.js` (`normalizePlatform` & `defaultAuthorFor`).
- Wired `DSX.captureFullConversation()` to `DSX.getAdapter()` in `content/main.js` for Google Search AI Mode.
- Added zero-dependency `scripts/check-no-sequences.js` to `npm run check` and `tests/normalize.platform-labels.v211.test.js`.
- Published `docs/PLATFORM_DISCOVERIES.md`, `docs/VERIFICATION.md`, audited `README.md` (`N-02`–`N-06`), and upgraded `.github/workflows/ci.yml`.
- Live-verified: `200/200` tests passing (`0` failed, `0` skipped), `23`-entry runtime-only `dist/doc-stream-exporter.zip`.
