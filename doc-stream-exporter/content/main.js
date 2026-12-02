/* Bootstrap: wires the panel buttons to the scan flows and opens the export dialog. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  if (g.__dsxInstalled) return;
  g.__dsxInstalled = true;

  const pageTitle = () =>
    document.title.replace(/\s*[-|\u2013]\s*(ChatGPT|Gemini|Google Gemini)\s*$/i, '').replace(/^(ChatGPT|Gemini)$/i, '').trim() || 'conversation';

  async function scanElement(root) {
    const prog = DSX.ui.progress('Reading the page…');
    try {
      const res = await DSX.scanner.deepScan(root, {
        onStep: (r) => DSX.discoverDomAttachments(r),
        onProgress: (p) => prog.update(null, `${p.segments} sections, ${p.attachments} files found…`)
      });
      prog.close();
      DSX.ui.openExport({ segments: res.segments, attachments: res.attachments, capture: res.capture, title: pageTitle(), sourceUrl: location.href });
    } catch (e) {
      prog.close();
      DSX.ui.toast('Scan failed: ' + e.message, 6000);
    }
  }

  async function exportViaApi() {
    const adapter = DSX.getAdapter();
    const prog = DSX.ui.progress('Reading conversation…');
    try {
      const conv = await adapter.fetchConversation();
      prog.close();
      const segments = conv.segments.map((s, i) => Object.assign({}, s, { id: s.id || s.messageId || i + 1, order: i + 1 }));
      DSX.ui.openExport({ segments, attachments: conv.attachments, capture: { complete: null, reason: 'api_active_path', segmentCount: segments.length, attachmentCount: conv.attachments.length, missingMessageIdCount: segments.filter((s) => !s.messageId).length, missingTimestampCount: segments.filter((s) => !s.timestamp).length, warnings: ['The API parser follows the active message path; alternate conversation branches may not be included.'].concat(segments.some((s) => !s.timestamp) ? ['Some messages have no source timestamp; captured order is retained.'] : []) }, title: conv.title || pageTitle(), sourceUrl: location.href });
    } catch (e) {
      prog.close();
      DSX.ui.toast(e.message + ' Falling back to scanning the page.', 6000);
      exportWholeThread();
    }
  }

  async function buildArchiveReview() {
    const prog = DSX.ui.progress('Building archive review…');
    try {
      const adapter = DSX.getAdapter();
      let segments;
      let capture = null;
      let attachments = [];
      if (adapter && adapter.fetchConversation) {
        const conv = await adapter.fetchConversation();
        segments = conv.segments.map((s, i) => Object.assign({}, s, { id: s.id || s.messageId || i + 1, order: i + 1 }));
        attachments = conv.attachments || [];
        capture = { complete: null, reason: 'api_active_path', segmentCount: segments.length, attachmentCount: attachments.length, missingMessageIdCount: segments.filter((s) => !s.messageId).length, missingTimestampCount: segments.filter((s) => !s.timestamp).length, warnings: ['The API parser follows the active message path; alternate conversation branches may not be included.'].concat(segments.some((s) => !s.timestamp) ? ['Some messages have no source timestamp; captured order is retained.'] : []) };
      } else {
        const root = document.querySelector('main') || document.body;
        const scan = await DSX.scanner.deepScan(root, {
          onStep: (r) => DSX.discoverDomAttachments(r)
        });
        segments = scan.segments;
        attachments = scan.attachments || [];
        capture = scan.capture || null;
      }
      const result = DSX.archive.analyze(segments, {
        title: pageTitle(),
        sourceUrl: location.href,
        capture,
        attachmentCount: attachments.length,
        attachments
      });
      prog.close();
      DSX.archive.openReview(result);
    } catch (e) {
      prog.close();
      DSX.ui.toast('Archive analysis failed: ' + e.message, 7000);
    }
  }

  function exportWholeThread() {
    const root = document.querySelector('main') || document.body;
    scanElement(root);
  }

  DSX.ui.mount();
  DSX.ui.buildPanel({
    target: () => DSX.ui.startTarget(scanElement),
    browse: () => DSX.ui.browse(scanElement),
    api: exportViaApi,
    whole: exportWholeThread,
    archive: buildArchiveReview
  });

  if (g.chrome && chrome.runtime && chrome.runtime.onMessage && chrome.runtime.onMessage.addListener) chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'dsx:toggle-panel') {
      const visible = DSX.ui.togglePanel();
      sendResponse({ ok: true, visible });
    }
  });
})(globalThis);
