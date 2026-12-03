/* Bootstrap: single-conversation export and visible-page project collection. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  if (g.__dsxInstalled) return;
  g.__dsxInstalled = true;
  let projectRunning = false;

  const pageTitle = () =>
    document.title.replace(/\s*[-|\u2013]\s*(ChatGPT|Gemini|Google Gemini)\s*$/i, '').replace(/^(ChatGPT|Gemini)$/i, '').trim() || 'conversation';

  async function scanPage(root, progress) {
    return DSX.scanner.deepScan(root, {
      onStep: (r) => DSX.discoverDomAttachments(r),
      onProgress: (p) => progress && progress(p)
    });
  }

  async function scanElement(root) {
    const prog = DSX.ui.progress('Reading the page…');
    try {
      const res = await scanPage(root, (p) => prog.update(null, p.segments + ' sections, ' + p.attachments + ' files found…'));
      prog.close();
      DSX.ui.openExport({ segments: res.segments, attachments: res.attachments, capture: res.capture, title: pageTitle(), sourceUrl: location.href });
    } catch (e) {
      prog.close();
      DSX.ui.toast('Scan failed: ' + e.message, 6000);
    }
  }

  async function buildArchiveReview() {
    const prog = DSX.ui.progress('Building archive review…');
    try {
      const scan = await scanPage(document.querySelector('main') || document.body);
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
    const records = await DSX.project.getRecords(completed.map((c) => c.url));
    const recordsByUrl = new Map(records.map((record) => [record.url, record]));
    const missing = completed.filter((conversation) => !recordsByUrl.has(conversation.url));
    if (missing.length) {
      throw new Error('Archive export stopped because ' + missing.length + ' conversation record(s) marked complete are missing from IndexedDB: ' + missing.map((item) => item.title).join(', ') + '. The collection was not silently exported as incomplete.');
    }
    records.sort((a, b) => a.exportOrder - b.exportOrder);
    const entries = [];
    const manifest = {
      schemaVersion: 1, title: 'ChatGPT / Gemini project archive',
      createdAt: state.startedAt, completedAt: state.completedAt,
      exportOrder: state.conversations.map((c) => ({ order: c.exportOrder, title: c.title, url: c.url, status: c.status, error: c.error || null })),
      failedConversations: state.conversations.filter((c) => c.status === 'failed').map((c) => ({ url: c.url, title: c.title, error: c.error || null })),
      captureMethod: 'Rendered page scanning; only content and files accessible in the browser were captured.',
      captureCompleteness: {
        completedConversationCount: completed.length,
        failedConversationCount: state.conversations.filter((c) => c.status === 'failed').length,
        recordsVerified: true
      }
    };
    entries.push({ name: 'project-manifest.json', data: JSON.stringify(manifest, null, 2) });
    const combined = [];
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
    entries.push({ name: 'archive-analysis.json', data: JSON.stringify({
      schemaVersion: 1,
      description: 'Transparent local P1-P4 keyword heuristics and user-authored long-term knowledge candidates. Review before relying on or deleting anything.',
      classificationMethod: 'keyword_heuristics_not_semantic_ai',
      conversations: archiveAnalyses
    }, null, 2) });
    for (const record of records) {
      const prefix = String(record.exportOrder).padStart(3, '0');
      const safe = DSX.sanitizeFilename(record.title, 'conversation');
      const folder = 'conversations/' + prefix + '-' + safe;
      const text = DSX.buildBody({ title: record.title, sourceUrl: record.url, segments: record.segments || [] });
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
      'Project collection report', 'Completed: ' + records.length + ' of ' + state.conversations.length,
      'Failed: ' + state.conversations.filter((c) => c.status === 'failed').length, '', ...state.conversations.map((c) => c.exportOrder + '. ' + c.title + ' — ' + c.status + (c.error ? ' — ' + c.error : ''))
    ].join('\n') });
    const filename = 'project-archive_' + DSX.timestamp() + '.zip';
    DSX.ui.projectResult(
      'Captured ' + records.length + ' of ' + state.conversations.length + ' conversations. ' +
      state.errors.length + ' conversation(s) failed. The archive preserves your selected order and includes per-conversation JSON, text, capture warnings, and every attachment that could be downloaded.',
      () => downloadProjectZip(entries, filename)
    );
  }

  function safeConversationUrl(item) {
    try {
      const url = new URL(item.url);
      return url.protocol === 'https:' && url.origin === location.origin &&
        (/chatgpt\.com$|chat\.openai\.com$/.test(url.hostname) ? /^\/c\/[^/]+\/?$/.test(url.pathname) :
          /gemini\.google\.com$/.test(url.hostname) && /^\/app\/[^/]+(?:\/.*)?$/.test(url.pathname));
    } catch (_) { return false; }
  }

  async function waitForConversationReady(timeoutMs) {
    const started = Date.now();
    const timeout = timeoutMs || 20000;
    let previousSignature = '';
    let stableTicks = 0;
    while (Date.now() - started < timeout) {
      const root = document.querySelector('main') || document.querySelector('[role="main"]');
      if (root) {
        const messages = root.querySelectorAll('[data-message-author-role], message-content, .query-text');
        const signature = messages.length + ':' + (root.innerText || '').length;
        if (messages.length > 0 && signature === previousSignature) stableTicks++;
        else stableTicks = 0;
        previousSignature = signature;
        if (messages.length > 0 && stableTicks >= 3) return root;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    const fallback = document.querySelector('main') || document.querySelector('[role="main"]');
    if (fallback && (fallback.innerText || '').trim().length > 100) return fallback;
    throw new Error('Conversation content did not become ready before the 20-second limit.');
  }

  async function pauseAfterRecoveryFailure(state, reason) {
    try {
      if (state && state.status === 'running') await DSX.project.pause(state, reason);
      DSX.ui.setResumeEnabled(true);
      DSX.ui.toast(reason + ' The collection is durably paused; retry only after the storage problem is resolved.', 10000);
    } catch (pauseError) {
      DSX.ui.toast(reason + ' A durable pause could not be saved: ' + (pauseError.message || String(pauseError)), 10000);
    }
  }

  async function continueProjectCollection() {
    if (projectRunning || !g.chrome || !chrome.storage || !chrome.storage.local) return;
    const state = await DSX.project.getState();
    if (!state || state.status !== 'running') return;
    projectRunning = true;
    let activeProgress = null;
    try {
      const current = DSX.project.current(state);
      if (!current) {
        await DSX.project.finish(state);
        await exportProject(state);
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
        previouslySaved = await DSX.project.getRecords([current.url]);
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

      activeProgress = DSX.ui.progress('Collecting project conversations…');
      const progress = activeProgress;
      progress.update(null, 'Conversation ' + current.exportOrder + ' of ' + state.conversations.length + ': ' + current.title);
      const root = await waitForConversationReady(20000);
      const scan = await scanPage(root, (p) => progress.update(null, current.title + ' — ' + p.segments + ' sections, ' + p.attachments + ' files'));
      if (!scan.capture || scan.capture.complete !== true) {
        const reason = 'Collection paused at "' + current.title + '" because the scanner could not confirm that the entire conversation was reached. ' +
          ((scan.capture && scan.capture.warnings) || []).join(' ');
        await DSX.project.pause(state, reason);
        progress.close();
        projectRunning = false;
        DSX.ui.setResumeEnabled(true);
        DSX.ui.toast(reason + ' No partial capture was marked complete and no later conversation was skipped ahead. Review or manually load more of the conversation, then use “Resume paused collection”.', 12000);
        return;
      }
      const attachments = [];
      for (let i = 0; i < scan.attachments.length; i++) {
        const source = scan.attachments[i];
        const attachment = Object.assign({}, source, { status: 'not-downloaded', data: null, filePath: null });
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
      await DSX.project.completeCurrent(state, {
        capturedAt: new Date().toISOString(), segments: scan.segments,
        attachments, capture: scan.capture
      });
      progress.close();
      projectRunning = false;
      await continueProjectCollection();
    } catch (error) {
      if (activeProgress) activeProgress.close();
      projectRunning = false;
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
            try { saved = await DSX.project.getRecords([pending.url]); }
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
    scanElement(document.querySelector('main') || document.body);
  }

  DSX.ui.mount();
  DSX.ui.buildPanel({
    target: () => DSX.ui.startTarget(scanElement),
    browse: () => DSX.ui.browse(scanElement),
    project: async () => {
      const groups = await DSX.project.discoverSections();
      if (!groups.length) { DSX.ui.toast('No conversation links found in the sidebar. Open or expand a sidebar section and retry.', 6500); return; }
      DSX.ui.projectPicker(groups, startProjectCollection, (folder) => DSX.project.openFolder(folder));
    },
    resume: async () => {
      try {
        const state = await DSX.project.getState();
        if (!state || state.status !== 'paused') throw new Error('There is no paused collection to resume.');
        await DSX.project.resume(state);
        DSX.ui.setResumeEnabled(false);
        DSX.ui.toast('Resuming the paused collection from the same conversation. The scanner will check completeness again.', 5000);
        await continueProjectCollection();
      } catch (error) { DSX.ui.toast('Could not resume collection: ' + error.message, 7000); }
    },
    whole: exportWholeThread,
    archive: buildArchiveReview
  });

  if (g.chrome && chrome.runtime && chrome.runtime.onMessage && chrome.runtime.onMessage.addListener) chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'dsx:toggle-panel') {
      const visible = DSX.ui.togglePanel();
      sendResponse({ ok: true, visible });
    }
  });

  if (DSX.project && typeof DSX.project.getState === 'function') {
    DSX.project.getState().then((state) => DSX.ui.setResumeEnabled(!!state && state.status === 'paused'))
      .catch((error) => DSX.ui.toast('Could not read collection state: ' + error.message, 7000));
    continueProjectCollection().catch((error) => DSX.ui.toast('Could not resume project collection: ' + error.message, 8000));
  }
})(globalThis);
