/* Pure local importers for WhatsApp .txt exports and Claude official .json exports.
 * Zero DOM, zero network calls, zero IndexedDB/storage mutations, zero delete APIs.
 * Emits dsx.normalized/1 records via DSX.normalize.conversation with deterministic
 * non-colliding dsx-import:// URLs and full legacy segments[] compatibility. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});
  const I = (DSX.importers = {});

  const WA_BRACKET_RE = /^\[(\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202f\u00a0]*[AaPp][Mm])?)\]\s*(.*)$/;
  const WA_DASH_RE = /^(\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202f\u00a0]*[AaPp][Mm])?)\s+[-\u2013\u2014]\s+(.*)$/;
  const WA_MEDIA_OMITTED_RE = /^(?:<Media omitted>|<Médias omis>|<Medien ausgeschlossen>|<Multimedia omitido>|image omitted|video omitted|audio omitted|document omitted|sticker omitted|GIF omitted)$/i;
  const WA_ATTACHED_FILE_RE = /^(?:<attached:\s*([^>]+)>|([^\n<>]+?)\s*\(file attached\))$/i;
  const BIDI_MARKS_RE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

  function makeImportError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  // Deterministic dual-accumulator 64-bit hex digest — zero async/WebCrypto dependency
  function stableHashHex(input) {
    const str = String(input || '');
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (code + (i & 0xff));
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  function safeSlug(val, fallback) {
    const cleaned = String(val || '')
      .replace(/\.[A-Za-z0-9]{1,6}$/, '')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return cleaned || fallback || 'import';
  }

  function callNormalize(raw, meta) {
    if (DSX.normalize && typeof DSX.normalize.conversation === 'function') {
      return DSX.normalize.conversation(raw, meta);
    }
    throw makeImportError('NORMALIZER_MISSING', 'DSX.normalize.conversation must be loaded before DSX.importers.');
  }

  /* ---------------- 1. Format Auto-Detection ---------------- */
  I.detectFormat = function (fileName, sampleText) {
    const name = String(fileName || '').trim().toLowerCase();
    const sample = String(sampleText || '').replace(/^\ufeff/, '').trim();

    if (sample.startsWith('{') || sample.startsWith('[')) {
      if (/"chat_messages"\s*:|"sender"\s*:\s*"(?:human|assistant)"|"uuid"\s*:/i.test(sample)) {
        return 'claude-export';
      }
      if (name.endsWith('.json')) return 'claude-export';
    }

    const lines = sample.split(/\r?\n/).slice(0, 25);
    for (let i = 0; i < lines.length; i++) {
      const clean = lines[i].replace(BIDI_MARKS_RE, '').trim();
      if (WA_BRACKET_RE.test(clean) || WA_DASH_RE.test(clean)) {
        return 'whatsapp';
      }
    }

    if (name.endsWith('.json')) return 'claude-export';
    if (name.endsWith('.txt') && /^whatsapp chat with\b/i.test(name)) return 'whatsapp';
    return 'unknown';
  };

  /* ---------------- 2. WhatsApp .txt Parser ---------------- */
  function detectWhatsAppDateOrder(parsedHeaders, explicitOrder) {
    if (explicitOrder === 'MDY' || explicitOrder === 'DMY' || explicitOrder === 'YMD') {
      return explicitOrder;
    }
    for (let i = 0; i < parsedHeaders.length; i++) {
      const parts = parsedHeaders[i].dateStr.split(/[\/.\-]/).map((n) => parseInt(n, 10));
      if (parts.length !== 3 || parts.some(Number.isNaN)) continue;
      if (parts[0] >= 1000) return 'YMD';
      if (parts[0] > 12 && parts[1] <= 12) return 'DMY';
      if (parts[1] > 12 && parts[0] <= 12) return 'MDY';
    }
    return 'DMY';
  }

  function toWhatsAppIso(dateStr, timeStr, order) {
    const dParts = String(dateStr || '').split(/[\/.\-]/).map((x) => parseInt(x, 10));
    if (dParts.length !== 3 || dParts.some(Number.isNaN)) return null;

    let year, month, day;
    if (order === 'YMD' || dParts[0] >= 1000) {
      year = dParts[0];
      month = dParts[1];
      day = dParts[2];
    } else if (order === 'MDY') {
      month = dParts[0];
      day = dParts[1];
      year = dParts[2];
    } else {
      day = dParts[0];
      month = dParts[1];
      year = dParts[2];
    }

    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;

    const cleanTime = String(timeStr || '').replace(/[\u202f\u00a0]/g, ' ').trim();
    const tm = cleanTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp][Mm]))?$/);
    if (!tm) return null;

    let hour = parseInt(tm[1], 10);
    const minute = parseInt(tm[2], 10);
    const second = tm[3] ? parseInt(tm[3], 10) : 0;
    const ampm = tm[4] ? tm[4].toUpperCase() : null;

    if (ampm) {
      if (hour < 1 || hour > 12) return null;
      if (ampm === 'PM' && hour < 12) hour += 12;
      else if (ampm === 'AM' && hour === 12) hour = 0;
    }

    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;

    const utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
    const dt = new Date(utcMs);
    if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
      return null;
    }
    return dt.toISOString();
  }

  function matchWhatsAppHeader(rawLine) {
    const cleaned = String(rawLine || '').replace(/^[\ufeff\u200e\u200f]+/, '');
    let m = WA_BRACKET_RE.exec(cleaned);
    if (m) return { dateStr: m[1], timeStr: m[2], rest: m[3] };
    m = WA_DASH_RE.exec(cleaned);
    if (m) return { dateStr: m[1], timeStr: m[2], rest: m[3] };
    return null;
  }

  I.parseWhatsApp = function (text, meta) {
    const opts = meta || {};
    if (typeof text !== 'string' || !text.trim()) {
      throw makeImportError('EMPTY_IMPORT', 'WhatsApp export text is empty.');
    }

    const rawLines = text.replace(/\r\n?/g, '\n').split('\n');
    const rawEntries = [];

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      const header = matchWhatsAppHeader(line);
      if (header) {
        rawEntries.push({
          dateStr: header.dateStr,
          timeStr: header.timeStr,
          rest: header.rest,
          continuations: []
        });
      } else if (rawEntries.length > 0) {
        rawEntries[rawEntries.length - 1].continuations.push(line);
      }
    }

    if (!rawEntries.length) {
      throw makeImportError('INVALID_WHATSAPP_FORMAT', 'No valid WhatsApp timestamped messages were found in the provided text.');
    }

    const dateOrder = detectWhatsAppDateOrder(rawEntries, opts.dateOrder);
    const warnings = [];
    if (!opts.dateOrder) {
      const parseParts = (ds) => String(ds || '').split(/[\/.\-]/).map((n) => parseInt(n, 10));
      const anyDisambiguated = rawEntries.some((e) => {
        const p = parseParts(e.dateStr);
        return p.length === 3 && !p.some(Number.isNaN) && (p[0] >= 1000 || p[0] > 12 || p[1] > 12);
      });
      const anyDiffLe12 = rawEntries.some((e) => {
        const p = parseParts(e.dateStr);
        return p.length === 3 && !p.some(Number.isNaN) && p[0] < 1000 && p[0] <= 12 && p[1] <= 12 && p[0] !== p[1];
      });
      if (!anyDisambiguated && anyDiffLe12) {
        warnings.push('Ambiguous numeric WhatsApp dates (all day/month values <= 12) defaulted to DD/MM/YYYY (DMY); pass meta.dateOrder = "MDY" for US locale exports.');
      }
    }
    let omittedMediaCount = 0;
    const selfAuthorLower = opts.selfAuthor ? String(opts.selfAuthor).trim().toLowerCase() : '';

    const messages = [];
    rawEntries.forEach((entry, idx) => {
      const cleanRest = String(entry.rest || '').replace(BIDI_MARKS_RE, '');
      const colonIdx = cleanRest.indexOf(': ');
      let isSystem = colonIdx <= 0;
      let author = 'System';
      let firstLineBody = cleanRest;

      if (!isSystem) {
        const candidateAuthor = cleanRest.slice(0, colonIdx).trim();
        if (
          !candidateAuthor ||
          candidateAuthor.length > 64 ||
          /\b(messages and calls are end-to-end encrypted|changed the subject|created group|security code changed)\b/i.test(candidateAuthor)
        ) {
          isSystem = true;
        } else {
          author = candidateAuthor;
          firstLineBody = cleanRest.slice(colonIdx + 2);
        }
      }

      const fullBodyLines = [firstLineBody].concat(entry.continuations);
      while (fullBodyLines.length > 1 && fullBodyLines[fullBodyLines.length - 1] === '') {
        fullBodyLines.pop();
      }
      const rawBody = fullBodyLines.join('\n');
      const trimmedMarkerCheck = rawBody.replace(BIDI_MARKS_RE, '').trim();

      let markdown = rawBody;
      const attachedMatch = WA_ATTACHED_FILE_RE.exec(trimmedMarkerCheck);
      if (WA_MEDIA_OMITTED_RE.test(trimmedMarkerCheck)) {
        omittedMediaCount += 1;
        markdown = '[Media omitted in WhatsApp export]';
      } else if (attachedMatch) {
        omittedMediaCount += 1;
        const fname = (attachedMatch[1] || attachedMatch[2] || 'media').trim();
        markdown = '[Media omitted from single-file .txt import: ' + fname + ']';
      }

      let role = 'participant';
      if (isSystem) {
        role = 'system';
        author = 'System';
      } else if (
        (selfAuthorLower && author.toLowerCase() === selfAuthorLower) ||
        /^(you|me)$/i.test(author)
      ) {
        role = 'user';
      }

      const timestamp = toWhatsAppIso(entry.dateStr, entry.timeStr, dateOrder);
      messages.push({
        id: 'wa-msg-' + (idx + 1),
        order: idx + 1,
        role,
        author,
        timestamp,
        markdown,
        blocks: [{ type: 'text', text: markdown }],
        attachmentIds: [],
        artifactIds: []
      });
    });

    if (omittedMediaCount > 0) {
      warnings.push(omittedMediaCount + ' media placeholder(s) (<Media omitted> / file attached) were preserved as text markers without fabricating binary attachments.');
    }

    const digest = stableHashHex(text);
    const slug = safeSlug(opts.title || opts.fileName, 'whatsapp-chat');
    const convId = String(opts.conversationId || ('wa-' + digest));
    const url = 'dsx-import://whatsapp/' + slug + '-' + digest;
    const inferredTitle = String(
      opts.title ||
      (opts.fileName ? String(opts.fileName).replace(/\.[A-Za-z0-9]+$/, '') : '') ||
      'WhatsApp Imported Chat'
    ).trim();

    const firstValidTs = messages.find((m) => m.timestamp !== null);
    const lastValidTs = messages.slice().reverse().find((m) => m.timestamp !== null);

    return callNormalize({
      title: inferredTitle,
      createdAt: firstValidTs ? firstValidTs.timestamp : null,
      updatedAt: lastValidTs ? lastValidTs.timestamp : null,
      capturedAt: opts.capturedAt || new Date().toISOString(),
      messages,
      attachments: [],
      artifacts: [],
      capture: {
        method: 'import',
        complete: true,
        warnings
      }
    }, {
      platform: 'import',
      kind: 'import',
      method: 'import',
      url,
      conversationId: convId,
      title: inferredTitle
    });
  };

  /* ---------------- 3. Claude Export .json Parser ---------------- */
  function mapClaudeExportConversation(convObj, index, opts, warningsOut) {
    if (!convObj || typeof convObj !== 'object' || Array.isArray(convObj)) {
      throw makeImportError('INVALID_CLAUDE_EXPORT', 'Claude export conversation entry at index ' + index + ' must be a JSON object.');
    }
    const rawMsgs = Array.isArray(convObj.chat_messages)
      ? convObj.chat_messages
      : (Array.isArray(convObj.messages) ? convObj.messages : null);
    if (!rawMsgs) {
      throw makeImportError('INVALID_CLAUDE_EXPORT', 'Claude export object is missing a chat_messages array.');
    }

    const rawUuid = String(convObj.uuid || convObj.id || '').trim();
    const digest = stableHashHex(JSON.stringify({
      uuid: rawUuid,
      name: convObj.name || convObj.title || '',
      created_at: convObj.created_at || '',
      count: rawMsgs.length
    }));
    const convId = rawUuid || ('claude-export-' + (index + 1) + '-' + digest);
    const url = 'dsx-import://claude/' + safeSlug(rawUuid || convObj.name || convObj.title, 'conversation') + '-' + digest.slice(0, 8);
    const title = String(convObj.name || convObj.title || opts.title || ('Claude Export ' + (index + 1))).trim() || ('Claude Export ' + (index + 1));

    const attachments = [];
    const artifacts = [];
    const messages = [];

    rawMsgs.forEach((rm, mIdx) => {
      if (!rm || typeof rm !== 'object') return;
      const msgId = String(rm.uuid || rm.id || ('cmsg-' + (mIdx + 1)));
      const sender = String(rm.sender || rm.role || 'assistant').toLowerCase();
      const role = sender === 'human' || sender === 'user' ? 'user' : (sender === 'system' ? 'system' : (sender === 'tool' ? 'tool' : 'assistant'));
      const author = role === 'user' ? 'You' : (role === 'system' ? 'System' : 'Claude');
      const timestamp = rm.created_at || rm.updated_at || rm.timestamp || null;

      const blocks = [];
      const mdParts = [];
      const msgAttIds = [];
      const msgArtIds = [];

      if (Array.isArray(rm.content) && rm.content.length) {
        rm.content.forEach((blk, bIdx) => {
          if (!blk || typeof blk !== 'object') {
            warningsOut.push('Message ' + msgId + ' block ' + (bIdx + 1) + ' was non-object and preserved as unknown.');
            blocks.push({ type: 'unknown', raw: blk });
            return;
          }
          const bType = String(blk.type || '').toLowerCase();
          if (bType === 'text') {
            const t = String(blk.text !== undefined ? blk.text : '');
            blocks.push({ type: 'text', text: t });
            if (t) mdParts.push(t);
          } else if (bType === 'thinking') {
            const t = String(blk.thinking !== undefined ? blk.thinking : (blk.text || ''));
            blocks.push({ type: 'thinking', text: t });
          } else if (bType === 'code') {
            const codeText = String(blk.code !== undefined ? blk.code : (blk.text || ''));
            const lang = String(blk.language || '');
            blocks.push({ type: 'code', language: lang, text: codeText });
            mdParts.push('```' + lang + '\n' + codeText + '\n```');
          } else if (bType === 'tool_use') {
            const toolName = String(blk.name || '');
            const input = blk.input || {};
            if ((toolName === 'artifacts' || toolName === 'create_artifact' || blk.artifact_id) && (input.content !== undefined || blk.content !== undefined)) {
              const artId = String(input.id || blk.artifact_id || ('art-' + msgId + '-' + (bIdx + 1)));
              const artTitle = String(input.title || blk.title || artId);
              const artContent = String(input.content !== undefined ? input.content : (blk.content || ''));
              const artMime = String(input.type || blk.artifact_type || 'text/markdown');
              const artLang = String(input.language || '');
              artifacts.push({
                id: artId,
                artifact_id: artId,
                title: artTitle,
                type: artMime,
                language: artLang,
                version: 1,
                versionCount: 1,
                content: artContent,
                messageId: msgId,
                url: null,
                published_url: null
              });
              msgArtIds.push(artId);
              blocks.push({ type: 'artifact-ref', ref: artId, name: artTitle, text: artContent });
              mdParts.push('[Artifact: ' + artTitle + ']\n' + artContent);
            } else {
              blocks.push({ type: 'tool_use', name: toolName, input });
            }
          } else if (bType === 'tool_result') {
            const resText = typeof blk.content === 'string'
              ? blk.content
              : (Array.isArray(blk.content)
                ? blk.content.map((c) => (c && c.text ? String(c.text) : '')).filter(Boolean).join('\n')
                : '');
            blocks.push({ type: 'tool_result', name: String(blk.name || ''), text: resText, raw: blk });
          } else {
            warningsOut.push('Unsupported Claude content block type "' + String(blk.type || 'missing') + '" in message ' + msgId + ' preserved as unknown.');
            blocks.push({ type: 'unknown', raw: blk });
          }
        });
      }

      const fallbackText = String(rm.text !== undefined ? rm.text : '');
      const markdown = mdParts.length ? mdParts.join('\n\n') : fallbackText;
      if (!blocks.length && markdown) {
        blocks.push({ type: 'text', text: markdown });
      }

      const rawAtts = []
        .concat(Array.isArray(rm.attachments) ? rm.attachments : [])
        .concat(Array.isArray(rm.files) ? rm.files : [])
        .concat(Array.isArray(rm.files_v2) ? rm.files_v2 : []);

      rawAtts.forEach((ra, aIdx) => {
        if (!ra || typeof ra !== 'object') return;
        const attId = String(ra.id || ra.file_uuid || ra.uuid || (msgId + '-att-' + (aIdx + 1)));
        if (msgAttIds.includes(attId)) return;
        const inlineText = ra.extracted_content !== undefined && ra.extracted_content !== null
          ? String(ra.extracted_content)
          : (ra.inlineText !== undefined && ra.inlineText !== null ? String(ra.inlineText) : undefined);
        const name = String(ra.file_name || ra.name || ('attachment-' + (attachments.length + 1)));
        const mime = String(ra.file_type || ra.mime_type || ra.mime || (inlineText !== undefined ? 'text/plain' : ''));
        const size = Number.isFinite(ra.file_size)
          ? ra.file_size
          : (Number.isFinite(ra.size) ? ra.size : (inlineText !== undefined ? inlineText.length : 0));

        const attEntry = {
          id: attId,
          name,
          mime,
          size,
          source: 'claude-export',
          messageId: msgId,
          messageIds: [msgId],
          messageRef: 'id:' + msgId,
          messageRefs: ['id:' + msgId]
        };
        if (inlineText !== undefined) {
          attEntry.inlineText = inlineText;
        } else {
          warningsOut.push('Attachment "' + name + '" in message ' + msgId + ' has no extracted_content in export JSON; metadata recorded without binary payload.');
        }
        attachments.push(attEntry);
        msgAttIds.push(attId);
      });

      messages.push({
        id: msgId,
        order: mIdx + 1,
        role,
        author,
        timestamp,
        markdown,
        blocks,
        attachmentIds: msgAttIds,
        artifactIds: msgArtIds
      });
    });

    return callNormalize({
      title,
      createdAt: convObj.created_at || (messages[0] && messages[0].timestamp) || null,
      updatedAt: convObj.updated_at || (messages.length ? messages[messages.length - 1].timestamp : null),
      capturedAt: opts.capturedAt || new Date().toISOString(),
      messages,
      attachments,
      artifacts,
      capture: {
        method: 'import',
        complete: true,
        warnings: warningsOut
      }
    }, {
      platform: 'import',
      kind: 'import',
      method: 'import',
      url,
      conversationId: convId,
      title
    });
  }

  I.parseClaudeExport = function (jsonOrText, meta) {
    const opts = meta || {};
    let parsed = jsonOrText;

    if (typeof jsonOrText === 'string') {
      const trimmed = jsonOrText.replace(/^\ufeff/, '').trim();
      if (!trimmed) {
        throw makeImportError('EMPTY_IMPORT', 'Claude export JSON input is empty.');
      }
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        throw makeImportError('CORRUPT_CLAUDE_JSON', 'Could not parse Claude export JSON: ' + (err && err.message ? err.message : String(err)));
      }
    } else if (!parsed || typeof parsed !== 'object') {
      throw makeImportError('EMPTY_IMPORT', 'Claude export input must be a non-empty JSON string, object, or array.');
    }

    const items = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.conversations) ? parsed.conversations : [parsed]);

    if (!items.length) {
      throw makeImportError('EMPTY_IMPORT', 'Claude export JSON array contains zero conversations.');
    }

    return items.map((convObj, idx) => {
      const warnings = [];
      return mapClaudeExportConversation(convObj, idx, opts, warnings);
    });
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
