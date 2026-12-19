# Chrome Web Store & Microsoft Edge Add-ons Listing Copy (`v2.1.3`)

## Short Description (`<= 132` characters)
Export & curate ChatGPT, Claude, Gemini & Google AI Mode chats with files locally, to Google Drive, or to GitHub.

## Detailed Listing Description
Doc Stream Exporter is a local-first, non-destructive conversation archiver and curation studio for AI workspaces.

### Key Capabilities
- **Structured Single-Chat & Project Export:** Capture full threads, code blocks, tables, artifacts, and accessible attachments as clean `.txt`, `.md`, `.json`, or structured `.zip` archives.
- **Non-Destructive Tri-State Curation Studio (`Include | Archive | Exclude`):** Bundle long chats, filter by keyword/context window, canonicalize links, and import offline WhatsApp `.txt` or Claude `.json` exports with zero delete buttons.
- **Least-Privilege Security:** Zero developer servers, zero analytics, no `tabs` browsing-history permission, `TRUSTED_CONTEXTS` credential isolation, cookie-free signed CDN attachment fetches, and `public_repo`-default GitHub OAuth (plus single-repo Fine-Grained PAT support).
- **Optional User-Keyed Gemini Link Indexing:** Session-only API key (`chrome.storage.session`) with explicit per-run consent before sending link snippets to Google's Gemini API.

### Wildcard Host Permission Justifications (For Store Reviewers)
| Host Pattern | Why Required & Cookie Policy |
|---|---|
| `https://*.oaiusercontent.com/*` | Downloads user-requested ChatGPT images, DALL-E renders, and Code Interpreter sandbox files from OpenAI's signed asset CDN (`credentials: 'omit'`). |
| `https://*.blob.core.windows.net/*` | Downloads ChatGPT signed Azure Blob SAS file attachments served by OpenAI's storage backend (`credentials: 'omit'` — zero ambient cookies sent to Azure tenants). |
| `https://*.googleusercontent.com/*` | Downloads user-requested Gemini uploaded/generated media assets from Google's signed content CDN (`credentials: 'omit'`). |

### Trademark Disclaimer
**Not affiliated with OpenAI, Google, or Anthropic.** ChatGPT, Claude, and Gemini are trademarks of their respective owners.
