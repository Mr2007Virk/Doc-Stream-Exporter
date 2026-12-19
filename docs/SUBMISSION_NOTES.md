# Store Certification Reviewer Test Instructions (`v2.1.3`)

Thank you for reviewing **Doc Stream Exporter (`v2.1.3`)**! Because this extension is 100% serverless (the developer operates no OAuth proxy server), all core features work **immediately with zero account or cloud setup**, and optional cloud exports use Bring-Your-Own (BYO) credentials.

## 1. Fastest End-to-End Test (Zero Cloud / OAuth Setup Needed)
1. Open any conversation on `https://chatgpt.com` or `https://gemini.google.com` (or click the toolbar icon -> **Enable Claude** / **Enable Google AI Mode** to test optional user-gesture host permissions).
2. Click the **Doc Stream Exporter** toolbar icon -> **Open in current tab**.
3. Click **Export this conversation** -> keep **Save to: This computer** -> click **Export** to verify immediate local `.txt` / `.zip` download.
4. Click **Curate & Import…** to test the non-destructive Tri-State Curation Studio (`Include | Archive | Exclude`) and offline WhatsApp `.txt` / Claude `.json` file import.

## 2. Testing Optional GitHub Export (15-Second Fine-Grained PAT or BYO OAuth App)
- **Fastest Reviewer Path (No OAuth App Creation):** Open Extension **Settings** (`options.html`) -> under **GitHub Option B (Fine-Grained PAT)**, paste a temporary GitHub Fine-Grained PAT scoped to a single test repository (`Contents: Read and write`) -> click **Connect PAT**, then export any conversation to that repository.
- **OAuth Device Flow Path:** Create a GitHub OAuth App with **Enable Device Flow** checked, paste its Client ID in Settings (defaults to least-privilege `public_repo` scope; no client secret is used), and click **Save settings**.

## 3. Testing Optional Google Drive / Docs Export (Chrome vs Edge Redirect URI Note)
- Open Extension **Settings** (`options.html`) and copy the exact URI displayed under **Google Drive / Docs** (`https://<extension-id>.chromiumapp.org/`).
- **Chrome vs Edge Note:** Because `chrome.identity.getRedirectURL()` derives its hostname from the browser's assigned Extension ID, **Microsoft Edge Add-ons** and **Chrome Web Store** builds display different `.chromiumapp.org` redirect URIs. Always copy the exact URI shown on the Settings page in the browser under test into your Google Cloud Web OAuth Client's *Authorized redirect URIs*.

## 4. Permission & Wildcard Summary
- **`tabs` permission removed:** Uses `storage`, `identity`, and `scripting` only (zero browsing-history warning).
- **Cookie isolation:** `fetchForContent` sends cookies (`credentials: 'include'`) strictly to `chatgpt.com`, `claude.ai`, and `gemini.google.com`. Wildcard asset CDNs (`*.oaiusercontent.com`, `*.blob.core.windows.net`, `*.googleusercontent.com`) are fetched with `credentials: 'omit'` solely to retrieve signed conversation attachments.
