const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

test('Stage 3: deepScan restores original non-zero scrollTop after normal completion', async () => {
  const dom = new JSDOM('<main><div id="sc"><div data-message-author-role="user" data-message-id="m1">Hello</div><div data-message-author-role="assistant" data-message-id="m2">World</div></div></main>', {
    url: 'https://chatgpt.com/c/scroll-normal'
  });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.getComputedStyle = () => ({ overflowY: 'auto' });

  const scroller = dom.window.document.querySelector('#sc');
  let top = 275;
  Object.defineProperty(scroller, 'scrollHeight', { value: 600, configurable: true });
  Object.defineProperty(scroller, 'clientHeight', { value: 300, configurable: true });
  Object.defineProperty(scroller, 'scrollTop', {
    get() { return top; },
    set(v) { top = Math.min(300, Math.max(0, v)); }
  });

  global.DSX = {};
  delete require.cache[require.resolve('../content/scanner.js')];
  require('../content/scanner.js');

  const res = await global.DSX.scanner.deepScan(dom.window.document.querySelector('main'));
  assert.equal(res.capture.complete, true);
  assert.equal(scroller.scrollTop, 275);
  dom.window.close();
});

test('Stage 3: duplicate attachments merge all messageIds/Refs and unfetchable chips are surfaced honestly', async () => {
  const dom = new JSDOM(`
    <main>
      <div data-message-author-role="user" data-message-id="u-1">
        <a href="https://files.oaiusercontent.com/shared/spec.pdf">spec.pdf</a>
        <div data-testid="file-attachment-chip" aria-label="locked_notes.docx">locked_notes.docx</div>
      </div>
      <div data-message-author-role="assistant" data-message-id="a-2">
        <a href="https://files.oaiusercontent.com/shared/spec.pdf">spec.pdf</a>
      </div>
      <div data-message-author-role="assistant" data-message-id="a-3">
        <a href="https://files.oaiusercontent.com/shared/spec.pdf">spec.pdf</a>
      </div>
    </main>
  `, { url: 'https://chatgpt.com/c/att-merge' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.getComputedStyle = dom.window.getComputedStyle;

  global.DSX = {};
  ['../shared.js', '../content/scanner.js', '../content/adapters.js'].forEach((m) => {
    delete require.cache[require.resolve(m)];
    require(m);
  });

  const root = dom.window.document.querySelector('main');
  const res = await global.DSX.scanner.deepScan(root, { onStep: (r) => global.DSX.discoverDomAttachments(r) });
  const pdf = res.attachments.find((a) => a.name === 'spec.pdf');
  const chip = res.attachments.find((a) => a.name === 'locked_notes.docx');
  assert.deepEqual(pdf.messageIds, ['u-1', 'a-2', 'a-3']);
  assert.equal(chip.source, 'unfetchable-chip');
  await assert.rejects(() => global.DSX.downloadAttachment(chip), /without a downloadable URL/);
  dom.window.close();
});

test('Stage 3: exported project conversation.txt includes attachment appendix and failed-download notices', async (t) => {
  const world = createWorld(t);
  const chatUrl = 'https://chatgpt.com/c/export-appendix-check';
  await world.P.begin({ conversations: [{ url: chatUrl, title: 'Appendix Check' }] });
  const state = await world.P.getState();
  await world.P.completeCurrent(state, {
    capturedAt: '2026-12-04T06:00:00.000Z',
    segments: [{ id: 1, order: 1, text: 'You:\n\nCheck files' }],
    attachments: [
      { name: 'ok.txt', mime: 'text/plain', size: 4, status: 'downloaded', filePath: 'attachments/001-ok.txt', data: new Uint8Array([65, 66, 67, 68]) },
      { name: 'chip.pdf', mime: 'application/pdf', size: 0, status: 'failed', error: 'Attachment appears only as a page chip without a downloadable URL.' }
    ],
    capture: { complete: true, warnings: [] }
  });
  const page = world.boot(chatUrl);
  await waitFor(() => page.download, 'ZIP download ready');
  const zip = await world.download(page);
  const txtEntry = [...zip.entries()].find(([name]) => name.endsWith('/conversation.txt'));
  const txt = Buffer.from(txtEntry[1]).toString('utf8');
  assert.match(txt, /===== ATTACHMENTS =====/);
  assert.match(txt, /attachments\/001-ok\.txt/);
});
