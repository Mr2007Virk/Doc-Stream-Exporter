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

  async function buildArchiveReview() {
    const prog = DSX.ui.progress('Building archive review…');
    try {
      const root = document.querySelector('main') || document.body;
      const scan = await DSX.scanner.deepScan(root, {
        onStep: (r) => DSX.discoverDomAttachments(r)
      });
      const segments = scan.segments;
      const attachments = scan.attachments || [];
      const capture = scan.capture || null;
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
    project: () => {
      const items = DSX.project.discover();
      if (!items.length) { DSX.ui.toast('No project conversation links found in the visible sidebar. Expand the project conversation list and retry.', 6500); return; }
      DSX.ui.projectPicker(items, (selection) => DSX.ui.toast('Selected ' + selection.conversations.length + ' conversations in your chosen order. Navigation and combined capture are being implemented next.', 6000));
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
})(globalThis);
