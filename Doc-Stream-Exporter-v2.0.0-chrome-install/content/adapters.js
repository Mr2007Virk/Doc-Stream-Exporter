/* Site adapters:
 * - ChatGPT zero-cost browser-session full-tree capture (with automatic DOM fallback)
 * - Claude API-first capture (organizations + tree JSON, verbatim Markdown, extracted_content, versioned Artifacts, strict error codes)
 * - claudeDomFallback (strictly scoped waiver ONLY for claude.ai/share/{uuid})
 * - Gemini Consumer (/app/ + /u/{n}/app/), Gemini Share (share.gemini.google), and Gemini Enterprise (Shadow-DOM ucs-*)
 * Zero paid APIs or external servers. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});

  function makeAdapterError(message, code, extra) {
    const err = new Error(message);
    err.code = code;
    if (extra && typeof extra === 'object') {
      Object.assign(err, extra);
    }
    return err;
  }
  DSX.makeAdapterError = makeAdapterError;

  function parseRetryAfterMs(headerValue, nowMs) {
    if (headerValue === undefined || headerValue === null) return null;
    const raw = String(headerValue).trim();
    if (!raw) return null;
    if (/^\d+(?:\.\d+)?$/.test(raw)) {
      const secs = Number(raw);
      return Number.isFinite(secs) && secs >= 0 ? Math.round(secs * 1000) : null;
    }
    const targetMs = Date.parse(raw);
    if (!Number.isNaN(targetMs)) {
      const base = Number.isFinite(nowMs) ? nowMs : Date.now();
      return Math.max(0, targetMs - base);
    }
    return null;
  }
  DSX.parseRetryAfterMs = parseRetryAfterMs;

  function throwForClaudeHttpStatus(res, contextLabel) {
    const status = res ? res.status : 0;
    const label = contextLabel || 'Claude API';
    if (status === 401) {
      throw makeAdapterError(label + ' returned HTTP 401 (authentication required). Sign in to claude.ai and retry.', 'AUTH', { status: 401 });
    }
    if (status === 403) {
      throw makeAdapterError(label + ' returned HTTP 403 (organization forbidden). Check active Claude workspace permissions.', 'ORG_FORBIDDEN', { status: 403 });
    }
    if (status === 404) {
      throw makeAdapterError(label + ' returned HTTP 404 (conversation not found).', 'NOT_FOUND', { status: 404 });
    }
    if (status === 429) {
      const retryHeader = res && res.headers && typeof res.headers.get === 'function'
        ? res.headers.get('retry-after')
        : null;
      const retryAfterMs = parseRetryAfterMs(retryHeader);
      throw makeAdapterError(label + ' returned HTTP 429 (rate limited).', 'RATE_LIMIT', {
        status: 429,
        retryAfterMs
      });
    }
    throw makeAdapterError(label + ' returned HTTP ' + status + '.', 'HTTP_ERROR', { status });
  }

  function detectGoogleAuthLoss(opts) {
    opts = opts || {};
    const href = String(opts.url || (g.location && g.location.href) || '');
    if (href) {
      try {
        const u = new URL(href);
        if (/^(?:accounts\.google\.com|login\.corp\.google\.com)$/i.test(u.hostname) ||
            (/^www\.google\.com$/i.test(u.hostname) && /^\/accounts\//i.test(u.pathname))) {
          throw makeAdapterError('Google session redirected to sign-in (' + u.hostname + '). Sign in and retry.', 'AUTH', { url: href });
        }
      } catch (e) {
        if (e && e.code === 'AUTH') throw e;
      }
    }
    const res = opts.response;
    if (res) {
      if (res.status === 401) {
        throw makeAdapterError('Google session expired (HTTP 401). Sign in and retry.', 'AUTH', { status: 401 });
      }
      const resUrl = String(res.url || '');
      if (/^https:\/\/accounts\.google\.com\//i.test(resUrl)) {
        throw makeAdapterError('Google request redirected to accounts.google.com.', 'AUTH', { status: res.status || 302, url: resUrl });
      }
    }
    const root = opts.root || (typeof document !== 'undefined' ? document : null);
    if (root) {
      const deepQuery = (DSX.scanner && typeof DSX.scanner.querySelectorAllDeep === 'function')
        ? (r, sel) => DSX.scanner.querySelectorAllDeep(r, sel)
        : (r, sel) => (r && r.querySelectorAll ? Array.from(r.querySelectorAll(sel)) : []);
      const signInMarkers = deepQuery(
        root,
        'form[action*="accounts.google.com"], iframe[src*="accounts.google.com/v3/signin"], iframe[src*="accounts.google.com/ServiceLogin"], [data-dsx-google-signin], input[type="email"][name="identifier"]'
      );
      if (signInMarkers.length > 0) {
        throw makeAdapterError('Google sign-in interstitial detected on page. Sign in and retry.', 'AUTH');
      }
      const docTitle = String((typeof document !== 'undefined' && document && document.title) || '').trim();
      const signInLinks = deepQuery(root, 'a[href*="accounts.google.com/ServiceLogin"], a[href*="accounts.google.com/v3/signin"]');
      const msgCheck = deepQuery(root, 'message-content, .query-text, ucs-summary, .ucs-summary, ucs-message, [data-turn-role]');
      if (msgCheck.length === 0 && (signInLinks.length > 0 || /^Sign in\s*[-–]\s*Google Accounts$/i.test(docTitle))) {
        throw makeAdapterError('Google authentication required before capturing this conversation.', 'AUTH');
      }
    }
  }
  DSX.detectGoogleAuthLoss = detectGoogleAuthLoss;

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
    isSharePage(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      return !!(classified && classified.platform === 'chatgpt' && classified.kind === 'share');
    },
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

  /* ---------- Claude API-First Adapter (claude.ai) ---------- */
  const CLAUDE_ROOT_SENTINELS = new Set(['', '00000000-0000-4000-8000-000000000000', '00000000-0000-0000-0000-000000000000']);

  function stringifyClaudeToolPayload(val) {
    if (val === undefined || val === null) return '';
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) {
      return val.map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && typeof item.text === 'string') return item.text;
        return JSON.stringify(item);
      }).join('\n');
    }
    if (typeof val === 'object') {
      if (typeof val.text === 'string' && Object.keys(val).length === 1) return val.text;
      return JSON.stringify(val, null, 2);
    }
    return String(val);
  }

  function extractClaudeAssetEntry(assetObj, msgId, sourceKind, idx) {
    if (!assetObj || typeof assetObj !== 'object') return null;
    const rawId = assetObj.file_uuid || assetObj.uuid || assetObj.id || assetObj.asset_id || (sourceKind + '-' + msgId + '-' + (idx + 1));
    const name = assetObj.file_name || assetObj.filename || assetObj.name || assetObj.title || String(rawId);
    const mime = assetObj.file_type || assetObj.mime_type || assetObj.media_type || assetObj.content_type || '';
    const url = assetObj.url || assetObj.download_url || assetObj.file_url || assetObj.preview_url || null;
    const inline = assetObj.extracted_content !== undefined ? assetObj.extracted_content : (assetObj.content !== undefined && typeof assetObj.content === 'string' ? assetObj.content : undefined);
    const entry = {
      id: String(rawId),
      name: String(name),
      mime: String(mime),
      size: Number(assetObj.file_size || assetObj.size_bytes || assetObj.size || (inline ? String(inline).length : 0)) || 0,
      source: sourceKind,
      url: url ? String(url) : null,
      messageId: msgId,
      messageIds: [msgId],
      messageRef: 'id:' + msgId,
      messageRefs: ['id:' + msgId]
    };
    if (inline !== undefined && inline !== null) {
      entry.inlineText = String(inline);
    }
    return entry;
  }

  function extractClaudeArtifactFromToolBlock(block, msgId, artifactHistory) {
    if (!block || block.type !== 'tool_use') return null;
    const toolName = String(block.name || '');
    const input = (block.input && typeof block.input === 'object') ? block.input : {};

    // 1. Standard Claude `artifacts` tool
    if (toolName === 'artifacts' || toolName === 'create_artifact' || toolName === 'update_artifact') {
      const artId = String(input.id || block.id || ('artifact-' + msgId));
      const prior = artifactHistory.get(artId) || [];
      const version = prior.length + 1;
      const prevLatest = prior.length ? prior[prior.length - 1] : null;
      let content = '';
      if (typeof input.content === 'string') {
        content = input.content;
      } else if (prevLatest && input.command === 'update' && typeof input.old_str === 'string' && typeof input.new_str === 'string') {
        content = prevLatest.content.replace(input.old_str, input.new_str);
      } else if (prevLatest) {
        content = prevLatest.content;
      }
      const record = {
        id: artId,
        artifact_id: artId,
        title: String(input.title || (prevLatest && prevLatest.title) || artId),
        type: String(input.type || (prevLatest && prevLatest.type) || 'text/markdown'),
        language: String(input.language || (prevLatest && prevLatest.language) || ''),
        version,
        versionCount: version,
        content,
        messageId: msgId,
        url: input.url ? String(input.url) : null,
        published_url: input.published_url ? String(input.published_url) : null
      };
      prior.push(record);
      artifactHistory.set(artId, prior);
      return record;
    }

    // 2. Real-world Claude interactive widget (`visualize:show_widget`)
    if (toolName === 'visualize:show_widget' || /^visualize:/i.test(toolName)) {
      const artId = String(input.id || input.widget_id || block.id || ('widget-' + msgId));
      const prior = artifactHistory.get(artId) || [];
      const version = prior.length + 1;
      const widgetContent = typeof input.widget_code === 'string'
        ? input.widget_code
        : (typeof input.html === 'string'
          ? input.html
          : (typeof input.code === 'string'
            ? input.code
            : (typeof input.content === 'string' ? input.content : JSON.stringify(input, null, 2))));
      const record = {
        id: artId,
        artifact_id: artId,
        title: String(input.title || input.name || 'Visual Widget'),
        type: String(input.type || 'application/vnd.ant.widget'),
        language: String(input.language || 'html'),
        version,
        versionCount: version,
        content: widgetContent,
        messageId: msgId,
        url: input.url ? String(input.url) : null,
        published_url: input.published_url ? String(input.published_url) : null
      };
      prior.push(record);
      artifactHistory.set(artId, prior);
      return record;
    }

    // 3. Real-world Claude Docs (`Claude Docs:batch` or `Claude Docs:*`)
    if (/^Claude Docs:/i.test(toolName)) {
      const artId = String(input.doc_id || input.document_id || input.id || block.id || ('claude-doc-' + msgId));
      const prior = artifactHistory.get(artId) || [];
      const version = prior.length + 1;
      let docContent = '';
      if (typeof input.content === 'string') {
        docContent = input.content;
      } else if (Array.isArray(input.operations || input.edits || input.requests)) {
        const ops = input.operations || input.edits || input.requests;
        docContent = ops.map((op) => {
          if (typeof op === 'string') return op;
          if (op && typeof op.text === 'string') return op.text;
          if (op && typeof op.content === 'string') return op.content;
          if (op && typeof op.new_str === 'string') return op.new_str;
          return JSON.stringify(op);
        }).join('\n');
      } else {
        docContent = JSON.stringify(input, null, 2);
      }
      const prevLatest = prior.length ? prior[prior.length - 1] : null;
      const record = {
        id: artId,
        artifact_id: artId,
        title: String(input.title || input.name || (prevLatest && prevLatest.title) || 'Claude Document'),
        type: String(input.type || 'application/vnd.ant.claude-doc'),
        language: String(input.language || 'markdown'),
        version,
        versionCount: version,
        content: docContent,
        messageId: msgId,
        url: input.url ? String(input.url) : null,
        published_url: input.published_url ? String(input.published_url) : null
      };
      prior.push(record);
      artifactHistory.set(artId, prior);
      return record;
    }

    return null;
  }

  function walkClaudeActiveBranch(chatMessages, currentLeafUuid, warnings) {
    const list = Array.isArray(chatMessages) ? chatMessages.filter((m) => m && typeof m === 'object') : [];
    if (!list.length) return [];

    const byUuid = new Map();
    const childrenByParent = new Map();
    list.forEach((m, idx) => {
      const uid = String(m.uuid || m.id || ('claude-msg-' + (idx + 1)));
      if (!byUuid.has(uid)) byUuid.set(uid, m);
      const rawParent = m.parent_message_uuid;
      if (rawParent && !CLAUDE_ROOT_SENTINELS.has(String(rawParent))) {
        const pKey = String(rawParent);
        if (!childrenByParent.has(pKey)) childrenByParent.set(pKey, []);
        childrenByParent.get(pKey).push(uid);
      }
    });

    const hasParentPointers = list.some((m) => m.parent_message_uuid !== undefined && m.parent_message_uuid !== null);
    let startUuid = currentLeafUuid && byUuid.has(String(currentLeafUuid)) ? String(currentLeafUuid) : null;
    if (!startUuid && hasParentPointers) {
      const last = list[list.length - 1];
      startUuid = String(last.uuid || last.id || '');
    }

    if (!startUuid || !byUuid.has(startUuid)) {
      return list.slice().sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
    }

    const activeChain = [];
    const visited = new Set();
    let curUuid = startUuid;
    while (curUuid && byUuid.has(curUuid)) {
      if (visited.has(curUuid)) {
        warnings.push('Detected cyclic parent_message_uuid pointer at ' + curUuid + '; stopped ancestor walk safely.');
        break;
      }
      visited.add(curUuid);
      const msg = byUuid.get(curUuid);
      activeChain.push(msg);
      const parentRaw = msg.parent_message_uuid;
      if (!parentRaw || CLAUDE_ROOT_SENTINELS.has(String(parentRaw))) {
        curUuid = null;
      } else if (!byUuid.has(String(parentRaw))) {
        warnings.push('Missing parent_message_uuid ' + String(parentRaw) + ' while walking active branch.');
        curUuid = null;
      } else {
        curUuid = String(parentRaw);
      }
    }
    activeChain.reverse();

    // Count excluded sibling branches (distinct branch points / non-active sibling children, or non-active messages)
    let excludedBranchCount = 0;
    const rootCandidates = list.filter((m) => {
      const p = m.parent_message_uuid;
      return !p || CLAUDE_ROOT_SENTINELS.has(String(p));
    });
    if (rootCandidates.length > 1) {
      excludedBranchCount += rootCandidates.filter((r) => !visited.has(String(r.uuid || r.id))).length;
    }
    for (const [pUuid, kids] of childrenByParent.entries()) {
      if (visited.has(pUuid) && kids.length > 1) {
        excludedBranchCount += kids.filter((k) => !visited.has(k)).length;
      }
    }
    const skippedTotal = list.length - activeChain.length;
    if (skippedTotal > 0 && excludedBranchCount === 0) {
      excludedBranchCount = skippedTotal;
    }
    if (excludedBranchCount > 0) {
      warnings.push(excludedBranchCount + ' sibling branch(es) excluded');
    }

    return activeChain;
  }

  // Table-driven block handlers for Claude content[] items
  const CLAUDE_BLOCK_HANDLERS = {
    text(block, ctx) {
      const text = String(block.text !== undefined ? block.text : '');
      ctx.blocks.push({ type: 'text', text });
      if (text) ctx.markdownParts.push(text);
    },
    thinking(block, ctx) {
      const thought = String(block.thinking !== undefined ? block.thinking : (block.text || ''));
      ctx.blocks.push({ type: 'thinking', text: thought });
    },
    redacted_thinking(block, ctx) {
      ctx.blocks.push({ type: 'thinking', text: '[Redacted thinking]', raw: block });
    },
    code(block, ctx) {
      const text = String(block.text || block.code || '');
      const language = String(block.language || '');
      ctx.blocks.push({ type: 'code', language, text });
      ctx.markdownParts.push('```' + language + '\n' + text + '\n```');
    },
    tool_use(block, ctx) {
      const toolName = String(block.name || 'tool');
      const inputText = stringifyClaudeToolPayload(block.input);
      ctx.blocks.push({
        type: 'tool_use',
        name: toolName,
        text: inputText,
        input: block.input,
        ref: block.id ? String(block.id) : undefined
      });
      const artifact = extractClaudeArtifactFromToolBlock(block, ctx.msgId, ctx.artifactHistory);
      if (artifact) {
        ctx.artifacts.push(artifact);
        if (!ctx.artifactIds.includes(artifact.id)) ctx.artifactIds.push(artifact.id);
        ctx.blocks.push({
          type: 'artifact-ref',
          ref: artifact.id,
          text: '[Artifact: ' + artifact.title + ' v' + artifact.version + ']'
        });
        ctx.markdownParts.push('[Artifact: ' + artifact.title + ' v' + artifact.version + ']');
      }
    },
    tool_result(block, ctx) {
      const resText = stringifyClaudeToolPayload(block.content !== undefined ? block.content : block.output);
      ctx.blocks.push({
        type: 'tool_result',
        name: block.name ? String(block.name) : undefined,
        text: resText,
        ref: block.tool_use_id ? String(block.tool_use_id) : undefined
      });
      // Check nested assets inside tool_result content array if present
      if (Array.isArray(block.content)) {
        block.content.forEach((sub, subIdx) => {
          if (sub && typeof sub === 'object' && (sub.type === 'original_asset' || sub.type === 'document_asset' || sub.original_asset || sub.document_asset)) {
            const target = sub.original_asset || sub.document_asset || sub;
            const entry = extractClaudeAssetEntry(target, ctx.msgId, sub.type || 'document_asset', subIdx);
            if (entry) ctx.registerAttachment(entry);
          }
        });
      }
    },
    token_budget(block, ctx) {
      ctx.blocks.push({ type: 'thinking', text: stringifyClaudeToolPayload(block) });
    },
    original_asset(block, ctx) {
      const target = block.original_asset || block.asset || block;
      const entry = extractClaudeAssetEntry(target, ctx.msgId, 'original_asset', ctx.attachments.length);
      if (entry) {
        ctx.registerAttachment(entry);
        ctx.blocks.push({ type: 'text', text: '[Asset: ' + entry.name + ']' });
        ctx.markdownParts.push('[Asset: ' + entry.name + ']');
      }
    },
    document_asset(block, ctx) {
      const target = block.document_asset || block.asset || block;
      const entry = extractClaudeAssetEntry(target, ctx.msgId, 'document_asset', ctx.attachments.length);
      if (entry) {
        ctx.registerAttachment(entry);
        ctx.blocks.push({ type: 'text', text: '[Document: ' + entry.name + ']' });
        ctx.markdownParts.push('[Document: ' + entry.name + ']');
      }
    },
    image(block, ctx) {
      const target = block.source || block;
      const entry = extractClaudeAssetEntry(target, ctx.msgId, 'image', ctx.attachments.length);
      if (entry) {
        ctx.registerAttachment(entry);
        ctx.blocks.push({ type: 'text', text: '[Image: ' + entry.name + ']' });
        ctx.markdownParts.push('[Image: ' + entry.name + ']');
      }
    }
  };

  function mapClaudeConversation(json, meta) {
    if (!json || typeof json !== 'object') {
      throw makeAdapterError('Claude conversation payload is empty or invalid JSON.', 'SCHEMA_ERROR');
    }
    meta = meta || {};
    const warnings = [];
    const convId = String(meta.conversationId || json.uuid || json.id || '');
    const url = String(meta.url || (convId ? 'https://claude.ai/chat/' + convId : 'https://claude.ai'));

    const activeMessages = walkClaudeActiveBranch(
      json.chat_messages,
      json.current_leaf_message_uuid,
      warnings
    );

    const messages = [];
    const attachments = [];
    const attachmentByKey = new Map();
    const artifacts = [];
    const artifactHistory = new Map();

    const registerAttachmentForMsg = (entry, msgAttachmentIds) => {
      if (!entry) return;
      const key = entry.id || entry.url || entry.name;
      if (!key) return;
      const existing = attachmentByKey.get(key);
      if (existing) {
        if (entry.inlineText && !existing.inlineText) existing.inlineText = entry.inlineText;
        if (entry.url && !existing.url) existing.url = entry.url;
        if (entry.messageId && !existing.messageIds.includes(entry.messageId)) {
          existing.messageIds.push(entry.messageId);
        }
        const ref = entry.messageId ? ('id:' + entry.messageId) : null;
        if (ref && !existing.messageRefs.includes(ref)) existing.messageRefs.push(ref);
      } else {
        attachmentByKey.set(key, entry);
        attachments.push(entry);
      }
      if (msgAttachmentIds && !msgAttachmentIds.includes(entry.id)) {
        msgAttachmentIds.push(entry.id);
      }
    };

    activeMessages.forEach((m, idx) => {
      const msgId = String(m.uuid || m.id || ('claude-turn-' + (idx + 1)));
      const sender = String(m.sender || m.role || 'assistant').toLowerCase();
      const role = sender === 'human' || sender === 'user'
        ? 'user'
        : (sender === 'tool' ? 'tool' : (sender === 'system' ? 'system' : 'assistant'));
      const author = role === 'user' ? 'You' : (role === 'assistant' ? 'Claude' : (role === 'tool' ? 'Tool' : 'System'));
      const timestamp = toIsoTime(m.created_at || m.updated_at || m.timestamp);

      const blocks = [];
      const markdownParts = [];
      const attachmentIds = [];
      const artifactIds = [];

      const ctx = {
        msgId,
        blocks,
        markdownParts,
        attachments,
        artifacts,
        artifactIds,
        artifactHistory,
        registerAttachment: (entry) => registerAttachmentForMsg(entry, attachmentIds)
      };

      if (Array.isArray(m.content) && m.content.length) {
        m.content.forEach((block) => {
          if (!block || typeof block !== 'object') {
            blocks.push({ type: 'unknown', raw: block });
            warnings.push('Unknown non-object content block in message ' + msgId);
            return;
          }
          // Check embedded original_asset / document_asset properties on any block shape
          if (block.original_asset && block.type !== 'original_asset') {
            const oa = extractClaudeAssetEntry(block.original_asset, msgId, 'original_asset', attachments.length);
            if (oa) ctx.registerAttachment(oa);
          }
          if (block.document_asset && block.type !== 'document_asset') {
            const da = extractClaudeAssetEntry(block.document_asset, msgId, 'document_asset', attachments.length);
            if (da) ctx.registerAttachment(da);
          }

          const handler = CLAUDE_BLOCK_HANDLERS[block.type];
          if (handler) {
            handler(block, ctx);
          } else {
            blocks.push({ type: 'unknown', raw: block });
            warnings.push('Preserved unknown Claude content block type "' + String(block.type || 'undefined') + '" in message ' + msgId + '.');
          }
        });
      } else if (typeof m.text === 'string' && m.text.length) {
        // Fallback when legacy Claude messages only carry top-level `text`
        blocks.push({ type: 'text', text: m.text });
        markdownParts.push(m.text);
      }

      // Message-level attachments[] (including pasted inputs in `extracted_content` -> `inlineText`)
      if (Array.isArray(m.attachments)) {
        m.attachments.forEach((att, attIdx) => {
          if (!att || typeof att !== 'object') return;
          const attId = String(att.id || att.file_uuid || att.uuid || ('claude-att-' + msgId + '-' + (attIdx + 1)));
          const name = String(att.file_name || att.name || ('pasted-content-' + (attIdx + 1) + '.txt'));
          const inlineText = att.extracted_content !== undefined && att.extracted_content !== null
            ? String(att.extracted_content)
            : (typeof att.content === 'string' ? att.content : undefined);
          const entry = {
            id: attId,
            name,
            mime: String(att.file_type || att.mime_type || (inlineText !== undefined ? 'text/plain' : '')),
            size: Number(att.file_size || att.size || (inlineText ? inlineText.length : 0)) || 0,
            source: inlineText !== undefined ? 'claude-extracted' : 'claude-attachment',
            url: att.url || att.download_url || null,
            messageId: msgId,
            messageIds: [msgId],
            messageRef: 'id:' + msgId,
            messageRefs: ['id:' + msgId]
          };
          if (inlineText !== undefined) entry.inlineText = inlineText;
          registerAttachmentForMsg(entry, attachmentIds);
          if (inlineText !== undefined) {
            markdownParts.push('[Attachment: ' + name + ']\n\n' + inlineText);
          } else {
            markdownParts.push('[Attachment: ' + name + ']');
          }
        });
      }

      // Message-level `files_v2` (and `files` fallback)
      const filesV2 = Array.isArray(m.files_v2) ? m.files_v2 : [];
      filesV2.forEach((fv, fvIdx) => {
        if (!fv || typeof fv !== 'object') return;
        const assetSource = fv.original_asset || fv.document_asset || fv;
        const fId = String(fv.file_uuid || fv.uuid || fv.id || assetSource.file_uuid || ('files-v2-' + msgId + '-' + (fvIdx + 1)));
        const fName = String(fv.file_name || fv.name || assetSource.file_name || fId);
        const fUrl = fv.preview_url || fv.download_url || fv.file_url || assetSource.url || fv.thumbnail_url || null;
        const inlineText = fv.extracted_content !== undefined
          ? String(fv.extracted_content)
          : (assetSource.extracted_content !== undefined ? String(assetSource.extracted_content) : undefined);
        const entry = {
          id: fId,
          name: fName,
          mime: String(fv.file_type || fv.file_kind || assetSource.file_type || ''),
          size: Number(fv.file_size || fv.size_bytes || assetSource.file_size || 0) || 0,
          source: 'files_v2',
          fileKind: fv.file_kind || null,
          url: fUrl ? String(fUrl) : null,
          messageId: msgId,
          messageIds: [msgId],
          messageRef: 'id:' + msgId,
          messageRefs: ['id:' + msgId]
        };
        if (inlineText !== undefined) entry.inlineText = inlineText;
        registerAttachmentForMsg(entry, attachmentIds);
        if (!markdownParts.some((p) => p.includes(fName))) {
          markdownParts.push('[File: ' + fName + ']');
        }
      });

      // Message-level original_asset / document_asset if present directly on message
      if (m.original_asset) {
        const oa = extractClaudeAssetEntry(m.original_asset, msgId, 'original_asset', attachments.length);
        if (oa) registerAttachmentForMsg(oa, attachmentIds);
      }
      if (m.document_asset) {
        const da = extractClaudeAssetEntry(m.document_asset, msgId, 'document_asset', attachments.length);
        if (da) registerAttachmentForMsg(da, attachmentIds);
      }

      // Preserve verbatim text (no `.trim()` stripping internal whitespace or diffs)
      const markdown = markdownParts.join('\n\n');
      messages.push({
        id: msgId,
        order: messages.length + 1,
        role,
        author,
        timestamp,
        markdown,
        blocks,
        attachmentIds,
        artifactIds
      });
    });

    // Backfill total `versionCount` across all versions of each artifact identifier
    for (const versionList of artifactHistory.values()) {
      const total = versionList.length;
      versionList.forEach((artRecord) => {
        artRecord.versionCount = total;
      });
    }

    const segments = messages.map((msg, idx) => ({
      id: msg.id,
      order: idx + 1,
      key: 'id:' + msg.id,
      messageId: msg.id,
      messageRef: 'id:' + msg.id,
      role: msg.role,
      timestamp: msg.timestamp,
      createdAt: msg.timestamp,
      date: msg.timestamp,
      text: msg.author + ':\n\n' + msg.markdown
    }));

    const rawNormalized = {
      title: String(json.name || json.title || meta.title || ''),
      createdAt: toIsoTime(json.created_at),
      updatedAt: toIsoTime(json.updated_at),
      messages,
      attachments,
      artifacts,
      segments,
      capture: {
        method: 'api',
        complete: true,
        warnings,
        adapterVersion: '2.1.0'
      }
    };

    const normalizeMeta = {
      platform: 'claude',
      kind: meta.kind || 'live',
      url,
      conversationId: convId,
      orgId: meta.orgId,
      method: 'api',
      adapterVersion: '2.1.0'
    };

    if (DSX.normalize && typeof DSX.normalize.conversation === 'function') {
      return DSX.normalize.conversation(rawNormalized, normalizeMeta);
    }
    return rawNormalized;
  }
  DSX.mapClaudeConversation = mapClaudeConversation;

  function readCookieValue(cookieHeader, name) {
    if (!cookieHeader || !name) return '';
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = String(cookieHeader).match(new RegExp('(?:^|;\\s*)' + escaped + '=([^;]+)'));
    if (!m) return '';
    try { return decodeURIComponent(m[1].trim()); }
    catch (_) { return m[1].trim(); }
  }

  const claude = {
    id: 'claude',
    label: 'Claude',
    orgByConversation: new Map(),
    matches(customUrl) {
      const host = customUrl ? new URL(customUrl).hostname : (g.location && g.location.hostname) || '';
      return /(^|\.)claude\.ai$/i.test(host);
    },
    classifyCurrent(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      if (DSX.platforms && typeof DSX.platforms.classify === 'function') {
        return DSX.platforms.classify(href);
      }
      return null;
    },
    isSharePage(customUrl) {
      const classified = this.classifyCurrent(customUrl);
      return !!(classified && classified.platform === 'claude' && classified.kind === 'share');
    },
    getConversationId(customUrlOrPath) {
      let target = customUrlOrPath;
      if (!target) {
        target = (g.location && g.location.href) || '';
      } else if (typeof target === 'string' && target.startsWith('/')) {
        target = 'https://claude.ai' + target;
      }
      const classified = this.classifyCurrent(target);
      if (classified && classified.platform === 'claude' && classified.kind === 'conversation') {
        return classified.id;
      }
      return '';
    },
    clearOrgCache() {
      this.orgByConversation.clear();
    },
    async resolveOrgUuid(conversationId, options) {
      options = options || {};
      if (conversationId && this.orgByConversation.has(conversationId) && !options.forceRefresh) {
        return this.orgByConversation.get(conversationId);
      }
      const fetchFn = options.fetch || g.fetch;
      const res = await fetchFn('https://claude.ai/api/organizations', {
        credentials: 'include',
        headers: { Accept: 'application/json' }
      });
      if (!res || !res.ok) {
        throwForClaudeHttpStatus(res, 'Claude /api/organizations');
      }
      const orgs = await res.json();
      if (!Array.isArray(orgs) || orgs.length === 0) {
        throw makeAdapterError('Claude /api/organizations returned no workspaces.', 'ORG_FORBIDDEN', { status: 403 });
      }
      const validOrgs = orgs.filter((o) => o && typeof o.uuid === 'string' && o.uuid.trim());
      if (!validOrgs.length) {
        throw makeAdapterError('Claude /api/organizations payload contained no valid org.uuid.', 'SCHEMA_ERROR');
      }
      const cookieStr = options.cookie !== undefined
        ? options.cookie
        : (typeof document !== 'undefined' && document && document.cookie ? document.cookie : '');
      const lastActiveOrg = readCookieValue(cookieStr, 'lastActiveOrg');
      let chosen = null;
      if (lastActiveOrg) {
        chosen = validOrgs.find((o) => o.uuid === lastActiveOrg) || null;
      }
      if (!chosen) {
        chosen = validOrgs.find((o) => Array.isArray(o.capabilities) && o.capabilities.includes('chat')) || validOrgs[0];
      }
      const orgUuid = chosen.uuid;
      if (conversationId) {
        this.orgByConversation.set(conversationId, orgUuid);
      }
      return orgUuid;
    },
    mapConversation: mapClaudeConversation,
    async fetchConversation(explicitId, options) {
      options = options || {};
      const currentHref = options.url || (g.location && g.location.href) || '';
      if (this.isSharePage(currentHref) && !explicitId) {
        throw makeAdapterError('Claude /share/ pages use claudeDomFallback rather than the private conversation API.', 'UNSUPPORTED_PATH');
      }
      const convId = explicitId || this.getConversationId(currentHref);
      if (!convId) {
        throw makeAdapterError(
          'Claude API capture requires a /chat/{uuid} conversation URL (never DOM-scanned on /project/ or non-chat paths).',
          'INVALID_CONVERSATION_URL'
        );
      }
      const fetchFn = options.fetch || g.fetch;
      const orgUuid = options.orgUuid || await this.resolveOrgUuid(convId, options);
      if (convId && orgUuid) {
        this.orgByConversation.set(convId, orgUuid);
      }
      const endpoint = 'https://claude.ai/api/organizations/' + encodeURIComponent(orgUuid) +
        '/chat_conversations/' + encodeURIComponent(convId) +
        '?tree=true&rendering_mode=messages&render_all_tools=true';
      const res = await fetchFn(endpoint, {
        credentials: 'include',
        headers: { Accept: 'application/json' }
      });
      if (!res || !res.ok) {
        // Strict Contract 3: NO retry loop on 401/403 (never call resolveOrgUuid(true) on 403), NO DOM fallback.
        throwForClaudeHttpStatus(res, 'Claude chat_conversations');
      }
      const json = await res.json();
      const mapped = mapClaudeConversation(json, {
        url: currentHref || ('https://claude.ai/chat/' + convId),
        conversationId: convId,
        orgId: orgUuid,
        kind: 'live'
      });
      mapped.attachments.forEach((a) => {
        a.conversationId = convId;
        a.orgId = orgUuid;
      });
      return mapped;
    },
    async download(att) {
      if (att && typeof att.inlineText === 'string') {
        const bytes = DSX.encodeUtf8 ? DSX.encodeUtf8(att.inlineText) : new TextEncoder().encode(att.inlineText);
        return { bytes, mime: att.mime || 'text/plain' };
      }
      if (att && att.url) {
        return DSX.fetchBinary(att.url);
      }
      throw makeAdapterError('Claude attachment has neither inlineText nor downloadable URL.', 'NOT_FOUND');
    }
  };

  /* ---------- claudeDomFallback (Approved Waiver Strictly ONLY for claude.ai/share/{uuid}) ---------- */
  const claudeDomFallback = {
    id: 'claudeDomFallback',
    label: 'Claude Share (DOM Waiver)',
    matches(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function'
        ? DSX.platforms.classify(href)
        : null;
      return !!(classified && classified.platform === 'claude' && classified.kind === 'share');
    },
    isSharePage(customUrl) {
      return this.matches(customUrl);
    },
    getConversationId(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function'
        ? DSX.platforms.classify(href)
        : null;
      return (classified && classified.platform === 'claude' && classified.kind === 'share') ? classified.id : '';
    },
    fetchConversation: null,
    async captureDom(root, progress, customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      if (!this.matches(href)) {
        throw makeAdapterError('claudeDomFallback is strictly restricted to claude.ai/share/{uuid} URLs.', 'UNSUPPORTED_PATH');
      }
      const classified = DSX.platforms.classify(href);
      const targetRoot = root || (typeof document !== 'undefined' && (document.querySelector('main') || document.body));
      const scanRes = await DSX.scanner.deepScan(targetRoot, {
        onStep: (r) => DSX.discoverDomAttachments(r),
        onProgress: (p) => progress && progress(p)
      });
      const warnings = Array.isArray(scanRes.capture && scanRes.capture.warnings)
        ? scanRes.capture.warnings.slice()
        : [];
      if (!warnings.includes('DOM fallback')) {
        warnings.unshift('DOM fallback');
      }
      const scrollerConfirmedEnd = Boolean(
        scanRes.capture &&
        scanRes.capture.complete === true &&
        scanRes.capture.reason === 'reached_end'
      );
      const raw = {
        title: (typeof document !== 'undefined' && document.title)
          ? document.title.replace(/\s*[-|\u2013]\s*Claude\s*$/i, '').trim()
          : '',
        segments: scanRes.segments || [],
        attachments: scanRes.attachments || [],
        capture: Object.assign({}, scanRes.capture || {}, {
          method: 'dom',
          complete: scrollerConfirmedEnd,
          warnings,
          adapterVersion: '2.1.0'
        })
      };
      if (DSX.normalize && typeof DSX.normalize.conversation === 'function') {
        return DSX.normalize.conversation(raw, {
          platform: 'claude',
          kind: 'shared',
          url: href,
          conversationId: classified ? classified.id : '',
          method: 'dom',
          adapterVersion: '2.1.0'
        });
      }
      return raw;
    }
  };

  /* ---------- Gemini Consumer, Gemini Share & Gemini Enterprise (Shadow-DOM) ---------- */
  const gemini = {
    id: 'gemini',
    label: 'Gemini',
    matches(customUrl) {
      const host = customUrl ? new URL(customUrl).hostname : (g.location && g.location.hostname) || '';
      return /(^|\.)gemini\.google\.com$/i.test(host);
    },
    isSharePage(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      return !!(classified && classified.platform === 'gemini' && classified.kind === 'share');
    },
    getConversationId(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      return (classified && classified.platform === 'gemini') ? classified.id : '';
    },
    assertAuthenticated(root, customUrl, response) {
      detectGoogleAuthLoss({ root, url: customUrl, response });
    },
    fetchConversation: null,
    async captureDom(root, progress, customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const targetRoot = root || (typeof document !== 'undefined' && (document.querySelector('main') || document.body));
      detectGoogleAuthLoss({ root: targetRoot, url: href });
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      const scanRes = await DSX.scanner.deepScan(targetRoot, {
        onStep: (r) => DSX.discoverDomAttachments(r),
        onProgress: (p) => progress && progress(p)
      });
      const raw = {
        title: (typeof document !== 'undefined' && document.title)
          ? document.title.replace(/\s*[-|\u2013]\s*(Google\s+)?Gemini\s*$/i, '').trim()
          : '',
        segments: scanRes.segments || [],
        attachments: scanRes.attachments || [],
        capture: Object.assign({}, scanRes.capture || {}, {
          method: 'dom',
          adapterVersion: '2.1.0'
        })
      };
      if (DSX.normalize && typeof DSX.normalize.conversation === 'function') {
        return DSX.normalize.conversation(raw, {
          platform: 'gemini',
          kind: classified && classified.kind === 'share' ? 'shared' : 'live',
          url: href,
          conversationId: classified ? classified.id : '',
          accountIndex: classified ? classified.accountIndex : undefined,
          method: 'dom',
          adapterVersion: '2.1.0'
        });
      }
      return raw;
    }
  };

  const geminiShare = {
    id: 'geminiShare',
    label: 'Gemini Share',
    matches(customUrl) {
      const host = customUrl ? new URL(customUrl).hostname : (g.location && g.location.hostname) || '';
      return /^share\.gemini\.google$/i.test(host);
    },
    isSharePage() {
      return true;
    },
    getConversationId(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      return (classified && classified.platform === 'gemini' && classified.kind === 'share') ? classified.id : '';
    },
    assertAuthenticated(root, customUrl, response) {
      detectGoogleAuthLoss({ root, url: customUrl, response });
    },
    fetchConversation: null,
    async captureDom(root, progress, customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const targetRoot = root || (typeof document !== 'undefined' && (document.querySelector('main') || document.body));
      detectGoogleAuthLoss({ root: targetRoot, url: href });
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      const scanRes = await DSX.scanner.deepScan(targetRoot, {
        onStep: (r) => DSX.discoverDomAttachments(r),
        onProgress: (p) => progress && progress(p)
      });
      const raw = {
        title: (typeof document !== 'undefined' && document.title)
          ? document.title.replace(/\s*[-|\u2013]\s*(Google\s+)?Gemini\s*$/i, '').trim()
          : '',
        segments: scanRes.segments || [],
        attachments: scanRes.attachments || [],
        capture: Object.assign({}, scanRes.capture || {}, {
          method: 'dom',
          adapterVersion: '2.1.0'
        })
      };
      if (DSX.normalize && typeof DSX.normalize.conversation === 'function') {
        return DSX.normalize.conversation(raw, {
          platform: 'gemini',
          kind: 'shared',
          url: href,
          conversationId: classified ? classified.id : '',
          method: 'dom',
          adapterVersion: '2.1.0'
        });
      }
      return raw;
    }
  };

  const geminiEnterprise = {
    id: 'gemini-enterprise',
    label: 'Gemini Enterprise',
    matches(customUrl) {
      const host = customUrl ? new URL(customUrl).hostname : (g.location && g.location.hostname) || '';
      return /^vertexaisearch\.cloud\.google\.com$/i.test(host);
    },
    isSharePage() {
      return false;
    },
    getConversationId(customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      return (classified && classified.platform === 'gemini-enterprise') ? classified.id : '';
    },
    assertAuthenticated(root, customUrl, response) {
      detectGoogleAuthLoss({ root, url: customUrl, response });
    },
    fetchConversation: null,
    async captureDom(root, progress, customUrl) {
      const href = customUrl || (g.location && g.location.href) || '';
      const targetRoot = root || (typeof document !== 'undefined' && (document.querySelector('main') || document.body));
      detectGoogleAuthLoss({ root: targetRoot, url: href });
      const classified = DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(href) : null;
      const scanRes = await DSX.scanner.deepScan(targetRoot, {
        onStep: (r) => DSX.discoverDomAttachments(r),
        onProgress: (p) => progress && progress(p)
      });
      const raw = {
        title: (typeof document !== 'undefined' && document.title)
          ? document.title.replace(/\s*[-|\u2013]\s*(Gemini Enterprise|Google Cloud|Vertex AI Search)\s*$/i, '').trim()
          : '',
        segments: scanRes.segments || [],
        attachments: scanRes.attachments || [],
        capture: Object.assign({}, scanRes.capture || {}, {
          method: 'dom',
          adapterVersion: '2.1.0'
        })
      };
      if (DSX.normalize && typeof DSX.normalize.conversation === 'function') {
        return DSX.normalize.conversation(raw, {
          platform: 'gemini-enterprise',
          kind: 'live',
          url: href,
          conversationId: classified ? classified.id : '',
          method: 'dom',
          adapterVersion: '2.1.0'
        });
      }
      return raw;
    }
  };

  DSX.adapters = {
    chatgpt,
    claude,
    claudeDomFallback,
    gemini,
    geminiShare,
    geminiEnterprise,
    'gemini-enterprise': geminiEnterprise
  };

  DSX.getAdapter = function (customUrl) {
    if (claudeDomFallback.matches(customUrl)) return claudeDomFallback;
    if (claude.matches(customUrl)) return claude;
    if (chatgpt.matches && (!customUrl ? chatgpt.matches() : /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/i.test(new URL(customUrl).hostname))) return chatgpt;
    if (geminiShare.matches(customUrl)) return geminiShare;
    if (geminiEnterprise.matches(customUrl)) return geminiEnterprise;
    if (gemini.matches(customUrl)) return gemini;
    return null;
  };

  /* ---------- Deep DOM + Shadow-DOM Attachment Discovery ---------- */
  const FILE_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|json|zip|png|jpe?g|gif|webp|svg|py|js|ts|html|xml|mp3|wav|mp4|webm)(\?|#|$)/i;
  const MIME_BY_EXT = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown', json: 'application/json', zip: 'application/zip', html: 'text/html', xml: 'application/xml', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm' };
  const MSG_SCOPE = '[data-message-author-role], [data-testid="user-message"], .font-claude-message, .font-claude-response, user-query, model-response, message-content, ucs-conversation, ucs-summary, ucs-message, [data-turn-role], article';
  const MSG_CONTAINER_SCOPE = '[data-message-id], [data-id], [data-message-author-role], [data-testid="user-message"], .font-claude-message, .font-claude-response, user-query, model-response, message-content, ucs-conversation, ucs-summary, ucs-message, [data-turn-role], article, .query-text';

  function safeDecode(value) {
    try { return decodeURIComponent(value); }
    catch (_) { return value; }
  }

  function guessMime(name) {
    const m = /\.([a-z0-9]+)(\?|#|$)/i.exec(name || '');
    return (m && MIME_BY_EXT[m[1].toLowerCase()]) || '';
  }

  function queryDeep(root, selector) {
    if (DSX.scanner && typeof DSX.scanner.querySelectorAllDeep === 'function') {
      return DSX.scanner.querySelectorAllDeep(root, selector);
    }
    return root && root.querySelectorAll ? Array.from(root.querySelectorAll(selector)) : [];
  }

  function closestDeep(node, selector) {
    if (DSX.scanner && typeof DSX.scanner.closestDeep === 'function') {
      return DSX.scanner.closestDeep(node, selector);
    }
    return node && node.closest ? node.closest(selector) : null;
  }

  DSX.discoverDomAttachments = function (root) {
    root = root || document.body;
    const found = [];
    const byUrl = new Map();
    const isOwn = (n) => DSX.uiHost && DSX.uiHost.contains && DSX.uiHost.contains(n);
    const add = (url, name, source, element) => {
      if (!url) return;
      const message = closestDeep(element, MSG_CONTAINER_SCOPE);
      const messageId = message && message.getAttribute && (message.getAttribute('data-message-id') || message.getAttribute('data-id') || message.id) || null;
      const messageText = message
        ? ((DSX.scanner && typeof DSX.scanner.extractTextDeep === 'function')
          ? DSX.scanner.extractTextDeep(message)
          : (message.innerText || message.textContent || '').trim())
        : '';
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
      const roleAttr = message && message.getAttribute && (message.getAttribute('data-message-author-role') || message.getAttribute('data-turn-role')) || null;
      const item = {
        id: url,
        url,
        name: DSX.sanitizeFilename(name, 'file-' + (found.length + 1)),
        mime: guessMime(name) || guessMime(url),
        size: 0,
        source,
        messageId,
        messageIds: messageId ? [messageId] : [],
        messageRef,
        messageRefs: messageRef ? [messageRef] : [],
        messageRole: roleAttr
      };
      byUrl.set(url, item);
      found.push(item);
    };

    queryDeep(root, 'a[href]').forEach((a) => {
      if (isOwn(a)) return;
      const href = a.href || (a.getAttribute && a.getAttribute('href')) || '';
      if (!/^(https?:|blob:)/i.test(href)) return;
      const locHref = (g.location && g.location.href) || '';
      if (locHref && href.split('#')[0] === locHref.split('#')[0]) return;
      const isHostedAsset = /^(blob:)/i.test(href) || /(oaiusercontent|googleusercontent|blob\.core\.windows\.net)/i.test(href);
      const isExplicitDownload = !!(a.hasAttribute && a.hasAttribute('download'));
      const isExternalCodePage = /github\.com\/[^/]+\/[^/]+\/(blob|tree|commit|pull)\//i.test(href);
      if (isExternalCodePage && !isExplicitDownload) return;
      const isFile = isExplicitDownload || isHostedAsset || FILE_EXT.test(href);
      if (!isFile) return;
      const fromUrl = safeDecode((new URL(href).pathname.split('/').pop() || '').slice(0, 120));
      add(href, (a.getAttribute && a.getAttribute('download')) || fromUrl || (a.textContent || '').trim(), 'dom', a);
    });

    queryDeep(root, 'img[src]').forEach((img) => {
      if (isOwn(img) || !closestDeep(img, MSG_SCOPE)) return;
      const src = img.currentSrc || img.src || (img.getAttribute && img.getAttribute('src')) || '';
      if (!src || src.startsWith('data:image/svg')) return;
      const w = img.naturalWidth || img.width || 0;
      if (w && w < 64) return;
      if (/avatar|profile|favicon|emoji/i.test((img.alt || '') + ' ' + (img.className || '') + ' ' + src)) return;
      const baseHref = (g.location && g.location.href) || 'https://chatgpt.com/';
      const fromUrl = safeDecode((new URL(src, baseHref).pathname.split('/').pop() || ''));
      const base = (img.alt || '').trim() || fromUrl || 'image';
      add(src, FILE_EXT.test(base) ? base : base.slice(0, 60) + '.png', 'dom', img);
    });

    queryDeep(root, '[data-testid*="attachment" i], [data-testid*="file" i], [aria-label*="attachment" i]').forEach((chip) => {
      if (isOwn(chip) || queryDeep(chip, 'a[href], img[src]').length > 0 || closestDeep(chip, 'a[href]')) return;
      const rawChipText = (DSX.scanner && typeof DSX.scanner.extractTextDeep === 'function')
        ? DSX.scanner.extractTextDeep(chip)
        : (chip.innerText || chip.textContent || '');
      const label = ((chip.getAttribute && (chip.getAttribute('aria-label') || chip.getAttribute('title'))) || rawChipText).replace(/\s+/g, ' ').trim();
      if (!label || label.length > 160 || !FILE_EXT.test(label)) return;
      const message = closestDeep(chip, MSG_CONTAINER_SCOPE);
      const messageId = message && message.getAttribute && (message.getAttribute('data-message-id') || message.getAttribute('data-id') || message.id) || null;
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
        messageRole: message && message.getAttribute && message.getAttribute('data-message-author-role') || null
      };
      byUrl.set(chipKey, item);
      found.push(item);
    });
    return found;
  };

  DSX.downloadAttachment = async function (att) {
    if (att && typeof att.inlineText === 'string') {
      const bytes = DSX.encodeUtf8 ? DSX.encodeUtf8(att.inlineText) : new TextEncoder().encode(att.inlineText);
      return { bytes, mime: att.mime || 'text/plain' };
    }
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
