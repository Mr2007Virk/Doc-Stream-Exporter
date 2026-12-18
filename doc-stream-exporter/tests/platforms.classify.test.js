const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

delete require.cache[require.resolve('../shared.js')];
delete require.cache[require.resolve('../content/platforms.js')];
require('../shared.js');
const DSX = require('../content/platforms.js');
const { classify, requiresOptionalPermission, originPatternForUrl, scriptSpecForTarget } = DSX.platforms;

test('Slice 1: DSX.platforms.classify positive URL matrix across ChatGPT, Claude, Consumer Gemini, and Gemini Enterprise (24 cases)', () => {
  const positiveCases = [
    {
      input: 'https://chatgpt.com/c/69a869f5-5158-83ac-b068-b2fa0414b968',
      expected: {
        platform: 'chatgpt',
        kind: 'conversation',
        id: '69a869f5-5158-83ac-b068-b2fa0414b968',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/c/69a869f5-5158-83ac-b068-b2fa0414b968'
      }
    },
    {
      input: 'https://chat.openai.com/c/legacy-conv-123/?model=gpt-4o#bottom',
      expected: {
        platform: 'chatgpt',
        kind: 'conversation',
        id: 'legacy-conv-123',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/c/legacy-conv-123'
      }
    },
    {
      input: 'https://chatgpt.com/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter',
      expected: {
        platform: 'chatgpt',
        kind: 'project',
        id: 'g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter'
      }
    },
    {
      input: 'https://chatgpt.com/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/project/',
      expected: {
        platform: 'chatgpt',
        kind: 'project',
        id: 'g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/project'
      }
    },
    {
      input: 'https://chatgpt.com/g/gp-legacy-proj-99/project',
      expected: {
        platform: 'chatgpt',
        kind: 'project',
        id: 'gp-legacy-proj-99',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/g/gp-legacy-proj-99/project'
      }
    },
    {
      input: 'https://chatgpt.com/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/c/6b0e748e-8954-83ee-b658-1ca7f82e4a10',
      expected: {
        platform: 'chatgpt',
        kind: 'conversation',
        id: '6b0e748e-8954-83ee-b658-1ca7f82e4a10',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/c/6b0e748e-8954-83ee-b658-1ca7f82e4a10'
      }
    },
    {
      input: 'https://chatgpt.com/projects/proj_abc123',
      expected: {
        platform: 'chatgpt',
        kind: 'project',
        id: 'proj_abc123',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/projects/proj_abc123'
      }
    },
    {
      input: 'https://chatgpt.com/share/67c90011-2233-8000-abcd-ef0123456789',
      expected: {
        platform: 'chatgpt',
        kind: 'share',
        id: '67c90011-2233-8000-abcd-ef0123456789',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/share/67c90011-2233-8000-abcd-ef0123456789'
      }
    },
    {
      input: 'https://chatgpt.com/share/e/67c90011-2233-8000-abcd-ef0123456789/',
      expected: {
        platform: 'chatgpt',
        kind: 'share',
        id: '67c90011-2233-8000-abcd-ef0123456789',
        accountIndex: null,
        canonicalUrl: 'https://chatgpt.com/share/e/67c90011-2233-8000-abcd-ef0123456789'
      }
    },
    {
      input: 'https://claude.ai/chat/3f9a1b2c-4d5e-4f6a-8b9c-0d1e2f3a4b5c',
      expected: {
        platform: 'claude',
        kind: 'conversation',
        id: '3f9a1b2c-4d5e-4f6a-8b9c-0d1e2f3a4b5c',
        accountIndex: null,
        canonicalUrl: 'https://claude.ai/chat/3f9a1b2c-4d5e-4f6a-8b9c-0d1e2f3a4b5c'
      }
    },
    {
      input: 'https://claude.ai/chat/3f9a1b2c-4d5e-4f6a-8b9c-0d1e2f3a4b5c/?foo=bar',
      expected: {
        platform: 'claude',
        kind: 'conversation',
        id: '3f9a1b2c-4d5e-4f6a-8b9c-0d1e2f3a4b5c',
        accountIndex: null,
        canonicalUrl: 'https://claude.ai/chat/3f9a1b2c-4d5e-4f6a-8b9c-0d1e2f3a4b5c'
      }
    },
    {
      input: 'https://claude.ai/project/0195a8c0-7b2e-7000-9123-456789abcdef',
      expected: {
        platform: 'claude',
        kind: 'project',
        id: '0195a8c0-7b2e-7000-9123-456789abcdef',
        accountIndex: null,
        canonicalUrl: 'https://claude.ai/project/0195a8c0-7b2e-7000-9123-456789abcdef'
      }
    },
    {
      input: 'https://claude.ai/share/9a8b7c6d-5e4f-3a2b-1c0d-ef9876543210/',
      expected: {
        platform: 'claude',
        kind: 'share',
        id: '9a8b7c6d-5e4f-3a2b-1c0d-ef9876543210',
        accountIndex: null,
        canonicalUrl: 'https://claude.ai/share/9a8b7c6d-5e4f-3a2b-1c0d-ef9876543210'
      }
    },
    {
      input: 'https://gemini.google.com/app/abcdef1234567890',
      expected: {
        platform: 'gemini',
        kind: 'conversation',
        id: 'abcdef1234567890',
        accountIndex: null,
        canonicalUrl: 'https://gemini.google.com/app/abcdef1234567890'
      }
    },
    {
      input: 'https://gemini.google.com/u/0/app/abcdef1234567890/',
      expected: {
        platform: 'gemini',
        kind: 'conversation',
        id: 'abcdef1234567890',
        accountIndex: 0,
        canonicalUrl: 'https://gemini.google.com/u/0/app/abcdef1234567890'
      }
    },
    {
      input: 'https://gemini.google.com/u/2/app/c_9876543210fedcba?hl=en',
      expected: {
        platform: 'gemini',
        kind: 'conversation',
        id: 'c_9876543210fedcba',
        accountIndex: 2,
        canonicalUrl: 'https://gemini.google.com/u/2/app/c_9876543210fedcba'
      }
    },
    {
      input: 'https://gemini.google.com/gem/coding-partner-gem-1',
      expected: {
        platform: 'gemini',
        kind: 'project',
        id: 'coding-partner-gem-1',
        accountIndex: null,
        canonicalUrl: 'https://gemini.google.com/gem/coding-partner-gem-1'
      }
    },
    {
      input: 'https://gemini.google.com/u/4/gem/coding-partner-gem-1',
      expected: {
        platform: 'gemini',
        kind: 'project',
        id: 'coding-partner-gem-1',
        accountIndex: 4,
        canonicalUrl: 'https://gemini.google.com/u/4/gem/coding-partner-gem-1'
      }
    },
    {
      input: 'https://gemini.google.com/share/gemshare12345',
      expected: {
        platform: 'gemini',
        kind: 'share',
        id: 'gemshare12345',
        accountIndex: null,
        canonicalUrl: 'https://gemini.google.com/share/gemshare12345'
      }
    },
    {
      input: 'https://gemini.google.com/u/1/share/gemshare12345',
      expected: {
        platform: 'gemini',
        kind: 'share',
        id: 'gemshare12345',
        accountIndex: 1,
        canonicalUrl: 'https://gemini.google.com/u/1/share/gemshare12345'
      }
    },
    {
      input: 'https://share.gemini.google/7f8e9d0c1b2a',
      expected: {
        platform: 'gemini',
        kind: 'share',
        id: '7f8e9d0c1b2a',
        accountIndex: null,
        canonicalUrl: 'https://share.gemini.google/7f8e9d0c1b2a'
      }
    },
    {
      input: 'https://share.gemini.google/share/7f8e9d0c1b2a/',
      expected: {
        platform: 'gemini',
        kind: 'share',
        id: '7f8e9d0c1b2a',
        accountIndex: null,
        canonicalUrl: 'https://share.gemini.google/7f8e9d0c1b2a'
      }
    },
    {
      input: 'https://vertexaisearch.cloud.google.com/home/cid/fffc3b7a-b0a3-4b94-b5db-7059d7fb2c45/r/session/852e812c-7e58-4931-971d-6b818c2e2f90',
      expected: {
        platform: 'gemini-enterprise',
        kind: 'conversation',
        id: '852e812c-7e58-4931-971d-6b818c2e2f90',
        accountIndex: null,
        canonicalUrl: 'https://vertexaisearch.cloud.google.com/home/cid/fffc3b7a-b0a3-4b94-b5db-7059d7fb2c45/r/session/852e812c-7e58-4931-971d-6b818c2e2f90'
      }
    },
    {
      input: 'https://vertexaisearch.cloud.google.com/home/cid/org_cid_01/r/session/sess_998877/?hl=en#turn-3',
      expected: {
        platform: 'gemini-enterprise',
        kind: 'conversation',
        id: 'sess_998877',
        accountIndex: null,
        canonicalUrl: 'https://vertexaisearch.cloud.google.com/home/cid/org_cid_01/r/session/sess_998877'
      }
    }
  ];

  for (const { input, expected } of positiveCases) {
    assert.deepEqual(classify(input), expected, 'Failed positive classification for: ' + input);
  }
});

test('Slice 1: DSX.platforms.classify negative URL matrix rejects insecure, credentialed, traversal, bare, and untrusted URLs (26 cases)', () => {
  const negativeCases = [
    '',
    null,
    undefined,
    'not-a-url',
    'http://chatgpt.com/c/insecure-http',
    'javascript:alert(1)',
    'https://user:pass@chatgpt.com/c/69a869f5',
    'https://chatgpt.com:8443/c/custom-port',
    'https://chatgpt.com/',
    'https://chatgpt.com/c/',
    'https://chatgpt.com/g/custom-gpt-without-gp-prefix',
    'https://chatgpt.com/c/../../etc/passwd',
    'https://chatgpt.com/c/%2e%2e/secret',
    'https://claude.ai/',
    'https://claude.ai/new',
    'https://claude.ai/chat/',
    'https://gemini.google.com/app',
    'https://gemini.google.com/u/notanumber/app/abcdef123',
    'https://gemini.google.com/u/-1/app/abcdef123',
    'https://share.gemini.google/',
    'https://share.gemini.google/share/',
    'https://vertexaisearch.cloud.google.com/home/cid/only-cid-no-session',
    'https://vertexaisearch.cloud.google.com/home/cid/cid1/r/session/',
    'https://evil-chatgpt.com/c/12345',
    'https://chatgpt.com.attacker.example/c/12345',
    'https://claude.ai.attacker.example/chat/12345'
  ];

  for (const input of negativeCases) {
    assert.equal(classify(input), null, 'Expected null for negative URL: ' + String(input));
  }
});

test('Slice 1: optional host permission helpers distinguish static v2.0.5 hosts from optional v2.1 hosts', () => {
  assert.equal(requiresOptionalPermission('https://chatgpt.com/c/123'), false);
  assert.equal(requiresOptionalPermission('https://chat.openai.com/c/123'), false);
  assert.equal(requiresOptionalPermission('https://gemini.google.com/u/1/app/123'), false);
  assert.equal(requiresOptionalPermission('https://claude.ai/chat/123'), true);
  assert.equal(requiresOptionalPermission('https://share.gemini.google/123'), true);
  assert.equal(requiresOptionalPermission('https://vertexaisearch.cloud.google.com/home/cid/c1/r/session/s1'), true);
  assert.equal(requiresOptionalPermission('https://generativelanguage.googleapis.com/v1beta/files'), true);
  assert.equal(originPatternForUrl('https://claude.ai/project/uuid-1'), 'https://claude.ai/*');
  assert.equal(scriptSpecForTarget('https://claude.ai/project/uuid-1').id, 'dsx-content-claude');
  assert.equal(scriptSpecForTarget('https://share.gemini.google/abc').id, 'dsx-content-gemini-share');
  assert.equal(scriptSpecForTarget('https://vertexaisearch.cloud.google.com/home/cid/c/r/session/s').id, 'dsx-content-gemini-enterprise');
  assert.equal(scriptSpecForTarget('https://chatgpt.com/c/123'), null);
});

test('Slice 1: background.js dsx:register-platform, dsx:route-link, and sender allowlist enforce v2.0.5 invariants', async () => {
  const previousChrome = global.chrome;
  const store = {};
  const registeredScripts = [];
  const updatedScripts = [];
  const createdTabs = [];
  let messageListener = null;

  global.chrome = {
    action: { onClicked: { addListener() {} } },
    tabs: {
      async query() {
        return [
          { id: 1, url: 'https://claude.ai/chat/uuid-1', title: 'Claude Chat', active: true },
          { id: 2, url: 'https://vertexaisearch.cloud.google.com/home/cid/c1/r/session/s1', title: 'Enterprise Session', active: false }
        ];
      },
      async sendMessage() { return { ok: true }; },
      async create(opts) { createdTabs.push(opts); return { id: 77, ...opts }; }
    },
    permissions: {
      async contains({ origins }) {
        return origins.every((o) => o !== 'https://denied.example/*');
      }
    },
    scripting: {
      async getRegisteredContentScripts({ ids }) {
        return registeredScripts.filter((s) => !ids || ids.includes(s.id));
      },
      async registerContentScripts(list) {
        registeredScripts.push(...list);
      },
      async updateContentScripts(list) {
        updatedScripts.push(...list);
      }
    },
    storage: {
      local: {
        async get(k) { return { [k]: store[k] }; },
        async set(o) { Object.assign(store, o); }
      }
    },
    identity: { getRedirectURL: () => 'https://x.chromiumapp.org/', launchWebAuthFlow: async () => '' },
    runtime: {
      id: 'ext-id-1',
      onConnect: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } },
      openOptionsPage() {}
    }
  };

  try {
    delete require.cache[require.resolve('../background.js')];
    const bg = require('../background.js');

    const reg1 = await bg.registerPlatformContentScripts('claude');
    assert.equal(reg1.registered, true);
    assert.equal(reg1.updated, false);
    assert.equal(registeredScripts.length, 1);
    assert.equal(registeredScripts[0].id, 'dsx-content-claude');
    assert.ok(registeredScripts[0].js.includes('content/platforms.js'));

    const reg2 = await bg.registerPlatformContentScripts('https://claude.ai/project/p1');
    assert.equal(reg2.registered, true);
    assert.equal(reg2.updated, true);
    assert.equal(updatedScripts.length, 1);

    const routed = await bg.routePlatformLink('https://vertexaisearch.cloud.google.com/home/cid/cid-9/r/session/sess-42/');
    assert.equal(routed.ok, true);
    assert.equal(routed.platform, 'gemini-enterprise');
    assert.equal(routed.kind, 'conversation');
    assert.equal(store.dsx_pending_project_import.id, 'sess-42');
    assert.equal(createdTabs.at(-1).url, 'https://vertexaisearch.cloud.google.com/home/cid/cid-9/r/session/sess-42');

    assert.equal(bg.isAllowedSender({ id: 'ext-id-1', url: 'https://claude.ai/chat/123' }), true);
    assert.equal(bg.isAllowedSender({ id: 'ext-id-1', url: 'https://evil.example.com/' }), false);
    const untrustedRes = await new Promise((resolve) => {
      messageListener({ type: 'dsx:list-eligible-tabs' }, { id: 'ext-id-1', url: 'https://evil.example.com/' }, resolve);
    });
    assert.match(untrustedRes.error, /Unauthorized message sender/);
  } finally {
    global.chrome = previousChrome;
  }
});

test('Slice 1: popup.js requests optional host permission during user gesture before routing Claude/Enterprise links', async () => {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="current-info"></div>
    <button id="btn-open-current" disabled></button>
    <button id="btn-hide-current" disabled></button>
    <div id="tab-list"></div>
    <button id="btn-select-all"></button>
    <button id="btn-activate-selected"></button>
    <input id="project-url" type="text" value="https://claude.ai/project/0195a8c0-7b2e-7000-9123-456789abcdef">
    <button id="btn-import-link"></button>
    <button id="btn-settings"></button>
    <div id="status"></div>
  </body></html>`);

  const previousChrome = global.chrome;
  const callOrder = [];

  global.chrome = {
    permissions: {
      request(req, cb) {
        callOrder.push({ step: 'permissions.request', origins: req.origins });
        if (cb) cb(true);
        return Promise.resolve(true);
      }
    },
    runtime: {
      lastError: null,
      sendMessage(msg, cb) {
        callOrder.push({ step: 'runtime.sendMessage', type: msg.type, url: msg.url, origins: msg.origins });
        if (msg.type === 'dsx:list-eligible-tabs') return cb({ tabs: [] });
        if (msg.type === 'dsx:register-platform') return cb({ ok: true, registered: true });
        if (msg.type === 'dsx:route-link') {
          return cb({ ok: true, normalizedUrl: 'https://claude.ai/project/0195a8c0-7b2e-7000-9123-456789abcdef' });
        }
        cb({ ok: true });
      }
    }
  };

  try {
    delete require.cache[require.resolve('../popup.js')];
    const { initPopup } = require('../popup.js');
    await initPopup(dom.window.document);

    dom.window.document.getElementById('btn-import-link').click();
    await new Promise((r) => setTimeout(r, 30));

    const clickCalls = callOrder.filter((c) => c.type !== 'dsx:list-eligible-tabs');
    assert.equal(clickCalls[0].step, 'permissions.request');
    assert.deepEqual(clickCalls[0].origins, ['https://claude.ai/*']);
    assert.equal(clickCalls[1].type, 'dsx:register-platform');
    assert.equal(clickCalls[2].type, 'dsx:route-link');
    assert.match(dom.window.document.getElementById('status').textContent, /claude\.ai\/project/);
  } finally {
    global.chrome = previousChrome;
    dom.window.close();
  }
});


test('Slice 5: DSX.platforms.classify Google Search AI Mode positive matrix (12 cases + #dsx-turn= collision guard)', () => {
  delete require.cache[require.resolve('../content/platforms.js')];
  require('../content/platforms.js');
  const P = globalThis.DSX.platforms;

  const positives = [
    ['https://www.google.com/search?udm=50', 'landing', null, 'https://www.google.com/search?udm=50'],
    ['https://www.google.com/search?udm=50&aep=11', 'landing', null, 'https://www.google.com/search?udm=50'],
    ['https://google.com/search?udm=50&ved=2ahUKE&sxsrf=AKL5', 'landing', null, 'https://www.google.com/search?udm=50'],
    ['https://www.google.com/search?udm=50&q=Compare+Python+and+JS&aep=11', 'landing', null, 'https://www.google.com/search?udm=50&q=Compare+Python+and+JS'],
    ['https://www.google.com/search?udm=50&arv=1&q=Deep+reasoning', 'landing', null, 'https://www.google.com/search?udm=50&q=Deep+reasoning&arv=1'],
    ['https://www.google.com/search?aep=11&q=Compare&mtid=DpEka-mUJomnhvcPwI6o6AE&mstk=AUtExf&csuir=1&udm=50', 'conversation', 'DpEka-mUJomnhvcPwI6o6AE', 'https://www.google.com/search?udm=50&mtid=DpEka-mUJomnhvcPwI6o6AE'],
    ['https://www.google.com/search?udm=50&atvm=2&sxsrf=AKL&ved=0CB&mstk=AUt&mtid=5q_Xav3HNI-VhvcPoOiv4Ao&csuir=1&aep=26&q=most+iconic', 'conversation', '5q_Xav3HNI-VhvcPoOiv4Ao', 'https://www.google.com/search?udm=50&mtid=5q_Xav3HNI-VhvcPoOiv4Ao'],
    ['https://www.google.com/ai', 'landing', null, 'https://www.google.com/ai'],
    ['https://google.com/aimode/', 'landing', null, 'https://www.google.com/aimode'],
    ['https://www.google.com/ai?mtid=TqAja5CBJaO4seMP5ZHNsQc&ved=abc', 'conversation', 'TqAja5CBJaO4seMP5ZHNsQc', 'https://www.google.com/ai?mtid=TqAja5CBJaO4seMP5ZHNsQc'],
    ['https://www.google.com/ai/share/sh_AbCdEf123456', 'share', 'sh_AbCdEf123456', 'https://www.google.com/ai/share/sh_AbCdEf123456'],
    ['https://www.google.com/search?udm=50&ved=xyz#dsx-turn=0123456789ab', 'conversation', 'turn-0123456789ab', 'https://www.google.com/search?udm=50#dsx-turn=0123456789ab']
  ];

  for (const [raw, expKind, expId, expCanon] of positives) {
    const res = P.classify(raw);
    assert.ok(res, 'Expected positive classification for: ' + raw);
    assert.equal(res.platform, 'google-ai-mode');
    assert.equal(res.kind, expKind);
    assert.equal(res.id, expId);
    assert.equal(res.canonicalUrl, expCanon);
    assert.equal(P.requiresOptionalPermission(raw), true);
    assert.equal(P.originPatternForUrl(raw), 'https://www.google.com/*');
  }
});

test('Slice 5: DSX.platforms.classify Google Search AI Mode negative matrix rejects non-AI Search, udm!=50, maps, shopping, traversal & HTTP (14 cases)', () => {
  const P = globalThis.DSX.platforms;
  const negatives = [
    'https://www.google.com/',
    'https://www.google.com/webhp?hl=en',
    'https://www.google.com/search?q=regular+google+search',
    'https://www.google.com/search?udm=2&q=images',
    'https://www.google.com/search?udm=7&q=videos',
    'https://www.google.com/search?udm=14&q=web',
    'https://www.google.com/search?udm=28&q=shopping',
    'https://www.google.com/search?udm=500&q=invalid',
    'https://www.google.com/search?q=udm=50',
    'https://www.google.com/search?udm=50&ibp=oshop&q=s25+ultra',
    'https://www.google.com/search?udm=50&tbm=nws&q=news',
    'https://maps.google.com/maps?udm=50&q=coffee',
    'https://www.google.com/maps?udm=50&q=coffee',
    'http://www.google.com/search?udm=50'
  ];

  for (const bad of negatives) {
    assert.equal(P.classify(bad), null, 'Expected null for negative URL: ' + bad);
    assert.equal(P.detectHostPlatform(bad), null, 'Expected detectHostPlatform null for: ' + bad);
  }
});
