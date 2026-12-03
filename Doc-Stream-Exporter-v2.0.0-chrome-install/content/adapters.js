/* Site adapters, attachment discovery and binary fetching. */
(function (g) {
  'use strict';
  const DSX = g.DSX;

  /* ---------- messaging with the background worker ---------- */
  DSX.rpc = function (msg) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          const err = chrome.runtime.lastError;
          if (err) return reject(new Error(err.message));
          if (res && res.error) return reject(new Error(res.error));
          resolve(res);
        });
      } catch (e) { reject(e); }
    });
  };

  /**
   * Fetch bytes. Same-origin / blob: URLs are fetched here (cookies + page auth work).
   * Cross-origin URLs are tried here first, then via the background worker
   * (which has host permissions and is not limited by page CORS).
   */
  DSX.fetchBinary = async function (url, opts) {
    opts = opts || {};
    const abs = new URL(url, location.href).href;
    const sameOrigin = abs.startsWith('blob:') || new URL(abs).origin === location.origin;
    let lastErr;
    try {
      const res = await fetch(abs, {
        credentials: sameOrigin ? 'include' : 'omit',
        headers: sameOrigin ? opts.headers || {} : {}
      });
      if (res.ok) {
        return { bytes: new Uint8Array(await res.arrayBuffer()), mime: res.headers.get('content-type') || '' };
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (e) { lastErr = e; }
    if (abs.startsWith('blob:') || sameOrigin) throw lastErr;
    const r = await DSX.rpc({ type: 'dsx:fetch', url: abs });
    return { bytes: DSX.base64ToBytes(r.b64), mime: r.mime || '' };
  };

  /* ---------- ChatGPT ---------- */
  const SANDBOX_RE = /sandbox:(\/[^\s)"'\]]+)/g;

  const chatgpt = {
    id: 'chatgpt',
    label: 'ChatGPT',
    matches: () => /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/.test(location.hostname),
    getConversationId() {
      const m = location.pathname.match(/\/c\/([0-9a-f-]{20,})/i);
      return m ? m[1] : '';
    },
    async token() {
      const res = await fetch('/api/auth/session', { credentials: 'include' });
      if (!res.ok) throw new Error(`Could not read your ChatGPT session (HTTP ${res.status}). Are you signed in?`);
      const j = await res.json();
      if (!j || !j.accessToken) throw new Error('ChatGPT did not return an access token. Sign in again and retry.');
      return j.accessToken;
    },
    async headers() {
      const h = { Authorization: 'Bearer ' + (await this.token()) };
      const did = (document.cookie.match(/(?:^|;\s*)oai-did=([^;]+)/) || [])[1];
      if (did) h['oai-device-id'] = did;
      return h;
    },
    async download(att) {
      const cid = att.conversationId || this.getConversationId();
      const headers = await this.headers();
      const id = encodeURIComponent(att.id);
      const candidates = att.source === 'sandbox'
        ? [`/backend-api/conversation/${cid}/interpreter/download?message_id=${encodeURIComponent(att.messageId)}&sandbox_path=${encodeURIComponent(att.sandboxPath)}`]
        : [`/backend-api/files/download/${id}?conversation_id=${cid}&inline=false`, `/backend-api/files/${id}/download`];
      let lastErr = new Error('No download endpoint answered.');
      for (const path of candidates) {
        try {
          const res = await fetch(path, { credentials: 'include', headers });
          if (!res.ok) { lastErr = new Error(`HTTP ${res.status}`); continue; }
          const j = await res.json();
          const url = j.download_url || j.url;
          if (!url) { lastErr = new Error(j.error_code || j.status || 'No download_url in response'); continue; }
          return await DSX.fetchBinary(url, { headers });
        } catch (e) { lastErr = e; }
      }
      throw lastErr;
    }
  };

  /* ---------- Gemini (no public conversation API: DOM based) ---------- */
  const gemini = {
    id: 'gemini',
    label: 'Gemini',
    matches: () => /(^|\.)gemini\.google\.com$/.test(location.hostname),
    fetchConversation: null
  };

  DSX.adapters = { chatgpt, gemini };
  DSX.getAdapter = () => [chatgpt, gemini].find((a) => a.matches()) || null;

  /* ---------- generic DOM attachment discovery ---------- */
  const FILE_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|json|zip|png|jpe?g|gif|webp|svg|py|js|ts|html|xml|mp3|wav|mp4|webm)(\?|#|$)/i;
  const MIME_BY_EXT = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown', json: 'application/json', zip: 'application/zip', html: 'text/html', xml: 'application/xml', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm' };
  const MSG_SCOPE = '[data-message-author-role], user-query, model-response, message-content, article';

  function safeDecode(value) {
    try { return decodeURIComponent(value); }
    catch (_) { return value; }
  }

  function guessMime(name) {
    const m = /\.([a-z0-9]+)(\?|#|$)/i.exec(name || '');
    return (m && MIME_BY_EXT[m[1].toLowerCase()]) || '';
  }

  DSX.discoverDomAttachments = function (root) {
    root = root || document.body;
    const found = [];
    const byUrl = new Map();
    const isOwn = (n) => DSX.uiHost && DSX.uiHost.contains(n);
    const add = (url, name, source, element) => {
      if (!url) return;
      const message = element && element.closest ? element.closest('[data-message-id], [data-message-author-role], user-query, model-response, message-content, article') : null;
      const messageId = message && (message.getAttribute('data-message-id') || message.getAttribute('data-id') || message.id) || null;
      const messageText = message ? (message.innerText || message.textContent || '').trim() : '';
      const messageRef = messageId ? 'id:' + messageId : messageText ? 't:' + messageText.slice(0, 120) : null;
      const previous = byUrl.get(url);
      if (previous) {
        if (messageId) {
          previous.messageIds = previous.messageIds || [];
          if (!previous.messageIds.includes(messageId)) previous.messageIds.push(messageId);
        }
        if (messageRef) {
          previous.messageRefs = previous.messageRefs || [];
          if (!previous.messageRefs.includes(messageRef)) previous.messageRefs.push(messageRef);
        }
        return;
      }
      const item = { id: url, url, name: DSX.sanitizeFilename(name, 'file-' + (found.length + 1)), mime: guessMime(name) || guessMime(url), size: 0, source, messageId, messageIds: messageId ? [messageId] : [], messageRef, messageRefs: messageRef ? [messageRef] : [], messageRole: message && message.getAttribute('data-message-author-role') || null };
      byUrl.set(url, item);
      found.push(item);
    };

    root.querySelectorAll('a[href]').forEach((a) => {
      if (isOwn(a)) return;
      const href = a.href;
      if (!/^(https?:|blob:)/i.test(href)) return;
      if (href.split('#')[0] === location.href.split('#')[0]) return;
      const isFile = a.hasAttribute('download') || FILE_EXT.test(href) || /(oaiusercontent|googleusercontent)\.com/.test(href);
      if (!isFile) return;
      const fromUrl = safeDecode((new URL(href).pathname.split('/').pop() || '').slice(0, 120));
      add(href, a.getAttribute('download') || fromUrl || (a.textContent || '').trim(), 'dom', a);
    });

    root.querySelectorAll('img[src]').forEach((img) => {
      if (isOwn(img) || !img.closest(MSG_SCOPE)) return;
      const src = img.currentSrc || img.src;
      if (!src || src.startsWith('data:image/svg')) return;
      const w = img.naturalWidth || img.width || 0;
      if (w && w < 64) return; // icons, avatars
      if (/avatar|profile|favicon|emoji/i.test(`${img.alt} ${img.className} ${src}`)) return;
      const fromUrl = safeDecode((new URL(src, location.href).pathname.split('/').pop() || ''));
      const base = (img.alt || '').trim() || fromUrl || 'image';
      add(src, FILE_EXT.test(base) ? base : base.slice(0, 60) + '.png', 'dom', img);
    });
    return found;
  };

  /** Download any attachment descriptor produced above. Returns {bytes, mime}. */
  DSX.downloadAttachment = async function (att) {
    if (att.source !== 'dom') {
      const ad = DSX.getAdapter();
      if (ad && ad.download) return ad.download(att);
    }
    return DSX.fetchBinary(att.url);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
