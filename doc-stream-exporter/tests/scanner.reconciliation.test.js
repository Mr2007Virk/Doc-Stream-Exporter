const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

function loadScannerAndAdapters() {
  global.DSX = {};
  delete require.cache[require.resolve('../content/scanner.js')];
  delete require.cache[require.resolve('../content/adapters.js')];
  require('../content/scanner.js');
  require('../content/adapters.js');
  return global.DSX;
}

test('two distinct ID-less messages sharing the same 150-char prefix stay separate and keep aligned attachment refs', async () => {
  const sharedPrefix = 'Important project specification header repeated verbatim across turns: '.padEnd(150, 'X');
  const dom = new JSDOM(`
    <main>
      <div data-message-author-role="assistant">${sharedPrefix} — CONCLUSION ALPHA <a href="https://files.oaiusercontent.com/a/alpha.pdf">alpha.pdf</a></div>
      <div data-message-author-role="assistant">${sharedPrefix} — CONCLUSION BETA <a href="https://files.oaiusercontent.com/b/beta.pdf">beta.pdf</a></div>
    </main>
  `, { url: 'https://chatgpt.com/c/test-120' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.getComputedStyle = dom.window.getComputedStyle;

  const DSX = loadScannerAndAdapters();
  DSX.sanitizeFilename = (v, fb) => String(v || fb);
  const root = dom.window.document.querySelector('main');
  const res = await DSX.scanner.deepScan(root, { onStep: (r) => DSX.discoverDomAttachments(r) });

  assert.equal(res.segments.length, 2);
  assert.notEqual(res.segments[0].messageRef, res.segments[1].messageRef);
  assert.equal(res.attachments.length, 2);
  assert.equal(res.attachments[0].messageRef, res.segments[0].messageRef);
  assert.equal(res.attachments[1].messageRef, res.segments[1].messageRef);
  dom.window.close();
});

test('overlapping virtual-scroll windows deduplicate overlap while preserving recycled DOM nodes and later repeated text', async () => {
  const sharedPrefix = 'Repeated analytical template block: '.padEnd(140, 'Z');
  const dom = new JSDOM('<main><div id="scroller"><div id="slot1" data-message-author-role="user"></div><div id="slot2" data-message-author-role="assistant"></div></div></main>', {
    url: 'https://chatgpt.com/c/virtual-scroll'
  });
  global.document = dom.window.document;
  global.location = dom.window.location;

  const root = dom.window.document.querySelector('main');
  const scroller = dom.window.document.querySelector('#scroller');
  const slot1 = dom.window.document.querySelector('#slot1');
  const slot2 = dom.window.document.querySelector('#slot2');

  slot1.textContent = sharedPrefix + ' [Turn 1 User Question]';
  slot2.textContent = sharedPrefix + ' [Turn 2 Assistant Reply]';

  let top = 0;
  Object.defineProperty(scroller, 'scrollHeight', { value: 900, configurable: true });
  Object.defineProperty(scroller, 'clientHeight', { value: 300, configurable: true });
  Object.defineProperty(scroller, 'scrollTop', {
    get() { return top; },
    set(v) {
      top = Math.min(600, Math.max(0, v));
      if (top > 0 && top < 600) {
        slot1.setAttribute('data-message-author-role', 'assistant');
        slot1.textContent = sharedPrefix + ' [Turn 2 Assistant Reply]';
        slot2.setAttribute('data-message-author-role', 'user');
        slot2.textContent = sharedPrefix + ' [Turn 1 User Question]';
      } else if (top >= 600) {
        slot1.setAttribute('data-message-author-role', 'user');
        slot1.textContent = sharedPrefix + ' [Turn 1 User Question]';
        slot2.setAttribute('data-message-author-role', 'assistant');
        slot2.textContent = sharedPrefix + ' [Turn 4 Assistant Final]';
      } else {
        slot1.setAttribute('data-message-author-role', 'user');
        slot1.textContent = sharedPrefix + ' [Turn 1 User Question]';
        slot2.setAttribute('data-message-author-role', 'assistant');
        slot2.textContent = sharedPrefix + ' [Turn 2 Assistant Reply]';
      }
    }
  });
  global.getComputedStyle = () => ({ overflowY: 'auto' });

  const DSX = loadScannerAndAdapters();
  const res = await DSX.scanner.deepScan(root);

  assert.equal(res.capture.complete, true);
  assert.equal(res.segments.length, 4);
  dom.window.close();
});
