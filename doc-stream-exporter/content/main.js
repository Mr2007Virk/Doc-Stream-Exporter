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
      DSX.ui.openExport({ segments: res.segments, attachments: res.attachments, title: pageTitle(), sourceUrl: location.href });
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
      const segments = conv.segments.map((s, i) => ({ id: i + 1, text: s.text }));
      DSX.ui.openExport({ segments, attachments: conv.attachments, title: conv.title || pageTitle(), sourceUrl: location.href });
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
      if (adapter && adapter.fetchConversation) {
        const conv = await adapter.fetchConversation();
        segments = conv.segments.map((s, i) => ({ id: i + 1, text: s.text, date: s.date || s.createdAt || null }));
      } else {
        const root = document.querySelector('main') || document.body;
        const scan = await DSX.scanner.deepScan(root, {
          onStep: (r) => DSX.discoverDomAttachments(r)
        });
        segments = scan.segments;
      }
      const result = DSX.archive.analyze(segments, {
        title: pageTitle(),
        sourceUrl: location.href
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
})(globalThis);
