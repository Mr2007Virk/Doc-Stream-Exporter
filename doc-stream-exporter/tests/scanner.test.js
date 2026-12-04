const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

global.DSX = {};
const scanner = require('../content/scanner.js');

test('DOM extraction preserves message ID, role and available timestamp', () => {
  const dom = new JSDOM('<main><div data-message-author-role="user" data-message-id="gem-1" data-message-created-at="2026-11-30T10:00:00Z">A useful user message</div></main>');
  const root = dom.window.document.querySelector('main');
  const segments = scanner.scanner.extractSegments(root);

  assert.equal(segments.length, 1);
  assert.equal(segments[0].id, 'gem-1');
  assert.equal(segments[0].messageId, 'gem-1');
  assert.equal(segments[0].messageRef, 'id:gem-1');
  assert.equal(segments[0].timestamp, '2026-11-30T10:00:00Z');
  assert.equal(segments[0].role, 'user');
  dom.window.close();
});

test('deep scan explicitly reports when it stalls before reaching the end', async () => {
  const previousDocument = global.document;
  const previousGetComputedStyle = global.getComputedStyle;
  const scroller = {
    parentElement: null,
    scrollHeight: 2000,
    clientHeight: 100,
    get scrollTop() { return 0; },
    set scrollTop(_) {}
  };
  global.document = { documentElement: {}, scrollingElement: scroller };
  global.getComputedStyle = () => ({ overflowY: 'auto' });
  const root = {
    parentElement: scroller,
    innerText: 'Visible fallback content',
    querySelectorAll: () => []
  };

  try {
    const result = await scanner.scanner.deepScan(root);
    assert.equal(result.capture.complete, false);
    assert.equal(result.capture.reason, 'scroll_stalled');
    assert.ok(result.capture.warnings.some((warning) => warning.includes('before the bottom')));
    assert.equal(result.segments.length, 1);
    assert.equal(result.capture.missingMessageIdCount, 1);
    assert.equal(result.capture.missingTimestampCount, 1);
    assert.ok(result.capture.warnings.some((warning) => warning.includes('no source timestamp')));
  } finally {
    global.document = previousDocument;
    global.getComputedStyle = previousGetComputedStyle;
  }
});


test('findScrollableAncestor prefers nested message-history scroller inside main', () => {
  const dom = new JSDOM('<main><div id="history"><div data-message-author-role="user">Message</div></div></main>');
  const previousDocument = global.document;
  const previousGetComputedStyle = global.getComputedStyle;
  const root = dom.window.document.querySelector('main');
  const history = dom.window.document.querySelector('#history');
  Object.defineProperty(history, 'scrollHeight', { value: 2400 });
  Object.defineProperty(history, 'clientHeight', { value: 600 });
  Object.defineProperty(root, 'scrollHeight', { value: 2400 });
  Object.defineProperty(root, 'clientHeight', { value: 2400 });
  global.document = dom.window.document;
  global.getComputedStyle = (node) => ({ overflowY: node === history ? 'auto' : 'visible' });
  try {
    assert.equal(scanner.scanner.findScrollableAncestor(root), history);
  } finally {
    global.document = previousDocument;
    global.getComputedStyle = previousGetComputedStyle;
    dom.window.close();
  }
});


test('deepScan restores the original scroll position when an onStep hook throws', async () => {
  const previousDocument = global.document;
  const previousGetComputedStyle = global.getComputedStyle;
  let scrollTop = 725;
  const scroller = {
    parentElement: null,
    scrollHeight: 3000,
    clientHeight: 500,
    get scrollTop() { return scrollTop; },
    set scrollTop(value) { scrollTop = value; }
  };
  global.document = { documentElement: {}, scrollingElement: scroller };
  global.getComputedStyle = () => ({ overflowY: 'auto' });
  const root = {
    parentElement: scroller,
    innerText: 'Visible content',
    querySelectorAll: () => []
  };

  try {
    await assert.rejects(
      scanner.scanner.deepScan(root, { onStep: () => { throw new Error('simulated harvest failure'); } }),
      /simulated harvest failure/
    );
    assert.equal(scroller.scrollTop, 725);
  } finally {
    global.document = previousDocument;
    global.getComputedStyle = previousGetComputedStyle;
  }
});
