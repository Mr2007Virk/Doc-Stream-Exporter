# Doc Stream Exporter — Master AI Handoff Prompt

You are continuing development of **Doc-Stream-Exporter**. Work directly on the repository and current upgrade branch. Do not merely describe plans: inspect the current code, implement the next safe change, test it, and update this handoff as the project changes.

## 1. Repository and branch

- Repository: https://github.com/Mr2007Virk/Doc-Stream-Exporter
- Owner/account: `Mr2007Virk`
- Active implementation branch: `upgrade/archive-workflow`
- Open draft PR: #1 — https://github.com/Mr2007Virk/Doc-Stream-Exporter/pull/1
- Latest branch commit known at handoff preparation: `865f4eab60a3f25d39a03dae4642136cec22c011`
- GitHub connector account link: `link_6b0e82cbc6608191a97f10c6b30bc92a`
- Do all implementation on `upgrade/archive-workflow`. Do not merge PR #1, push to `main`, change branch protection/settings, or publish a release without the user's explicit instruction.

## 2. User's objective

Build a dependable Chrome extension that can collect complete ChatGPT and Gemini project conversations, including accessible attachments, into a structured project archive.

The user wants to:
1. Open ChatGPT/Gemini and navigate to the relevant project.
2. Open the extension from the Chrome toolbar.
3. Choose which sidebar area to explore.
4. Select a project folder or conversation group.
5. Select individual conversations and arrange the exact export order.
6. Open each selected conversation, capture rendered messages in order, collect accessible attachments, and preserve message/attachment relationships.
7. Export a structured ZIP as the primary format; optionally create one combined text document.

The user's chosen order is authoritative for export ordering. Preserve timestamps as metadata when available; do not sort the export by timestamp unless explicitly requested.

## 3. Critical UX correction from user testing

The current project picker is wrong: it flattens conversation links from the sidebar into one list. In the user's actual ChatGPT sidebar, the UI visibly distinguishes:
- Pinned
- Projects (project folders and conversations nested under them)
- Recents
- Potential other/custom sections

The user tested “Collect project conversations…” and saw pinned items plus roughly the latest 4–5 conversations, while conversations nested in the project area and other sidebar content were skipped or mixed. The user provided screenshots showing a Projects section with folders such as “Mega-doc-exporter”, “Philosophy work”, and “Archive Handoff Review”, plus nested conversations.

**Required new workflow:** first show a section navigator, not a flat conversation picker:
- Pinned
- Projects
- Recents
- Other recognised sidebar sections

When Projects is selected, show project folders separately. When a project folder is selected/opened, enumerate conversations belonging to that project. For Pinned/Recents/Other, show their own conversations. Let the user choose one or more items, arrange order, then start extraction.

Important: ChatGPT's sidebar is dynamic and may virtualize/scroll-load content. Do not assume currently rendered links represent all items. Scroll the relevant sidebar container carefully and harvest items without duplicates; restore its prior scroll position. Avoid including settings/navigation links. Do not assume a stable CSS class or DOM shape. Build robust semantic/ARIA/text-based detection and retain a clear “unclassified” section when confidence is low rather than silently misclassifying.

Projects may be represented as folder navigation rather than conversation URLs. Do not classify a folder as a conversation. Investigate the live DOM and current URL behavior before assuming a project folder route. If the extension cannot open a project folder reliably, make the UI instruct the user to open that folder manually and then click “Refresh conversations”; do not pretend automatic navigation works.

## 4. Existing implementation

Main source package is `doc-stream-exporter/`. The separate root folder `Doc-Stream-Exporter-v2.0.0-chrome-install/` is intended as the clean installable package, but it has not yet been synced with the newest source changes. Preserve this intentional two-folder layout; do not delete or consolidate either folder.

Relevant files:
- `doc-stream-exporter/manifest.json`: MV3 manifest; content scripts include shared.js, scanner, adapters, archive, exporter, ui, dialog, archive-ui, project.js, main.js.
- `doc-stream-exporter/content/project.js`: sidebar discovery, IndexedDB archive records, chrome.storage.local queue/resume state.
- `doc-stream-exporter/content/main.js`: toolbar panel bootstrap, single-conversation scan, project collection navigation/resume, ZIP generation.
- `doc-stream-exporter/content/ui.js`: floating panel, project picker, progress and result modals.
- `doc-stream-exporter/content/scanner.js`: visible DOM message extraction, scrolling/lazy-load scan, attachment discovery hook, completeness warnings.
- `doc-stream-exporter/content/exporter.js`, `shared.js`: existing export/ZIP/document helpers; inspect exact APIs before calling them.
- `doc-stream-exporter/tests/project.test.js`: current project discovery/order tests.
- `doc-stream-exporter/package.json`: `npm run check`, `npm test`, `npm run pack`.

### Existing project.js behavior
- `DSX.project.discover()` searches broad nav/aside/sidebar containers for same-origin ChatGPT `/c/<id>` or Gemini `/app/<id>` links.
- It deduplicates and returns a flat array with id/url/title/source/platform.
- It does not understand Pinned vs Projects vs Recents or project folder hierarchy.
- It has queue state in chrome.storage.local and stores conversation records in IndexedDB.
- Queue methods include begin/current/completeCurrent/failCurrent/finish/cancel.

### Existing UI behavior
- Panel action “Collect project conversations…” immediately calls discover() and opens a flat checkbox/reorder picker.
- Picker supports structured archive (default) or combined text.
- Project result modal asks the user to click Download.
- Replace the flat picker with section-first navigation. Keep user ordering and explicit download confirmation.

### Existing main.js behavior
- Starts queue, navigates selected URLs, scans rendered page, attempts attachment downloads, saves records, creates ZIP.
- It resumes by calling continueProjectCollection() at bootstrap.
- It currently has a 1.1-second fixed delay before scanning.
- It currently validates only the first selected URL before starting; validate all selected URLs before queue begin.
- On URL safety failure in continue, it records failure and advances.
- It may have SPA navigation/reload lifecycle gaps; verify resume behavior on both full page loads and SPA route changes.
- Verify progress modal closes on every path, including navigation and failures.
- Confirm helper APIs and return shapes before relying on them: DSX.downloadAttachment, DSX.makeZip, DSX.encodeUtf8, DSX.buildBody, DSX.sanitizeFilename, DSX.timestamp, DSX.scanner.deepScan, DSX.ui.progress.
- Do not claim attachment contents are captured until tested against actual accessible attachment types. Preserve failed/inaccessible file details in the report.

### Existing scanner behavior
- Extracts message-like DOM segments and scrolls the nearest scrollable ancestor.
- Uses a bounded scan loop (up to 800 steps) and capture warnings.
- It may have issues with virtualized ChatGPT history: old nodes may be removed as new ones appear. Verify that the map/order strategy preserves chronological DOM order when virtualization recycles nodes.
- Its current selector and message identity logic may miss message wrappers or duplicate nested content. Test with real ChatGPT/Gemini pages where possible.

## 5. Previously completed work and validation

Recent work on the branch includes:
- Project sidebar link discovery (flat, not section-aware).
- ChatGPT/Gemini conversation URL filtering and deduplication.
- Manual selection ordering and format choice.
- Persistent queue and IndexedDB records.
- Navigation/scan/attachment-attempt/ZIP pipeline.
- Project manifest, per-conversation JSON/text, collection report, optional combined text.
- Project picker/result modal.
- Initial tests for same-origin discovery, Gemini routes, dedupe, and manual ordering.
- Root README exists, but review and correct inaccurate layout wording later.

Historical CI run `47039344761` passed dependency audit, JS syntax, tests, and install-package build for an earlier commit. Later runs `47039449523` (push) and `47039457453` (PR) were in progress when last checked. **Do not treat historical CI as proof of current HEAD.** Fetch latest branch head and latest workflow runs before claiming current validation.

Earlier npm audit had one high-severity dependency issue; a subsequent audit passed. Re-run audit on current code before calling Stage 0 complete.

## 6. Known gaps — priority order

### P0 — required before calling project collection usable
1. Section-aware sidebar navigator (Pinned / Projects / Recents / Other).
2. Project-folder drill-down and refresh; distinguish folder links from conversation links.
3. Sidebar scrolling/virtualization support; complete discovery with deduplication and scroll restoration.
4. Validate every selected URL before beginning the queue.
5. Reliable page readiness and scan completeness; replace fixed 1.1-second delay with observable DOM stability/readiness plus a bounded fallback.
6. Verify navigation resume for full reload and SPA route transitions.
7. Verify exact helper APIs and attachment download behavior.
8. Add tests for section classification, nested project grouping, duplicate links across sections, queue resume/failure, and invalid URL rejection.

### P1 — correctness and data integrity
1. Verify scanner preserves complete message order under virtualized rendering.
2. Keep attachment-to-message references and downloaded file bytes reliably.
3. Handle large projects/large attachments without memory exhaustion; report skips.
4. Avoid stale IndexedDB records and ensure failed captures do not silently export old data.
5. Add recovery/cancel/retry and clear status/progress behavior.
6. Ensure manifest/report accurately distinguish complete, partial, failed, inaccessible, and not attempted.

### P2 — quality and usability
1. Toolbar-first activation and concise navigation UI.
2. Evidence/review UI should let users inspect what was captured and why a warning exists.
3. Improve confidence and capture diagnostics.
4. Add browser interaction tests and tests against supported real pages where feasible.
5. Regression tests for duplicate/missing content, long conversations, attachments, and interrupted collection.

### P3 — later intelligence improvements
- P1–P4 priority classification is currently transparent keyword/length heuristics, not semantic AI understanding.
- Personal knowledge extraction is too restrictive.
- Confidence scoring is superficial.
- Improve semantic classification only after project collection and foundational reliability are complete.

## 7. Engineering constraints

- Do not use or reintroduce the unofficial API conversation parser as the basis of project collection. User explicitly rejected API-parser work for this workflow. Use rendered page/sidebar DOM and browser-accessible attachments.
- No fake completeness: mark partial scans and unavailable attachments clearly.
- No silent misclassification. Keep “Other/unclassified” as a fallback.
- Do not invent ChatGPT DOM selectors or route formats; inspect actual markup or make resilient fallbacks.
- Keep the current source/install folder layout intact.
- Do not create repeated ZIPs/releases for every small change. The user asked for a ZIP to test, but wants the final/meaningful package only after the upgrade is materially complete.
- Do not merge PR #1 or alter main/branch settings.
- Keep explanations concise and beginner-friendly. Focus on the highest-priority blocker and concrete actions.

## 8. Working method for the next AI

1. Fetch current branch head, compare it with the known SHA above, and inspect latest CI runs.
2. Fetch current source files before editing; do not rely only on this handoff if code has changed.
3. Start with P0 section-aware navigation. Implement tests alongside code.
4. Run `npm ci`, `npm audit`, `npm run check`, `npm test`, and `npm run pack` in the source package. Fix failures; do not report success without output.
5. Inspect the generated package and verify it contains the intended files. Do not sync the install folder until source is stable.
6. Update this master handoff file after each substantial milestone with actual commit SHA, tests run/results, completed work, remaining work, and known limitations.
7. Continue implementation rather than ending with a plan/status message.

## 9. Current status snapshot (2026-12-03)

- Current feature stage: project collection pipeline exists but sidebar discovery is flat and therefore does not meet the user's tested workflow.
- Section-aware navigator: **not implemented**.
- Project-folder drill-down: **not implemented**.
- Complete sidebar virtualized discovery: **not implemented/verified**.
- Rendered conversation scan: **implemented but real-page completeness not verified**.
- Attachment download: **attempted in code; helper/API and real file preservation not yet verified**.
- Structured ZIP generation: **implemented in code; real-world archive integrity not yet verified**.
- Current HEAD at snapshot: `865f4eab60a3f25d39a03dae4642136cec22c011` (verify before using).
- Latest CI for that HEAD: run IDs `47039449523` and `47039457453`; fetch current final statuses.
- Release/install package sync: **not completed**.
- PR #1: open draft, unmerged.

## 10. Definition of done

Do not call the upgrade complete until:
- The sidebar navigator correctly separates Pinned, Projects, Recents, and Other on the user's ChatGPT layout.
- Selecting a project folder shows its own conversations without mixing in pinned/recents.
- Discovery can reach items beyond the initially visible sidebar viewport.
- User can select and order conversations.
- Each selected conversation is opened and scanned; content order and partial-capture warnings are trustworthy.
- Accessible attachments are actually downloaded and linked to source conversations/messages; failures are reported.
- Interrupted collection can resume without stale/duplicate records.
- A structured ZIP opens successfully and contains correct manifest, per-conversation data, attachments, and report.
- Current CI is green on the latest branch HEAD.
- Installable extension package is synced and independently verified.
- A final master handoff accurately describes the delivered build and remaining known limits.

**First action:** inspect latest code and CI, then implement the section-first sidebar navigator and tests.

---

## 11. Work added after the 2026-12-03 snapshot

### Section-first sidebar navigation — initial implementation
Commits:
- `a1b324fd513736bf54741b591685e9d21889ad0d` — added `discoverSections()` to group sidebar conversation links into Pinned, Projects, Recents, and Other / unclassified using nearby semantic labels/ARIA/test-id/heading hints.
- `aac99b85a2f648179cf310dff515c5b22b49ada2` — added section-selection UI.
- `32e90b1ad65a4ecd54e34192f543e2fb41b3ab08` — connected the main panel action to section-first navigation.
- `1158a8c1621fc0963524de1fd180d5a3d09360d7` — added a unit test for section grouping.

Current branch HEAD at this update: `1158a8c1621fc0963524de1fd180d5a3d09360d7` (verify before use).

**Important limitations:** this is an initial semantic grouping implementation, not a verified solution against the user's live ChatGPT DOM. It groups conversation URLs already present in the sidebar; it does not yet discover project folder nodes as separate selectable entities, drill into a project folder, or scroll/harvest virtualized sidebar content. It may classify nested links incorrectly if the live sidebar does not expose useful headings/ARIA/test IDs. The next AI must not report the entire section-navigation requirement complete.

A new CI push run was queued for this HEAD:
- Run ID: `47044640705`
- At handoff update time: job `check` was in progress; tests/build not yet completed.
- Poll it before reporting validation. A pull-request run had not yet appeared in the workflow-run lookup.

### Remaining immediate work
1. Poll run `47044640705`; fix any test/syntax/audit/package failures.
2. Inspect and improve section classification against real ChatGPT sidebar markup. Add DOM fixtures reflecting the screenshot layout.
3. Implement separate project-folder discovery and drill-down, or a truthful manual-open-and-refresh flow if stable automatic project navigation cannot be supported.
4. Implement sidebar scroll harvesting with deduplication and scroll restoration.
5. Validate every selected conversation URL before `DSX.project.begin()`.
6. Replace the fixed 1.1-second page wait with observable page readiness/stability and bounded fallback.
7. Verify helper API contracts and attachment bytes before calling archive capture complete.
8. Keep this handoff current with actual commits and test results.


---

## 12. Follow-up repair work (2026-12-03)

CI run `47044640705` on commit `1158a8c1621fc0963524de1fd180d5a3d09360d7` failed at JavaScript syntax checking. Job log identified a literal backslash-n sequence accidentally inserted in `content/ui.js` after the selected-count callback. Dependency install and `npm audit --audit-level=high` passed; audit reported 0 vulnerabilities. Tests and package build were skipped because syntax checking failed.

Repairs committed after inspecting the actual source and CI log:
- `a286f692d651600dcdf9af240299121da2dc4cb6` — removed the malformed duplicate section-picker function and fixed the accidental literal newline in `content/ui.js`. The existing project picker already supports a section list; the main panel already passes the groups to it. This avoids a second unnecessary picker.
- `7a826d8d1d6996c662e431af949f30d64a780185` — corrected over-escaped whitespace/word-boundary/domain regexes in the new section classification code.
- `3543182ba3deaeb2db67653d248ebf66356f5581` — added the `label` field expected by the UI while retaining `name` for tests/callers.
- `68b4e2eb0669c260ab3a4b02e68e773bc2139c6d` — refresh export-order preview when checkboxes change.

Current known branch HEAD after these repairs: `68b4e2eb0669c260ab3a4b02e68e773bc2139c6d`. Verify current HEAD before continuing.

**Validation state:** the syntax fix has not yet been confirmed by a new CI run at the latest HEAD. The old failed run is not proof of the repaired code. Trigger/poll CI and inspect logs.

**Remaining immediate issues:**
- The current section picker displays section groups and allows selection/order, but project folders are still not separately discovered as folder objects.
- Section grouping is heuristic and has not been validated against the user's live ChatGPT DOM.
- Sidebar scrolling/virtualized discovery remains unimplemented.
- Add tests for UI section-group integration and selection-order preview, not just grouping.


---

## 13. Async sidebar harvesting and picker integration (2026-12-03)

Additional commits after the prior snapshot:
- `340d159324d993a5a45316d6cd9db5962eb23047` — changed sidebar discovery to scroll candidate sidebar containers, harvest conversation links at each position, deduplicate by URL, and restore the original scroll position. Bounded at 160 scroll steps per root with short waits.
- `45dfffa4e8bcd713567752fa9e5d5cc0537e57b0` — made the compatibility `discover()` wrapper await the asynchronous section scan and corrected the Gemini hostname regex.
- `5b26f474d96ce92d938f0ac6726de87ee217c699` — wired the main panel's project action to await discovery and pass the section groups to the existing multi-section project picker. Removed the unnecessary second-picker assumption; the existing picker already renders sections, conversations, selection, and manual order.
- `f054972ccab58cfeb36e8956f2aaabec0d7267f2` — updated discovery tests for asynchronous scanning.

Current branch HEAD after these code commits: `f054972ccab58cfeb36e8956f2aaabec0d7267f2` (verify before continuing).

### Current implementation state
- Sidebar discovery now attempts to scroll the largest scrollable container inside each candidate sidebar root, harvesting conversation links at each step, deduplicating by URL, and restoring the previous scroll position.
- Main panel awaits this scan before opening the existing section-aware selection/reorder UI.
- The selection picker expects `label`, `conversations`; discovered groups now provide both `name` and `label`.
- Checkbox changes update the manual export-order preview.

### Important limitations still present
- Scroll harvesting is heuristic. It chooses the largest scrollable descendant/root and is not yet proven against the user's live sidebar. It does not explicitly detect multiple independently scrollable subpanels or load-more buttons.
- Folder entities are still not discovered separately. Project folder drill-down remains incomplete; the current Projects section contains conversation links that are present in the rendered sidebar, potentially only those from expanded folders.
- Section classification remains heuristic and needs DOM fixtures plus live validation.
- The project picker callback and async discovery must be verified by CI; do not infer green tests from source inspection alone.
- The scanner's conversation-page completeness and attachment capture remain separate outstanding verification items.


### CI follow-up: asynchronous discovery test failure and repair
Run `47053690412` for commit `d642a96177b8877bb098cd5274b1034e143d33c5`:
- Dependency audit: passed, 0 vulnerabilities.
- JavaScript syntax: passed.
- Tests: 25 passed, 1 failed.
- Failure: Gemini discovery test called the now-asynchronous compatibility `discover()` without awaiting it; the compatibility wrapper also still had its old synchronous implementation.
- Package build: skipped because tests failed.

Repairs:
- `bd4bcbabb7ccd6debf964031e2b2dbf24e8d7d7f` — made `P.discover()` await `discoverSections()`.
- `52d9deb12b8db030e9e1a6ca86e2ea1fcacc7503` — updated the Gemini test to await discovery.

Latest known code commit: `52d9deb12b8db030e9e1a6ca86e2ea1fcacc7503`. CI must be checked again; no green result is yet confirmed for this fix.


### Latest follow-up
- `14c7e4a697e16bcc076ffafd43fb11acf85b0779` — improved fallback section-heading detection by checking preceding siblings at each ancestor level, which better handles nested sidebar markup.
- Current latest code commit at this note: `14c7e4a697e16bcc076ffafd43fb11acf85b0779`.
- CI run `47054014206` (for the prior repair/doc snapshot) passed audit and syntax; tests were still running at last check.
- CI run `47054052195` (for the latest code commit) was queued/in progress; no final result confirmed.


---

## 14. Verified CI and next reliability fixes (2026-12-03)

### CI result confirmed
- Workflow run `47054052195` for commit `14c7e4a697e16bcc076ffafd43fb11acf85b0779` completed successfully.
- All steps passed: dependency install, dependency audit, JavaScript syntax check, automated tests, and install-package build.
- This is the first confirmed green run after the asynchronous sidebar discovery changes. It validates that commit, not subsequent commits.

### Additional code change after that green run
- `92d5d6db635169d0066102455e6f00fb3522ff9c` — project collection now validates **every selected conversation URL** before creating/clearing queue state. Previously only the first URL was checked after queue creation, which could leave a bad queue behind.
- Replaced the fixed 1.1-second delay before each conversation scan with `waitForConversationReady()`: waits for the main content area and message nodes to become stable, with a 20-second bound and a text-content fallback. This is a heuristic readiness gate, not proof that the entire conversation has loaded; the scanner still performs its own top-to-bottom lazy-load scan.
- CI has not yet been confirmed for this commit. Fetch and poll the workflow run before claiming it is green.

### Source API contract inspection
Verified from current source:
- `DSX.makeZip`, `DSX.encodeUtf8`, `DSX.sanitizeFilename`, and `DSX.timestamp` are defined in `shared.js`.
- `DSX.buildBody` and ZIP helpers are in the shared helper module; verify exact implementation before changing archive assembly.
- `DSX.scanner.deepScan(root, hooks)` returns `{segments, attachments, capture}`; its `onStep(root)` hook is used to discover attachment candidates, and `onProgress` reports counts.
- `DSX.ui.progress()` is used with `update()` and `close()`.
- `DSX.downloadAttachment(source)` is referenced by both existing exporter and project collection, but its exact implementation/return shape still needs direct inspection before declaring attachment bytes reliable.

### Known functional caveats
- Current sidebar discovery is still conversation-link discovery grouped into Pinned / Projects / Recents / Other; it does not yet enumerate project folders as selectable entities.
- The sidebar scroll collector chooses the largest scrollable candidate per sidebar root. This may miss nested independent scrollers or content loaded by controls rather than scrolling.
- Section classification is heuristic. The synthetic test fixture passes in CI, but it is not equivalent to testing the actual ChatGPT DOM in the user's browser.
- The picker supports section selection, conversation checkboxes, select-all/clear-section, manual ordering, and structured/combined output.
- The scanner records warnings for missing IDs/timestamps, unlinked attachments, stalled scroll, and scan limit. Real-world ordering/completeness under ChatGPT virtualization remains unverified.

### Immediate next tasks
1. Poll CI for `92d5d6db635169d0066102455e6f00fb3522ff9c`.
2. Inspect `DSX.downloadAttachment` implementation and attachment URL/bytes normalization; add tests for success, auth/permission failure, unsupported URL, and binary preservation.
3. Fix archive integrity: verify attachment data types (Uint8Array/ArrayBuffer/Blob), avoid undefined size reads, ensure unique safe attachment paths, and report downloaded/skipped/failed counts separately.
4. Add tests for pre-validating all selected URLs (extract the pure validation helper if needed), readiness timeout/stability behavior, and queue state not being mutated on invalid selection.
5. Implement an honest project-folder workflow. Do not pretend folders are conversation links. If stable automatic folder activation cannot be derived from actual markup, provide a clear user-assisted “open folder in sidebar, then refresh discovery” route and test it.
6. Add folder-shaped DOM fixtures based on actual observed markup when available. Keep folder discovery confidence-aware and preserve an unclassified fallback.
7. Keep the master handoff updated after each substantial change with actual commits and test results.

### User verification protocol
The user has explicitly authorised continuing implementation independently. Ask the user to perform official browser verification only when the next unresolved requirement cannot be validated from code/CI alone (especially real ChatGPT sidebar grouping, project-folder expansion, navigation/resume, and attachment access). At that point:
- Provide one installable ZIP built from the current source and checked by CI.
- Give concise exact installation/test steps and a short checklist of observations to report.
- Ask the user to run the extension on their actual ChatGPT project and report what appears/misses.
- After receiving results, update the code and this handoff document with what the official run proved and what remains.
- Do not ask for verification prematurely while code-only checks remain possible.



### Further reliability changes
- `92d5d6db635169d0066102455e6f00fb3522ff9c` — validate all selected conversation URLs before queue creation and replace the fixed 1.1-second pause with a bounded page-readiness/stability check.
- `8ab2f2b5b74335981d22b95a42d0aab5e208eda7` — normalize attachment downloader output into a `Uint8Array` before storing it, accepting `Uint8Array`, `ArrayBuffer`, typed-array views, and `Blob`; unsupported byte shapes become explicit attachment failures instead of corrupt archive entries.
- Both changes are unverified by CI as of this handoff update. Poll the latest workflow run for `8ab2f2b5b74335981d22b95a42d0aab5e208eda7`.

**Remaining project-folder work:** the screenshot indicates folders are separate sidebar controls, not conversation URLs. Current discovery still only enumerates conversation URLs. The next implementation should detect project folder controls as a separate object type, show them in the Projects section, and support a user-initiated open/drill-down followed by refreshed conversation discovery. Do not mistake folder controls for conversation URLs or silently claim folder support is complete.

**Attachment limitations:** generic DOM attachment discovery and `DSX.downloadAttachment` are now inspected. DOM URLs are fetched in the page with same-origin credentials where appropriate; cross-origin requests may fall back to the background fetch worker. Real browser permissions, expiring links, and authenticated file behavior still require the user's official browser test. The archive should retain per-file errors when download fails.


---

## 15. Separate project-folder discovery and open action (2026-12-03)

### Implementation commits
- `885775ecf4026b2f3b4952220793088704adda6c` — added conservative project-folder control discovery, represented as `kind: 'project-folder'` with a live DOM element reference. Folder controls are separate from conversation links.
- `8a7f0e83b4243b2d2a823b9a7d27001d22733be5` — added a folder list to the Projects section in the picker, with a distinct **Open folder** action. The picker closes before the sidebar control is activated; it then refreshes discovery and reopens the picker.
- `c0416ba28917afa40ded0333a1f11d4c988d4151` — wired the main project collection flow to the folder-open callback.
- `f93563489620fa3603666f4cf920b13236033781` — added tests for separate folder discovery and folder click/refresh behavior.

### Current behavior intended
1. Discover conversation links grouped by Pinned / Projects / Recents / Other.
2. Separately discover likely folder controls in the sidebar (button/role=button/project-labelled controls or controls with a folder-like SVG).
3. Display folder controls under the Projects section, not as exportable conversations.
4. User explicitly chooses **Open folder**.
5. The extension clicks that visible sidebar control, waits briefly, rescans the sidebar, and reopens the picker with the newly visible conversation links.
6. User then selects conversations and sets the export order.

### CI
- Push workflow run `47058010509` for commit `f93563489620fa3603666f4cf920b13236033781` was queued when this note was written.
- No result is confirmed yet. Poll the run and fix failures before treating this feature as validated.

### Known risks / limitations
- Folder-control recognition is heuristic and deliberately conservative; ChatGPT may use a different DOM/accessibility representation. The user's actual UI still requires browser verification.
- Folder click currently waits 350 ms before rescanning. If ChatGPT uses delayed animations/network loading, discovery may need a bounded wait for DOM change instead.
- If a folder button is nested in a clickable menu/overflow control, the candidate filter may miss it or identify an adjacent control. Verify against the live sidebar.
- The current folder detection is attached to the Projects group. If ChatGPT's project section heading/DOM is not recognised, the folder controls may not appear.
- The project folder's conversation list may be virtualized; scroll harvesting runs on sidebar roots, but it may not scan a separate folder conversation pane outside the root. Revisit after official test.
- The picker stores DOM element references only for the current page session; this is intentional and not persisted.

### Official browser verification gate
Once the current code passes CI, prepare a ZIP from the clean installable extension folder and verify package contents. Then ask the user to:
- Load it via Chrome Extensions → Developer mode → Load unpacked (after extracting ZIP).
- Open ChatGPT and click the extension toolbar icon.
- Click **Collect project conversations…**.
- Inspect whether Pinned, Projects, Recents and Other appear accurately.
- Under Projects, check whether folder names appear separately; open one and confirm its conversations populate.
- Report missing folders, duplicate conversations, incorrect section assignments, and whether the selection/order UI remains responsive.
- Test one short conversation export with a visible attachment and confirm both text and file appear in the ZIP.
Record observations and update this handoff after the user reports them.

Do not claim browser verification before the user performs this run. Do not generate a test ZIP until the latest CI is green and the installable package has been rebuilt from the exact verified source.

### CI result for folder-discovery implementation
- Run `47058010509` for code commit `f93563489620fa3603666f4cf920b13236033781` completed successfully.
- Dependency installation: passed.
- Dependency audit: passed.
- JavaScript syntax: passed.
- Automated tests: passed, including the new project-folder discovery and folder-open refresh tests.
- Install-package build: passed.
- This confirms code-level tests and packaging only. It does not confirm the real ChatGPT DOM exposes folder controls matching the heuristic selectors.
- The handoff documentation update itself was committed as `238e268bf66943be98098b57a7f7e3071b323114`.


---

## 16. Folder discovery hardening follow-up (2026-12-03)

### Changes
- fbbc0ec176c28986b63367fa15db5b390b582204 — fixed folder accessible-label whitespace normalisation. The previous regular expression matched a literal backslash sequence rather than whitespace, so labels with repeated spaces could remain untidy.
- b4e95e80770bf407beed85ee5afca5661b328652 — added a regression test for normalising whitespace in project folder accessible names.
- 3cc6fc55e5e4126e06d8178dbe23b313bbc90e4b — changed folder opening to observe sidebar mutations and wait for the sidebar to update before rescanning.
- 50f3a13baa1639d0af20cb278184f2f049564d57 — debounced mutation observation so the picker refreshes shortly after the sidebar settles rather than always waiting the full timeout.

### Verification status
- The previous folder implementation passed CI in run 47058010509.
- The new whitespace and mutation-wait changes are later commits. A workflow-run lookup for latest commit 50f3a13baa1639d0af20cb278184f2f049564d57 returned no push run at the time of this note. Do not treat these follow-up changes as CI-verified until a run is found or triggered and passes.
- The folder-open unit test currently verifies that the control is clicked and discovery returns groups. It does not yet simulate asynchronous sidebar contents being inserted after the click; add a mutation-driven test if this becomes flaky or the DOM contract is adjusted.

### Next engineering tasks
1. Determine why a push workflow run is not being returned for the latest commit; inspect workflow triggers and PR checks rather than assuming no workflow is needed.
2. Add a deterministic test where clicking a folder causes a conversation link to be inserted into the sidebar, then assert refreshed discovery includes it.
3. Add robust deduplication for folder controls using stable attributes/element identity rather than only visible label; avoid collapsing two distinct folders with the same title.
4. Improve section classification when project folder rows are nested under a generic Projects panel but conversation links appear in a separate pane.
5. Verify the actual manifest permissions and clean install package sync after the code is stable.
6. Keep official user browser verification as the next external validation gate; provide ZIP only after current source CI and package build pass.


---

## 17. CI confirmation and folder regression coverage (2026-12-03)

### Confirmed CI result
- Push workflow run **47058600921** (run number 184), associated with documentation snapshot commit `db6dceedd50d3686a9e7a88737b85e7b99da34f5`, completed with conclusion **success**.
- Job `check` completed successfully. Confirmed steps: dependency installation, dependency audit, JavaScript syntax check, automated tests, and install-package build.
- This resolves the earlier uncertainty recorded in Section 16 for the documentation snapshot commit. The run is a real completed GitHub Actions result, not an inference from source.
- The current branch's fetched `content/project.js` and `tests/project.test.js` include the mutation-driven folder-open test and same-title/different-project-ID test. The previous Section 16 checklist was stale on those two items by the time of this snapshot.
- This confirms automated code checks and the workflow's package-build step for the run's checked-out commit. It does not prove the live ChatGPT sidebar markup or real attachment access.

### Current code details inspected
- Folder discovery uses available stable attributes (`data-project-id`, `data-projectid`, `data-id`, `data-testid`, `aria-controls`, and `href`) before falling back to the normalized label.
- Folder opening observes mutations on the containing sidebar, waits for a quiet period (bounded by a hard timeout), disconnects the observer, and then reruns section discovery.
- Automated coverage now includes asynchronous insertion of a conversation link after a folder click and two same-labelled folders with distinct `data-project-id` values.
- Project collection validates all selected conversation URLs before creating queue state, waits for rendered conversation readiness, and normalizes downloader bytes from supported binary forms before archive storage. These flows still need targeted failure-path and live-browser validation.

### Remaining work — next priority
1. Inspect and test the exact attachment downloader implementation and message contract; current review has not yet located the implementation by the expected source path, so do not claim its network/auth behavior is proven.
2. Add focused tests for attachment byte preservation, unsupported/empty downloader responses, unique archive paths, and downloaded/failed reporting.
3. Exercise queue lifecycle and SPA/reload resume behavior with deterministic tests, including invalid input leaving existing queue state untouched.
4. Inspect install-package contents and permissions against the source tree; the CI build passed, but a separate source/package parity review is still required.
5. Keep live ChatGPT browser verification as the external gate for section classification, folder activation, conversation completeness, navigation/resume, and authenticated attachments.

### Workflow trigger note
- The latest lookup found a push-triggered run for the documentation snapshot commit. The earlier empty lookup for code commit `50f3a13baa1639d0af20cb278184f2f049564d57` therefore should not be interpreted as proof that CI is disabled; query both the exact head SHA and event, and verify the branch's current head before drawing conclusions.


---

## 18. Install-package parity repair (2026-12-03)

### Problem found
A direct comparison showed that the checked-in `Doc-Stream-Exporter-v2.0.0-chrome-install/` folder was stale:
- Its manifest omitted the archive-review and project-collection modules present in the authoritative source manifest.
- Its main bootstrap was the older single-conversation flow and did not contain the current project collection workflow.
- Therefore, the earlier CI package-build success did not prove that the checked-in install folder matched the source.

### Changes made
- `1d7227215067672ef82267586c9e1a425af8201c` — changed `doc-stream-exporter/scripts/pack.sh` so packaging first rebuilds the existing root install folder from the authoritative `doc-stream-exporter/` source, then creates the ZIP from that exact folder. The intentional two-folder root layout is preserved.
- Synced the install folder's manifest, shared/background/options files, README, and all content modules from the source. The final package sync commit in this sequence is `8a0d7cf74fa15de2f8f9ef8012025f95559c4a7e`.
- Verified exact blob-SHA parity between source and install-folder copies for `manifest.json`, `content/main.js`, `content/project.js`, `content/archive.js`, `content/archive-ui.js`, and `content/ui.js`. Each checked pair matched.

### Validation state
- Push run `47059932315` and PR run `47059938489` were both found for the synced branch head `8a0d7cf74fa15de2f8f9ef8012025f95559c4a7e`.
- At the time of this note, the push run had passed dependency installation, audit, and syntax checking; automated tests were still running and package build had not yet started. Do not mark this package repair CI-verified until the run completes successfully.
- The script rebuilds the install folder and creates a ZIP during CI. A further hardening step remains: make CI fail if running the sync produces tracked install-folder changes, so future drift cannot silently recur.

### Next
1. Confirm the push run completes tests and package build successfully.
2. Add a parity assertion to CI (or a dedicated check script) so the committed install folder is verified against source, rather than merely regenerated transiently during packaging.
3. Inspect the generated ZIP artifact/package contents and only then prepare the user's browser-test build.


### Package parity CI result and guard
- Push run **47059932315** (run 215) for source/package sync commit `8a0d7cf74fa15de2f8f9ef8012025f95559c4a7e` completed with conclusion **success**. Dependency install, audit, syntax, tests, and package build all passed.
- `9d3c071fe2c97c4dee2ccd8d6bf28608127477d2` — added a packaging guard: after regenerating the install folder, the script checks Git's working-tree status for that folder and fails if generated files differ from the committed package. This makes CI catch future source/package drift instead of silently accepting it.
- This guard has not yet been validated by CI; check the push run for commit `9d3c071fe2c97c4dee2ccd8d6bf28608127477d2` before relying on it.
- Local maintenance rule: after source changes, run `npm run pack` from `doc-stream-exporter/`. The script regenerates the root install folder; if files changed, it exits with a clear parity error so the regenerated files can be committed alongside the source changes. A clean checkout with matching source/package files should pass and produce the ZIP.


---

## 19. Attachment binary handling hardening (2026-12-03)

### Confirmed packaging guard
- Push workflow run **47060096246** (run 219) for commit `9d3c071fe2c97c4dee2ccd8d6bf28608127477d2` completed successfully.
- Dependency installation, dependency audit, JavaScript syntax, automated tests, and install-package build all passed. The source-to-install-folder drift guard is therefore CI-validated for that commit.

### Code changes
- `a524f3d7fbf4d9e9c4ac716017e8844ee0006677` — moved attachment byte normalization into shared helper `DSX.normalizeBinary()`, so it can be tested independently and used by the project archive workflow.
- `7c35b30b9ed4c69eeb1099016870026418a1a322` — changed project collection to use the shared normalizer instead of a private helper.
- `4c0e2ff059d6f4ad8e52389ef62ed83bc147b224` — added tests for Uint8Array, ArrayBuffer, typed-array/DataView offsets, Blob, empty files, missing/unsupported values, and attachment archive paths.
- `b0831bf8c2ffb7612818bd5fb8fc9802824d1941` — corrected the expected sanitized path in the new test.
- Install-folder copies of `shared.js` and `content/main.js` were synchronized in commits `58722e0c8aadb17ea3927564ae006c7462a3d107` and `afe9df17af191689569500e433b635c8474dbd2e`.

### Behavior and test boundaries
- Supported binary inputs are copied into a fresh Uint8Array; typed-array and DataView byte offsets are preserved rather than accidentally including unrelated bytes from the backing buffer.
- A valid zero-byte file is preserved as an empty file; missing or unsupported downloader payloads fail explicitly.
- Attachment paths are deterministic and include a one-based zero-padded sequence, preventing same-named attachments within one conversation from overwriting each other. Filename sanitization removes path separators and unsafe characters.
- The existing downloader contract remains `{bytes, mime}`; ChatGPT API download/authentication and signed-URL behavior have been inspected in source but still require live browser verification against current service behavior.

### CI status for attachment changes
- Push run **47060612760** and PR run **47060619099** were found for the synced head `afe9df17af191689569500e433b635c8474dbd2e`.
- At the time of this note, both were still in progress. Do not mark the attachment tests or package sync as CI-verified until the push run completes successfully.

### Next engineering tasks
1. Poll the push workflow and fix any failing test or parity issue.
2. Add queue lifecycle tests (invalid selection, begin, complete/fail progression, cancel, finish) using deterministic storage/IndexedDB test doubles where feasible.
3. Review SPA navigation and reload resume paths in the bootstrap; test that each route transition captures once and cannot duplicate/skip queue entries.
4. Inspect archive ZIP assembly for path validation and manifest/report consistency; then verify package contents from the CI artifact.
5. Only after CI remains green, prepare one browser-test ZIP and request the user's real ChatGPT sidebar/attachment observations.


### Attachment hardening CI result and queue tests
- Push run **47060612760** for synced attachment-hardening head `afe9df17af191689569500e433b635c8474dbd2e` completed successfully. Dependency install, audit, syntax, tests, and install-package build all passed.
- `62a54ecac916be344a6057dcb876eaa86cedfc4a` — added deterministic queue tests for failure progression, cancellation preserving queue records, and finish preserving export order. These tests use an isolated in-memory `chrome.storage.local` double; they do not exercise browser navigation or IndexedDB transactions.
- Push run **47060749996** and PR run **47060755761** were found for this queue-test commit. Both were still in progress when this note was written. Poll the push run before marking the new queue tests green.


---

## 20. Queue input and lifecycle safeguards (2026-12-03)

### Changes
- `05f6c135522213825e11e7919ada3b8293bf39a2` — hardened `DSX.project.begin()`:
  - rejects empty selections, malformed URLs, non-HTTPS URLs, credential-bearing URLs, duplicate conversation identities, and unsupported archive formats;
  - canonicalizes selected conversation identity to origin + pathname, so query-string variants cannot create duplicate queue entries;
  - completes all validation before clearing existing IndexedDB records, preventing invalid input from deleting an earlier archive.
- The queue now rejects completion when there is no pending active item, ignores failure progression for terminal/non-running queue state, and refuses to mark a queue complete while selected conversations remain pending.
- `1553d64b31efe4fc93fd7abeab4f707cc4270b0a` — added tests for duplicate URL rejection, insecure/malformed URL rejection, and refusing premature queue completion.
- `4899380f08c893e776c94597d32aff6729d4eca9` — synchronized the updated authoritative `content/project.js` into the checked-in Chrome install folder.

### Verification
- Previous queue-test push run `47060749996` and PR run `47060755761` both completed successfully, including audit, syntax, tests, and package build.
- The changes in this section are newer and are **not yet CI-verified**. Check the workflow runs for the current branch head before treating them as validated.
- The validation tests stub `clearRecords()` to prove invalid input fails before destructive cleanup. They do not yet exercise a real IndexedDB transaction or browser reload recovery.

### Remaining reliability work
1. Confirm CI for this commit sequence and verify source/install-folder blob parity.
2. Add queue persistence tests around IndexedDB read/write failures and the save-record/state-update boundary.
3. Add explicit queue-resume protection for a reload after a conversation record is saved but before queue progress is committed; avoid repeated network downloads where possible.
4. Review cancellation UX and ensure a cancelled queue cannot resume on page reload.
5. Inspect ZIP entry naming/manifest/report consistency and then decide when one browser-test package is justified.

Live ChatGPT sidebar markup, SPA navigation, and authenticated attachment access remain unverified until the official browser test.


---

## 21. Interrupted-queue recovery and safe pause (2026-12-03)

### Changes
- `6d00b67c229ba3a6505b7379c8e92cf7e092fcaa` — before navigating/scanning the active conversation, the collector checks IndexedDB for an already-saved record for that URL. If found, it advances the queue from that saved record instead of downloading and scanning the same conversation again.
- `d5bed8a6cf0d314e6de48a1bc0ca056b665ed0ae` — if the recovery lookup itself fails, the queue now pauses with an explicit warning rather than treating the conversation as a capture failure and silently advancing.
- `101227340a108334f3049a6996d1fd2678baac5f` and `9e0d72dec82b3d0cd9bbe4d0e597d06f8d416900` — synchronized the main bootstrap changes into the checked-in Chrome install folder.
- Source/install parity must be checked again after the final sync commit.

### Intended recovery behavior
The project queue stores conversation records in IndexedDB and its current index in `chrome.storage.local`. If the browser closes after the record write but before the queue index write, the next page load can now detect the saved record and advance without repeating the full scan/download. If IndexedDB cannot be read, the collector pauses rather than guessing whether the conversation was already captured.

### Verification boundaries
- This recovery path is new and has not yet been validated by CI or a real browser restart.
- Automated tests still do not simulate a real IndexedDB transaction interrupted between the record write and the queue-state write.
- A storage failure while committing queue progress remains a boundary requiring a dedicated failure-injection test; do not claim crash-proof exactly-once execution.
- Live SPA navigation and attachment download behavior still require official browser testing.

### Next
1. Poll the latest push workflow after the queue guards, recovery changes, and package sync.
2. Add focused tests for duplicate queue calls, storage-write failures, and recovery from an already-saved record.
3. Review ZIP paths and duplicate-entry protection.
4. Only prepare the one browser-test ZIP after current CI and source/install parity are confirmed.


---

## 22. ZIP archive path integrity (2026-12-03)

### Changes
- `d164f1b7acedc714a53a63db289fa10a159a547e` — ZIP writer now validates every entry before writing:
  - rejects absolute paths, backslashes, empty path segments, dot segments, and parent traversal;
  - rejects duplicate paths case-insensitively after Unicode NFC normalization;
  - rejects invalid entry data types and overlong UTF-8 paths;
  - rejects ZIP32 entry-count, archive-offset, and central-directory size overflow.
- `ad6d37b8ce78e04a2df319c571a12807342b5047` — added tests for duplicate paths, traversal/absolute/backslash paths, empty binary files, and invalid entry data.
- `37b50ea605a08c2d6e7527ddc235cd70efbecfea` — synchronized updated `shared.js` into the checked-in Chrome install folder.

### Verification
- Prior queue safeguards and recovery passed full workflow `47062230025` (dependency install, audit, syntax, tests, package build).
- ZIP path validation is newer than that run and is pending its own CI verification.
- This is archive-entry validation, not a full ZIP-reader interoperability test. A generated archive still needs inspection by a real ZIP reader and the final browser download test.

### Next
1. Check current CI for ZIP validation and package parity.
2. Add ZIP byte-level smoke tests (signature, central directory, UTF-8 names, CRC and entry contents) using a standard reader if available without adding unnecessary dependencies.
3. Verify manifest/report consistency when some attachments fail or records are missing.
4. Continue queue recovery failure-injection tests before producing the one browser-test package.


### ZIP byte-level smoke test added (2026-12-03)
- `454743aedacf52b345c003358d4d75862f929cd7` — added a deterministic ZIP structure test checking the local-file signature, central-directory signature, end-of-central-directory signature, entry count, and the standard CRC-32 test vector for `123456789`.
- This test is pending CI. It validates writer structure and CRC metadata, but it does not replace opening the resulting archive with an independent ZIP reader.


### CI failure and correction — ZIP validation (2026-12-03)
- Workflow `47068162874` failed at JavaScript syntax checking. The cause was a literal escaped newline accidentally inserted between the central-directory size calculation and its guard in `shared.js`; tests and package build were skipped.
- `aa5ae7c724c464f959f34d7a6d78583e16c274ef` fixes the source line break.
- `e8905b97d3e19f193e3ce0eb31f01e3504bd073b` syncs the corrected file into the install folder.
- The correction is pending a fresh CI run. The earlier workflow `47062230025` remains green for queue safeguards/recovery, but does not cover this ZIP change.


---

## 23. ZIP writer audit and correction (2026-12-03)

### Defects found after CI run 47068381333 passed
A manual source review found a correctness defect not covered by the previous tests: `makeZip()` built `normalizedEntries` and validated entry data, but the writer loop still iterated the original `entries`. This meant accepted ArrayBuffer and ArrayBuffer-view inputs could bypass the normalized representation and be mishandled by CRC/ZIP writing.

A second review found incomplete ZIP32 bounds enforcement and path validation that did not reliably reject single-backslash paths or Windows drive-prefixed paths.

### Changes committed
- `6e9de08c4a1c13b83abbc8be87d6ecc5071e8eba` — writer now consumes normalized entries and checks ZIP32 offset/central-directory/archive bounds.
- `506c75a0df966a895daa12dcd2c275531b3dcd57` — rejects backslash and drive-prefixed ZIP paths.
- `63ca513a61cdf374ee748c46c9338dca9079b5e0` — adds tests for ArrayBuffer/DataView ZIP entry data and Windows paths.
- `9488ef713ca118baaaecd4dcf9e4d82d8d772000` — syncs corrected shared.js into the checked-in Chrome install folder.

### Validation
- Run `47068381333` passed all eight steps before this audit correction.
- New test commit run `47069182137` was in progress when this handoff update was written.
- Package-sync run `47069207294` was queued.
- Do not claim the new changes are CI-verified until both relevant runs finish successfully.
- ZIP output has byte-level structural tests, but independent unzip interoperability and full real-browser export remain outstanding.

### Open engineering issues still not closed
- End-to-end ChatGPT sidebar discovery, section classification, project-folder drill-down, virtualized scroll harvesting, and refresh need real-page verification.
- Scanner completeness/order under virtualized history is not established.
- Attachment download behavior, authenticated access, message linkage, and large-file handling need tests.
- Queue persistence/recovery needs failure-injection coverage for IndexedDB and chrome.storage errors.
- Export manifest/report accuracy for partial scans, failed attachments, and stale records needs audit.
- Toolbar-first workflow and Chrome browser lifecycle need end-to-end verification.
- P1–P4 classification and personal-knowledge extraction remain transparent heuristics, not semantic analysis.

**Current rule:** passing CI validates the automated checks only. It does not establish that project collection works correctly on live ChatGPT/Gemini pages. Keep PR #1 draft and unmerged; do not alter main or branch protections.


---

## 24. Packaging guard and queue recovery hardening (2026-12-03)

### Packaging workflow failure analysis
- Run `47069182137`: dependency audit, syntax, and all 40 tests passed; package build failed.
- Run `47069207294`: all eight steps passed after package-folder synchronization.
- The previous pack script deleted and recreated the tracked installation folder before checking Git working-tree status. This made the parity check destructive and fragile.
- Commit `cc34d52dad9c20ab30c7c91b3b3c0b0d647815d6` changes packaging to build in a temporary directory, compare generated source with the checked-in install folder using `diff -qr`, and ZIP only after parity succeeds. It no longer deletes/recreates tracked files during CI.

### Queue recovery defect found
Manual review found a failure window: IndexedDB could successfully save a conversation, then Chrome storage could fail while advancing queue state. The old catch path could mark that conversation failed and advance, leaving a valid saved record excluded from export.

- Commit `d51f43fbe3639527020f3399582091983d2ca78a` checks IndexedDB for the pending conversation before marking it failed. If a saved record exists, it retries queue completion. If saved state cannot be verified or queue state cannot be advanced, it pauses rather than skipping.
- Commit `a4438af13108e396cb2806f040bc34a275ccd8b4` syncs the change into the checked-in install folder.

### Validation pending
- Run `47069207294` passed package parity before the non-destructive packaging change.
- Commits `cc34d52...`, `d51f43f...`, and `a4438af...` require their own CI runs.
- Add automated failure-injection coverage for IndexedDB success followed by Chrome storage failure; this behavior is currently code-reviewed but not yet directly unit-tested.
- Continue auditing export completeness, scanner behavior, and the legacy parser/API surface against the explicit rendered-page capture requirement.


---

## 25. Enforce rendered-page-only conversation capture (2026-12-03)

The user explicitly ruled out an API-based conversation parser. A source audit found that `content/adapters.js` still contained a legacy ChatGPT `/backend-api/conversation/<id>` parser and `fetchConversation()` method, even though the project collection flow was using the rendered-page scanner.

- Removed the legacy conversation JSON parser and fetch method from the ChatGPT adapter: `0bd0a9070a9b86db09b26b2f4f717e289363bfdf`.
- Replaced parser-specific tests with assertions that the ChatGPT adapter exposes no conversation parser/fetch method while retaining its attachment download helper: `6558b34f6b6df0620c8d18e73ac949d3d75e7961`.
- Synced the adapter into the install folder: `a19cd3c8cf1a503b819df2d460c9af812dcb4f77`.

This change removes the legacy API-based conversation parser. ChatGPT attachment download code still uses authenticated file-download endpoints when needed; conversation text capture remains rendered-page/DOM based.

### Queue persistence refinement
- `22b466aa85adef1c6bd9b6da7e971b335c1f6980` now builds a separate next-state snapshot and persists it before mutating the caller's in-memory queue state.
- `9c5f89e98156f399b82e1d5d67f1bf670e6341f0` adds failure-injection coverage for Chrome storage failure after IndexedDB save.
- `f008e49538195c68fdde80ead650d3f0e1c5a88f` syncs the queue change into the install folder.

### Validation runs
- `47070649517` passed all eight checks after the non-destructive package-script change.
- `47070800603` and `47070839245` passed all eight checks after queue-recovery source/package sync.
- `47070779393` failed because it tested the source main.js change before the install-folder sync commit; the subsequent synchronized run passed.
- Runs `47070905538`, `47070938377`, `47070964496`, `47071118267`, `47071142486`, and `47071162660` need final status polling. Do not report them as passed until confirmed.


---

## 26. Project export completeness and archive-analysis output (2026-12-03)

- `b70cced09c37693f2502f9818630acce940ea5cd` adds a pre-export integrity check: every conversation marked complete in queue state must have a matching IndexedDB record. If records are missing, export stops with the affected titles rather than silently omitting them.
- The project manifest now records verified completed/failed counts and derives failed-conversation details from the queue's conversation entries rather than relying only on a secondary error list.
- The project ZIP now includes `archive-analysis.json`, containing per-conversation P1-P4 heuristic classifications and separate user-authored personal-knowledge candidates. The output explicitly labels the method as keyword heuristics, not semantic AI, and requests review.
- `50ccd45073bc467c59559b4ab5e8d2f47be7c740` syncs main.js into the install folder.

### Validation
- The 40-test suite passed before the latest project.js and adapters.js changes.
- The queue failure-injection test, parser removal, project export integrity check, and archive-analysis addition require CI confirmation.
- Latest known pending runs include `47071118267`, `47071142486`, `47071162660`; newer commits `22b466a...`, `9c5f89e...`, `f008e49...`, `0bd0a90...`, `6558b34...`, `a19cd3c...`, `b70cced...`, and `50ccd45...` trigger or supersede checks. Poll the newest relevant runs.


---

## 27. Queue transitions made persistence-safe (2026-12-03)

Further queue review found that `failCurrent()`, `finish()`, and `cancel()` mutated the caller's state object before Chrome storage confirmed persistence. A storage write failure could therefore leave in-memory state appearing advanced or terminal when durable state was not.

- `8c256070844fb058a4c10400df9fd78f6ff2fcca` now creates and persists next-state snapshots before mutating caller state for failure, finish, and cancellation transitions.
- `9f67b5e51e2c35e0676502e8a7a05f67fc039478` syncs the source into the install package.
- `c1f9d53c8ff453b6d2ad1078acc5c0466ef862ed` adds failure-injection coverage for a rejected storage write during `failCurrent()`.
- These changes require CI confirmation. Keep the queue paused on uncertain persistence; do not advance or silently mark data complete.


---

## 28. ZIP round-trip test added (2026-12-03)

- `b748dffa203b4cd04a1e10f2ce69b37a98673f7f` adds a test-side structural reader that walks the central directory and local headers, checks offsets, UTF-8 filenames, store method, compressed/uncompressed lengths, CRC32, and exact payload bytes for text, Unicode nested paths, and an empty attachment.
- This improves ZIP validation beyond checking only record signatures. It is still a test-side reader, not an independent third-party unzip implementation.
- CI for this test commit is pending.


---

## 29. Latest CI confirmation (2026-12-03)

- Run `47071744898` passed all eight steps after the ZIP round-trip test commit.
- Run `47071779864` passed all eight steps at the latest documented head, including dependency audit, syntax, tests, and package build.
- The latest test log reports **43 passed, 0 failed, 0 skipped**.
- This confirms automated checks and the checked-in source/install-package parity at that head. It does not prove live ChatGPT sidebar, long-conversation, or authenticated attachment behavior.
- PR #1 remains open, draft, unmerged, and mergeable. Do not merge as part of this work stage.


---

## 30. Classification score wording corrected (2026-12-03)

The archive classifier previously exposed a numeric heuristic value as `confidence`. That wording could be mistaken for a calibrated probability or validated model confidence. The score is only a deterministic heuristic based on text length and keyword signals.

- `45ef4f2edad3e1d9a4482afb9eccec03a60b32bd` renames output fields to `heuristicScore`.
- `6a370ea33a05345d75192135753d3ff53bd8ec6a` changes the review UI label to “Heuristic score”.
- `df79798a8ccee2ee10736cae058448e453882f1e` updates the test to assert the old confidence field is absent.
- `ea0dffb4273542c9020c8cd6409b82386a0b8f1f` and `e9b4cca64e5f414d9eaf1483d10b1add16f28e20` sync the source files into the install folder.
- CI pending for these changes.


---

## 31. Heuristic score correction verified (2026-12-03)

- Latest run `47072146725` passed all eight workflow steps after the score-field and UI wording changes were synchronized.
- Test log: **43 passed, 0 failed, 0 skipped**.
- Earlier failures in this sequence were expected intermediate commits: one ran before the test update, and two ran before the install-folder synchronization. The latest synchronized head is green.


---

## 32. Nested conversation scroller detection (2026-12-03)

A scanner review identified a live-layout risk: `scanPage()` passes the `main` element, but the actual scrollable message history can be a nested descendant rather than an ancestor of `main`. The previous scanner only searched upward and could therefore scroll the page instead of the conversation history.

- `a8f35a00d8f96f9b8fcb97cacd4fce68bdb72bd0` updates `findScrollableAncestor()` to prefer nested scrollable elements containing message wrappers, then fall back to scrollable ancestors/document.
- `1526250f24930f0d33091840deec9ac70fd380e2` adds a regression test for a nested history scroller.
- `7f2886b6b66ecc65ca369651ee16f81f97fede21` syncs scanner.js into the install folder.
- Live ChatGPT and Gemini scroller markup still requires browser validation; this test covers the nested-container case only.


---

## 33. Incomplete scans now pause the project queue (2026-12-03)

A further end-to-end logic review found a serious false-completion path: `deepScan()` already reports whether it reached the bottom of a conversation, but project collection did not check `scan.capture.complete` before downloading attachments and calling `completeCurrent()`. A stalled or safety-limit scan could therefore be marked complete with only part of a long conversation.

### Correction committed
- `6d2b10336d0560015588c267bb02ceb3416f7194` adds a durable `paused` queue state with a reason and timestamp. It persists a next-state snapshot before changing in-memory state.
- `652e143140af78ce507743afc7168e2f2a35a564` makes project collection stop when `scan.capture.complete !== true`. It does not mark the conversation complete, does not move the queue index, and does not proceed to later conversations.
- `bb151cf8719a8544400f3b6d1ede98b37c7a7c54` adds tests for durable pause behavior and rejection of pause on a non-running queue.
- `f03f7ba0ec1c8e0416c2735ef3cebf7e3677683e` syncs `project.js` to the checked-in install folder.- `cfc46ad51eac99b78a6a96fe2550c545828447fe` syncs `main.js` to the checked-in install folder.

### Current limitation
A paused queue is intentionally not auto-resumed. The user must inspect the affected conversation and start a fresh selection after addressing the scan issue. This prevents silent data loss but is not yet a polished pause/resume workflow. The partial scan is not currently saved as a resumable partial record.

### CI status at handoff
- Scanner nested-container change and install sync: run `47072540827` passed all eight steps.
- The latest incomplete-scan pause commits and package sync require fresh CI confirmation. Do not claim them green until the newest head's workflow completes.


### 33A. Explicit resume control added (2026-12-03)

The initial safe-pause implementation prevented false completion but left a paused collection without an in-product way to resume. That was an incomplete recovery experience, so it has now been improved:

- `948495cab79ccabe44b82b56a79258d1c83032d0` adds `P.resume()`, which only accepts a paused queue and persists the running state before mutating memory.
- `2862c52818664a1cc1b36672a7c9e9c643ca2e25` adds a disabled-by-default “Resume paused collection” toolbar-panel control.
- `6318ea83b5caf7b565495b151eca302ddbd948c2` wires the control to the saved queue, re-enables it when a paused queue is detected on page load, and updates the pause guidance. Resume retries the same pending conversation; it does not advance the index.
- `5246ae1d69679b0770064598d18f4f2fa0dae7a6` adds tests for valid and invalid resume transitions.
- `f6240207b783f85c3bbfaedffb184a0cc691e971`, `2e3359c347fb71d43b7727d1a7540ab29987f95a`, and `dd7182f689088d1b5f0a80f33e98b6fe58c8d580` sync project.js, main.js, and ui.js into the install folder.

The user can now manually inspect/load the affected conversation and resume the same queue from the toolbar panel. If the scanner still cannot verify the end, it pauses again without falsely completing the item.

### Updated CI note
The first two workflows after adding pause logic failed at package build because source and install-folder files were intentionally out of sync at those intermediate commits. The synchronized head and resume-control changes are being checked by newer workflows; confirm the latest run before calling this stage green.


### 33B. Resume-control CI regression caught and corrected (2026-12-03)

The first resume-control implementation caused the UI smoke test to fail because the test loads `main.js` with a minimal DSX stub that does not include `DSX.project`. The production extension loads the project module, but the bootstrap assumed it was always present.

- Failure: run `47073597959` — 47 passed, 1 failed. The failing UI smoke test threw while reading `DSX.project.getState`.
- `c51b8b5785bf4d288e9a7b2f9e8ca38f6572ea16` now guards collection bootstrap when the project module is absent, preserving isolated UI tests and partial module loading.
- `7818af86bdbed70d44ef7ed9898c8bda8afc1e6f` syncs the correction into the install folder.
- This regression was mine: I added a new startup dependency without updating the UI smoke-test environment assumptions. It is corrected in source and package; CI for the synchronized correction is pending.


## 34. CI follow-up and attachment URL hardening (2026-12-03)

### CI review
- Run `47073722099` failed only at installation-package parity. Its tests passed (48/48), dependency audit reported 0 vulnerabilities, and syntax passed. The failure was an out-of-sync checked-in `content/main.js` in the install folder at that intermediate commit.
- Run `47073746092` passed all eight workflow steps after the install-folder sync.
- Run `47073783681` passed all eight workflow steps, including tests and package build. This confirms the synchronized resume-control state at that run's commit; it does not establish live browser behavior.

### New defensive fix
Code review found that attachment discovery called `decodeURIComponent()` directly on URL path fragments. A malformed percent-encoded filename can throw a URIError and abort attachment discovery for the page. The adapter now uses a safe decoder that preserves the original fragment when decoding fails. A regression test exercises a visible file link containing malformed percent encoding. Source and install copies are updated together.

### Validation required
CI for the attachment-decoding fix is pending. Do not claim the fix green until the new run passes dependency audit, syntax, tests, and package parity. Live authenticated attachment downloads and message association remain unverified in a real browser.

### Scanner audit finding to address next
The scanner's fallback message key is currently only the first 120 characters of text when no source message ID exists. Two distinct messages with identical opening text can therefore collapse into one record during virtualized scanning. This is a real data-integrity risk; do not treat missing-ID warnings as sufficient protection. Investigate a position/overlap-aware fallback that preserves repeated messages without multiplying overlap duplicates, and add regression tests before changing the identity strategy.


## 35. Recovery-failure pause state made durable (2026-12-03)

A further review of queue recovery found that several error paths displayed “paused” guidance but did not actually persist the paused state. In particular, if IndexedDB lookup failed while checking whether the active conversation had already been saved, the queue could remain marked `running`; a reload would automatically retry it. Similar misleading messaging existed when the catch-path recovery lookup or queue-state update failed.

Correction:
- Added a shared `pauseAfterRecoveryFailure()` path that calls the queue's durable pause method before enabling the resume control.
- Applied it to the initial saved-record verification failure, catch-path IndexedDB verification failure, and failure to advance queue state after finding an already-saved record.
- If reading state or persisting the pause itself fails, the UI now says a durable pause could not be confirmed rather than claiming it succeeded.
- Updated the source and checked-in install copy together.

CI for this correction is pending. This is a defensive state-transition fix; IndexedDB fault injection and real browser interruption testing are still required.


## 36. Regression-test assertion corrected (2026-12-03)

The first CI run containing the malformed-URL test failed at that new assertion (run `47078295906`): the test regex was over-escaped, so it rejected the exact preserved URL even though discovery returned it correctly. All other 48 tests passed; dependency audit and syntax checks also passed. This was a test assertion defect, not a production-code failure.

- `90897e7cf93e4fbadd1ae1a6099000eb2804c464` changes the assertion to a direct `endsWith('/bad%ZZ.pdf')` check.
- CI for the corrected test and subsequent durable-pause change is pending. The previous failed run remains recorded; only the newest synchronized HEAD can establish green status.


## 37. Attachment outcome visibility in archive report (2026-12-03)

Review found that the collector recorded attachment `status`, `error`, and `filePath` on each attachment object, but `archive-analysis.json` discarded all three when projecting attachment metadata. This made failed downloads harder to audit from the exported report even though the collection process had retained the failure.

Correction:
- Preserve `status` (defaulting to `unknown` for legacy records), `error`, and `filePath` in archive metadata.
- Add a regression test covering a successful and failed attachment, including failure reason and archive path.
- Sync source and install copies together.

CI for this reporting change is pending. The archive report still intentionally avoids copying attachment bytes; those remain separate ZIP entries when successfully downloaded.



## 38. Scanner identity and collection-start failure audit (2026-12-03)

### Scanner identity: confirmed collision path
A fresh source review of `content/scanner.js` confirms:

- `keyFor()` returns a stable source ID when the DOM exposes `data-message-id` or `data-id`.
- Otherwise it returns `t:` plus only the first 120 characters of the extracted text.
- `deepScan()` uses that key as the identity in a single `Map`; when a later segment has the same key, it is merged into the existing item (only replacing its content when the new text is longer).
- Therefore, two genuinely distinct messages without source IDs and with the same first 120 characters can collapse into one segment. This is confirmed by the current implementation, not merely a theoretical concern.
- `adapters.js` independently repeats the same text-prefix fallback for attachment `messageRef`, so changing scanner keys alone would leave attachment-to-message references inconsistent.

### Why the correction is not being rushed
The scanner revisits overlapping DOM windows while scrolling, and virtualized pages may recycle DOM nodes. Simply adding an incrementing counter or removing deduplication would preserve repeated messages in some cases but would also duplicate the same message across snapshots. Identical repeated messages without source IDs, timestamps, or other distinguishing DOM metadata cannot always be disambiguated from text alone.

Before a production change, add tests for:
1. Two distinct messages sharing the same first 120 characters.
2. The same message appearing in consecutive overlapping snapshots.
3. Virtualized DOM node reuse where the node's text/attributes change.
4. Identical repeated messages with no stable metadata, explicitly documenting the limit rather than inventing certainty.
5. Attachment message references remaining aligned with the reconciled segment identities.
6. Preserved order when snapshots overlap and when the visible window advances without overlap.

The likely design area is ordered snapshot reconciliation, not a global text-prefix key. Its matching rules must be explicit about ambiguous repeated content. No scanner or adapter production code was changed in this audit pass.

### Scroll restoration: confirmed resilience gap
`deepScan()` stores the starting scroll position, moves the scroller to the top, and restores the original position only on the normal path. The scan body is not protected by `try/finally`. If an awaited expansion/harvest/progress hook throws, restoration is skipped. This is a confirmed exception-path gap. Add a failure-injection test that makes a hook throw and verifies restoration before implementing the minimal `try/finally` correction. Also verify restoration when the scan reaches its normal end.

### Collection start: confirmed ordering risk, exact failure window
`project.begin()` validates the selected URLs and format, then calls `clearRecords(selectedUrls)`, and only afterwards persists the new queue with `setState(state)`.

If clearing succeeds but the subsequent Chrome storage write rejects, the prior queue state remains while previously saved IndexedDB records for any overlapping selected URLs have already been deleted. This can damage an existing archive even though the new collection never starts. Validation-before-clear protects against invalid input, but it does not protect against this storage-failure window.

Do not fix this by simply reversing the two calls: persisting a new queue before clearing old records creates a different partial-transition problem. The safe design needs an explicit staged/transactional strategy (for example, generation-scoped records with a commit marker), followed by failure-injection tests for:
- IndexedDB clear failure;
- Chrome storage write failure after clear;
- recovery/reload between each stage;
- reselecting a URL that already has a saved record;
- ensuring the prior committed archive remains readable until the new collection is committed.

No `project.js` production change was made in this pass.

### Validation status and next sequence
- The latest known CI run in the working notes, `47079139204`, passed all eight checks after the attachment-report metadata change. This supersedes the older “CI pending” wording in section 37 for that tested head; it still does not prove live browser behavior.
- Source/install runtime byte parity was previously verified by matching Git blob hashes for all runtime files. Recheck after any production edit.
- Next: inspect the full scanner call chain and adapter attachment-link consumers; design the snapshot identity contract and tests; then test scroll restoration; then design the staged collection-start transition. Continue the remaining file-by-file audit after these high-integrity paths.
- Keep PR #1 draft and unmerged. Do not alter `main`, branch protections, root layout, or create a ZIP during this review stage.



## 39. Scanner-to-export call-chain review (2026-12-03)

### Confirmed data path
The scanner identity and attachment-reference concern was traced through the current callers:

1. `main.js:scanPage()` calls `scanner.deepScan()`.
2. Its `onStep` hook calls `discoverDomAttachments()` on each visible snapshot.
3. `deepScan()` deduplicates message segments by `segment.key`, but attachment discovery independently creates `messageRef` values from a source ID or the first 120 characters of message text.
4. Attachment records are stored with the conversation and passed into archive analysis/export.
5. `archive.js` preserves each segment's `messageRef` and attachment `messageRef/messageRefs`; it does not reconcile or repair mismatched references.

Consequently, a scanner-only identity correction would not be sufficient. The message identity contract must be shared by segment extraction and attachment discovery for each observed DOM snapshot. Existing source IDs should remain authoritative; fallback identities must be stable across overlapping snapshots without conflating distinct repeated messages.

### Existing test coverage gap
- `tests/scanner.test.js` currently covers source ID/role/timestamp extraction, a stalled scan, and nested scroller selection.
- It does not cover repeated text, overlapping scroll snapshots, virtualized node reuse, throwing hooks, or scroll restoration.
- `tests/adapters.test.js` currently covers API-parser absence and malformed URL decoding. It does not test attachment-to-message identity when two messages have identical text prefixes.
- `tests/project.test.js` covers queue transitions and several storage-write failures, but it does not test the `begin()` clear-records-then-save-state failure window described in section 38.

### Collection start call path
`main.js:startProjectCollection()` performs a URL safety check and then delegates to `project.begin()`. The latter performs the destructive IndexedDB clear before persisting the new Chrome-storage queue. There is no separate staging/commit marker in the current flow. This confirms the failure window is reachable from the user-facing project-collection action, not an unused helper.

### Next implementation gate
Do not patch identity using a simple counter or remove deduplication. First add a deterministic snapshot-reconciliation test harness that simulates the sequence of visible message windows returned by repeated `extractSegments()` calls. The tests must distinguish overlap from a genuinely new repeated message and explicitly expose cases that remain ambiguous without source metadata. Then make the same identity mapping available to attachment discovery. Separately add exception-path scroll-restoration tests and `begin()` failure-injection tests before changing either production path.


## 40. Scanner scroll restoration made exception-safe (2026-12-03)

### Correction implemented
The prior scan restored the original scroll position only after the scan loop returned normally. An exception from expansion, segment harvesting, attachment discovery, or a progress hook could bypass that line and leave the user's conversation scrolled elsewhere.

- `830912cf86b2701b446fcb29ba632f6732c9a3d3` wraps the scroll-and-harvest phase in `try/finally`, restoring the original `scrollTop` on both success and failure.
- `f8242e2e0ff5ece589e9e7c29788605b85b6e372` syncs the exact scanner source into the checked-in Chrome install copy.
- `35a6db245e954ed19f43a4c98caaaa3e704a0dea` adds a regression test where the initial attachment/harvest hook throws; it asserts that the original scroll position is restored while the original error still propagates.

### Validation status
The source and install scanner files were written with the same Git blob content hash. Automated test and package CI for this new test is not yet confirmed; wait for the workflow attached to the latest branch head before calling this correction validated. This test covers an exception during the first harvest; a successful end-to-end scroll restoration assertion remains a separate useful test.

### Remaining priority
The message-key collision and attachment-reference reconciliation are still unresolved. Do not confuse this scroll-restoration correction with a fix to message identity or capture completeness.



## 41. Scroll-restoration correction and CI confirmation (2026-12-03)

### Production correction and regression test
The scanner's scroll-and-harvest phase is now protected by `try/finally`, so the original scroll position is restored even if expansion, harvesting, attachment discovery, or a progress hook throws.

Commits:
- `830912cf86b2701b446fcb29ba632f6732c9a3d3` — exception-safe scroll restoration in the source scanner.
- `f8242e2e0ff5ece589e9e7c29788605b85b6e372` — synchronized scanner into the checked-in install copy.
- `35a6db245e954ed19f43a4c98caaaa3e704a0dea` — regression test injects an `onStep` failure and asserts that the original scroll position is restored and the original error propagates.

### CI result update
Workflow run `47096361068` has now completed successfully. The GitHub Actions job reports all eight workflow steps successful:
1. Dependency installation
2. Dependency audit
3. JavaScript syntax check
4. Automated tests
5. Installation-package build
6–8. Workflow setup, checkout, and completion steps

This supersedes the earlier in-progress status recorded in WORK-12 and the pending-validation note in section 40. The run's job result is confirmed as successful; do not infer live Chrome behavior or full project-wide byte parity from CI alone. Live browser behavior remains unverified.

### Remaining scanner issue
The fallback message identity collision remains unresolved. The adapter still independently derives attachment references from a 120-character text prefix. Do not treat scroll restoration as a correction to message identity or attachment association.


## 42. Collection-start data-safety risk — next implementation gate (2026-12-03)

A fresh read of `doc-stream-exporter/content/project.js` confirms that `P.begin()` still:
1. Validates the selection.
2. Calls `P.clearRecords()` for the selected URLs.
3. Builds and persists the new queue with `P.setState()`.

Therefore, a Chrome storage failure after the IndexedDB deletion can still leave the previous queue state while deleting overlapping records from the previous archive. This is the same confirmed failure window documented in sections 38–39; it has not yet been corrected.

**No production change has been made to `P.begin()`.** Do not merely reverse the two writes: that creates a different partial-transition risk. First add failure-injection tests and define a staged/transactional transition that keeps the previous committed archive readable until the new collection is safely committed.

Next steps:
1. Inspect the existing project test harness and storage/IndexedDB mocks.
2. Add tests for IndexedDB clear failure, Chrome storage write failure, reload/recovery between transition stages, and overlapping previously saved URLs.
3. Design a backward-compatible staged transition and prove the old archive remains readable on every failed stage.
4. Implement only after the tests demonstrate the intended invariants.
5. Re-run tests, audit, syntax checks, package build, and source/install parity; then record the actual commit and CI result here.

The scanner identity/reconciliation issue remains a separate high-priority correctness task and must not be considered resolved by the scroll-restoration work.


## 43. Collection-start test-harness inspection (2026-12-03)

The existing `doc-stream-exporter/tests/project.test.js` test harness was inspected before attempting a collection-start fix.

### Existing coverage confirmed
- `begin()` rejects duplicate normalized conversation URLs before calling `clearRecords()`.
- `begin()` rejects malformed and non-HTTPS URLs before calling `clearRecords()`.
- Queue state storage is mocked through `chrome.storage.local`.
- Other queue tests inject Chrome storage failures for `completeCurrent()` and `failCurrent()`.
- The current `begin()` tests do not exercise IndexedDB through a realistic transactional fake; they replace `clearRecords()` with a stub when testing validation.

### Missing regression coverage
The suite does not yet model the destructive transition with both the prior persisted queue and previously saved IndexedDB records present. It does not prove:
1. Prior records remain readable if the new queue-state write fails after the clear.
2. The old queue and records survive an IndexedDB clear failure.
3. Reload/recovery during a multi-step transition selects the prior committed archive rather than a partially initialized collection.
4. Reusing a URL already present in the previous archive cannot expose a half-cleared state.

### Implementation decision
No production change was made during this test-harness review. The current IndexedDB test seam is too shallow to validate a staged transition safely. Before modifying `P.begin()`, add a focused fake IndexedDB/storage harness (or extract a small injectable persistence boundary) that can deterministically fail each stage and inspect committed records. Keep this infrastructure scoped to the collection-start invariant; do not rewrite unrelated project tests.

The message-identity collision remains independently unresolved. It needs ordered snapshot-reconciliation tests and a shared identity contract between scanner segments and attachment discovery; a simple counter or text-key replacement is not an acceptable shortcut.

---

## 44. Collection-start failure reproduced and Stage 1 regression-test design approved (2026-12-04)

### Source and verification provenance

The findings in this section were reported by the user's subsequent Claude session after it inspected the project ZIP whose embedded commit is `3c9bcc544a1f6e73ad61d281307f263d0566f797`. That session reports that it read all 1,047 lines of this handoff and the relevant `project.js`, `main.js`, and tests, and ran focused experiments in a scratch folder using Node 20.20.2. The project files were reported untouched during those experiments.

This handoff update records the supplied evidence; it does not claim that GPT-6 independently reproduced the experiments or that the remote branch still points to the ZIP's embedded commit. Re-fetch the branch head and source before implementation. The ZIP's embedded SHA alone cannot establish the current remote HEAD.

The earlier Stage 1 design review had a partial handoff read; the later Claude report states that it read the full handoff. The historical design decisions relevant here are:
- Section 21: recovery treats a saved record as already captured.
- Section 38: do not merely reverse the destructive writes; consider staged records and a commit marker.
- Section 43: the existing test seam is too shallow to validate a staged transition safely.

### Confirmed collection-start behavior and correction to earlier reporting

The reported current flow remains:

1. `P.begin()` validates the selected URLs and format.
2. It calls `clearRecords(selectedUrls)`.
3. It then persists the new queue state with `setState(state)`.
4. The caller in `main.js` navigates to the first selected conversation only after `begin()` returns.

There is no staging/commit marker in this flow.

Focused experiments reportedly reproduced these outcomes:
- If deletion succeeds and the subsequent queue-state write rejects, records for overlapping URLs from the previous archive are deleted while the previous queue state remains. This was reproduced for previous queues in paused, running, and complete states.
- In the paused-queue reproduction, resuming and recapturing the remaining conversation did not restore the missing old record; export stopped with an explicit missing-record error.
- **Correction:** earlier notes in this handoff's surrounding discussion described export as silently dropping missing records. That description is incorrect. The supplied follow-up says `main.js` lines 63–70 stop export with a loud error. The data loss still occurs, and the queue may already be marked `complete`, leaving no retry path. Do not repeat the “silent export truncation” claim.
- If the clear transaction is aborted after the delete request succeeds, the reported experiment found that `begin()` can remain pending because `clearRecords()` handles `onerror` but not `onabort`. The data survives that aborted transaction, but the operation hangs.
- Simply removing `clearRecords()` is not a safe fix: the reported experiment found that a new run can treat old records as already captured, mark itself complete, skip opening the chats, and offer a ZIP containing stale data.
- For a prior complete queue, the records can still be deleted; the report found no current code path that re-exports that old completed queue.

These are reported experimental results from the supplied Claude session, not independently reproduced in this update.

### Stage 1 test implementation approval

The user approved a tests-only implementation with these authorized changes:

- Add `tests/helpers/collection-harness.js`.
- Add `tests/project.begin-failure.test.js`.
- Add exact dev dependency `fake-indexeddb@6.2.8` and update `package.json` / `package-lock.json`.

The package is not currently a project dependency. The reported scratch experiment found it compatible with Node 18+ and without its own dependencies. Use it with a small failure-injection wrapper rather than implementing a handwritten IndexedDB transaction simulator.

The harness must:
- Model persisted Chrome storage and IndexedDB data across module reloads.
- Support deterministic failure injection at the relevant transition stages.
- Snapshot and compare prior queue state and raw records, including attachment bytes.
- Confirm each injected failure actually fired.
- Preserve realistic transaction completion, error, and abort behavior.
- For the late-abort case, trigger abort after the delete request succeeds; an early abort can also fire `onerror` and make a weak test pass falsely.
- Use bounded timeouts for asynchronous tests.

No TODO tests: the supplied Node 20.20.2 experiment reportedly showed that TODO test bodies still run while their failures can leave the test command exiting successfully. Regression failures must be ordinary failing tests, remain uncommitted, and be clearly reported.

### Approved scenarios

| ID | Scenario | Required assertion |
|---|---|---|
| S0 | New collection with no prior archive | New state is saved and queue is pending |
| S1 | Queue-state save rejects, with prior queue paused, running, and complete | Prior state and all prior records remain intact for each prior state |
| S2 | Delete request errors | Operation rejects; inspect transaction outcome and independently verify state and records |
| S3a | Early transaction abort | Operation rejects and data remains intact |
| S3b | Late abort after request success, without an error event | Operation settles within timeout and data remains intact |
| S4 | Interruption between deletion and state save, followed by simulated reload | Prior state and records remain consistent; explicitly label this as simulated reload, not real crash proof |
| S5 | State saved but navigation has not occurred | Reload/recovery behavior is defined and verified; new queue must be pending and resume at the first selected chat |
| S6 | Overlapping selected URLs, including query-string variants, plus unrelated records | Both overlapping prior records and unrelated records are preserved on failed start |
| S8 | IndexedDB cannot open | Operation rejects before damaging prior state or records |
| S9 | Successful new collection over old URLs | Real `main.js` flow opens the selected chat; old records are not counted as new captures |
| S10 | New capture of A fails and B succeeds | Real `main.js` flow does not export stale old A content |
| S11 | Failed start, then resume prior queue and export | ZIP contains all prior archive content; queue state is consistent and recoverable |

S1 must explicitly exercise all three prior queue states. S9 and S10 must verify record identity and query-string variants, not merely compare text. S11 must inspect actual ZIP contents and queue state; a missing record must not result in a purportedly successful complete export.

### Scope boundaries and limits

- No production-code changes are authorized in this test stage.
- No documentation changes beyond this handoff update are implied by the test implementation approval.
- No commits are authorized. Keep the new regression tests and dependency changes uncommitted pending a separately approved production fix.
- Do not begin Stage 2 or expand into concurrent `begin()` calls, multiple tabs, or the adjacent shared-queue/per-site-record architecture.
- A fake IndexedDB is not real Chrome IndexedDB. A simulated reload is not proof of real process-crash recovery. Scanner and UI behavior are stubbed where the test does not explicitly exercise the real `main.js` flow.
- Raw-record assertions depend on the current database schema and must be updated if that schema changes.
- After implementation, report exact changed files, dependency/lockfile diff, expected regression failures versus unexpected harness failures, any unimplemented scenario and why, confirmation that production code/docs were untouched, and confirmation that no commit was created.

### Next gate

Implement only the approved harness, regression tests, and exact dev dependency. Run the focused test file on Node 20.20.2, then run independent checks that do not require the expected-red regression suite to pass. Do not change production code to make the tests green. Stop after the test implementation report and wait for separate approval before designing or implementing the production fix.

The eventual production fix must preserve the prior committed archive until the replacement collection is safely committed. Do not simply remove `clearRecords()` or reverse the two writes. Revisit the staged-record/generation/commit-marker direction in section 38 after the regression tests establish the required invariants.


---

## 45. Stage 1 regression tests implemented in scratch copy (2026-12-04)

### Reported execution status

The user supplied Claude's Stage 1 implementation report and uploaded:
- `stage1-tests.patch`
- `tests/helpers/collection-harness.js`
- `tests/project.begin-failure.test.js`

The uploaded artifacts were inspected by GPT-6. Their contents align with the reported four-file change set and include the exact `fake-indexeddb@6.2.8` dependency. GPT-6 did not execute the test suite and did not independently reproduce Claude's reported command results. Treat the run results below as Claude-reported evidence, not independent verification.

Claude reports the patch was created against a fresh scratch copy of the ZIP carrying commit `3c9bcc544a1f6e73ad61d281307f263d0566f797`, not directly in the GitHub repository. The working-copy changes were not committed or pushed.

### Files in the supplied patch

| File | Change |
|---|---|
| `tests/helpers/collection-harness.js` | New harness using `fake-indexeddb`, simulated Chrome storage/page/scanner/UI, failure injection, module reload, raw-record snapshots and ZIP inspection |
| `tests/project.begin-failure.test.js` | New 38-test Stage 1 suite |
| `package.json` | Adds exact dev dependency `fake-indexeddb: 6.2.8` |
| `package-lock.json` | Adds the matching locked package entry and integrity hash |

No production code was included in the supplied patch. Claude reports that production code, docs, configuration and the install folder remained identical to the ZIP, except for the two package files. This is the scratch-copy report; it is not a statement about current GitHub contents.

### Reported test results (Node 20.20.2)

Claude reports:
- New Stage 1 suite: 38 tests; 24 passed, 14 failed.
- All 14 failures were deterministic and expected against the unfixed implementation.
- Existing suite: 51/51 passed.
- Combined run: 75 passed, 14 failed.
- `npm ci`: passed.
- `npm run check`: passed.
- `npm run pack`: passed in a throwaway copy; install folder matched.
- `npm audit --audit-level=high`: zero vulnerabilities.

The 14 expected regression failures are:
- S1 state-save rejection: prior paused, running, and complete queues (3 failures).
- S3b late abort without an error event: prior paused, running, and complete queues (3 failures).
- S4 simulated interruption/reload: prior paused, running, and complete queues (3 failures).
- S6 overlapping query/hash URL variants with a rejected state save: prior paused, running, and complete queues (3 failures).
- S11 resume/export after failed start: prior paused and running queues (2 failures).

Reported passing coverage includes the harness controls, S0, S2, S3a, S5, S8, S9, and S10, plus the unrelated-record S6 checks.

### Additional throwaway experiments reported

Claude reports two temporary production edits were tested only in throwaway copies:
- Adding `onabort` handling made S3b pass.
- Removing `clearRecords()` made S1, S4, S6 and S11 pass, but caused S5, S9 and S10 to fail.

This supports the earlier warning that simply removing the initial clear is not a valid fix. These were reported throwaway experiments; no production fix was retained.

### Limitations and test-design qualifications

- S2 injects a genuine IndexedDB `ConstraintError` by attempting a duplicate `add()` after an earlier delete request has succeeded. The transaction rollback is real within fake-indexeddb, but this is an engineered failure, not a naturally occurring delete failure.
- S8 tests a version mismatch (`VersionError`), not disk, permission, quota, or general storage failures.
- S4 simulates an operation that remains pending and then reloads modules over shared fake storage/database state. It is not a browser/process crash or a durability test.
- S11 covers paused and running queues only. The report says the current product has no resume/re-export path for a complete queue; complete-queue record preservation remains covered by S1/S4/S6.
- Real Chrome, live ChatGPT pages, multiple tabs, and GitHub Actions were not tested.
- UI and scanner behavior are simulated in the harness; S9/S10 do run the real `main.js` bootstrap/download flow against those stubs.
- GPT-6's artifact review found the harness and tests implement the intended broad design, but did not execute them. The test run and throwaway experiment results remain attributed to Claude.

### Current authorization and next gate

The Stage 1 tests-only implementation is complete according to Claude's report and the supplied patch. Keep all four changes uncommitted and outside GitHub until separately reviewed and approved for integration.

**No production fix is authorized by this section.** The next step is a design review of the smallest safe production fix, using the regression tests to preserve the old archive until the new collection is safely committed. Do not remove `clearRecords()` as a standalone fix, reverse the two writes, or start Stage 2. Before integrating the tests, verify the patch base against the current branch HEAD and rerun the reported checks on the actual repository state.

## 47. Live Chrome Verification & Baseline Cross-Check Completed (2026-12-04)

### Live Chrome Project Export Cross-Checked Against `v2.0.0` Baselines (`project-archive_2026-12-04_2158`)
- **`Extension Activation Design`:** Exported **`2,548` sections (`12,614,029 B`)** vs `2,458` baseline sections (`+90` alternate/regenerated branch turns recovered; `99.92%` baseline section preservation) and **`17` downloaded attachments** (including `100%` SHA-256 byte-identical matches on `Roadmap(1).pdf`, `v2.0.0-full-source.zip`, and `v2.0.0-chrome-install.zip`, plus `+13` additional project attachments recovered).
- **`Documentation status update`:** Exported **`263` sections (`1,535,758 B`)** vs `225` baseline sections (`+38` turns; **`100.00%`** baseline section preservation) and **`5` downloaded attachments** (`100%` SHA-256 byte-identical matches across all 4 baseline files: `Roadmap(2).pdf`, `stage1-tests.patch`, `upgrade-archive-workflow.zip`, and `.verification.txt`).
- **Post-Cross-Check Polish Applied:** Cleaned multi-line Project card titles + promoted authoritative `parsed.title` for folder naming, added `?inline=true` and `/content` fallback endpoints for `HTTP 415` `.js` script uploads, tightened `personal_context` filtering against short status acks, and made `project-manifest.json` `captureMethod` dynamic.

