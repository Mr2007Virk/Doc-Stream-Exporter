# Layer 4 Verification Report — `v2.0.5` (`374a84b`)

**Scope & Environment (Honest Disclosure):**
- **Type:** Mock-page verification in real Chromium (`Chrome 160`, Playwright bundled build) with the real unpacked MV3 extension (`Doc-Stream-Exporter-v2.0.0-chrome-install/`), real `chrome.storage.local`, and real Chromium IndexedDB.
- **Browser UA:** `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36`
- **Not Live Sites:** All automated scenarios below ran against locally routed mock `https://chatgpt.com` HTML pages, **not** live ChatGPT or Gemini. Live-site extraction and OS file-save verification are covered separately by manual Chrome testing.
- **Automated Unit/Smoke Suite (`v2.0.5`):** `128 / 128` passing (`# fail 0`, `npm run check` exit 0, `npm run pack` parity OK, `npm audit --audit-level=high` = 0 vulnerabilities).

## Side-by-Side Progression (`v2.0.3` → `v2.0.4` → `v2.0.5`)
- **`v2.0.3` (`f31332d`) — JS-triggered race probe (not a real UI click):** `FAIL` (`immediate=cancelled` → `settled=complete`, `idb_records=1`) — reproduced the mid-capture overwrite bug in real Chromium.
- **`v2.0.4` (`2f65208`) — JS-triggered race probe (not a real UI click):** `PASS` (`immediate=cancelled` → `settled=cancelled`, `idb_records=0`) — confirmed `assertStoredRunning` stopped the stale write.
- **`v2.0.5` (`374a84b`) — Real Playwright pointer click on visible progress-card `Cancel collection` button (2-chat queue):** `PASS` — card showed `Cancelling…`, stored state settled `cancelled`, `0` records saved for the in-flight chat, tab did not navigate to the next chat, and a new start was allowed immediately.

## `v2.0.5` (`374a84b`) Full Scenario Log (S1–S7)

| Scenario | Result | Notes |
|---|---|---|
| **S1:** Finish 2 chats without download → Start refused, state/IDB unchanged, Cancel enabled | `PASS` | Mock-page verification in real Chromium (Chrome 160) |
| **S2:** Download ZIP stamps `exportedAt` and allows a new start | `PASS` | Mock-page verification in real Chromium (Chrome 160) |
| **S3:** Paused collection survives tab close + reload → Resume & Cancel enabled, Resume finishes | `PASS` | Mock-page verification in real Chromium (Chrome 160) |
| **S4:** Real pointer click on progress-card `Cancel collection` (2-chat queue) | `PASS` | Showed `Cancelling…`, settled `cancelled`, `0` IDB records, no navigation to `Beta Chat`, new start allowed |
| **S5:** Legacy `complete` state blocks once; Cancel clears block & preserves IDB record | `PASS` | Mock-page verification in real Chromium (Chrome 160) |
| **S6:** Collect same URL twice in a row (after export) | `PASS` | Mock-page verification in real Chromium (Chrome 160) |
| **S7 (Initial Run):** Overlap regression — unexported `Shared Chat` blocks C2 and preserves C1 | `FAIL` (harness navigation race) | `Page.evaluate: Execution context was destroyed, most likely because of a navigation` during `location.assign` to `/c/conv-shared` while `wait_shadow()` polled |
| **S7 (Re-Run after `wait_shadow()` fix):** Overlap regression — unexported `Shared Chat` blocks C2 and preserves C1 | `PASS` | `c1Intact=True`, `collectionId=col_1797304099305_1_zak5uz` |

### Harness Polling Fix Applied Between S7 Initial Run and S7 Re-Run
```python
async def wait_shadow(page, sub, timeout_s=25.0):
    end = time.time() + timeout_s
    while time.time() < end:
        try:
            if await page.evaluate("(s) => (document.querySelector('#dsx-host')?.shadowRoot?.textContent || '').includes(s)", sub):
                return
        except Exception as e:
            if 'Execution context was destroyed' not in str(e):
                raise
        await page.wait_for_timeout(250)
    raise TimeoutError(f'Timed out waiting for Shadow DOM text: {sub!r}')
```

## Mock-Page Verification Screenshots in Real Chromium (Chrome 160)

| Archive Ready (Mock Page, Real Chromium — Chrome 160) | Blocked Start on Unexported Queue (Mock Page, Real Chromium — Chrome 160) |
|---|---|
| ![Archive Ready — mock-page verification in real Chromium (Chrome 160)](verify_01_archive_ready_mock.png) | ![Blocked Start — mock-page verification in real Chromium (Chrome 160)](verify_02_blocked_unexported_mock.png) |

| Paused State After Tab Close & Reload (Mock Page, Real Chromium — Chrome 160) | Progress-Card `Cancelling…` on Real Click (Mock Page, Real Chromium — Chrome 160) |
|---|---|
| ![Paused Resume & Cancel — mock-page verification in real Chromium (Chrome 160)](verify_03_paused_resume_cancel_mock.png) | ![Progress Card Cancelling — mock-page verification in real Chromium (Chrome 160)](verify_04_progress_cancelling_mock.png) |
