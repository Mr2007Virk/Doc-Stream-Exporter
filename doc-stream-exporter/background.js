/* Doc Stream Exporter - background service worker.
 * Handles account connections (Google, GitHub), uploads (Drive/Docs, GitHub),
 * multi-platform URL routing, dynamic content-script registration, sender allowlists,
 * and session-isolated optional AI link indexing. */
/* global chrome, importScripts */
if (typeof importScripts === 'function') {
  importScripts('shared.js', 'content/platforms.js');
} else if (typeof require === 'function') {
  if (!globalThis.DSX || !globalThis.DSX.composeDocs) {
    try { require('./shared.js'); } catch (_) { /* ignore */ }
  }
  if (!globalThis.DSX || !globalThis.DSX.platforms) {
    try { require('./content/platforms.js'); } catch (_) { /* ignore */ }
  }
}
const DSX = globalThis.DSX;

const SETTINGS_KEY = 'dsx_settings';
const ACCOUNTS_KEY = 'dsx_accounts';
const DEFAULT_GITHUB_SCOPE = 'public_repo';
const CLIENT_STATE_ALLOWLIST = new Set(['dsx_project_collection_v1', 'dsx_pending_project_import']);

function normalizeGithubScope(raw) {
  return raw === 'repo' ? 'repo' : DEFAULT_GITHUB_SCOPE;
}

async function lockStorageAreasOnBoot() {
  if (typeof chrome === 'undefined' || !chrome.storage) return;
  for (const areaName of ['local', 'session']) {
    const area = chrome.storage[areaName];
    if (area && typeof area.setAccessLevel === 'function') {
      try {
        await area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
      } catch (_) { /* ignore in legacy stubs */ }
    }
  }
}
lockStorageAreasOnBoot();
if (typeof chrome !== 'undefined' && chrome.runtime) {
  if (chrome.runtime.onInstalled && typeof chrome.runtime.onInstalled.addListener === 'function') {
    chrome.runtime.onInstalled.addListener(() => { lockStorageAreasOnBoot(); });
  }
  if (chrome.runtime.onStartup && typeof chrome.runtime.onStartup.addListener === 'function') {
    chrome.runtime.onStartup.addListener(() => { lockStorageAreasOnBoot(); });
  }
}
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email'
].join(' ');
const DOC_LIMIT = 900000; // Google Docs caps a document at ~1.02M characters
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- storage ---------------- */
async function getSettings() {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  return r[SETTINGS_KEY] || {};
}
async function getAccounts() {
  const r = await chrome.storage.local.get(ACCOUNTS_KEY);
  const a = r[ACCOUNTS_KEY] || {};
  return { google: a.google || {}, github: a.github || {} };
}
async function saveAccounts(a) {
  await chrome.storage.local.set({ [ACCOUNTS_KEY]: a });
}

/* ---------------- http ---------------- */
async function jsonFetch(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const e = data && data.error;
    const msg = (e && (e.message || e.error_description)) || (typeof e === 'string' ? e : '') ||
      (data && data.message) || res.statusText || 'request failed';
    throw Object.assign(new Error(`${res.status}: ${msg}`), { status: res.status });
  }
  return data;
}
const bearer = (token, extra) => ({ Authorization: `Bearer ${token}`, ...(extra || {}) });

/* ---------------- Google auth ---------------- */
async function googleAuthorize(interactive, loginHint) {
  const { googleClientId } = await getSettings();
  if (!googleClientId) throw new Error('Google OAuth Client ID is not set. Open the extension settings and add it.');
  const params = {
    client_id: googleClientId,
    response_type: 'token',
    redirect_uri: chrome.identity.getRedirectURL(),
    scope: GOOGLE_SCOPES,
    include_granted_scopes: 'true',
    prompt: interactive ? 'select_account' : 'none'
  };
  if (loginHint) params.login_hint = loginHint;
  const redirect = await chrome.identity.launchWebAuthFlow({
    url: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(params),
    interactive
  });
  if (!redirect) throw new Error('Google sign-in was cancelled.');
  const p = new URLSearchParams(new URL(redirect).hash.slice(1));
  if (p.get('error')) throw new Error('Google sign-in failed: ' + p.get('error'));
  return { token: p.get('access_token'), expiresAt: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000 - 60000 };
}
async function googleUserinfo(token) {
  return jsonFetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: bearer(token) });
}
async function connectGoogle() {
  const t = await googleAuthorize(true);
  const info = await googleUserinfo(t.token);
  const accounts = await getAccounts();
  accounts.google[info.email] = { email: info.email, name: info.name || '', token: t.token, expiresAt: t.expiresAt };
  await saveAccounts(accounts);
  return { id: info.email, label: info.email };
}
async function googleToken(email) {
  const accounts = await getAccounts();
  const acc = accounts.google[email];
  if (!acc) throw new Error('Google account is not connected: ' + email);
  if (acc.expiresAt > Date.now()) return acc.token;
  let t;
  try { t = await googleAuthorize(false, email); } catch (e) { t = await googleAuthorize(true, email); }
  const info = await googleUserinfo(t.token);
  if (info.email !== email) throw new Error(`You signed in as ${info.email}, but this export targets ${email}.`);
  acc.token = t.token;
  acc.expiresAt = t.expiresAt;
  await saveAccounts(accounts);
  return acc.token;
}

/* ---------------- GitHub auth (least-privilege public_repo default + Fine-Grained PAT) ---------------- */
async function connectGithub(onCode, requestedScope) {
  const settings = await getSettings();
  const githubClientId = settings.githubClientId;
  if (!githubClientId) throw new Error('GitHub OAuth Client ID is not set. Open the extension settings to add a Client ID or connect a Fine-Grained PAT.');
  const effectiveScope = normalizeGithubScope(requestedScope || settings.githubScope);
  const jsonHdr = { Accept: 'application/json', 'Content-Type': 'application/json' };
  const d = await jsonFetch('https://github.com/login/device/code', {
    method: 'POST', headers: jsonHdr, body: JSON.stringify({ client_id: githubClientId, scope: effectiveScope })
  });
  if (!d.device_code) throw new Error(d.error_description || 'GitHub did not start the device flow. Enable "Device Flow" on your OAuth app.');
  onCode({ user_code: d.user_code, verification_uri: d.verification_uri, scope: effectiveScope });
  const deadline = Date.now() + d.expires_in * 1000;
  let interval = d.interval || 5;
  while (Date.now() < deadline) {
    await sleep(interval * 1000);
    const t = await jsonFetch('https://github.com/login/oauth/access_token', {
      method: 'POST', headers: jsonHdr,
      body: JSON.stringify({ client_id: githubClientId, device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' })
    });
    if (t.access_token) {
      const user = await jsonFetch('https://api.github.com/user', { headers: bearer(t.access_token, { Accept: 'application/vnd.github+json' }) });
      const accounts = await getAccounts();
      accounts.github[user.login] = { login: user.login, name: user.name || '', token: t.access_token, scope: effectiveScope, authType: 'oauth_device' };
      await saveAccounts(accounts);
      return { id: user.login, label: user.login, scope: effectiveScope };
    }
    if (t.error === 'authorization_pending') continue;
    if (t.error === 'slow_down') { interval += 5; continue; }
    throw new Error(t.error_description || t.error || 'GitHub authorization failed.');
  }
  throw new Error('Timed out waiting for GitHub authorization.');
}

async function connectGithubPat(msg, sender) {
  if (!isTrustedExtensionPageSender(sender)) {
    throw makeSwError('FORBIDDEN_SENDER', 'GitHub tokens can only be configured from trusted extension pages.');
  }
  const token = typeof (msg && msg.token) === 'string' ? msg.token.trim() : '';
  if (!token) throw new Error('Paste a GitHub Fine-Grained Personal Access Token first.');
  const user = await jsonFetch('https://api.github.com/user', {
    headers: bearer(token, { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' })
  });
  const accounts = await getAccounts();
  accounts.github[user.login] = { login: user.login, name: user.name || '', token, scope: 'fine_grained_pat', authType: 'pat' };
  await saveAccounts(accounts);
  return { id: user.login, label: user.login, scope: 'fine_grained_pat' };
}

/* ---------------- accounts API for the UI ---------------- */
async function listAccounts() {
  const [a, s] = await Promise.all([getAccounts(), getSettings()]);
  const hasGhAccounts = Object.keys(a.github).length > 0;
  return {
    google: Object.values(a.google).map((x) => ({ id: x.email, label: x.email })),
    github: Object.values(a.github).map((x) => ({ id: x.login, label: x.login, scope: x.scope || 'repo' })),
    config: {
      google: !!s.googleClientId,
      github: !!(s.githubClientId || hasGhAccounts),
      githubClientId: !!s.githubClientId,
      githubScope: normalizeGithubScope(s.githubScope)
    },
    partSize: s.partSize || 25000
  };
}
async function disconnect(provider, id) {
  const a = await getAccounts();
  if (provider === 'google' && a.google[id]) {
    try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(a.google[id].token), { method: 'POST' }); } catch (e) { /* best effort */ }
    delete a.google[id];
  } else if (provider === 'github') delete a.github[id];
  await saveAccounts(a);
  return { ok: true };
}

/* ---------------- Google Drive / Docs ---------------- */
const DRIVE = 'https://www.googleapis.com/drive/v3';
async function driveCreateFolder(token, name) {
  return jsonFetch(`${DRIVE}/files?fields=id,webViewLink`, {
    method: 'POST', headers: bearer(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' })
  });
}
async function driveUpload(token, folderId, name, mime, bytes) {
  const boundary = 'dsx' + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, parents: [folderId] });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime || 'application/octet-stream'}\r\n\r\n`,
    bytes,
    `\r\n--${boundary}--`
  ]);
  return jsonFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST', headers: bearer(token, { 'Content-Type': `multipart/related; boundary=${boundary}` }), body
  });
}
async function driveShareAnyone(token, fileId) {
  return jsonFetch(`${DRIVE}/files/${fileId}/permissions`, {
    method: 'POST', headers: bearer(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ role: 'reader', type: 'anyone' })
  });
}
async function createGoogleDoc(token, folderId, title, text) {
  const jsonHdr = bearer(token, { 'Content-Type': 'application/json' });
  const doc = await jsonFetch('https://docs.googleapis.com/v1/documents', { method: 'POST', headers: jsonHdr, body: JSON.stringify({ title }) });
  for (const chunk of DSX.chunkText(text, 50000)) {
    await jsonFetch(`https://docs.googleapis.com/v1/documents/${doc.documentId}:batchUpdate`, {
      method: 'POST', headers: jsonHdr,
      body: JSON.stringify({ requests: [{ insertText: { endOfSegmentLocation: { segmentId: '' }, text: chunk } }] })
    });
  }
  const meta = await jsonFetch(`${DRIVE}/files/${doc.documentId}?fields=parents`, { headers: bearer(token) });
  const remove = (meta.parents || []).join(',');
  await jsonFetch(`${DRIVE}/files/${doc.documentId}?addParents=${folderId}${remove ? `&removeParents=${remove}` : ''}&fields=id`, {
    method: 'PATCH', headers: jsonHdr, body: '{}'
  });
  return { id: doc.documentId, url: `https://docs.google.com/document/d/${doc.documentId}/edit` };
}
async function exportToDrive(job, files, progress) {
  const token = await googleToken(job.account);
  const cfg = job.google || {};
  const folder = await driveCreateFolder(token, cfg.folderName || job.title);
  const folderUrl = `https://drive.google.com/drive/folders/${folder.id}`;
  progress(5, 'Created Drive folder');
  const links = [{ label: 'Open Drive folder', url: folderUrl }];
  const shareIds = [];
  const fileLinks = new Map();
  if (job.saveAttachmentFiles) {
    const todo = job.attachments.filter((a) => files.has(a.idx));
    for (let i = 0; i < todo.length; i++) {
      const a = todo[i];
      progress(5 + Math.round((i / Math.max(1, todo.length)) * 55), `Uploading ${a.fileName} (${i + 1}/${todo.length})`);
      const f = files.get(a.idx);
      const up = await driveUpload(token, folder.id, a.fileName, f.meta.mime, DSX.concatBytes(f.chunks));
      fileLinks.set(a.idx, up.webViewLink || `https://drive.google.com/file/d/${up.id}/view`);
      shareIds.push(up.id);
    }
  }
  const docs = DSX.composeDocs(job.docs, job.attachments, {
    embed: job.embedAttachments,
    linkFor: (a) => fileLinks.get(a.idx) || ''
  });
  const combined = job.layout !== 'parts';
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i];
    progress(60 + Math.round((i / docs.length) * 30), `Writing ${d.name}`);
    if (combined) {
      const pieces = DSX.chunkText(d.text, DOC_LIMIT);
      for (let p = 0; p < pieces.length; p++) {
        const title = pieces.length > 1 ? `${job.title} (part ${p + 1})` : job.title;
        const doc = await createGoogleDoc(token, folder.id, title, pieces[p]);
        links.push({ label: pieces.length > 1 ? `Google Doc (part ${p + 1})` : 'Open Google Doc', url: doc.url });
        shareIds.push(doc.id);
      }
    } else {
      const up = await driveUpload(token, folder.id, d.name, 'text/plain', DSX.encodeUtf8(d.text));
      shareIds.push(up.id);
    }
  }
  if (cfg.visibility === 'anyone') {
    progress(92, 'Making items viewable by anyone with the link');
    await driveShareAnyone(token, folder.id);
    for (const id of shareIds) await driveShareAnyone(token, id);
  }
  progress(100, 'Done');
  return { links, message: `Exported to Google Drive (${cfg.visibility === 'anyone' ? 'anyone with the link can view' : 'private'}).` };
}

/* ---------------- GitHub ---------------- */
async function exportToGithub(job, files, progress) {
  const acc = (await getAccounts()).github[job.account];
  if (!acc) throw new Error('GitHub account is not connected: ' + job.account);
  const cfg = job.github || {};
  const gh = (path, init) => jsonFetch('https://api.github.com' + path, {
    ...(init || {}),
    headers: bearer(acc.token, { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' })
  });
  let repoInfo;
  if (cfg.mode === 'new') {
    progress(5, 'Creating repository');
    repoInfo = await gh('/user/repos', {
      method: 'POST',
      body: JSON.stringify({ name: cfg.repo, private: cfg.visibility !== 'public', auto_init: true, description: 'Exported with Doc Stream Exporter' })
    });
  } else {
    const [o, r] = String(cfg.repo || '').split('/');
    if (!o || !r) throw new Error('Enter the repository as owner/name.');
    repoInfo = await gh(`/repos/${o}/${r}`);
  }
  const owner = repoInfo.owner.login;
  const repo = repoInfo.name;
  const branch = cfg.branch || repoInfo.default_branch || 'main';
  const branchSha = async (b) => {
    for (let attempt = 0; attempt < 6; attempt++) {
      try { return (await gh(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(b)}`)).object.sha; }
      catch (e) {
        if (e.status !== 404 && e.status !== 409) throw e;
        if (cfg.mode !== 'new' || attempt === 5) return null; // freshly created repos need a moment
        await sleep(1000);
      }
    }
    return null;
  };
  progress(15, 'Reading branch');
  let headSha = await branchSha(branch);
  if (!headSha && branch !== repoInfo.default_branch) {
    const base = await branchSha(repoInfo.default_branch);
    if (base) {
      await gh(`/repos/${owner}/${repo}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base }) });
      headSha = base;
    }
  }
  if (!headSha) throw new Error('This repository has no commits yet. Add a README on GitHub (or use "New repository") and try again.');
  const baseDir = String(cfg.path || '').replace(/^\/+|\/+$/g, '');
  const prefix = baseDir ? baseDir + '/' : '';
  const fileLinks = new Map();
  const entries = []; // {path, bytes}
  if (job.saveAttachmentFiles) {
    job.attachments.forEach((a) => {
      if (files.has(a.idx)) {
        entries.push({ path: `${prefix}attachments/${a.fileName}`, bytes: DSX.concatBytes(files.get(a.idx).chunks) });
        fileLinks.set(a.idx, `attachments/${a.fileName}`);
      }
    });
  }
  DSX.composeDocs(job.docs, job.attachments, { embed: job.embedAttachments, linkFor: (a) => fileLinks.get(a.idx) || '' })
    .forEach((d) => entries.push({ path: prefix + d.name, bytes: DSX.encodeUtf8(d.text) }));
  const tree = [];
  for (let i = 0; i < entries.length; i++) {
    progress(20 + Math.round((i / entries.length) * 60), `Uploading ${entries[i].path}`);
    const blob = await gh(`/repos/${owner}/${repo}/git/blobs`, {
      method: 'POST', body: JSON.stringify({ content: DSX.bytesToBase64(entries[i].bytes), encoding: 'base64' })
    });
    tree.push({ path: entries[i].path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  progress(85, 'Creating commit');
  const baseCommit = await gh(`/repos/${owner}/${repo}/git/commits/${headSha}`);
  const newTree = await gh(`/repos/${owner}/${repo}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree }) });
  const commit = await gh(`/repos/${owner}/${repo}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({ message: cfg.message || `Add export: ${job.title}`, tree: newTree.sha, parents: [headSha] })
  });
  await gh(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
  progress(100, 'Done');
  const where = baseDir ? `/tree/${branch}/${baseDir}` : `/tree/${branch}`;
  return {
    links: [
      { label: 'Open in GitHub', url: `https://github.com/${owner}/${repo}${where}` },
      { label: 'View commit', url: commit.html_url || `https://github.com/${owner}/${repo}/commit/${commit.sha}` }
    ],
    message: `Committed ${entries.length} file(s) to ${owner}/${repo} (${repoInfo.private ? 'private' : 'public'}).`
  };
}

/* ---------------- plumbing & allowlists ---------------- */
const CONTENT_SCRIPT_FILES = [
  'shared.js',
  'content/platforms.js',
  'content/normalize.js',
  'content/curate.js',
  'content/importers.js',
  'content/scanner.js',
  'content/adapters.js',
  'content/archive.js',
  'content/exporter.js',
  'content/ui.js',
  'content/dialog.js',
  'content/archive-ui.js',
  'content/project.js',
  'content/main.js'
];
const PENDING_IMPORT_KEY = 'dsx_pending_project_import';
const ALLOWED_FETCH_HOST_RE = /^(chatgpt\.com|chat\.openai\.com|([a-z0-9-]+\.)*oaiusercontent\.com|([a-z0-9-]+\.)*blob\.core\.windows\.net|gemini\.google\.com|share\.gemini\.google|([a-z0-9-]+\.)*googleusercontent\.com|claude\.ai|vertexaisearch\.cloud\.google\.com|generativelanguage\.googleapis\.com)$/i;

function isAllowedFetchUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    return ALLOWED_FETCH_HOST_RE.test(u.hostname);
  } catch (_) {
    return false;
  }
}

function supportedPlatformForUrl(rawUrl) {
  if (DSX && DSX.platforms && typeof DSX.platforms.detectHostPlatform === 'function') {
    return DSX.platforms.detectHostPlatform(rawUrl);
  }
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (/^(chatgpt\.com|chat\.openai\.com)$/i.test(u.hostname)) return 'ChatGPT';
    if (/^(gemini\.google\.com|share\.gemini\.google)$/i.test(u.hostname)) return 'Gemini';
    if (/^claude\.ai$/i.test(u.hostname)) return 'Claude';
    if (/^vertexaisearch\.cloud\.google\.com$/i.test(u.hostname)) return 'Gemini Enterprise';
    return null;
  } catch (_) {
    return null;
  }
}

function isAllowedSender(sender) {
  if (!sender) return true;
  if (chrome.runtime && chrome.runtime.id && sender.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  const senderUrl = sender.url || (sender.tab && sender.tab.url) || '';
  if (!senderUrl) return !sender.tab;
  if (String(senderUrl).startsWith('chrome-extension://')) return true;
  try {
    const su = new URL(String(senderUrl));
    if (/^(?:www\.)?google\.com$/i.test(su.hostname)) {
      const c = DSX && DSX.platforms && typeof DSX.platforms.classify === 'function'
        ? DSX.platforms.classify(senderUrl)
        : null;
      return Boolean(c && c.platform === 'google-ai-mode');
    }
  } catch (_) {
    return false;
  }
  return supportedPlatformForUrl(senderUrl) !== null;
}

async function runExport(job, files, progress) {
  if (job.destination === 'gdrive') return exportToDrive(job, files, progress);
  if (job.destination === 'github') return exportToGithub(job, files, progress);
  throw new Error('Unknown destination: ' + job.destination);
}

const COOKIE_FETCH_HOST_RE = /^(chatgpt\.com|claude\.ai|gemini\.google\.com)$/i;

function fetchCredentialsForUrl(rawUrl) {
  const u = new URL(String(rawUrl || '').trim());
  return COOKIE_FETCH_HOST_RE.test(u.hostname) ? 'include' : 'omit';
}

async function fetchForContent(url) {
  if (!isAllowedFetchUrl(url) || /^generativelanguage\.googleapis\.com$/i.test(new URL(url).hostname)) {
    throw new Error('Refused background fetch for untrusted or non-HTTPS URL.');
  }
  const res = await fetch(url, { credentials: fetchCredentialsForUrl(url) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > 40 * 1024 * 1024) throw new Error('File is larger than 40 MB');
  return { b64: DSX.bytesToBase64(buf), mime: res.headers.get('content-type') || '' };
}

async function handleClientStateStorage(msg, sender) {
  if (!isAllowedSender(sender)) {
    throw makeSwError('UNAUTHORIZED_SENDER', 'Unauthorized message sender.');
  }
  const key = String((msg && msg.key) || '');
  if (!CLIENT_STATE_ALLOWLIST.has(key)) {
    throw makeSwError('FORBIDDEN_STORAGE_KEY', 'Content scripts cannot access protected storage key: ' + key);
  }
  const op = String((msg && msg.op) || '');
  if (op === 'get') {
    const r = await chrome.storage.local.get(key);
    return { ok: true, value: r && Object.prototype.hasOwnProperty.call(r, key) ? r[key] : null };
  }
  if (op === 'set') {
    await chrome.storage.local.set({ [key]: msg.value });
    return { ok: true };
  }
  if (op === 'remove') {
    await chrome.storage.local.remove(key);
    return { ok: true };
  }
  throw makeSwError('INVALID_STORAGE_OP', 'Unsupported client-state operation.');
}

function safePost(port, msg) { try { port.postMessage(msg); } catch (e) { /* port closed */ } }

function handleExportPort(port) {
  let job = null;
  const files = new Map();
  port.onMessage.addListener(async (msg) => {
    try {
      if (msg.op === 'job') job = msg.job;
      else if (msg.op === 'file-begin') files.set(msg.idx, { meta: msg.meta, chunks: [] });
      else if (msg.op === 'file-chunk') files.get(msg.idx).chunks.push(DSX.base64ToBytes(msg.b64));
      else if (msg.op === 'run') {
        const result = await runExport(job, files, (pct, message) => safePost(port, { op: 'progress', pct, message }));
        safePost(port, { op: 'done', result });
      }
    } catch (e) {
      safePost(port, { op: 'error', message: e && e.message ? e.message : String(e) });
    }
  });
}

function handleAuthPort(port) {
  port.onMessage.addListener(async (msg) => {
    if (msg.op !== 'connect') return;
    try {
      const account = msg.provider === 'google'
        ? await connectGoogle()
        : await connectGithub((c) => safePost(port, { op: 'code', ...c }), msg.scope);
      safePost(port, { op: 'connected', account });
    } catch (e) {
      safePost(port, { op: 'error', message: e && e.message ? e.message : String(e) });
    }
  });
}

function normalizeProjectShareUrl(rawUrl) {
  let u;
  try { u = new URL(String(rawUrl || '').trim()); }
  catch (_) { throw new Error('Enter a valid HTTPS Project, conversation, or share URL.'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) {
    throw new Error('Project/share links must use HTTPS without embedded credentials or custom ports.');
  }
  const classified = DSX && DSX.platforms && typeof DSX.platforms.classify === 'function'
    ? DSX.platforms.classify(rawUrl)
    : null;
  if (classified) {
    const preservedPath = u.origin.toLowerCase() === new URL(classified.canonicalUrl).origin.toLowerCase()
      ? u.origin + u.pathname.replace(/\/+$/, '')
      : classified.canonicalUrl;
    return preservedPath + u.search;
  }
  if (/^(chatgpt\.com|chat\.openai\.com)$/i.test(u.hostname) && /^\/projects\/?$/i.test(u.pathname)) {
    return u.origin + u.pathname.replace(/\/+$/, '') + u.search;
  }
  const hostPlatform = supportedPlatformForUrl(rawUrl);
  if (!hostPlatform) {
    throw new Error('Only ChatGPT, Claude, Consumer Gemini, and Gemini Enterprise links are supported.');
  }
  throw new Error('URL does not match a supported ' + hostPlatform + ' conversation, Project, or share link.');
}

async function registerPlatformContentScripts(target) {
  const spec = DSX && DSX.platforms && typeof DSX.platforms.scriptSpecForTarget === 'function'
    ? DSX.platforms.scriptSpecForTarget(target)
    : null;
  if (!spec) {
    return { ok: true, registered: false, static: true };
  }
  const matches = Array.from(spec.matches);
  const permOrigins = Array.from(spec.origins || matches);
  if (chrome.permissions && typeof chrome.permissions.contains === 'function') {
    const granted = await chrome.permissions.contains({ origins: permOrigins });
    if (!granted) {
      throw new Error('Host permission not granted for ' + permOrigins.join(', '));
    }
  }
  if (!chrome.scripting || typeof chrome.scripting.registerContentScripts !== 'function') {
    return { ok: true, id: spec.id, platform: spec.platform, registered: false, matches };
  }
  const definition = {
    id: spec.id,
    matches,
    js: CONTENT_SCRIPT_FILES.slice(),
    runAt: 'document_idle',
    allFrames: false,
    ...(spec.persistAcrossSessions ? { persistAcrossSessions: true } : {})
  };
  let alreadyRegistered = false;
  if (typeof chrome.scripting.getRegisteredContentScripts === 'function') {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [spec.id] });
    alreadyRegistered = Array.isArray(existing) && existing.some((s) => s && s.id === spec.id);
  }
  if (alreadyRegistered) {
    if (typeof chrome.scripting.updateContentScripts === 'function') {
      await chrome.scripting.updateContentScripts([definition]);
    }
  } else {
    await chrome.scripting.registerContentScripts([definition]);
  }
  return { ok: true, id: spec.id, platform: spec.platform, registered: true, updated: alreadyRegistered, matches };
}

function eligiblePlatformForTabUrl(rawUrl) {
  if (!rawUrl) return null;
  const base = supportedPlatformForUrl(rawUrl);
  if (base) return base;
  if (DSX && DSX.platforms && typeof DSX.platforms.classify === 'function') {
    const c = DSX.platforms.classify(rawUrl);
    if (c && c.platform === 'google-ai-mode') return 'Google AI Mode';
  }
  return null;
}

async function listEligibleTabs() {
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function') return { tabs: [] };
  const allTabs = await chrome.tabs.query({});
  const eligible = [];
  for (const tab of allTabs || []) {
    const tabUrl = typeof tab.url === 'string' ? tab.url : '';
    const platform = eligiblePlatformForTabUrl(tabUrl);
    if (!platform || typeof tab.id !== 'number') continue;
    const classified = (DSX && DSX.platforms && typeof DSX.platforms.classify === 'function')
      ? DSX.platforms.classify(tab.url || '')
      : null;
    eligible.push({
      id: tab.id,
      title: tab.title || platform,
      url: tab.url,
      platform,
      platformId: classified ? classified.platform : platform.toLowerCase().replace(/\s+/g, '-'),
      kind: classified ? classified.kind : null,
      requiresOptionalPermission: !!(DSX && DSX.platforms && DSX.platforms.requiresOptionalPermission(tab.url || '')),
      active: !!tab.active,
      currentWindow: !!tab.highlighted || !!tab.active
    });
  }
  return { tabs: eligible };
}

async function activateTabs(tabIds, mode) {
  if (!Array.isArray(tabIds) || !tabIds.length) throw new Error('Select at least one tab to activate.');
  const msgType = mode === 'hide' ? 'dsx:hide-panel' : (mode === 'toggle' ? 'dsx:toggle-panel' : 'dsx:show-panel');
  let activatedCount = 0;
  for (const rawId of tabIds) {
    const tabId = Number(rawId);
    if (!Number.isInteger(tabId)) continue;
    if (chrome.tabs && typeof chrome.tabs.get === 'function') {
      let tabInfo = null;
      try { tabInfo = await chrome.tabs.get(tabId); } catch (_) { tabInfo = null; }
      if (!tabInfo || !eligiblePlatformForTabUrl(tabInfo.url || '')) continue;
    }
    try {
      await chrome.tabs.sendMessage(tabId, { type: msgType });
      activatedCount++;
    } catch (_) {
      if (mode !== 'hide' && chrome.scripting && typeof chrome.scripting.executeScript === 'function') {
        await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPT_FILES });
        await chrome.tabs.sendMessage(tabId, { type: msgType });
        activatedCount++;
      }
    }
  }
  return { ok: true, activatedCount };
}

async function routePlatformLink(rawUrl) {
  const normalizedUrl = normalizeProjectShareUrl(rawUrl);
  const classified = (DSX && DSX.platforms && typeof DSX.platforms.classify === 'function')
    ? DSX.platforms.classify(normalizedUrl) || DSX.platforms.classify(rawUrl)
    : null;
  if (DSX && DSX.platforms && DSX.platforms.requiresOptionalPermission(normalizedUrl)) {
    await registerPlatformContentScripts({ url: normalizedUrl });
  }
  await chrome.storage.local.set({
    [PENDING_IMPORT_KEY]: {
      url: normalizedUrl,
      canonicalUrl: classified ? classified.canonicalUrl : normalizedUrl,
      platform: classified ? classified.platform : 'chatgpt',
      kind: classified ? classified.kind : 'project',
      id: classified ? classified.id : null,
      accountIndex: classified ? classified.accountIndex : null,
      requestedAt: new Date().toISOString()
    }
  });
  if (chrome.tabs && typeof chrome.tabs.create === 'function') {
    await chrome.tabs.create({ url: normalizedUrl, active: true });
  }
  return {
    ok: true,
    normalizedUrl,
    classified: classified || null,
    platform: classified ? classified.platform : 'chatgpt',
    kind: classified ? classified.kind : 'project'
  };
}

async function openProjectLinkImport(rawUrl) {
  return routePlatformLink(rawUrl);
}

/* ---------------- Optional Session-Isolated Gemini AI Indexing ---------------- */
const AI_SESSION_KEY = 'dsx_gemini_api_key_session_v1';
const AI_PERSISTED_LOCAL_KEY = 'dsx_gemini_api_key_optin_local_v1';
const GEMINI_AI_ORIGIN = 'https://generativelanguage.googleapis.com/*';
const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';

function makeSwError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function getSessionStore() {
  if (!chrome || !chrome.storage || !chrome.storage.session) {
    throw makeSwError('AI_SESSION_UNAVAILABLE', 'chrome.storage.session is unavailable in this environment.');
  }
  return chrome.storage.session;
}

async function ensureSessionTrustedOnly(sessionStore) {
  if (typeof sessionStore.setAccessLevel === 'function') {
    try {
      await sessionStore.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    } catch (_) {
      // Default MV3 access level is already TRUSTED_CONTEXTS (inaccessible to content scripts).
    }
  }
}

function isTrustedExtensionPageSender(sender) {
  if (!sender) return true;
  if (chrome.runtime && chrome.runtime.id && sender.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  const senderUrl = String(sender.url || (sender.tab && sender.tab.url) || '');
  if (!senderUrl) return !sender.tab;
  return senderUrl.startsWith('chrome-extension://');
}

async function setAiSessionConfig(msg, sender) {
  if (!isTrustedExtensionPageSender(sender)) {
    throw makeSwError('AI_FORBIDDEN_SENDER', 'Gemini API keys can only be configured from trusted extension pages, never from content scripts.');
  }
  const sessionStore = getSessionStore();
  await ensureSessionTrustedOnly(sessionStore);

  const apiKey = typeof (msg && msg.apiKey) === 'string' ? msg.apiKey.trim() : '';
  const enabled = Boolean(msg && msg.enabled && apiKey);
  const model = String((msg && msg.model) || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;

  if (!apiKey) {
    await sessionStore.remove(AI_SESSION_KEY);
    if (chrome.storage && chrome.storage.local) {
      await chrome.storage.local.remove(AI_PERSISTED_LOCAL_KEY);
    }
    return { ok: true, enabled: false, hasKey: false, persisted: false };
  }

  await sessionStore.set({
    [AI_SESSION_KEY]: {
      enabled,
      apiKey,
      model,
      updatedAt: new Date().toISOString()
    }
  });

  // Security invariant: Gemini API key is NEVER written to chrome.storage.local or sync; clear any legacy key.
  if (chrome.storage && chrome.storage.local) {
    await chrome.storage.local.remove(AI_PERSISTED_LOCAL_KEY);
  }

  return { ok: true, enabled, hasKey: true, model, persisted: false };
}

async function getAiSessionStatus() {
  if (!chrome || !chrome.storage || !chrome.storage.session) {
    return { ok: true, enabled: false, hasKey: false, model: DEFAULT_GEMINI_MODEL };
  }
  const raw = await chrome.storage.session.get(AI_SESSION_KEY);
  const cfg = raw && raw[AI_SESSION_KEY];
  return {
    ok: true,
    enabled: Boolean(cfg && cfg.enabled && cfg.apiKey),
    hasKey: Boolean(cfg && cfg.apiKey),
    model: String((cfg && cfg.model) || DEFAULT_GEMINI_MODEL)
  };
}

async function handleAiIndex(msg, sender) {
  if (!isAllowedSender(sender)) {
    throw makeSwError('UNAUTHORIZED_SENDER', 'Unauthorized message sender.');
  }
  if (!msg || msg.consentAcknowledged !== true) {
    throw makeSwError('AI_CONSENT_REQUIRED', 'Explicit per-run consent is required before sending link metadata to Gemini.');
  }

  const sessionStore = getSessionStore();
  const stored = await sessionStore.get(AI_SESSION_KEY);
  const aiCfg = stored && stored[AI_SESSION_KEY];
  if (!aiCfg || aiCfg.enabled !== true) {
    throw makeSwError('AI_DISABLED', 'Optional AI link indexing is disabled.');
  }
  const apiKey = typeof aiCfg.apiKey === 'string' ? aiCfg.apiKey.trim() : '';
  if (!apiKey) {
    throw makeSwError('AI_KEY_MISSING', 'No Gemini API key is present in chrome.storage.session.');
  }

  if (chrome.permissions && typeof chrome.permissions.contains === 'function') {
    const granted = await chrome.permissions.contains({ origins: [GEMINI_AI_ORIGIN] });
    if (!granted) {
      throw makeSwError('AI_PERMISSION_MISSING', 'Optional host permission for generativelanguage.googleapis.com has not been granted.');
    }
  }

  const items = Array.isArray(msg.items) ? msg.items : [];
  if (!items.length) {
    return { requestId: msg.requestId || null, results: [] };
  }

  const sanitizedItems = items.slice(0, 100).map((it, idx) => ({
    id: String((it && it.id) !== undefined ? it.id : ('item-' + (idx + 1))),
    text: String((it && it.text) || '').slice(0, 500)
  }));

  const rawModel = String(aiCfg.model || DEFAULT_GEMINI_MODEL).trim();
  const safeModel = /^gemini-[A-Za-z0-9._-]+$/.test(rawModel) ? rawModel : DEFAULT_GEMINI_MODEL;
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(safeModel) + ':generateContent';
  if (!isAllowedFetchUrl(endpoint)) {
    throw makeSwError('UNTRUSTED_AI_ENDPOINT', 'Refused outbound AI request to non-allowlisted endpoint.');
  }

  const promptText = [
    'Classify each link item into a short category and 1-sentence summary.',
    'Return ONLY a JSON array of objects with keys: "id", "category", "summary".',
    JSON.stringify(sanitizedItems)
  ].join('\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
    })
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw makeSwError('AI_HTTP_ERROR', 'Gemini API returned HTTP ' + res.status);
  }

  let parsedPayload = null;
  try { parsedPayload = bodyText ? JSON.parse(bodyText) : null; } catch (_) { parsedPayload = null; }
  const candidateText = parsedPayload &&
    Array.isArray(parsedPayload.candidates) &&
    parsedPayload.candidates[0] &&
    parsedPayload.candidates[0].content &&
    Array.isArray(parsedPayload.candidates[0].content.parts) &&
    parsedPayload.candidates[0].content.parts[0] &&
    parsedPayload.candidates[0].content.parts[0].text;

  let results = [];
  if (typeof candidateText === 'string' && candidateText.trim()) {
    try {
      const candidateJson = JSON.parse(candidateText.trim());
      if (Array.isArray(candidateJson)) results = candidateJson;
      else if (candidateJson && Array.isArray(candidateJson.results)) results = candidateJson.results;
    } catch (_) {
      results = [];
    }
  } else if (Array.isArray(parsedPayload && parsedPayload.results)) {
    results = parsedPayload.results;
  }

  return {
    requestId: msg.requestId || null,
    results
  };
}

if (chrome.action && chrome.action.onClicked) chrome.action.onClicked.addListener((tab) => {
  if (!tab || !tab.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'dsx:toggle-panel' }).catch(() => {
    // The active tab is not a supported page or the content script is not ready.
  });
});

chrome.runtime.onConnect.addListener((port) => {
  if (!isAllowedSender(port && port.sender)) {
    try { port.disconnect(); } catch (_) { /* ignore */ }
    return;
  }
  if (port.name === 'dsx-export') handleExportPort(port);
  else if (port.name === 'dsx-auth') handleAuthPort(port);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!isAllowedSender(sender)) {
      throw new Error('Unauthorized message sender.');
    }
    switch (msg && msg.type) {
      case 'dsx:accounts': return listAccounts();
      case 'dsx:disconnect': return disconnect(msg.provider, msg.id);
      case 'dsx:open-options': chrome.runtime.openOptionsPage(); return { ok: true };
      case 'dsx:fetch': return fetchForContent(msg.url);
      case 'dsx:client-state': return handleClientStateStorage(msg, sender);
      case 'dsx:connect-github-pat': return connectGithubPat(msg, sender);
      case 'dsx:list-eligible-tabs':
        if (!isTrustedExtensionPageSender(sender)) throw makeSwError('FORBIDDEN_SENDER', 'Tab listing is restricted to trusted extension pages.');
        return listEligibleTabs();
      case 'dsx:activate-tabs':
        if (!isTrustedExtensionPageSender(sender)) throw makeSwError('FORBIDDEN_SENDER', 'Tab activation is restricted to trusted extension pages.');
        return activateTabs(msg.tabIds, msg.mode || 'show');
      case 'dsx:register-platform':
        if (!isTrustedExtensionPageSender(sender)) throw makeSwError('FORBIDDEN_SENDER', 'Platform registration is restricted to trusted extension pages.');
        return registerPlatformContentScripts(msg);
      case 'dsx:route-link': return routePlatformLink(msg.url);
      case 'dsx:open-project-link': return openProjectLinkImport(msg.url);
      case 'dsx:ai-status': return getAiSessionStatus();
      case 'dsx:ai-set-session-key': return setAiSessionConfig(msg, sender);
      case 'dsx:ai-index': return handleAiIndex(msg, sender);
      default: return { error: 'Unknown message' };
    }
  })().then(sendResponse, (e) => sendResponse({ error: e && e.message ? e.message : String(e) }));
  return true;
});

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    exportToDrive, exportToGithub, getAccounts, saveAccounts, listAccounts, googleToken,
    supportedPlatformForUrl, normalizeProjectShareUrl, listEligibleTabs, activateTabs,
    openProjectLinkImport, routePlatformLink, registerPlatformContentScripts,
    isAllowedSender, isAllowedFetchUrl, CONTENT_SCRIPT_FILES, DOC_LIMIT,
    handleAiIndex, setAiSessionConfig, getAiSessionStatus, AI_SESSION_KEY,
    lockStorageAreasOnBoot, handleClientStateStorage, fetchForContent, fetchCredentialsForUrl,
    connectGithub, connectGithubPat, DEFAULT_GITHUB_SCOPE, COOKIE_FETCH_HOST_RE
  };
}
