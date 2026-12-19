# Doc-Stream-Exporter (`v2.1.3`)

Local-first Manifest V3 extension for exporting and curating conversations from ChatGPT, Claude, Gemini, Gemini Enterprise, and Google Search AI Mode (`udm=50`), plus offline WhatsApp `.txt` and Claude `.json` imports.

## Highlights in `v2.1.3`
- **5 Platforms + Offline Importers:** ChatGPT, Claude (API-first on `/chat/` & `/project/`, DOM fallback only on `/share/`), Gemini & Gemini Share, Gemini Enterprise (open Shadow-DOM walker), and Google Search AI Mode (`udm=50`, `/ai`, `/aimode` — optional, single-page DOM-only export, best-effort selectors).
- **Fixes in `v2.1.3`:** Resolved `N-01` platform/author label normalization in `content/normalize.js`, wired `DSX.captureFullConversation()` to `DSX.getAdapter()` for Google Search AI Mode, and added `scripts/check-no-sequences.js` to `npm run check` (`200/200` automated tests passing).
- **Optional Google Search AI Mode Disclosure (`N-02`):**
  > Google Search AI Mode (optional, off by default): requested only when the user clicks "Enable Google AI Mode". It reads the AI Mode answer on the page to export it locally. It does not alter normal Google Search and sends nothing to the developer. The permission covers www.google.com; the extension's UI activates only on udm=50, /ai and /aimode pages.
- **Full Engineering Proofs & Field Guide:** See `docs/VERIFICATION.md` and `docs/PLATFORM_DISCOVERIES.md` at `https://github.com/Mr2007Virk/Doc-Stream-Exporter`.

## Privacy, Least-Privilege & Non-Affiliation (`v2.1.3`)
- **Storage & Cookie Hardening:** `chrome.storage.local` and `chrome.storage.session` enforce `TRUSTED_CONTEXTS`; `tabs` permission removed; cookies sent only to `chatgpt.com`, `claude.ai`, and `gemini.google.com`; GitHub OAuth defaults to `public_repo` (with Fine-Grained PAT option).
- **Policies & Reviewer Docs:** See `docs/PRIVACY_POLICY.md`, `docs/STORE_LISTING.md`, and `docs/SUBMISSION_NOTES.md`.
- **Disclaimer:** Independent open-source project — **not affiliated with OpenAI, Google, or Anthropic**.
