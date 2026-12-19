/* Bootstrap: single-conversation export and visible-page / single-tab API project collection. */
(function (g) {
  'use strict';
  let dsxMainBooted = false;
  function bootDsxMain() {
    if (dsxMainBooted) return;
    dsxMainBooted = true;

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
    const activeAdapter = typeof DSX.getAdapter === 'function' ? DSX.getAdapter() : null;
    if (activeAdapter && activeAdapter.id === 'google-ai-mode' && typeof activeAdapter.captureConversation === 'function') {
      return activeAdapter.captureConversation({ shouldStop: () => projectCancelRequested });
    }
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

  const PLATFORM_LABELS = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', 'gemini-enterprise': 'Gemini Enterprise', 'google-ai-mode': 'Google AI Mode' };

  function platformIdsFor(state, records) {
    const ids = new Set();
    if (state.platform && state.platform !== 'import') ids.add(state.platform);
    records.forEach((r) => {
      const id = r.platform || (r.source && r.source.platform);
      if (id) ids.add(id);
    });
    if (!ids.size && DSX.platforms && typeof DSX.platforms.classify === 'function') {
      state.conversations.forEach((c) => {
        const classified = DSX.platforms.classify(c.url);
        if (classified) ids.add(classified.platform);
      });
    }
    return Array.from(ids);
  }

  function archiveTitle(ids) {
    if (ids.length === 1) return (PLATFORM_LABELS[ids[0]] || ids[0]) + ' project archive';
    if (ids.length > 1) return 'Multi-platform project archive';
    return 'ChatGPT / Gemini project archive';
  }

  function captureClass(record) {
    const method = record.capture && record.capture.method;
    if (method === 'session_conversation_tree') return 'session_conversation_tree';
    if (method === 'api') return 'api';
    return 'dom';
  }

  function describeCaptureMethod(records) {
    const classes = new Set(records.map(captureClass));
    const only = classes.size === 1 ? Array.from(classes)[0] : null;
    if (only === 'session_conversation_tree') return 'Zero-cost browser-session conversation tree (active chain + alternate branches); only content and files accessible to the signed-in session were captured.';
    if (only === 'api') return 'Claude browser-session API conversation tree (organizations + tree JSON, one tab, paced requests); only content and files accessible to the signed-in session were captured.';
    if (only === 'dom' || !classes.size) return 'Rendered page scanning (including open Shadow-DOM); only content and files accessible in the browser were captured.';
    if (classes.size === 2 && classes.has('session_conversation_tree') && classes.has('dom')) {
      return 'Hybrid zero-cost browser-session conversation tree + rendered-DOM scanning; only content and files accessible in the browser were captured.';
    }
    return 'Hybrid capture (' + Array.from(classes).sort().join(' + ') + '); only content and files accessible in the browser were captured.';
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
        schemaVersion: 1, title: archiveTitle(platformIdsFor(state, records)),
        platforms: platformIdsFor(state, records),
        mode: state.mode || 'dom',
        createdAt: state.startedAt, completedAt: state.completedAt,
        automaticDeletion: false,
        exportOrder: state.conversations.map((c) => ({ order: c.exportOrder, title: c.title, url: c.url, status: c.status, includedInProjectZip: keepSet.has(c.url), error: c.error || null })),
        excludedLowPriorityConversations: excludedRecords.map((r) => ({ exportOrder: r.exportOrder, url: r.url, title: r.title, personalKnowledgePreserved: true })),
        failedConversations: state.conversations.filter((c) => c.status === 'failed').map((c) => ({ url: c.url, title: c.title, error: c.error || null })),
        captureMethod: describeCaptureMethod(records),
        captureMethodCounts: records.reduce((counts, r) => { const k = captureClass(r); counts[k] = (counts[k] || 0) + 1; return counts; }, {}),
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
      if (DSX.curate && typeof DSX.curate.toRecords === 'function') {
        const allBundles = DSX.curate.bundle(records).map((b) => Object.assign({}, b, {
          disposition: keepSet.has(b.conversationUrl) ? (b.disposition || 'include') : 'exclude'
        }));
        const allLinks = DSX.curate.extractLinks(records).map((l) => {
          const anyKept = (l.sources || []).some((src) => keepSet.has(src.conversationUrl));
          return Object.assign({}, l, { disposition: anyKept ? (l.disposition || 'include') : 'exclude' });
        });
        const curatedSet = DSX.curate.toRecords(allBundles, allLinks, records, { createdAt: state.completedAt || new Date().toISOString() });
        entries.push({ name: 'curation-manifest.json', data: JSON.stringify(curatedSet.manifest, null, 2) });
        if ((curatedSet.archive.bundles && curatedSet.archive.bundles.length) || (curatedSet.archive.links && curatedSet.archive.links.length)) {
          entries.push({
            name: 'archive/curated-archive.json',
            data: JSON.stringify({
              schema: 'dsx.curated-archive/1',
              automaticDeletion: false,
              bundles: curatedSet.archive.bundles,
              links: curatedSet.archive.links
            }, null, 2)
          });
        }
      }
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
        const conversationJson = {
          title: record.title, sourceUrl: record.url, exportOrder: record.exportOrder,
          capturedAt: record.capturedAt, segments: record.segments, capture: record.capture,
          attachments: (record.attachments || []).map((a) => ({
            name: a.name, mime: a.mime, size: a.size, status: a.status || 'not-downloaded',
            error: a.error || null, messageId: a.messageId || null, messageIds: a.messageIds || [],
            messageRef: a.messageRef || null, messageRefs: a.messageRefs || [], filePath: a.filePath || null
          }))
        };
        // Additive dsx.normalized/1 fields; v2.0.5 consumers keep reading the legacy keys above.
        if (record.schema !== undefined) conversationJson.schema = record.schema;
        if (record.source !== undefined) conversationJson.source = record.source;
        if (record.messages !== undefined) conversationJson.messages = record.messages;
        if (record.artifacts !== undefined) conversationJson.artifacts = record.artifacts;
        entries.push({ name: folder + '/conversation.json', data: JSON.stringify(conversationJson, null, 2) });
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

  // Same-origin, classified conversation/share URL. API-mode Claude chats are fetched from the
  // current claude.ai tab, so this check never causes a per-item navigation by itself.
  function safeConversationUrl(item) {
    try {
      const url = new URL(item.url);
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.origin !== location.origin) return false;
      if (DSX.platforms && typeof DSX.platforms.classify === 'function') {
        const classified = DSX.platforms.classify(item.url);
        return !!(classified && (classified.kind === 'conversation' || classified.kind === 'share'));
      }
      return /chatgpt\.com$|chat\.openai\.com$/.test(url.hostname)
        ? /^(?:\/g\/g-p-[^/]+)?\/c\/[^/]+\/?$/i.test(url.pathname)
        : (/gemini\.google\.com$/.test(url.hostname) && /^\/(?:u\/\d+\/)?app\/[^/]+(?:\/.*)?$/.test(url.pathname));
    } catch (_) { return false; }
  }

  function classifyItem(item) {
    return DSX.platforms && typeof DSX.platforms.classify === 'function' ? DSX.platforms.classify(item && item.url) : null;
  }

  function isClaudePrivateChat(item) {
    const c = classifyItem(item);
    return !!(c && c.platform === 'claude' && c.kind === 'conversation');
  }

  function onClaudeOrigin() {
    return !!(g.location && g.location.origin === 'https://claude.ai');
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

  function showPauseNotice(state, fallbackText) {
    if (DSX.ui && typeof DSX.ui.showPauseNotice === 'function') DSX.ui.showPauseNotice(state);
    else DSX.ui.toast(fallbackText || (state && state.pauseReason) || 'Collection paused.', 12000);
  }

  function announceDuplicates(items) {
    const flagged = (items || []).filter((item) => item && item.duplicateWarning);
    if (flagged.length) {
      DSX.ui.toast(flagged.length + ' selected link(s) share a conversation ID with another URL (for example /chat/ and /share/). Nothing was removed; review them and keep only the URLs you want.', 9000);
    }
    return flagged.length;
  }

  async function pauseAfterRecoveryFailure(state, reason) {
    try {
      if (state && state.status === 'running') await DSX.project.pause(state, reason, { code: 'STORAGE' });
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

  // Single-tab API queue (Claude /chat/ only). No navigation, concurrency 1.
  // P.runApi resolves to the state: 'paused' -> durable pause notice; 'complete' -> export;
  // 'running' with onStop fired -> Cancel (or another tab) stopped it without touching stored state.
  async function runApiCollection(state) {
    if (!onClaudeOrigin()) return; // The claude.ai tab owns the API run; other tabs stay idle.
    let adapter = DSX.adapters && DSX.adapters.claude;
    if (!adapter || typeof adapter.fetchConversation !== 'function') {
      await Promise.resolve();
      adapter = DSX.adapters && DSX.adapters.claude;
    }
    if (!adapter || typeof adapter.fetchConversation !== 'function') {
      DSX.ui.toast('The Claude adapter is not available in this tab, so the API collection was not started.', 8000);
      return;
    }
    projectRunning = true;
    projectCancelRequested = false;
    const progress = DSX.ui.progress('Collecting Claude conversations…', { onCancel: cancelCollection });
    let stopInfo = null;
    try {
      const result = await DSX.project.runApi(state, adapter, {
        autoFinish: false,
        shouldStop: () => projectCancelRequested,
        onStop: (info) => { stopInfo = info; },
        onProgress: (info) => {
          const pct = info.total ? Math.round((info.index / info.total) * 100) : null;
          const label = info.current ? ('Conversation ' + (info.index + 1) + ' of ' + info.total + ': ' + info.current.title + ' — ') : '';
          if (info.retryAfterMs && typeof progress.countdown === 'function') progress.countdown(info.retryAfterMs, label + info.message);
          else progress.update(pct, label + (info.message || ''));
        }
      });
      progress.close();
      projectRunning = false;
      if (stopInfo) {
        DSX.ui.toast('Collection stopped. This collection was cancelled or changed in another tab, so nothing further was saved.', 8000);
        await refreshCollectionButtons();
        return;
      }
      if (result.status === 'paused') {
        DSX.ui.setResumeEnabled(true);
        await refreshCollectionButtons();
        showPauseNotice(result);
        return;
      }
      if (result.status === 'running' && result.index >= result.conversations.length) {
        if (result.phase !== undefined && typeof DSX.project.setPhase === 'function') {
          await DSX.project.setPhase(result, 'curating');
          await DSX.project.setPhase(result, 'exporting');
        }
        await DSX.project.finish(result);
      }
      await refreshCollectionButtons();
      if (result.status === 'complete') await exportProject(result);
    } catch (error) {
      progress.close();
      projectRunning = false;
      DSX.ui.toast('Claude collection stopped: ' + (error.message || String(error)) + (error.code === 'STORAGE' ? ' A durable pause could not be saved; resolve the storage problem and reload before resuming.' : ''), 10000);
      await refreshCollectionButtons();
    }
  }

  async function continueProjectCollection() {
    if (projectRunning || !g.chrome || (!chrome.storage && !chrome.runtime)) return;
    const state = await DSX.project.getState();
    if (!state || state.status !== 'running') return;
    if (Number.isFinite(state.version) && state.version > 2) {
      DSX.ui.toast('This collection was created by a newer version of the extension. Update the extension to continue it.', 9000);
      return;
    }
    if (state.mode === 'api') {
      await runApiCollection(state);
      return;
    }
    projectRunning = true;
    projectCancelRequested = false;
    let activeProgress = null;
    try {
      const current = DSX.project.current(state);
      if (!current) {
        if (state.phase !== undefined && typeof DSX.project.setPhase === 'function') {
          await DSX.project.setPhase(state, 'curating');
          await DSX.project.setPhase(state, 'exporting');
        }
        await DSX.project.finish(state);
        await exportProject(state);
        refreshCollectionButtons();
        projectRunning = false;
        return;
      }
      if (isClaudePrivateChat(current)) {
        // Defensive: a Claude /chat/ is never DOM-scraped. Only an API-mode collection may touch it.
        const reason = 'This collection holds a Claude /chat/ conversation but is not in API mode; page scraping is disabled for it. Cancel the collection and start a new one on claude.ai.';
        await DSX.project.pause(state, reason, { code: 'PARTIAL' });
        projectRunning = false;
        DSX.ui.setResumeEnabled(true);
        refreshCollectionButtons();
        showPauseNotice(state, reason);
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
        projectRunning = false;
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
        await DSX.project.pause(state, reason, { code: 'PARTIAL' });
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
      const domRecord = {
        title: authoritativeTitle,
        capturedAt: new Date().toISOString(), createdAt: scan.createdAt || current.createdAt || null,
        segments: scan.segments, attachments, capture: scan.capture
      };
      if (scan.schema) {
        domRecord.schema = scan.schema;
        if (scan.source) {
          domRecord.source = scan.source;
          if (scan.source.platform) domRecord.platform = scan.source.platform;
          if (scan.source.kind) domRecord.sourceKind = scan.source.kind;
          if (scan.source.orgId) domRecord.orgId = scan.source.orgId;
        }
        if (Array.isArray(scan.messages)) domRecord.messages = scan.messages;
        if (Array.isArray(scan.artifacts)) domRecord.artifacts = scan.artifacts;
        if (scan.updatedAt) domRecord.updatedAt = scan.updatedAt;
      }
      await DSX.project.completeCurrent(state, domRecord);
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
        const code = error && error.code;
        if (latest && latest.status === 'running' && (code === 'AUTH' || code === 'ORG_FORBIDDEN' || code === 'RATE_LIMIT')) {
          // Sign-in loss, workspace forbidden, or rate limit: pause on the same conversation. Never fail/skip it.
          const retryAfterMs = (error.retryAfterMs !== null && error.retryAfterMs !== undefined && Number.isFinite(error.retryAfterMs) && error.retryAfterMs >= 0)
            ? error.retryAfterMs
            : null;
          await DSX.project.pause(latest, error.message || String(error), { code, retryAfterMs });
          DSX.ui.setResumeEnabled(true);
          refreshCollectionButtons();
          showPauseNotice(latest, error.message);
          return;
        }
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

  // Claude /chat/ selections run through the private API in THIS tab (mode 'api'). Everything else
  // keeps the navigation + DOM flow. Mixed /chat/ + /share/ selections are refused up front: /chat/
  // must never be DOM-scraped and /share/ must never use the private API, and nothing is dropped silently.
  function planCollection(items) {
    const classes = items.map(classifyItem);
    const claudeChats = items.filter((item, i) => classes[i] && classes[i].platform === 'claude' && classes[i].kind === 'conversation');
    const platforms = new Set(classes.filter(Boolean).map((c) => c.platform));
    const platform = platforms.size === 1 ? Array.from(platforms)[0] : (platforms.size > 1 ? 'import' : undefined);
    if (claudeChats.length && claudeChats.length !== items.length) {
      throw new Error('This selection mixes Claude /chat/ conversations (private API) with /share/ or other pages (page capture). They cannot run in one collection and nothing was dropped. Start Claude /chat/ conversations and /share/ links as separate collections.');
    }
    return { platform, mode: claudeChats.length ? 'api' : 'dom' };
  }

  async function startProjectCollection(selection) {
    try {
      if (!selection || !Array.isArray(selection.conversations) || !selection.conversations.length) throw new Error('No conversations were selected.');
      const invalid = selection.conversations.filter((item) => !safeConversationUrl(item));
      if (invalid.length) throw new Error(invalid.length + ' selected conversation link(s) are unsupported or outside this site. Remove them and retry.');
      const plan = planCollection(selection.conversations);
      if (plan.mode === 'api' && !onClaudeOrigin()) throw new Error('Claude API collections run from a claude.ai tab. Open claude.ai and start again.');
      const state = await DSX.project.begin(Object.assign({}, selection, { platform: plan.platform, mode: plan.mode }));
      announceDuplicates(state.conversations);
      const first = DSX.project.current(state);
      if (!first) throw new Error('No conversations were selected.');
      if (state.mode === 'api') {
        await continueProjectCollection();
        return;
      }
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
      announceDuplicates(groups.flatMap((gItem) => gItem.conversations || []));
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
          announceDuplicates(discovered.sections.flatMap((sec) => sec.conversations || []));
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
          const targetOrigin = new URL(targetUrl).origin;
          if (targetOrigin !== location.origin && DSX.rpc) {
            await DSX.rpc({ type: 'dsx:route-link', url: targetUrl });
            DSX.ui.toast('Opened link in a new tab for discovery.', 4500);
            return;
          }
          if (DSX.clientStorage && typeof DSX.clientStorage.set === 'function') {
            await DSX.clientStorage.set('dsx_pending_project_import', { url: targetUrl, requestedAt: new Date().toISOString() });
          } else if (g.chrome && chrome.storage && chrome.storage.local) {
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
        DSX.ui.toast(state.mode === 'api'
          ? 'Resuming the Claude API queue from the paused conversation.'
          : 'Resuming the paused collection from the same conversation. The scanner will check completeness again.', 5000);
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

  async function getPendingImportRecord() {
    if (DSX.clientStorage && typeof DSX.clientStorage.get === 'function') return DSX.clientStorage.get('dsx_pending_project_import');
    if (g.chrome && chrome.storage && chrome.storage.local) {
      const stored = await chrome.storage.local.get('dsx_pending_project_import');
      return stored && stored.dsx_pending_project_import;
    }
    return null;
  }
  async function clearPendingImportRecord() {
    if (DSX.clientStorage && typeof DSX.clientStorage.remove === 'function') return DSX.clientStorage.remove('dsx_pending_project_import');
    if (g.chrome && chrome.storage && chrome.storage.local) await chrome.storage.local.remove('dsx_pending_project_import');
  }

  async function checkPendingProjectImport() {
    if (!g.chrome || (!chrome.storage && !chrome.runtime) || !DSX.project || typeof DSX.project.discoverProjectPage !== 'function') return;
    const pending = await getPendingImportRecord();
    if (!pending || !pending.url) return;
    let safePendingUrl = pending.url;
    if (typeof DSX.project.parseProjectLink === 'function') {
      try { safePendingUrl = DSX.project.parseProjectLink(pending.url); }
      catch (_) { await clearPendingImportRecord(); return; }
    }
    const hereClean = location.origin + location.pathname.replace(/\/+$/, '') + (location.search || '');
    if (hereClean !== safePendingUrl && !location.href.startsWith(safePendingUrl)) return;
    await clearPendingImportRecord();
    if (DSX.ui && DSX.ui.showPanel) DSX.ui.showPanel();
    const discovered = await DSX.project.discoverProjectPage({ waitMs: 10000 });
    if (!discovered.sections.length) {
      DSX.ui.toast((discovered.accessReport.warnings && discovered.accessReport.warnings[0]) || 'No accessible project conversations found.', 8000);
      return;
    }
    announceDuplicates(discovered.sections.flatMap((sec) => sec.conversations || []));
    DSX.ui.projectPicker(discovered.sections, startProjectCollection, (folder) => DSX.project.openFolder(folder), discovered.accessReport);
  }

  if (DSX.project && typeof DSX.project.getState === 'function') {
    checkPendingProjectImport().catch(() => {});
    refreshCollectionButtons();
    continueProjectCollection().catch((error) => DSX.ui.toast('Could not resume project collection: ' + error.message, 8000));
  }

  }

  function setAiModeUiMounted(active) {
    const rootDsx = globalThis.DSX || {};
    if (active) {
      if (!dsxMainBooted) {
        bootDsxMain();
      } else if (rootDsx.ui && typeof rootDsx.ui.mount === 'function' && (!rootDsx.ui.host || !document.documentElement.contains(rootDsx.ui.host))) {
        if (rootDsx.ui.host) {
          document.documentElement.appendChild(rootDsx.ui.host);
        } else {
          rootDsx.ui.mount();
        }
      }
    } else if (rootDsx.ui && rootDsx.ui.host) {
      try { rootDsx.ui.host.remove(); } catch (_) { /* ignore */ }
    }
  }

  const rootDsx = globalThis.DSX || {};
  const isGoogleSearchHost = typeof location !== 'undefined' && /^(?:www\.)?google\.com$/i.test(location.hostname || '');
  if (!isGoogleSearchHost) {
    bootDsxMain();
  } else {
    const isInitialAiMode = Boolean(
      rootDsx.platforms && typeof rootDsx.platforms.classify === 'function' &&
      (rootDsx.platforms.classify(location.href) || {}).platform === 'google-ai-mode'
    );
    if (rootDsx.adapters && rootDsx.adapters.googleAiMode && typeof rootDsx.adapters.googleAiMode.installSpaGate === 'function') {
      rootDsx.adapters.googleAiMode.installSpaGate({
        onEnter: () => setAiModeUiMounted(true),
        onLeave: () => setAiModeUiMounted(false)
      });
    }
    if (isInitialAiMode) {
      bootDsxMain();
    }
  }
})(globalThis);
