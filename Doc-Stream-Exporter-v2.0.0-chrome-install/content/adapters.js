/* Site adapters: zero-cost browser-session ChatGPT full-tree capture (with automatic DOM fallback),
 * Gemini DOM adapter, attachment discovery, and binary fetching. Zero paid APIs or external servers. */
(function (g) {
  'use strict';
  const DSX = g.DSX;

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
      lastErr = new Error('HTTP ' + res.status);
    } catch (e) { lastErr = e; }
    if (abs.startsWith('blob:') || sameOrigin) throw lastErr;
    const r = await DSX.rpc({ type: 'dsx:fetch', url: abs });
    return { bytes: DSX.base64ToBytes(r.b64), mime: r.mime || '' };
  };

  /* ---------- ChatGPT (Zero-Cost Logged-In Browser Session JSON + Multi-Branch Tree) ---------- */
  const SANDBOX_RE = /sandbox:(\/[^\s)"'\]]+)/g;

  function toIsoTime(val) {
    if (!val) return null;
    if (typeof val === 'number' && Number.isFinite(val)) {
      const ms = val > 1e12 ? val : val * 1000;
      return new Date(ms).toISOString();
    }
    const parsed = Date.parse(String(val));
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }

  function parseChatGPTConversation(json) {
    const mapping = (json && json.mapping) || {};
    const activeChain = [];
    const activeSet = new Set();
    let cur = json && json.current_node;
    while (cur && mapping[cur] && !activeSet.has(cur)) {
      activeSet.add(cur);
      activeChain.push(mapping[cur]);
      cur = mapping[cur].parent;
    }
    activeChain.reverse();

    const alternateNodes = [];
    for (const [id, node] of Object.entries(mapping)) {
      if (!activeSet.has(id) && node && node.message) alternateNodes.push(node);
    }
    alternateNodes.sort((a, b) => {
      const ta = (a.message && a.message.create_time) || 0;
      const tb = (b.message && b.message.create_time) || 0;
      return ta - tb;
    });

    const orderedNodes = activeChain.map((n) => ({ node: n, isAlternateBranch: false }))
      .concat(alternateNodes.map((n) => ({ node: n, isAlternateBranch: true })));

    const segments = [];
    const attachments = [];
    const byKey = new Map();

    const addAtt = (a) => {
      const key = a.source === 'sandbox' ? ('sandbox:' + a.sandboxPath) : a.id;
      if (!key) return;
      const msgRef = a.messageId ? ('id:' + a.messageId) : null;
      const prev = byKey.get(key);
      if (prev) {
        if (a.source === 'upload') {
          prev.name = a.name || prev.name;
          prev.mime = a.mime || prev.mime;
          prev.size = a.size || prev.size;
        }
        if (a.messageId && !prev.messageIds.includes(a.messageId)) prev.messageIds.push(a.messageId);
        if (msgRef && !prev.messageRefs.includes(msgRef)) prev.messageRefs.push(msgRef);
        return;
      }
      const entry = Object.assign({}, a, {
        messageIds: a.messageId ? [a.messageId] : [],
        messageRef: msgRef,
        messageRefs: msgRef ? [msgRef] : []
      });
      byKey.set(key, entry);
      attachments.push(entry);
    };

    let branchCount = 0;
    orderedNodes.forEach(({ node, isAlternateBranch }) => {
      const m = node && node.message;
      if (!m) return;
      const role = m.author && m.author.role;
      if (role !== 'user' && role !== 'assistant' && role !== 'tool') return;
      if (m.metadata && m.metadata.is_visually_hidden_from_conversation) return;

      const lines = [];
      const content = m.content || {};
      if (Array.isArray(content.parts)) {
        content.parts.forEach((part) => {
          if (typeof part === 'string') {
            if (part.trim()) lines.push(part);
          } else if (part && typeof part === 'object') {
            if (part.content_type === 'image_asset_pointer' && part.asset_pointer) {
              const fid = String(part.asset_pointer).replace(/^(file-service|sediment):\/\//, '');
              const name = (part.metadata && part.metadata.name) || (fid + '.png');
              addAtt({ id: fid, name, mime: 'image/png', size: part.size_bytes || 0, source: 'image', messageId: m.id });
              lines.push('[Image: ' + name + ']');
            } else if (typeof part.text === 'string' && part.text.trim()) {
              lines.push(part.text);
            }
          }
        });
      } else if (typeof content.text === 'string' && content.text.trim()) {
        lines.push(content.text);
      } else if (typeof content.result === 'string' && content.result.trim()) {
        lines.push(content.result);
      }

      ((m.metadata && m.metadata.attachments) || []).forEach((a) => {
        if (!a || !a.id) return;
        addAtt({
          id: a.id,
          name: a.name || a.id,
          mime: a.mime_type || a.mimeType || '',
          size: a.size || 0,
          source: 'upload',
          messageId: m.id
        });
        lines.push('[Attachment: ' + (a.name || a.id) + ']');
      });

      const rawBody = lines.join('\n').trim();
      if (!rawBody) return;

      let mm;
      SANDBOX_RE.lastIndex = 0;
      while ((mm = SANDBOX_RE.exec(rawBody))) {
        const sPath = mm[1];
        addAtt({
          id: 'sandbox:' + sPath,
          name: sPath.split('/').pop() || 'file',
          mime: '',
          size: 0,
          source: 'sandbox',
          sandboxPath: sPath,
          messageId: m.id
        });
      }

      if (isAlternateBranch) branchCount++;
      const speaker = role === 'user' ? 'You' : (role === 'assistant' ? 'ChatGPT' : 'Tool');
      const branchTag = isAlternateBranch ? ' [Alternate branch]' : '';
      const createdIso = toIsoTime(m.create_time);
      const msgId = m.id || node.id || ('turn-' + (segments.length + 1));

      segments.push({
        id: segments.length + 1,
        order: segments.length + 1,
        key: 'id:' + msgId,
        messageId: msgId,
        parentId: node.parent || null,
        messageRef: 'id:' + msgId,
        role,
        isAlternateBranch,
        timestamp: createdIso,
        createdAt: createdIso,
        date: createdIso,
        text: speaker + branchTag + ':\n\n' + rawBody
      });
    });

    const convCreated = toIsoTime(json && json.create_time);
    const convUpdated = toIsoTime(json && json.update_time);
    const warnings = [];
    if (branchCount > 0) {
      warnings.push('Included ' + branchCount + ' message(s) from alternate/regenerated conversation branches.');
    }

    return {
      title: (json && json.title) || '',
      createdAt: convCreated,
      lastUsedAt: convUpdated,
      segments,
      attachments,
      capture: {
        complete: true,
        reason: 'chatgpt_session_tree',
        method: 'session_conversation_tree',
        segmentCount: segments.length,
        attachmentCount: attachments.length,
        alternateBranchMessageCount: branchCount,
        missingMessageIdCount: 0,
        missingTimestampCount: segments.filter((s) => !s.timestamp).length,
        unlinkedAttachmentCount: 0,
        warnings
      }
    };
  }

  const chatgpt = {
    id: 'chatgpt',
    label: 'ChatGPT',
    matches: () => /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/.test(location.hostname),
    parse: parseChatGPTConversation,
    getConversationId(customPath) {
      const p = customPath || location.pathname || '';
      const m = p.match(/\/c\/([^/?#]+)/i);
      return m ? m[1] : '';
    },
    async token() {
      const res = await fetch('/api/auth/session', { credentials: 'include' });
      if (!res.ok) throw new Error('Could not read your ChatGPT session (HTTP ' + res.status + '). Are you signed in?');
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
    async fetchConversation(explicitId) {
      const cid = explicitId || this.getConversationId();
      if (!cid) throw new Error('No active ChatGPT conversation ID in this URL.');
      const headers = await this.headers();
      const res = await fetch('/backend-api/conversation/' + encodeURIComponent(cid), {
        credentials: 'include',
        headers
      });
      if (!res.ok) throw new Error('ChatGPT conversation endpoint returned HTTP ' + res.status + '.');
      const parsed = parseChatGPTConversation(await res.json());
      parsed.attachments.forEach((a) => { a.conversationId = cid; });
      return parsed;
    },
    async download(att) {
      const cid = att.conversationId || this.getConversationId();
      const headers = await this.headers();
      const id = encodeURIComponent(att.id);
      const candidates = att.source === 'sandbox'
        ? ['/backend-api/conversation/' + cid + '/interpreter/download?message_id=' + encodeURIComponent(att.messageId) + '&sandbox_path=' + encodeURIComponent(att.sandboxPath)]
        : [
            '/backend-api/files/download/' + id + '?conversation_id=' + cid + '&inline=false',
            '/backend-api/files/download/' + id + '?conversation_id=' + cid + '&inline=true',
            '/backend-api/files/' + id + '/download',
            '/backend-api/files/' + id + '/content'
          ];
      let lastErr = new Error('No download endpoint answered.');
      for (const path of candidates) {
        try {
          const res = await fetch(path, { credentials: 'include', headers });
          if (!res.ok) { lastErr = new Error('HTTP ' + res.status); continue; }
          const ctype = (res.headers.get('content-type') || '').toLowerCase();
          if (ctype && !ctype.includes('application/json')) {
            return { bytes: new Uint8Array(await res.arrayBuffer()), mime: ctype };
          }
          const j = await res.json();
          const url = j.download_url || j.url;
          if (url) return await DSX.fetchBinary(url, { headers });
          if (typeof j.content === 'string') {
            return { bytes: new TextEncoder().encode(j.content), mime: j.mime_type || 'text/plain' };
          }
          lastErr = new Error(j.error_code || j.status || 'No download_url in response');
        } catch (e) { lastErr = e; }
      }
      throw lastErr;
    }
  };

  const gemini = {
    id: 'gemini',
    label: 'Gemini',
    matches: () => /(^|\.)gemini\.google\.com$/.test(location.hostname),
    fetchConversation: null
  };

  DSX.adapters = { chatgpt, gemini };
  DSX.getAdapter = () => [chatgpt, gemini].find((a) => a.matches()) || null;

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
      const message = element && element.closest ? element.closest('[data-message-id], [data-id], [data-message-author-role], user-query, model-response, message-content, article, .query-text') : null;
      const messageId = message && (message.getAttribute('data-message-id') || message.getAttribute('data-id') || message.id) || null;
      const messageText = message ? (message.innerText || message.textContent || '').trim() : '';
      const messageRef = messageId
        ? 'id:' + messageId
        : (DSX.scanner && typeof DSX.scanner.resolveMessageRef === 'function' && message)
          ? DSX.scanner.resolveMessageRef(message, root)
          : (messageText ? 'seq:fallback:' + messageText.length + ':' + messageText.slice(0, 48) : null);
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
      const isHostedAsset = /^(blob:)/i.test(href) || /(oaiusercontent|googleusercontent|blob\.core\.windows\.net)/i.test(href);
      const isExplicitDownload = a.hasAttribute('download');
      const isExternalCodePage = /github\.com\/[^/]+\/[^/]+\/(blob|tree|commit|pull)\//i.test(href);
      if (isExternalCodePage && !isExplicitDownload) return;
      const isFile = isExplicitDownload || isHostedAsset || FILE_EXT.test(href);
      if (!isFile) return;
      const fromUrl = safeDecode((new URL(href).pathname.split('/').pop() || '').slice(0, 120));
      add(href, a.getAttribute('download') || fromUrl || (a.textContent || '').trim(), 'dom', a);
    });

    root.querySelectorAll('img[src]').forEach((img) => {
      if (isOwn(img) || !img.closest(MSG_SCOPE)) return;
      const src = img.currentSrc || img.src;
      if (!src || src.startsWith('data:image/svg')) return;
      const w = img.naturalWidth || img.width || 0;
      if (w && w < 64) return;
      if (/avatar|profile|favicon|emoji/i.test(img.alt + ' ' + img.className + ' ' + src)) return;
      const fromUrl = safeDecode((new URL(src, location.href).pathname.split('/').pop() || ''));
      const base = (img.alt || '').trim() || fromUrl || 'image';
      add(src, FILE_EXT.test(base) ? base : base.slice(0, 60) + '.png', 'dom', img);
    });

    root.querySelectorAll('[data-testid*="attachment" i], [data-testid*="file" i], [aria-label*="attachment" i]').forEach((chip) => {
      if (isOwn(chip) || chip.querySelector('a[href], img[src]') || chip.closest('a[href]')) return;
      const label = (chip.getAttribute('aria-label') || chip.getAttribute('title') || chip.innerText || chip.textContent || '').replace(/\s+/g, ' ').trim();
      if (!label || label.length > 160 || !FILE_EXT.test(label)) return;
      const message = chip.closest('[data-message-id], [data-id], [data-message-author-role], user-query, model-response, message-content, article, .query-text');
      const messageId = message && (message.getAttribute('data-message-id') || message.getAttribute('data-id') || message.id) || null;
      const messageRef = messageId
        ? 'id:' + messageId
        : (DSX.scanner && typeof DSX.scanner.resolveMessageRef === 'function' && message)
          ? DSX.scanner.resolveMessageRef(message, root)
          : null;
      const safeName = DSX.sanitizeFilename(label, 'attachment-chip');
      const chipKey = 'chip:' + (messageRef || 'unlinked') + ':' + safeName.toLowerCase();
      if (byUrl.has(chipKey)) return;
      const item = {
        id: null, url: null, chipKey, name: safeName, mime: guessMime(safeName), size: 0,
        source: 'unfetchable-chip',
        messageId, messageIds: messageId ? [messageId] : [],
        messageRef, messageRefs: messageRef ? [messageRef] : [],
        messageRole: message && message.getAttribute('data-message-author-role') || null
      };
      byUrl.set(chipKey, item);
      found.push(item);
    });
    return found;
  };

  DSX.downloadAttachment = async function (att) {
    if (!att || att.source === 'unfetchable-chip' || (!att.url && !att.id)) {
      throw new Error('Attachment appears only as a page chip without a downloadable URL.');
    }
    if (att.source !== 'dom') {
      const ad = DSX.getAdapter();
      if (ad && ad.download) return ad.download(att);
    }
    return DSX.fetchBinary(att.url);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
