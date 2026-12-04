const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

test('Stage 4.1: toolbar popup lists eligible ChatGPT/Gemini tabs, activates selected multi-tabs, and injects scripts when needed', async () => {
  const sentMessages = [];
  const injectedTargets = [];
  const store = {};
  global.chrome = {
    action: { onClicked: { addListener() {} } },
    tabs: {
      async query() {
        return [
          { id: 10, url: 'https://chatgpt.com/c/111', title: 'Chat 1', active: true },
          { id: 11, url: 'https://gemini.google.com/app/222', title: 'Gem 2', active: false },
          { id: 12, url: 'https://example.com/', title: 'Unrelated', active: false }
        ];
      },
      async sendMessage(tabId, msg) {
        if (tabId === 11 && !injectedTargets.includes(11)) throw new Error('Receiving end does not exist');
        sentMessages.push({ tabId, msg });
        return { ok: true };
      },
      async create(opts) { return { id: 99, ...opts }; }
    },
    scripting: { async executeScript({ target }) { injectedTargets.push(target.tabId); } },
    storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) } },
    identity: { getRedirectURL: () => 'https://x.chromiumapp.org/', launchWebAuthFlow: async () => '' },
    runtime: { onConnect: { addListener() {} }, onMessage: { addListener() {} }, openOptionsPage() {} }
  };
  delete require.cache[require.resolve('../shared.js')];
  delete require.cache[require.resolve('../background.js')];
  require('../shared.js');
  const bg = require('../background.js');

  const listed = await bg.listEligibleTabs();
  assert.equal(listed.tabs.length, 2);
  const act = await bg.activateTabs([10, 11], 'show');
  assert.equal(act.activatedCount, 2);
  assert.deepEqual(injectedTargets, [11]);
});

test('Stage 4.4-4.6: P3/P4 chats preserve Personal Knowledge ("iron in the plastic") and export chronology + personal archive in ZIP', async (t) => {
  const world = createWorld(t);
  const lowChat = 'https://chatgpt.com/g/g-p-demo-proj/c/low-priority-with-iron';
  await world.P.begin({ conversations: [{ url: lowChat, title: 'Quick Retry Chat' }] });
  const state = await world.P.getState();
  await world.P.completeCurrent(state, {
    capturedAt: '2026-12-04T07:00:00.000Z',
    segments: [
      { id: 1, order: 1, role: 'user', text: 'You:\n\nTry again, same error. Wait — I realized a key takeaway: always isolate staging keys from committed records.' },
      { id: 2, order: 2, role: 'assistant', text: 'ChatGPT:\n\nOk.' }
    ],
    attachments: [],
    capture: { complete: true, warnings: [] }
  });
  const page = world.boot(lowChat);
  await waitFor(() => page.download, 'ZIP ready');
  const zip = await world.download(page);
  assert.ok(zip.has('chronology-index.json'));
  assert.ok(zip.has('personal-knowledge-archive.json'));
});
