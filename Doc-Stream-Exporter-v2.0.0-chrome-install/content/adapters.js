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

  /** Pure function: ChatGPT /backend-api/conversation/<id> JSON -> {segments, attachments, title}. */
  function parseChatGPTConversation(json) {
    const mapping = (json && json.mapping) || {};
    const chain = [];
    const seen = new Set();
    let id = json && json.current_node;
    while (id && mapping[id] && !seen.has(id)) { seen.add(id); chain.push(mapping[id]); id = mapping[id].parent; }
    chain.reverse();

    const segments = [];
    const attachments = [];
    const byKey = new Map();
    const addAtt = (a) => {
      const key = a.source === 'sandbox' ? 'sandbox:' + a.sandboxPath : a.id;
      if (a.messageId && !a.messageRef) a.messageRef = 'id:' + a.messageId;
      const prev = byKey.get(key);
      if (prev) {
        if (a.source === 'upload') { prev.name = a.name; prev.mime = a.mime || prev.mime; prev.size = a.size || prev.size; }
        const related = a.messageId || (Array.isArray(a.messageIds) && a.messageIds[0]);
        if (related) {
          prev.messageIds = prev.messageIds || (prev.messageId ? [prev.messageId] : []);
          if (!prev.messageIds.includes(related)) prev.messageIds.push(related);
        }
        if (a.messageRef) {
          prev.messageRefs = prev.messageRefs || (prev.messageRef ? [prev.messageRef] : []);
          if (!prev.messageRefs.includes(a.messageRef)) prev.messageRefs.push(a.messageRef);
        }
        return;
      }
      if (a.messageId) a.messageIds = [a.messageId];
      if (a.messageRef) a.messageRefs = [a.messageRef];
      byKey.set(key, a);
      attachments.push(a);
    };

    chain.forEach((node) => {
      const m = node.message;
      if (!m) return;
      const role = m.author && m.author.role;
      if (role !== 'user' && role !== 'assistant' && role !== 'tool') return;
      if (m.metadata && m.metadata.is_visually_hidden_from_conversation) return;
      const lines = [];
      const content = m.content || {};
      if (Array.isArray(content.parts)) {
        content.parts.forEach((part) => {
          if (typeof part === 'string') { if (part) lines.push(part); return; }
          if (!part || typeof part !== 'object') return;
          if (part.content_type === 'image_asset_pointer' && part.asset_pointer) {
            const fid = String(part.asset_pointer).replace(/^[a-z-]+:\/\//i, '');
            const name = `image-${fid.slice(-8)}.png`;
            addAtt({ id: fid, name, mime: 'image/png', size: part.size_bytes || 0, source: 'image', messageId: m.id });
            lines.push(`[Image: ${name}]`);
          } else if (typeof part.text === 'string' && part.text) lines.push(part.text);
        });
      } else if (typeof content.text === 'string' && content.text) lines.push(content.text);

      ((m.metadata && m.metadata.attachments) || []).forEach((a) => {
        if (!a || !a.id) return;
        addAtt({ id: a.id, name: a.name || a.id, mime: a.mime_type || a.mimeType || '', size: a.size || 0, source: 'upload', messageId: m.id });
        lines.push(`[Attachment: ${a.name || a.id}]`);
      });

      const text = lines.join('\n').trim();
      if (!text) return;
      let mm;
      SANDBOX_RE.lastIndex = 0;
      while ((mm = SANDBOX_RE.exec(text))) {
        const path = mm[1];
        addAtt({ id: 'sandbox' + path, name: path.split('/').pop() || 'file', mime: '', size: 0, source: 'sandbox', sandboxPath: path, messageId: m.id });
      }
      const label = role === 'user' ? 'You' : role === 'assistant' ? 'ChatGPT' : 'Tool';
      const createdAt = m.create_time || m.created_at || m.timestamp || null;
      segments.push({
        id: m.id || node.id || `message-${segments.length + 1}`,
        messageId: m.id || node.id || null,
        messageRef: 'id:' + (m.id || node.id || ('message-' + (segments.length + 1))),
        parentNodeId: node.parent || null,
        parentId: node.parent && mapping[node.parent] && mapping[node.parent].message ? mapping[node.parent].message.id || null : null,
        timestamp: createdAt,
        createdAt,
        role,
        text: label + ':\n\n' + text
      });
    });
    return { segments, attachments, title: (json && json.title) || '' };
  }

  const chatgpt = {
    id: 'chatgpt',
    label: 'ChatGPT',
    matches: () => /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/.test(location.hostname),
    parse: parseChatGPTConversation,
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
    async fetchConversation() {
      const cid = this.getConversationId();
      if (!cid) throw new Error('Open a conversation first (the address should contain /c/...).');
      const res = await fetch(`/backend-api/conversation/${cid}`, { credentials: 'include', headers: await this.headers() });
      if (!res.ok) throw new Error(`ChatGPT API returned HTTP ${res.status}.`);
      const parsed = parseChatGPTConversation(await res.json());
      parsed.attachments.forEach((a) => { a.conversationId = cid; });
      return parsed;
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
      const fromUrl = decodeURIComponent((new URL(href).pathname.split('/').pop() || '').slice(0, 120));
      add(href, a.getAttribute('download') || fromUrl || (a.textContent || '').trim(), 'dom', a);
    });

    root.querySelectorAll('img[src]').forEach((img) => {
      if (isOwn(img) || !img.closest(MSG_SCOPE)) return;
      const src = img.currentSrc || img.src;
      if (!src || src.startsWith('data:image/svg')) return;
      const w = img.naturalWidth || img.width || 0;
      if (w && w < 64) return; // icons, avatars
      if (/avatar|profile|favicon|emoji/i.test(`${img.alt} ${img.className} ${src}`)) return;
      const fromUrl = decodeURIComponent((new URL(src, location.href).pathname.split('/').pop() || ''));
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
