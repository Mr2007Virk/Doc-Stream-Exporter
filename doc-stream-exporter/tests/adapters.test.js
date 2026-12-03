const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

global.DSX = {};
const adapters = require('../content/adapters.js');

test('ChatGPT adapter supports visible-page attachment handling without a conversation API parser', () => {
  assert.equal(adapters.adapters.chatgpt.parse, undefined);
  assert.equal(adapters.adapters.chatgpt.fetchConversation, undefined);
  assert.equal(typeof adapters.adapters.chatgpt.download, 'function');
});

test('Gemini adapter remains rendered-page only', () => {
  assert.equal(adapters.adapters.gemini.fetchConversation, null);
});


test('attachment discovery tolerates malformed percent-encoding in visible file URLs', () => {
  const dom = new JSDOM('<main><div data-message-author-role="assistant"><a href="https://files.example.test/bad%ZZ.pdf">Download report</a></div></main>', { url: 'https://chatgpt.com/c/test' });
  const previousDocument = global.document;
  const previousLocation = global.location;
  const previousUiHost = global.DSX.uiHost;
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX.uiHost = null;
  global.DSX.sanitizeFilename = (value, fallback) => String(value || fallback).replace(/[^a-z0-9._-]/gi, '_');
  try {
    const found = adapters.discoverDomAttachments(dom.window.document.querySelector('main'));
    assert.equal(found.length, 1);
    assert.ok(found[0].url.endsWith('/bad%ZZ.pdf'));
  } finally {
    global.document = previousDocument;
    global.location = previousLocation;
    global.DSX.uiHost = previousUiHost;
    dom.window.close();
  }
});
