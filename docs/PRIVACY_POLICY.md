# Doc Stream Exporter — Privacy Policy (`v2.1.3`)

**Effective Date:** December 19, 2026

Doc Stream Exporter is a local-first browser extension. **The developer operates zero backend servers, collects zero analytics or telemetry, and never receives your conversations, files, API keys, or OAuth tokens.**

## 1. Local Processing & Storage Isolation
- Conversation capture, heuristic priority review (`P1`–`P4`), Personal Knowledge extraction, URL canonicalization, and offline WhatsApp (`.txt`) / Claude (`.json`) imports run **100% locally** inside your browser.
- Temporary multi-chat archive records are stored locally in browser `IndexedDB` (`dsx_project_archive_v1`).
- Extension settings and user-connected OAuth tokens are stored in `chrome.storage.local` with `setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })` enforced on service-worker startup so page content scripts cannot read stored credentials.

## 2. Optional Gemini API Link-Indexing Disclosure
- By default, AI link indexing is **off** and makes **zero** network calls.
- If you voluntarily enter your own Google Gemini API key in the toolbar popup, the key is held **exclusively in volatile session memory** (`chrome.storage.session` with `TRUSTED_CONTEXTS`, cleared automatically when the browser closes) and is never written to `local` or `sync` storage.
- Only when you click **AI Classify Links…** and confirm the **mandatory per-run consent dialog** (*"I Understand — Send Snippets for This Run"*), your browser sends up to `100` selected canonical URLs and short context snippets (`<= 500` characters per item) directly to `https://generativelanguage.googleapis.com` via the `x-goog-api-key` header using your own key. Data sent to Google's Gemini API is governed by Google's API Terms and Privacy Policy.

## 3. Optional User-Initiated Cloud Exports (Google Drive & GitHub)
- Exporting to Google Drive / Google Docs (`drive.file` scope) or GitHub (`public_repo` default OAuth scope, optional `repo` scope, or user-supplied single-repository Fine-Grained PAT) occurs **only** when you explicitly select that destination and click **Export**.
- Transfers go directly from your browser to `googleapis.com` or `api.github.com` using your own credentials.

## 4. Host Permissions & Cookie Minimization
- Static access covers ChatGPT (`chatgpt.com`, `chat.openai.com`) and Gemini (`gemini.google.com`), while Claude (`claude.ai`), Gemini Share (`share.gemini.google`), Vertex Enterprise (`vertexaisearch.cloud.google.com`), Google Search AI Mode (`www.google.com` on `udm=50` / `/ai` / `/aimode`), and `generativelanguage.googleapis.com` are **optional** and requested only on explicit user click.
- Background attachment downloads send ambient session cookies (`credentials: 'include'`) **only** to `chatgpt.com`, `claude.ai`, and `gemini.google.com`. Signed CDN download hosts (`*.blob.core.windows.net`, `*.oaiusercontent.com`, `*.googleusercontent.com`) are fetched strictly with `credentials: 'omit'`.
- The extension does **not** request the `tabs` browsing-history permission.

## 5. Non-Affiliation Notice
Doc Stream Exporter is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by OpenAI, Google, Anthropic, Meta, or Microsoft**.
