const test = require('node:test');
const assert = require('node:assert/strict');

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
