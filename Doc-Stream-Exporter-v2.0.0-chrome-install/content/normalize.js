/* Pure normalized conversation schema (dsx.normalized/1) with lossless v2.0.5 segments[] bridge.
 * Zero DOM or network dependency — runs identically in browser content scripts and Node tests. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});
  const N = (DSX.normalize = {});

  N.SCHEMA = 'dsx.normalized/1';
  N.ADAPTER_VERSION = '2.1.0';

  const VALID_PLATFORMS = new Set(['chatgpt', 'claude', 'gemini', 'gemini-enterprise', 'google-ai-mode', 'import']);
  const VALID_ROLES = new Set(['user', 'assistant', 'tool', 'system', 'participant']);
  const VALID_BLOCK_TYPES = new Set(['text', 'code', 'tool_use', 'tool_result', 'thinking', 'artifact-ref', 'unknown']);
  const SPEAKER_PREFIX_RE = /^(You|ChatGPT|Claude|Gemini|Gemini Enterprise|Assistant|System|Tool|Participant)(\s*\[Alternate branch\])?:\s*\n+/i;

  function toIsoOrNull(val) {
    if (!val) return null;
    if (typeof val === 'number' && Number.isFinite(val)) {
      const ms = val > 1e12 ? val : val * 1000;
      return new Date(ms).toISOString();
    }
    const parsed = Date.parse(String(val));
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }

  function normalizePlatform(rawPlatform, classified) {
    const candidate = String(rawPlatform || (classified && classified.platform) || '').trim().toLowerCase();
    if (VALID_PLATFORMS.has(candidate)) return candidate;
    if (candidate === 'gemini enterprise' || candidate === 'vertex') return 'gemini-enterprise';
    return 'import';
  }

  function normalizeKind(rawKind, classified) {
    const candidate = String(rawKind || (classified && classified.kind) || '').trim().toLowerCase();
    if (candidate === 'shared' || candidate === 'share') return 'shared';
    if (candidate === 'import') return 'import';
    if (candidate === 'live' || candidate === 'conversation' || candidate === 'project') return 'live';
    return 'live';
  }

  function normalizeMethod(rawMethod, kind) {
    if (kind === 'import') return 'import';
    const m = String(rawMethod || '').trim().toLowerCase();
    if (m === 'import') return 'import';
    if (m === 'api' || m === 'session_conversation_tree' || m === 'claude_api_tree') return 'api';
    if (m === 'dom' || m === 'rendered_dom' || m === 'reached_end') return 'dom';
    return m === 'api' ? 'api' : 'dom';
  }

  function normalizeRole(role, segmentText) {
    const r = String(role || '').trim().toLowerCase();
    if (VALID_ROLES.has(r)) return r;
    if (r === 'human') return 'user';
    if (r === 'model' || r === 'ai' || r === 'bot') return 'assistant';
    const prefix = SPEAKER_PREFIX_RE.exec(String(segmentText || ''));
    if (prefix) {
      const who = prefix[1].toLowerCase();
      if (who === 'you') return 'user';
      if (who === 'tool') return 'tool';
      if (who === 'system') return 'system';
      if (who === 'participant') return 'participant';
      return 'assistant';
    }
    return 'assistant';
  }

  function defaultAuthorFor(role, platform) {
    if (role === 'user') return 'You';
    if (role === 'tool') return 'Tool';
    if (role === 'system') return 'System';
    if (role === 'participant') return 'Participant';
    if (platform === 'claude') return 'Claude';
    if (platform === 'gemini') return 'Gemini';
    if (platform === 'gemini-enterprise') return 'Gemini Enterprise';
    if (platform === 'google-ai-mode') return 'Google AI Mode';
    if (platform === 'chatgpt') return 'ChatGPT';
    return 'Assistant';
  }

  function stripSpeakerHeader(text) {
    const s = String(text || '');
    return s.replace(SPEAKER_PREFIX_RE, '');
  }

  function normalizeBlocks(blocks, markdown) {
    if (Array.isArray(blocks) && blocks.length) {
      return blocks.map((b) => {
        if (!b || typeof b !== 'object') {
          return { type: 'unknown', raw: b };
        }
        const t = VALID_BLOCK_TYPES.has(b.type) ? b.type : 'unknown';
        const out = { type: t };
        if (b.text !== undefined) out.text = String(b.text);
        if (b.language !== undefined) out.language = b.language ? String(b.language) : '';
        if (b.ref !== undefined) out.ref = b.ref;
        if (b.name !== undefined) out.name = b.name;
        if (b.input !== undefined) out.input = b.input;
        if (b.raw !== undefined) out.raw = b.raw;
        else if (t === 'unknown') out.raw = b;
        return out;
      });
    }
    const md = String(markdown || '');
    return md ? [{ type: 'text', text: md }] : [];
  }

  function normalizeAttachment(att, idx) {
    const copy = Object.assign({}, att || {});
    const id = copy.id !== undefined && copy.id !== null ? String(copy.id) : (copy.url || copy.chipKey || ('att-' + (idx + 1)));
    copy.id = att && att.id === null && att.source === 'unfetchable-chip' ? null : id;
    copy.name = String(copy.name || ('attachment-' + (idx + 1)));
    copy.mime = String(copy.mime || '');
    copy.size = Number.isFinite(copy.size) ? copy.size : (copy.inlineText ? String(copy.inlineText).length : 0);
    if (copy.extracted_content !== undefined && copy.inlineText === undefined) {
      copy.inlineText = String(copy.extracted_content);
    }
    if (copy.inlineText !== undefined && copy.inlineText !== null) {
      copy.inlineText = String(copy.inlineText);
    }
    copy.messageId = copy.messageId || null;
    copy.messageIds = Array.isArray(copy.messageIds)
      ? copy.messageIds.slice()
      : (copy.messageId ? [copy.messageId] : []);
    copy.messageRef = copy.messageRef || (copy.messageId ? 'id:' + copy.messageId : null);
    copy.messageRefs = Array.isArray(copy.messageRefs)
      ? copy.messageRefs.slice()
      : (copy.messageRef ? [copy.messageRef] : []);
    return copy;
  }

  function normalizeArtifact(art, idx) {
    const rawId = (art && (art.id || art.artifact_id)) || ('artifact-' + (idx + 1));
    const alignedId = String(rawId);
    return {
      id: alignedId,
      artifact_id: alignedId,
      title: String((art && art.title) || alignedId),
      type: String((art && art.type) || 'text/markdown'),
      language: (art && art.language) ? String(art.language) : '',
      version: Number.isInteger(art && art.version) ? art.version : 1,
      versionCount: Number.isInteger(art && art.versionCount) ? art.versionCount : (Number.isInteger(art && art.version) ? art.version : 1),
      content: (art && art.content !== undefined && art.content !== null) ? String(art.content) : '',
      messageId: (art && art.messageId) ? String(art.messageId) : null,
      url: (art && art.url) ? String(art.url) : null,
      published_url: (art && art.published_url) ? String(art.published_url) : null
    };
  }

  function buildLegacySegmentFromMessage(msg, idx, platform) {
    const speaker = msg.author || defaultAuthorFor(msg.role, platform);
    const branchTag = msg.branchOf ? ' [Alternate branch]' : '';
    const body = String(msg.markdown || '').trim();
    const key = msg.id ? ('id:' + msg.id) : ('seq:' + (idx + 1));
    return {
      id: msg.id || (idx + 1),
      order: idx + 1,
      key,
      messageId: msg.id || null,
      messageRef: key,
      role: msg.role,
      timestamp: msg.timestamp || null,
      createdAt: msg.timestamp || null,
      date: msg.timestamp || null,
      text: speaker + branchTag + ':\n\n' + body
    };
  }

  N.conversation = function (raw, meta) {
    raw = raw || {};
    meta = meta || {};

    if (raw.schema === N.SCHEMA && raw.source && Array.isArray(raw.messages) && Array.isArray(raw.segments) && Object.keys(meta).length === 0) {
      return raw;
    }

    const rawSource = raw.source || {};
    const url = String(meta.url || rawSource.url || raw.sourceUrl || '').trim();
    const classified = (DSX.platforms && typeof DSX.platforms.classify === 'function' && url)
      ? DSX.platforms.classify(url)
      : null;

    const platform = normalizePlatform(meta.platform || rawSource.platform, classified);
    const kind = normalizeKind(meta.kind || rawSource.kind, classified);
    const conversationId = String(
      meta.conversationId !== undefined ? meta.conversationId :
        (rawSource.conversationId !== undefined ? rawSource.conversationId : ((classified && classified.id) || ''))
    );

    const source = {
      platform,
      kind,
      url,
      conversationId
    };
    const orgId = meta.orgId !== undefined ? meta.orgId : rawSource.orgId;
    if (orgId !== undefined && orgId !== null && orgId !== '') source.orgId = String(orgId);
    const accountIndex = meta.accountIndex !== undefined
      ? meta.accountIndex
      : (rawSource.accountIndex !== undefined ? rawSource.accountIndex : (classified ? classified.accountIndex : undefined));
    if (accountIndex !== undefined && accountIndex !== null) source.accountIndex = Number(accountIndex);

    const attachments = (Array.isArray(raw.attachments) ? raw.attachments : []).map(normalizeAttachment);
    const artifacts = (Array.isArray(raw.artifacts) ? raw.artifacts : []).map(normalizeArtifact);

    const attIdsByMsg = new Map();
    attachments.forEach((a) => {
      const refId = a.id || a.url || a.chipKey;
      if (!refId) return;
      (a.messageIds || []).forEach((mId) => {
        if (!attIdsByMsg.has(mId)) attIdsByMsg.set(mId, []);
        const list = attIdsByMsg.get(mId);
        if (!list.includes(refId)) list.push(refId);
      });
    });

    const artIdsByMsg = new Map();
    artifacts.forEach((art) => {
      if (!art.messageId) return;
      if (!artIdsByMsg.has(art.messageId)) artIdsByMsg.set(art.messageId, []);
      const list = artIdsByMsg.get(art.messageId);
      if (!list.includes(art.id)) list.push(art.id);
    });

    let messages = [];
    if (Array.isArray(raw.messages) && raw.messages.length) {
      messages = raw.messages.map((m, idx) => {
        const id = String((m && m.id) || ('msg-' + (idx + 1)));
        const role = normalizeRole(m && m.role, m && m.markdown);
        const markdown = String((m && m.markdown) !== undefined ? m.markdown : '');
        const msg = {
          id,
          order: Number.isInteger(m && m.order) ? m.order : (idx + 1),
          role,
          author: String((m && m.author) || defaultAuthorFor(role, platform)),
          timestamp: toIsoOrNull(m && m.timestamp),
          markdown,
          blocks: normalizeBlocks(m && m.blocks, markdown),
          attachmentIds: Array.isArray(m && m.attachmentIds)
            ? m.attachmentIds.slice()
            : (attIdsByMsg.get(id) ? attIdsByMsg.get(id).slice() : []),
          artifactIds: Array.isArray(m && m.artifactIds)
            ? m.artifactIds.slice()
            : (artIdsByMsg.get(id) ? artIdsByMsg.get(id).slice() : [])
        };
        if (m && m.branchOf) msg.branchOf = String(m.branchOf);
        return msg;
      });
    } else if (Array.isArray(raw.segments)) {
      messages = raw.segments.map((seg, idx) => {
        const id = String((seg && (seg.messageId || seg.id || seg.key)) || ('msg-' + (idx + 1)));
        const role = normalizeRole(seg && seg.role, seg && seg.text);
        const markdown = stripSpeakerHeader(seg && seg.text);
        const msg = {
          id,
          order: Number.isInteger(seg && seg.order) ? seg.order : (idx + 1),
          role,
          author: defaultAuthorFor(role, platform),
          timestamp: toIsoOrNull(seg && (seg.timestamp || seg.createdAt || seg.date)),
          markdown,
          blocks: normalizeBlocks(null, markdown),
          attachmentIds: attIdsByMsg.get(id) ? attIdsByMsg.get(id).slice() : [],
          artifactIds: artIdsByMsg.get(id) ? artIdsByMsg.get(id).slice() : []
        };
        if (seg && seg.isAlternateBranch && seg.parentId) msg.branchOf = String(seg.parentId);
        return msg;
      });
    }

    const segments = Array.isArray(raw.segments) && raw.segments.length
      ? raw.segments.map((seg, idx) => Object.assign({}, seg, { order: seg.order || (idx + 1) }))
      : messages.map((msg, idx) => buildLegacySegmentFromMessage(msg, idx, platform));

    const rawCapture = raw.capture || {};
    const warnings = Array.isArray(rawCapture.warnings)
      ? rawCapture.warnings.map((w) => String(w))
      : [];
    const method = normalizeMethod(meta.method || rawCapture.method, kind);

    const capture = Object.assign({}, rawCapture, {
      method,
      complete: rawCapture.complete !== undefined ? Boolean(rawCapture.complete) : true,
      warnings,
      adapterVersion: String(meta.adapterVersion || rawCapture.adapterVersion || N.ADAPTER_VERSION),
      segmentCount: segments.length,
      attachmentCount: attachments.length
    });
    if (rawCapture.method && rawCapture.method !== method && !capture.legacyMethod) {
      capture.legacyMethod = rawCapture.method;
    }

    const createdAt = toIsoOrNull(meta.createdAt || raw.createdAt);
    const updatedAt = toIsoOrNull(meta.updatedAt || raw.updatedAt || raw.lastUsedAt);
    const capturedAt = toIsoOrNull(meta.capturedAt || raw.capturedAt) || new Date().toISOString();

    return {
      schema: N.SCHEMA,
      source,
      title: String(meta.title !== undefined ? meta.title : (raw.title || '')),
      createdAt,
      updatedAt,
      capturedAt,
      messages,
      attachments,
      artifacts,
      capture,
      lastUsedAt: updatedAt,
      segments
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
