/* Bootstrap: single-conversation export and visible-page project collection. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  if (g.__dsxInstalled) return;
  g.__dsxInstalled = true;
  let projectRunning = false;
  let projectCancelRequested = false;

  const pageTitle = () =>
    document.title
      .replace(/\s*[-|\u2013]\s*(ChatGPT|Claude|Gemini|Google Gemini|Gemini Enterprise)\s*$/i, '')
      .replace(/^(ChatGPT|Claude|Gemini|Gemini Enterprise)$/i, '')
      .trim() || 'conversation';

  function queryDeep(root, selector) {
    if (DSX.scanner && typeof DSX.scanner.querySelectorAllDeep === 'function') {
      return DSX.scanner.querySelectorAllDeep(root, selector);
    }
    return root && root.querySelectorAll ? Array.from(root.querySelectorAll(selector)) : [];
  }

  function normalizeCaptureResult(raw, meta) {
    if (DSX.normalize && typeof DSX.normalize.conversation === 'function') {
      return DSX.normalize.conversation(raw, meta || {});
    }
    return raw;
  }

  async function scanPage(root, progress) {
    if (typeof DSX.detectGoogleAuthLoss === 'function' && g.location && /(gemini\.google|vertexaisearch\.cloud\.google\.com|accounts\.google\.com)/i.test(g.location.hostname || '')) {
      DSX.detectGoogleAuthLoss({ root, url: g.location.href });
    }
    const scanRes = await DSX.scanner.deepScan(root, {
      onStep: (r) => DSX.discoverDomAttachments(r),
      onProgress: (p) => progress && progress(p)
    });
    return normalizeCaptureResult(scanRes, {
      url: (g.location && g.location.href) || '',
      title: pageTitle(),
      method: 'dom'
    });
  }

  async function captureFullConversation(root, progress) {
    const currentUrl = (g.location && g.location.href) || '';
    if (typeof DSX.detectGoogleAuthLoss === 'function' && /(gemini\.google|vertexaisearch\.cloud\.google\.com|accounts\.google\.com)/i.test((g.location && g.location.hostname) || '')) {
      DSX.detectGoogleAuthLoss({ root, url: currentUrl });
    }

    const adapter = DSX.getAdapter && DSX.getAdapter();

    // Contract 6: Strict API-first guard for Claude.
    // On claude.ai when NOT on /share/{uuid}, NEVER fall through to scanPage() —
    // not on HTTP errors, not on schema mismatch, and NOT even when getConversationId() returns ""
    // (e.g., on claude.ai/project/{uuid} or malformed Claude paths).
    if (adapter && adapter.id === 'claude' && !(typeof adapter.isSharePage === 'function' && adapter.isSharePage())) {
      const cid = typeof adapter.getConversationId === 'function' ? adapter.getConversationId() : '';
      if (!cid) {
        const err = DSX.makeAdapterError
          ? DSX.makeAdapterError(
            'Claude API-first capture requires a /chat/{uuid} conversation URL; DOM fallback is disabled on non-share Claude pages.',
            'UNSUPPORTED_PATH'
          )
          : Object.assign(new Error('Claude API-first capture requires a /chat/{uuid} conversation URL; DOM fallback is disabled on non-share Claude pages.'), { code: 'UNSUPPORTED_PATH' });
        throw err;
      }
      if (progress) progress({ segments: 0, attachments: 0 });
      const apiRes = await adapter.fetchConversation(cid);
      if (!apiRes || !Array.isArray(apiRes.segments)) {
        const schemaErr = DSX.makeAdapterError
          ? DSX.makeAdapterError('Claude API response did not produce valid conversation segments.', 'SCHEMA_ERROR')
          : Object.assign(new Error('Claude API response did not produce valid conversation segments.'), { code: 'SCHEMA_ERROR' });
        throw schemaErr;
      }
      const normalized = normalizeCaptureResult(apiRes, {
        platform: 'claude',
        kind: 'live',
        url: currentUrl,
        conversationId: cid,
        orgId: apiRes.source && apiRes.source.orgId,
        method: 'api'
      });
      if (progress) progress({ segments: normalized.segments.length, attachments: normalized.attachments.length });
      return normalized;
    }

    // Contract 4: Approved DOM waiver strictly for claude.ai/share/{uuid}
    if (adapter && adapter.id === 'claudeDomFallback') {
      return adapter.captureDom(root, progress, currentUrl);
    }

    // Contract 5: Gemini Consumer, Gemini Share, and Gemini Enterprise DOM/Shadow-DOM adapters
    if (adapter && typeof adapter.captureDom === 'function' && (adapter.id === 'gemini' || adapter.id === 'geminiShare' || adapter.id === 'gemini-enterprise')) {
      return adapter.captureDom(root, progress, currentUrl);
    }

    // Existing ChatGPT session-tree capture with automatic zero-cost fallback to rendered DOM deepScan
    if (adapter && typeof adapter.fetchConversation === 'function' && adapter.getConversationId && adapter.getConversationId()) {
      try {
        if (progress) progress({ segments: 0, attachments: 0 });
        const apiRes = await adapter.fetchConversation();
        if (apiRes && Array.isArray(apiRes.segments) && apiRes.segments.length) {
          if (DSX.discoverDomAttachments && root) {
            const seenNames = new Set(apiRes.attachments.map((a) => (a.name || '').toLowerCase()));
            DSX.discoverDomAttachments(root).forEach((domAtt) => {
              if (domAtt.source !== 'unfetchable-chip' && !seenNames.has((domAtt.name || '').toLowerCase())) {
                apiRes.attachments.push(domAtt);
              }
            });
            apiRes.capture.attachmentCount = apiRes.attachments.length;
          }
          const normalized = normalizeCaptureResult(apiRes, {
            platform: adapter.id,
            url: currentUrl,
            conversationId: adapter.getConversationId(),
            method: 'api'
          });
          if (apiRes.capture && apiRes.capture.method === 'session_conversation_tree') {
            normalized.capture.method = 'session_conversation_tree';
          }
          if (progress) progress({ segments: normalized.segments.length, attachments: normalized.attachments.length });
          return normalized;
        }
      } catch (_) {
        // Automatic zero-cost fallback to rendered DOM deepScan (ChatGPT only)
      }
    }
    return scanPage(root, progress);
  }
  DSX.captureFullConversation = captureFullConversation;
  DSX.waitForConversationReady = waitForConversationReady;

  async function scanElement(root, preferSessionTree) {
    const prog = DSX.ui.progress('Reading conversation…');
    try {
      const runner = preferSessionTree ? captureFullConversation : scanPage;
      const res = await runner(root, (p) => prog.update(null, p.segments + ' sections, ' + p.attachments + ' files found…'));
      prog.close();
      DSX.ui.openExport({ segments: res.segments, attachments: res.attachments, capture: res.capture, title: res.title || pageTitle(), sourceUrl: location.href });
    } catch (e) {
      prog.close();
      DSX.ui.toast('Scan failed: ' + e.message, 6000);
    }
  }

  async function buildArchiveReview() {
    const prog = DSX.ui.progress('Building archive review…');
    try {
      const scan = await captureFullConversation(document.querySelector('main') || document.body);
      const result = DSX.archive.analyze(scan.segments, {
        title: pageTitle(), sourceUrl: location.href, capture: scan.capture,
        attachmentCount: scan.attachments.length, attachments: scan.attachments
      });
      prog.close();
      DSX.archive.openReview(result);
    } catch (e) {
      prog.close();
      DSX.ui.toast('Archive analysis failed: ' + e.message, 7000);
    }
  }

  function downloadProjectZip(entries, name) {
    const bytes = DSX.makeZip(entries.map((entry) => ({
      name: entry.name,
      data: entry.data instanceof Uint8Array ? entry.data : DSX.encodeUtf8(String(entry.data))
    })));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function exportProject(state) {
    const completed = state.conversations.filter((c) => c.status === 'complete');
    const records = await DSX.project.getRecords(completed.map((c) => c.url), state.collectionId);
    const recordsByUrl = new Map(records.map((record) => [record.url, record]));
    const missing = completed.filter((conversation) => !recordsByUrl.has(conversation.url));
    if (missing.length) {
      throw new Error('Archive export stopped because ' + missing.length + ' conversation record(s) marked complete are missing from IndexedDB: ' + missing.map((item) => item.title).join(', ') + '. The collection was not silently exported as incomplete.');
    }
    records.sort((a, b) => a.exportOrder - b.exportOrder);
    const archiveAnalyses = [];
    for (const record of records) {
      archiveAnalyses.push({
        exportOrder: record.exportOrder,
        title: record.title,
        sourceUrl: record.url,
        analysis: DSX.archive.analyze(record.segments || [], {
          title: record.title, sourceUrl: record.url, capturedAt: record.capturedAt,
          capture: record.capture, attachmentCount: (record.attachments || []).length,
          attachments: record.attachments || []
        })
      });
    }
    const triageItems = archiveAnalyses.map((entry) => ({
      url: entry.sourceUrl,
      exportOrder: entry.exportOrder,
      title: entry.title,
      priority: (entry.analysis && entry.analysis.conversationSummary && entry.analysis.conversationSummary.overallPriority) || 'P2',
      personalKnowledgeCount: ((entry.analysis && entry.analysis.personalKnowledgeArchive && entry.analysis.personalKnowledgeArchive.items) || []).length
    }));
    const buildProjectEntries = (includedUrls) => {
      const keepSet = includedUrls instanceof Set && includedUrls.size ? includedUrls : new Set(records.map((r) => r.url));
      const includedRecords = records.filter((r) => keepSet.has(r.url));
      const excludedRecords = records.filter((r) => !keepSet.has(r.url));
      const entries = [];
      const manifest = {
        schemaVersion: 1, title: 'ChatGPT / Gemini project archive',
        createdAt: state.startedAt, completedAt: state.completedAt,
        automaticDeletion: false,
        exportOrder: state.conversations.map((c) => ({ order: c.exportOrder, title: c.title, url: c.url, status: c.status, includedInProjectZip: keepSet.has(c.url), error: c.error || null })),
        excludedLowPriorityConversations: excludedRecords.map((r) => ({ exportOrder: r.exportOrder, url: r.url, title: r.title, personalKnowledgePreserved: true })),
        failedConversations: state.conversations.filter((c) => c.status === 'failed').map((c) => ({ url: c.url, title: c.title, error: c.error || null })),
        captureMethod: records.some((r) => r.capture && r.capture.method === 'session_conversation_tree')
          ? (records.every((r) => r.capture && r.capture.method === 'session_conversation_tree')
            ? 'Zero-cost browser-session conversation tree (active chain + alternate branches); only content and files accessible to the signed-in session were captured.'
            : 'Hybrid zero-cost browser-session conversation tree + rendered-DOM scanning; only content and files accessible in the browser were captured.')
          : 'Rendered page scanning; only content and files accessible in the browser were captured.',
        captureCompleteness: {
          completedConversationCount: completed.length,
          includedConversationCount: includedRecords.length,
          excludedByTriageCount: excludedRecords.length,
          failedConversationCount: state.conversations.filter((c) => c.status === 'failed').length,
          downloadedAttachmentCount: includedRecords.reduce((n, r) => n + (r.attachments || []).filter((a) => a.status === 'downloaded').length, 0),
          failedAttachmentCount: includedRecords.reduce((n, r) => n + (r.attachments || []).filter((a) => a.status === 'failed').length, 0),
          recordsVerified: true
        }
      };
      entries.push({ name: 'project-manifest.json', data: JSON.stringify(manifest, null, 2) });
      entries.push({ name: 'archive-analysis.json', data: JSON.stringify({
        schemaVersion: 1,
        description: 'Transparent local P1-P4 keyword heuristics and user-authored long-term knowledge candidates. Review before relying on or deleting anything.',
        classificationMethod: 'keyword_heuristics_not_semantic_ai',
        conversations: archiveAnalyses
      }, null, 2) });
      if (DSX.project && typeof DSX.project.buildChronologyIndex === 'function') {
        entries.push({
          name: 'chronology-index.json',
          data: JSON.stringify(DSX.project.buildChronologyIndex(state.conversations, recordsByUrl), null, 2)
        });
      }
      entries.push({
        name: 'personal-knowledge-archive.json',
        data: JSON.stringify({
          schemaVersion: 1,
          description: 'Distinct Personal Knowledge Archive ("iron in the plastic") extracted across ALL captured conversations, including P3/P4 chats excluded from the Project ZIP.',
          automaticDeletion: false,
          items: archiveAnalyses.flatMap((entry) =>
            ((entry.analysis && entry.analysis.personalKnowledgeArchive && entry.analysis.personalKnowledgeArchive.items) || []).map((k) =>
              Object.assign({ conversationExportOrder: entry.exportOrder, excludedFromProjectZip: !keepSet.has(entry.sourceUrl) }, k)
            )
          )
        }, null, 2)
      });
      const combined = [];
      for (const record of includedRecords) {
        const prefix = String(record.exportOrder).padStart(3, '0');
        const safe = DSX.sanitizeFilename(record.title, 'conversation');
        const folder = 'conversations/' + prefix + '-' + safe;
        const baseText = DSX.buildBody({ title: record.title, sourceUrl: record.url, segments: record.segments || [] });
        const appendix = DSX.buildAppendix(record.attachments || [], {
          embed: false,
          linkFor: (a) => (a.status === 'downloaded' && a.filePath ? a.filePath : '')
        });
        const text = baseText + appendix;
        combined.push(text);
        entries.push({ name: folder + '/conversation.txt', data: text });
        entries.push({ name: folder + '/conversation.json', data: JSON.stringify({
          title: record.title, sourceUrl: record.url, exportOrder: record.exportOrder,
          capturedAt: record.capturedAt, segments: record.segments, capture: record.capture,
          attachments: (record.attachments || []).map((a) => ({
            name: a.name, mime: a.mime, size: a.size, status: a.status || 'not-downloaded',
            error: a.error || null, messageId: a.messageId || null, messageIds: a.messageIds || [],
            messageRef: a.messageRef || null, messageRefs: a.messageRefs || [], filePath: a.filePath || null
          }))
        }, null, 2) });
        (record.attachments || []).forEach((attachment) => {
          if (attachment.data && attachment.filePath) entries.push({ name: folder + '/' + attachment.filePath, data: attachment.data });
        });
      }
      if (state.format === 'combined') entries.push({ name: 'combined-project-conversations.txt', data: combined.join('\n\n' + '='.repeat(72) + '\n\n') });
      entries.push({ name: 'COLLECTION-REPORT.txt', data: [
        'Project collection report',
        'Completed: ' + records.length + ' of ' + state.conversations.length,
        'Included in Project ZIP: ' + includedRecords.length + ' | Excluded by triage: ' + excludedRecords.length,
        'Failed: ' + state.conversations.filter((c) => c.status === 'failed').length, '',
        ...state.conversations.map((c) => c.exportOrder + '. ' + c.title + ' — ' + c.status + (c.status === 'complete' && !keepSet.has(c.url) ? ' (excluded from Project ZIP; Personal Knowledge preserved)' : '') + (c.error ? ' — ' + c.error : ''))
      ].join('\n') });
      return entries;
    };
    const filename = 'project-archive_' + DSX.timestamp() + '.zip';
    DSX.ui.projectResult(
      'Captured ' + records.length + ' of ' + state.conversations.length + ' conversations. ' +
      state.errors.length + ' conversation(s) failed. Use Priority Triage below to optionally untick P3–P4 chats before downloading; all Personal Knowledge ("iron in the plastic") stays preserved.',
      async (includedUrls) => {
        downloadProjectZip(buildProjectEntries(includedUrls), filename);
        try { await DSX.project.markExported(state); }
        catch (error) { DSX.ui.toast('The ZIP was downloaded, but the collection could not be marked as exported: ' + (error.message || String(error)), 8000); }
        refreshCollectionButtons();
      },
      triageItems
    );
  }

  function safeConversationUrl(item) {
    try {
      const url = new URL(item.url);
      if (url.protocol !== 'https:' || url.origin !== location.origin) return false;
      if (DSX.platforms && typeof DSX.platforms.classify === 'function') {
        const classified = DSX.platforms.classify(item.url);
        if (classified && (classified.kind === 'conversation' || classified.kind === 'share')) {
          return true;
        }
      }
      return /chatgpt\.com$|chat\.openai\.com$/.test(url.hostname)
        ? /^(?:\/g\/g-p-[^/]+)?\/c\/[^/]+\/?$/i.test(url.pathname)
        : (/gemini\.google\.com$/.test(url.hostname) && /^\/(?:u\/\d+\/)?app\/[^/]+(?:\/.*)?$/.test(url.pathname));
    } catch (_) { return false; }
  }

  async function waitForConversationReady(timeoutMs) {
    const started = Date.now();
    const timeout = timeoutMs || 20000;
    let previousSignature = '';
    let stableTicks = 0;
    const READY_MSG_SELECTOR = '[data-message-author-role], [data-testid="user-message"], .font-claude-message, .font-claude-response, message-content, .query-text, ucs-summary, .ucs-summary, ucs-message, [data-turn-role]';
    while (Date.now() - started < timeout) {
      if (typeof DSX.detectGoogleAuthLoss === 'function' && g.location && /(gemini\.google|vertexaisearch\.cloud\.google\.com|accounts\.google\.com)/i.test(g.location.hostname || '')) {
        DSX.detectGoogleAuthLoss({ root: document, url: g.location.href });
      }
      const rootCandidates = queryDeep(document, 'main, [role="main"], ucs-conversation');
      const root = rootCandidates[0] || (document.querySelector && (document.querySelector('main') || document.querySelector('[role="main"]'))) || document.body;
      if (root) {
        const messages = queryDeep(root, READY_MSG_SELECTOR);
        const rootText = (DSX.scanner && typeof DSX.scanner.extractTextDeep === 'function')
          ? DSX.scanner.extractTextDeep(root)
          : (root.innerText || root.textContent || '');
        const signature = messages.length + ':' + rootText.length;
        if (messages.length > 0 && signature === previousSignature) stableTicks++;
        else stableTicks = 0;
        previousSignature = signature;
        if (messages.length > 0 && stableTicks >= 3) return root;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    const fallbackCandidates = queryDeep(document, 'main, [role="main"], ucs-conversation');
    const fallback = fallbackCandidates[0] || (document.querySelector && (document.querySelector('main') || document.querySelector('[role="main"]')));
    const fallbackText = fallback
      ? ((DSX.scanner && typeof DSX.scanner.extractTextDeep === 'function') ? DSX.scanner.extractTextDeep(fallback) : (fallback.innerText || ''))
      : '';
    if (fallback && fallbackText.trim().length > 100) return fallback;
    throw new Error('Conversation content did not become ready before the 20-second limit.');
  }

  async function pauseAfterRecoveryFailure(state, reason) {
    try {
      if (state && state.status === 'running') await DSX.project.pause(state, reason);
      DSX.ui.setResumeEnabled(true);
      refreshCollectionButtons();
      DSX.ui.toast(reason + ' The collection is durably paused; retry only after the storage problem is resolved.', 10000);
    } catch (pauseError) {
      DSX.ui.toast(reason + ' A durable pause could not be saved: ' + (pauseError.message || String(pauseError)), 10000);
    }
  }

  // Set once the person cancels (panel button or the progress card). The capture loop checks it
  // between steps so it stops promptly; the stored-state re-read in DSX.project is the backstop.
  function throwIfCancelRequested() {
    if (!projectCancelRequested) return;
    const error = new Error('You cancelled this collection, so nothing further was saved.');
    error.code = 'DSX_COLLECTION_CHANGED';
    throw error;
  }

  // Returns true only when the collection was actually cancelled.
  async function cancelCollection() {
    try {
      const state = await DSX.project.getState();
      if (!DSX.project.blockingReason(state)) { await refreshCollectionButtons(); return false; }
      if (typeof g.confirm === 'function' && !g.confirm('Cancel the current collection? Records already captured stay stored; nothing is deleted, but this collection can no longer be resumed or exported.')) return false;
      await DSX.project.cancel();
      projectCancelRequested = true;
      DSX.ui.toast('Collection cancelled. You can start a new one.', 5000);
      await refreshCollectionButtons();
      return true;
    } catch (error) {
      DSX.ui.toast('Could not cancel collection: ' + error.message, 7000);
      await refreshCollectionButtons();
      return false;
    }
  }

  async function continueProjectCollection() {
    if (projectRunning || !g.chrome || !chrome.storage || !chrome.storage.local) return;
    const state = await DSX.project.getState();
    if (!state || state.status !== 'running') return;
    projectRunning = true;
    projectCancelRequested = false;
    let activeProgress = null;
    try {
      const current = DSX.project.current(state);
      if (!current) {
        await DSX.project.finish(state);
        await exportProject(state);
        refreshCollectionButtons();
        projectRunning = false;
        return;
      }
      if (!safeConversationUrl(current)) {
        await DSX.project.failCurrent(state, 'Conversation URL failed the safety check; it was not opened.');
        projectRunning = false;
        await continueProjectCollection();
        return;
      }
      // Recover the narrow crash window where IndexedDB saved the conversation
      // but chrome.storage.local had not yet advanced the queue index.
      let previouslySaved;
      try {
        previouslySaved = await DSX.project.getRecords([current.url], state.collectionId);
      } catch (error) {
        const recoveryError = new Error('Could not verify saved archive state; the queue was paused to avoid skipping or duplicating a conversation. ' + (error.message || String(error)));
        recoveryError.stopQueue = true;
        throw recoveryError;
      }
      if (previouslySaved.length) {
        await DSX.project.completeCurrent(state, previouslySaved[0]);
        projectRunning = false;
        await continueProjectCollection();
        return;
      }
      const here = new URL(location.href);
      const target = new URL(current.url);
      if (here.origin + here.pathname !== target.origin + target.pathname) {
        location.assign(current.url);
        return;
      }

      activeProgress = DSX.ui.progress('Collecting project conversations…', { onCancel: cancelCollection });
      const progress = activeProgress;
      progress.update(null, 'Conversation ' + current.exportOrder + ' of ' + state.conversations.length + ': ' + current.title);
      const root = await waitForConversationReady(20000);
      throwIfCancelRequested();
      const scan = await captureFullConversation(root, (p) => {
        throwIfCancelRequested();
        progress.update(null, current.title + ' — ' + p.segments + ' sections, ' + p.attachments + ' files');
      });
      throwIfCancelRequested();
      if (!scan.capture || scan.capture.complete !== true) {
        const reason = 'Collection paused at "' + current.title + '" because the scanner could not confirm that the entire conversation was reached. ' +
          ((scan.capture && scan.capture.warnings) || []).join(' ');
        await DSX.project.pause(state, reason);
        progress.close();
        projectRunning = false;
        DSX.ui.setResumeEnabled(true);
        refreshCollectionButtons();
        DSX.ui.toast(reason + ' No partial capture was marked complete and no later conversation was skipped ahead. Review or manually load more of the conversation, then use “Resume paused collection”.', 12000);
        return;
      }
      const attachments = [];
      for (let i = 0; i < scan.attachments.length; i++) {
        const source = scan.attachments[i];
        const attachment = Object.assign({}, source, { status: 'not-downloaded', data: null, filePath: null });
        throwIfCancelRequested();
        try {
          const result = await DSX.downloadAttachment(source);
          attachment.data = await DSX.normalizeBinary(result && result.bytes);
          attachment.size = attachment.data.byteLength;
          attachment.mime = attachment.mime || (result && result.mime) || '';
          attachment.status = 'downloaded';
          attachment.filePath = DSX.attachmentPath(i, attachment.name);
        } catch (error) {
          attachment.status = 'failed';
          attachment.error = error.message || String(error);
        }
        attachments.push(attachment);
        progress.update(null, current.title + ' — file ' + (i + 1) + ' of ' + scan.attachments.length);
      }
      if (scan.createdAt && !current.createdAt) current.createdAt = scan.createdAt;
      const authoritativeTitle = (scan.title && String(scan.title).trim()) || current.title;
      await DSX.project.completeCurrent(state, {
        title: authoritativeTitle,
        capturedAt: new Date().toISOString(), createdAt: scan.createdAt || current.createdAt || null,
        segments: scan.segments, attachments, capture: scan.capture
      });
      progress.close();
      projectRunning = false;
      await continueProjectCollection();
    } catch (error) {
      if (activeProgress) activeProgress.close();
      projectRunning = false;
      if (error && error.code === 'DSX_COLLECTION_CHANGED') {
        // Cancelled, or advanced by another tab: stop without touching whatever is stored now.
        DSX.ui.toast('Collection stopped. ' + error.message, 8000);
        refreshCollectionButtons();
        return;
      }
      if (error.stopQueue) {
        try {
          const latest = await DSX.project.getState();
          await pauseAfterRecoveryFailure(latest, error.message || 'Saved archive state could not be verified.');
        } catch (stateError) {
          DSX.ui.toast((error.message || String(error)) + ' Collection state could not be read, so a durable pause could not be confirmed. ' + (stateError.message || String(stateError)), 10000);
        }
        return;
      }
      let latest;
      try {
        latest = await DSX.project.getState();
        if (latest && latest.status === 'running') {
          const pending = DSX.project.current(latest);
          // If IndexedDB committed but the queue-state write failed, do not mark
          // this conversation failed and advance past a valid saved record.
          let saved = [];
          if (pending) {
            try { saved = await DSX.project.getRecords([pending.url], latest.collectionId); }
            catch (recoveryError) {
              await pauseAfterRecoveryFailure(latest, 'Saved archive state could not be verified. Nothing was skipped. ' + (recoveryError.message || String(recoveryError)));
              return;
            }
          }
          if (saved.length) {
            try {
              await DSX.project.completeCurrent(latest, saved[0]);
              DSX.ui.toast('Recovered a conversation saved before the queue-state update failed.', 5000);
              await continueProjectCollection();
              return;
            } catch (stateError) {
              await pauseAfterRecoveryFailure(latest, 'A conversation is saved, but queue state could not be updated. Nothing was advanced. ' + (stateError.message || String(stateError)));
              return;
            }
          }
          await DSX.project.failCurrent(latest, error.message || String(error));
          DSX.ui.toast('A conversation could not be captured; continuing and recording the failure.', 6500);
          await continueProjectCollection();
        } else DSX.ui.toast('Project collection stopped: ' + (error.message || String(error)), 8000);
      } catch (stateError) {
        DSX.ui.toast('The queue was paused because its state could not be read safely. ' + (stateError.message || String(stateError)), 9000);
      }
    }
  }

  function refreshCollectionButtons() {
    if (!DSX.project || typeof DSX.project.getState !== 'function') return Promise.resolve();
    return DSX.project.getState().then((state) => {
      if (DSX.ui.setResumeEnabled) DSX.ui.setResumeEnabled(!!state && state.status === 'paused');
      if (DSX.ui.setCancelEnabled) DSX.ui.setCancelEnabled(!!DSX.project.blockingReason(state));
    }).catch((error) => DSX.ui.toast('Could not read collection state: ' + error.message, 7000));
  }

  async function startProjectCollection(selection) {
    try {
      if (!selection || !Array.isArray(selection.conversations) || !selection.conversations.length) throw new Error('No conversations were selected.');
      const invalid = selection.conversations.filter((item) => !safeConversationUrl(item));
      if (invalid.length) throw new Error(invalid.length + ' selected conversation link(s) are unsupported or outside this site. Remove them and retry.');
      const state = await DSX.project.begin(selection);
      const first = DSX.project.current(state);
      if (!first) throw new Error('No conversations were selected.');
      location.assign(first.url);
    } catch (error) {
      DSX.ui.toast('Could not start collection: ' + error.message, 7000);
    }
  }

  function exportWholeThread() {
    scanElement(document.querySelector('main') || document.body, true);
  }

  if (DSX.ui && typeof DSX.ui.mount === 'function') DSX.ui.mount();
  if (DSX.ui && typeof DSX.ui.buildPanel === 'function') DSX.ui.buildPanel({
    target: () => DSX.ui.startTarget(scanElement),
    browse: () => DSX.ui.browse(scanElement),
    project: async () => {
      const groups = await DSX.project.discoverSections();
      if (!groups.length) { DSX.ui.toast('No conversation links found in the sidebar. Open or expand a sidebar section and retry.', 6500); return; }
      DSX.ui.projectPicker(groups, startProjectCollection, (folder) => DSX.project.openFolder(folder));
    },
    projectLink: () => {
      const inspectCurrentProject = async () => {
        try {
          const discovered = await DSX.project.discoverProjectPage({ waitMs: 10000 });
          if (!discovered.sections.length) {
            DSX.ui.toast((discovered.accessReport.warnings && discovered.accessReport.warnings[0]) || 'No accessible conversations found on this Project view.', 7500);
            return;
          }
          DSX.ui.projectPicker(discovered.sections, startProjectCollection, (folder) => DSX.project.openFolder(folder), discovered.accessReport);
        } catch (err) { DSX.ui.toast('Project inspection failed: ' + err.message, 7000); }
      };
      DSX.ui.projectLinkDialog(async (rawUrl) => {
        try {
          const targetUrl = DSX.project.parseProjectLink(rawUrl);
          const hereClean = location.origin + location.pathname.replace(/\/+$/, '') + location.search;
          if (hereClean === targetUrl) {
            await inspectCurrentProject();
            return;
          }
          if (g.chrome && chrome.storage && chrome.storage.local) {
            await chrome.storage.local.set({ dsx_pending_project_import: { url: targetUrl, requestedAt: new Date().toISOString() } });
          }
          location.assign(targetUrl);
        } catch (err) { DSX.ui.toast(err.message, 6500); }
      }, inspectCurrentProject);
    },
    resume: async () => {
      try {
        const state = await DSX.project.getState();
        if (!state || state.status !== 'paused') throw new Error('There is no paused collection to resume.');
        await DSX.project.resume(state);
        DSX.ui.setResumeEnabled(false);
        refreshCollectionButtons();
        DSX.ui.toast('Resuming the paused collection from the same conversation. The scanner will check completeness again.', 5000);
        await continueProjectCollection();
      } catch (error) { DSX.ui.toast('Could not resume collection: ' + error.message, 7000); }
    },
    cancel: cancelCollection,
    whole: exportWholeThread,
    archive: buildArchiveReview
  });

  if (g.chrome && chrome.runtime && chrome.runtime.onMessage && chrome.runtime.onMessage.addListener) chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'dsx:toggle-panel') {
      sendResponse({ ok: true, visible: DSX.ui.togglePanel() });
    } else if (msg.type === 'dsx:show-panel') {
      sendResponse({ ok: true, visible: DSX.ui.showPanel() });
    } else if (msg.type === 'dsx:hide-panel') {
      sendResponse({ ok: true, visible: DSX.ui.hidePanel() });
    }
  });

  async function checkPendingProjectImport() {
    if (!g.chrome || !chrome.storage || !chrome.storage.local || !DSX.project || typeof DSX.project.discoverProjectPage !== 'function') return;
    const stored = await chrome.storage.local.get('dsx_pending_project_import');
    const pending = stored && stored.dsx_pending_project_import;
    if (!pending || !pending.url) return;
    const hereClean = location.origin + location.pathname.replace(/\/+$/, '') + (location.search || '');
    if (hereClean !== pending.url && !location.href.startsWith(pending.url)) return;
    await chrome.storage.local.remove('dsx_pending_project_import');
    if (DSX.ui && DSX.ui.showPanel) DSX.ui.showPanel();
    const discovered = await DSX.project.discoverProjectPage({ waitMs: 10000 });
    if (!discovered.sections.length) {
      DSX.ui.toast((discovered.accessReport.warnings && discovered.accessReport.warnings[0]) || 'No accessible project conversations found.', 8000);
      return;
    }
    DSX.ui.projectPicker(discovered.sections, startProjectCollection, (folder) => DSX.project.openFolder(folder), discovered.accessReport);
  }

  if (DSX.project && typeof DSX.project.getState === 'function') {
    checkPendingProjectImport().catch(() => {});
    refreshCollectionButtons();
    continueProjectCollection().catch((error) => DSX.ui.toast('Could not resume project collection: ' + error.message, 8000));
  }
})(globalThis);
