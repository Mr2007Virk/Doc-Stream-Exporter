/* Regression: comma-operator bugs in normalizePlatform / defaultAuthorFor (v2.1.1 -> v2.1.2)
 * + captureFullConversation routing for Google Search AI Mode + no-sequences static guard. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { scanSourceForSequences } = require('../scripts/check-no-sequences.js');

function load() {
  globalThis.DSX = {};
  ['shared.js', 'content/platforms.js', 'content/normalize.js'].forEach((f) => {
    const p = require.resolve('../' + f);
    delete require.cache[p];
    require(p);
  });
  return globalThis.DSX.normalize;
}

const conv = (N, platform, url) => N.conversation(
  { title: 't', segments: [{ id: 1, order: 1, text: 'hi' }], capture: { method: 'dom', complete: true, warnings: [] } },
  { platform, url, sourceUrl: url }
);

test('assistant author labels match the platform (never "Gemini Enterprise" for others)', () => {
  const N = load();
  const cases = [
    ['chatgpt', 'https://chatgpt.com/c/abc12345', 'ChatGPT'],
    ['claude', 'https://claude.ai/chat/abc12345', 'Claude'],
    ['gemini', 'https://gemini.google.com/app/abc12345', 'Gemini'],
    ['gemini-enterprise', 'https://vertexaisearch.cloud.google.com/home/cid/c1/r/session/s1', 'Gemini Enterprise'],
    ['google-ai-mode', 'https://www.google.com/search?udm=50&mtid=abcdefgh12', 'Google AI Mode'],
    ['import', 'dsx-import://x', 'Assistant']
  ];
  cases.forEach(([platform, url, label]) => {
    const r = conv(N, platform, url);
    assert.equal(r.messages[0].author, label, platform);
  });
});

test('platform aliases normalize to the right id', () => {
  const N = load();
  const url = 'https://vertexaisearch.cloud.google.com/home/cid/c1/r/session/s1';
  assert.equal(conv(N, 'Gemini Enterprise', url).source.platform, 'gemini-enterprise');
  assert.equal(conv(N, 'vertex', url).source.platform, 'gemini-enterprise');
  assert.equal(conv(N, 'google-ai-mode', 'https://www.google.com/search?udm=50&mtid=abcdefgh12').source.platform, 'google-ai-mode');
});

test('captureFullConversation routes Google Search AI Mode to googleAiMode adapter (never generic scanPage)', async () => {
  const url = 'https://www.google.com/search?udm=50&mtid=RouteVerify12345';
  const html = [
    '<!doctype html><html><body>',
    '  <div data-session-thread-title="AI Mode Route Check"></div>',
    '  <div class="CKgc1d" data-scope-id="turn" data-complete="true">',
    '    <span jsname="y5v2y">Verify captureFullConversation routing</span>',
    '    <div data-container-id="main-col" jsname="KFl8ub">',
    '      <div class="n6owBd">Captured by googleAiMode adapter.</div>',
    '    </div>',
    '  </div>',
    '</body></html>'
  ].join('\n');

  const dom = new JSDOM(html, { url });
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    location: globalThis.location,
    history: globalThis.history,
    MutationObserver: globalThis.MutationObserver,
    Node: globalThis.Node,
    Element: globalThis.Element,
    HTMLElement: globalThis.HTMLElement,
    chrome: globalThis.chrome,
    fetch: globalThis.fetch,
    DSX: globalThis.DSX,
    installed: globalThis.__dsxInstalled
  };
  const scripts = [
    'shared.js', 'content/platforms.js', 'content/normalize.js',
    'content/curate.js', 'content/importers.js', 'content/scanner.js',
    'content/adapters.js', 'content/archive.js', 'content/exporter.js',
    'content/ui.js', 'content/dialog.js', 'content/archive-ui.js',
    'content/project.js', 'content/main.js'
  ];

  try {
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.location = dom.window.location;
    globalThis.history = dom.window.history;
    globalThis.MutationObserver = dom.window.MutationObserver;
    globalThis.Node = dom.window.Node;
    globalThis.Element = dom.window.Element;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.chrome = {
      runtime: { id: 'ext-id', lastError: null, onMessage: { addListener() {} }, onConnect: { addListener() {} }, sendMessage(_m, cb) { if (cb) cb({}); } },
      storage: { local: { async get() { return {}; }, async set() {}, async remove() {} } }
    };
    globalThis.fetch = () => { throw new Error('FORBIDDEN_NETWORK_FETCH'); };
    globalThis.DSX = {};
    delete globalThis.__dsxInstalled;

    scripts.forEach((rel) => {
      const abs = path.resolve(__dirname, '..', rel);
      delete require.cache[abs];
      require(abs);
    });

    let genericScanCalled = 0;
    globalThis.DSX.scanner.deepScan = async () => {
      genericScanCalled++;
      throw new Error('MUST_NOT_FALL_THROUGH_TO_SCAN_PAGE');
    };

    const origCapture = globalThis.DSX.adapters.googleAiMode.captureConversation.bind(globalThis.DSX.adapters.googleAiMode);
    let aiModeAdapterCalled = 0;
    globalThis.DSX.adapters.googleAiMode.captureConversation = (opts) => {
      aiModeAdapterCalled++;
      return origCapture(Object.assign({ pollIntervalMs: 10, timeoutMs: 250, stablePolls: 2 }, opts || {}));
    };

    const res = await globalThis.DSX.captureFullConversation(dom.window.document.body);
    assert.equal(aiModeAdapterCalled, 1, 'googleAiMode.captureConversation invoked once');
    assert.equal(genericScanCalled, 0, 'generic scanPage/deepScan never invoked');
    assert.equal(res.schema, 'dsx.normalized/1');
    assert.equal(res.source.platform, 'google-ai-mode');
    assert.equal(res.messages.length, 2);
    assert.equal(res.messages[1].author, 'Google AI Mode');
    assert.match(res.messages[1].markdown, /Captured by googleAiMode adapter/);
  } finally {
    scripts.forEach((rel) => { delete require.cache[path.resolve(__dirname, '..', rel)]; });
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.location = saved.location;
    globalThis.history = saved.history;
    globalThis.MutationObserver = saved.MutationObserver;
    globalThis.Node = saved.Node;
    globalThis.Element = saved.Element;
    globalThis.HTMLElement = saved.HTMLElement;
    globalThis.chrome = saved.chrome;
    globalThis.fetch = saved.fetch;
    globalThis.DSX = saved.DSX;
    if (saved.installed === undefined) delete globalThis.__dsxInstalled;
    else globalThis.__dsxInstalled = saved.installed;
    dom.window.close();
  }
});

test('static check-no-sequences guard catches both N-01 comma-operator patterns and allows clean code', () => {
  const buggy = [
    "function a(candidate) { if (candidate === 'vertex') return 'gemini-enterprise', 'google-ai-mode'; }",
    "function b(platform) { if (platform === 'gemini-enterprise', 'google-ai-mode') return 'Gemini Enterprise'; }"
  ].join('\n');
  const hits = scanSourceForSequences(buggy, 'n01-fixture.js');
  assert.equal(hits.length, 2);
  assert.match(hits[0].kind, /return statement comma operator/);
  assert.match(hits[1].kind, /if\(\.\.\.\) condition comma operator/);

  const clean = [
    "function ok(a, b) { const x = [a, b], y = { a, b }; if (fn(a, b)) return [x, y]; }",
    "for (let i = 0, j = 10; i < j; i++, j--) {}"
  ].join('\n');
  assert.deepEqual(scanSourceForSequences(clean, 'clean-fixture.js'), []);
});
