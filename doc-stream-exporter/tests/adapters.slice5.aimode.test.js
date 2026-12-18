/*
 * Slice 5 (v2.1.1) - Google Search AI Mode (DOM-Only) Comprehensive Test Suite:
 * 1. Dynamic path-scoped registration (dsx-google-ai-mode), persistAcrossSessions: true, & popup user-gesture grant
 * 2. SW sender validation: rejects regular Google Search (?q=..., ?udm=2), accepts ?udm=50 & /ai, blocks dsx:fetch for google.com & generativelanguage.googleapis.com
 * 3. Dormancy & SPA Controller: 0 UI & 0 MutationObservers on regular Google Search; clean mount/teardown across pushState/replaceState/popstate
 * 4. Step 0 Fixture #2 (Live 3-turn thread): headings, pipe table, fenced Python code block, [Highlight] & Feedback stripping, and dsx.normalized/1 output
 * 5. Step 0 Fixture #3 (History-reopened thread): inline prompt/reply inside CKgc1d, kwdzO date parsing, [Widget omitted: ...] placeholders, and #dsx-turn= collision guard
 * 6. Client-only redirect unwrapping (/url?q=, /goto?url=): 0-fetch spy, javascript:/data: rejection, per-turn dedup, and DSX.curate.extractLinks compatibility
 * 7. Streaming-stability checkpoint: waits for Stop button hide + 3 stable snapshots; timeout sets capture.complete = false + truncation warning
 * 8. AbortSignal & shouldStop cancellation mid-poll -> throws { code: 'ABORTED' } cleanly
 * 9. Auth & Challenge gates: signed-out / accounts.google.com -> { code: 'AUTH' }; /sorry/ or #captcha-form -> { code: 'CHALLENGE' }
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeChromeStub() {
  return {
    runtime: {
      id: 'ext-id',
      lastError: null,
      onMessage: { addListener() {} },
      onConnect: { addListener() {} },
      openOptionsPage() {},
      sendMessage(_msg, cb) { if (typeof cb === 'function') cb({}); }
    },
    action: { onClicked: { addListener() {} } },
    storage: {
      local: { async get() { return {}; }, async set() {}, async remove() {} },
      sync: { async get() { return {}; }, async set() {}, async remove() {} },
      session: { async setAccessLevel() {}, async get() { return {}; }, async set() {}, async remove() {} }
    }
  };
}

function bootAiModeWorld(url, bodyHtml, fetchImpl) {
  const dom = new JSDOM('<!doctype html><html>' + bodyHtml + '</html>', { url });
  let observerCount = 0;
  const OrigMO = dom.window.MutationObserver;
  dom.window.MutationObserver = class extends OrigMO {
    observe(...args) { observerCount++; return super.observe(...args); }
  };

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.location = dom.window.location;
  globalThis.history = dom.window.history;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.Node = dom.window.Node;
  globalThis.Element = dom.window.Element;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.chrome = makeChromeStub();
  globalThis.fetch = fetchImpl || (() => { throw new Error('FORBIDDEN_NETWORK_FETCH'); });
  globalThis.DSX = {};

  const scripts = [
    '../shared.js', '../content/platforms.js', '../content/normalize.js',
    '../content/curate.js', '../content/importers.js', '../content/scanner.js',
    '../content/adapters.js', '../content/archive.js', '../content/exporter.js',
    '../content/ui.js', '../content/dialog.js', '../content/archive-ui.js',
    '../content/project.js', '../content/main.js'
  ];
  scripts.forEach((s) => { delete require.cache[require.resolve(s)]; require(s); });

  return {
    dom,
    getObserverCount: () => observerCount,
    cleanup() {
      scripts.forEach((s) => { delete require.cache[require.resolve(s)]; });
      dom.window.close();
    }
  };
}

test('Slice 5.1: Path-scoped dynamic registration (dsx-google-ai-mode, persistAcrossSessions: true) and popup #btn-enable-google-ai click gesture', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.host_permissions.length, 12, '12 static host_permissions untouched');
  assert.ok(manifest.optional_host_permissions.includes('https://www.google.com/*'));
  assert.ok(manifest.description.length <= 132, 'CWS description <= 132 chars');

  const registered = [];
  const requestedOrigins = [];
  const granted = new Set();

  globalThis.DSX = {};
  delete require.cache[require.resolve('../shared.js')];
  delete require.cache[require.resolve('../content/platforms.js')];
  require('../shared.js');
  require('../content/platforms.js');

  globalThis.chrome = makeChromeStub();
  globalThis.chrome.permissions = {
    async contains({ origins }) { return origins.every((o) => granted.has(o)); },
    request({ origins }, cb) {
      requestedOrigins.push(...origins);
      origins.forEach((o) => granted.add(o));
      cb(true);
    }
  };
  globalThis.chrome.scripting = {
    async getRegisteredContentScripts() { return []; },
    async registerContentScripts(defs) { registered.push(...defs); }
  };

  delete require.cache[require.resolve('../background.js')];
  const bg = require('../background.js');

  globalThis.chrome.runtime.sendMessage = (msg, cb) => {
    if (msg.type === 'dsx:list-eligible-tabs') return cb({ tabs: [] });
    if (msg.type === 'dsx:register-platform') {
      bg.registerPlatformContentScripts(msg).then((r) => cb(r), (e) => cb({ error: e.message }));
      return;
    }
    cb({ ok: true });
  };

  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  const popupDom = new JSDOM(popupHtml, { url: 'chrome-extension://ext-id/popup.html' });
  delete require.cache[require.resolve('../popup.js')];
  const popup = require('../popup.js');
  await popup.initPopup(popupDom.window.document);

  const btn = popupDom.window.document.getElementById('btn-enable-google-ai');
  assert.ok(btn, 'Popup renders #btn-enable-google-ai');
  btn.click();
  await new Promise((r) => setTimeout(r, 30));

  assert.deepEqual(requestedOrigins, ['https://www.google.com/*']);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].id, 'dsx-google-ai-mode');
  assert.deepEqual(registered[0].matches, [
    'https://www.google.com/search*',
    'https://www.google.com/ai*',
    'https://www.google.com/aimode*'
  ]);
  assert.equal(registered[0].runAt, 'document_idle');
  assert.equal(registered[0].persistAcrossSessions, true);
  assert.deepEqual(registered[0].js, bg.CONTENT_SCRIPT_FILES);
  popupDom.window.close();
});

test('Slice 5.2: SW rejects regular Google Search senders, blocks dsx:fetch for google.com & Gemini API, and enforces non-persistent AI key (Claude F-01/F-10/F-15)', async () => {
  const localStore = {};
  const sessionStore = {};
  globalThis.DSX = {};
  delete require.cache[require.resolve('../shared.js')];
  delete require.cache[require.resolve('../content/platforms.js')];
  require('../shared.js');
  require('../content/platforms.js');

  globalThis.chrome = makeChromeStub();
  globalThis.chrome.storage.local = {
    async get(k) { return k ? { [k]: localStore[k] } : Object.assign({}, localStore); },
    async set(o) { Object.assign(localStore, o); },
    async remove(k) { delete localStore[k]; }
  };
  globalThis.chrome.storage.session = {
    async setAccessLevel() {},
    async get(k) { return k ? { [k]: sessionStore[k] } : Object.assign({}, sessionStore); },
    async set(o) { Object.assign(sessionStore, o); },
    async remove(k) { delete sessionStore[k]; }
  };

  let onMsg = null;
  globalThis.chrome.runtime.onMessage = { addListener(fn) { onMsg = fn; } };

  delete require.cache[require.resolve('../background.js')];
  const bg = require('../background.js');

  assert.equal(bg.isAllowedSender({ id: 'ext-id', tab: { url: 'https://www.google.com/search?q=weather' } }), false);
  assert.equal(bg.isAllowedSender({ id: 'ext-id', tab: { url: 'https://www.google.com/search?udm=2&q=dogs' } }), false);
  assert.equal(bg.isAllowedSender({ id: 'ext-id', tab: { url: 'https://www.google.com/search?udm=50&mtid=DpEka-mUJomnhvcPwI6o6AE' } }), true);

  assert.equal(bg.isAllowedFetchUrl('https://www.google.com/search?udm=50'), false);
  const fetchGeminiReply = await new Promise((resolve) => {
    onMsg({ type: 'dsx:fetch', url: 'https://generativelanguage.googleapis.com/v1beta/models' }, { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/1' } }, resolve);
  });
  assert.match(String(fetchGeminiReply && fetchGeminiReply.error), /Refused background fetch/i);

  const cfgRes = await bg.setAiSessionConfig(
    { enabled: true, apiKey: 'NEVER_LOCAL_SECRET', persistOptIn: true, model: '../bad/model' },
    { id: 'ext-id', url: 'chrome-extension://ext-id/popup.html' }
  );
  assert.equal(cfgRes.persisted, false);
  assert.equal(JSON.stringify(localStore).includes('NEVER_LOCAL_SECRET'), false);
  assert.equal(JSON.stringify(sessionStore).includes('NEVER_LOCAL_SECRET'), true);
});

test('Slice 5.3: Dormancy & SPA Gate - zero UI and zero MutationObservers on normal Google Search, clean mount/teardown across SPA navigations', () => {
  const env = bootAiModeWorld('https://www.google.com/search?q=normal+query', '<body><div id="search">Results</div></body>');
  try {
    assert.equal(env.dom.window.document.getElementById('dsx-host'), null, 'Dormant on normal Search');
    assert.equal(env.getObserverCount(), 0, 'Zero MutationObservers on normal Search');

    env.dom.window.history.pushState({}, '', '/search?q=normal+query&udm=50');
    assert.ok(env.dom.window.document.getElementById('dsx-host'), 'Mounted on SPA entry to udm=50');

    env.dom.window.history.replaceState({}, '', '/search?q=normal+query&udm=28');
    assert.equal(env.dom.window.document.getElementById('dsx-host'), null, 'Torn down on SPA exit from udm=50');

    env.dom.window.history.pushState({}, '', '/ai');
    assert.ok(env.dom.window.document.getElementById('dsx-host'), 'Re-mounted on /ai');
  } finally {
    env.cleanup();
  }
});

test('Slice 5.4: Step 0 Live 3-Turn Fixture - Markdown headings, pipe table, fenced code block, and noise stripping', async () => {
  const html = [
    '<body>',
    '  <div data-session-thread-title="Python vs JavaScript Comparison"></div>',
    '  <div data-session-thread-id="DpEka-mUJomnhvcPwI6o6AE"></div>',
    '  <div data-xid="aim-mars-turn-root">',
    '    <div jsname="RH7zg" class="tonYlb" data-tr-rsts="false">',
    '      <div class="ilZyRc"><span jsname="y5v2y">Compare Python and JS in a table.</span></div>',
    '      <div class="CKgc1d" data-scope-id="turn" data-complete="true">',
    '        <h3 class="iMqumd" data-ignore-copy="">AI Mode reply for Compare Python and JS in a table.</h3>',
    '        <div data-container-id="main-col" jsname="KFl8ub">',
    '          <div class="n6owBd"><mark><span data-skip-highlighting="">[Highlight start]</span><strong>Python</strong> is backend-focused.<span data-skip-highlighting="">[Highlight end]</span></mark></div>',
    '          <div class="ZLzG0d" role="heading">Core Comparison Table</div>',
    '          <table class="nOQsj"><tbody>',
    '            <tr><th>Feature</th><th>Python</th><th>JavaScript</th></tr>',
    '            <tr><td>Typing</td><td>Strong dynamic</td><td>Weak dynamic</td></tr>',
    '          </tbody></table>',
    '          <div role="region" aria-label="Feedback">Feedback survey text</div>',
    '        </div>',
    '      </div>',
    '    </div>',
    '    <div jsname="RH7zg" class="tonYlb" data-tr-rsts="false">',
    '      <div class="ilZyRc"><span jsname="y5v2y">5-line Python example</span></div>',
    '      <div class="CKgc1d" data-scope-id="turn" data-complete="true">',
    '        <div data-container-id="main-col" jsname="KFl8ub">',
    '          <div class="BpxUDf aiModeUiCodeBlock__Container">',
    '            <div class="rq1a2"><div class="GlO4G">python</div><pre><code>x = [i * i for i in range(3)]\nprint(x)</code></pre></div>',
    '            <div class="iMHp6c">Use code with caution.</div>',
    '          </div>',
    '        </div>',
    '      </div>',
    '    </div>',
    '  </div>',
    '</body>'
  ].join('\n');

  const env = bootAiModeWorld('https://www.google.com/search?udm=50&mtid=DpEka-mUJomnhvcPwI6o6AE&mstk=volatile', html);
  try {
    const rec = await globalThis.DSX.adapters.googleAiMode.captureConversation({ pollIntervalMs: 10, timeoutMs: 200, stablePolls: 2 });
    assert.equal(rec.schema, 'dsx.normalized/1');
    assert.equal(rec.source.platform, 'google-ai-mode');
    assert.equal(rec.source.url, 'https://www.google.com/search?udm=50&mtid=DpEka-mUJomnhvcPwI6o6AE');
    assert.equal(rec.capture.complete, true);
    assert.equal(rec.messages.length, 4);
    assert.match(rec.messages[1].markdown, /### Core Comparison Table/);
    assert.match(rec.messages[1].markdown, /\| Feature \| Python \| JavaScript \|/);
    assert.doesNotMatch(rec.messages[1].markdown, /Highlight start|Feedback survey/);
    assert.ok(rec.messages[3].markdown.includes('\x60\x60\x60python\nx = [i * i for i in range(3)]\nprint(x)\n\x60\x60\x60'));
    assert.equal(rec.segments.length, 4);
  } finally {
    env.cleanup();
  }
});

test('Slice 5.5: Step 0 History-Reopened Fixture - kwdzO date, [Widget omitted] placeholder, and #dsx-turn= collision guard', async () => {
  const html = [
    '<body>',
    '  <h1 class="iMqumd">AI Mode conversation: Most Iconic Video Games</h1>',
    '  <div id="aim-chrome-initial-inline-async-container">',
    '    <div class="CKgc1d" data-scope-id="turn" data-complete="true">',
    '      <div class="ilZyRc"><h2 class="iMqumd">You said: most iconic game of all time</h2><span jsname="y5v2y">most iconic game of all time</span><div class="kwdzO">20 October 2026</div></div>',
    '      <div data-subtree="aimc"><div data-container-id="main-col" jsname="KFl8ub">',
    '        <div class="n6owBd">Check <a class="SmjhRb" data-link-behavior="nocobrowse" href="/search?ibp=oshop&prds=1"><span>S25 Ultra</span><span id="pvlink-desc-1">Go to product viewer</span></a>.</div>',
    '        <div class="qsvdT" aria-label="Top Contenders Cards"></div>',
    '      </div></div>',
    '    </div>',
    '  </div>',
    '</body>'
  ].join('\n');

  const env = bootAiModeWorld('https://www.google.com/search?udm=50&ved=volatile', html);
  try {
    const rec = await globalThis.DSX.adapters.googleAiMode.captureConversation({ pollIntervalMs: 10, timeoutMs: 200, stablePolls: 2 });
    assert.match(rec.source.url, /^https:\/\/www\.google\.com\/search\?udm=50#dsx-turn=[0-9a-f]{12}$/);
    assert.ok(rec.capture.warnings.includes('Synthetic URL key (no thread ID in URL)'));
    assert.equal(rec.messages[0].timestamp, '2026-10-20T00:00:00.000Z');
    assert.match(rec.messages[1].markdown, /\[Widget omitted: Product viewer\]/);
    assert.match(rec.messages[1].markdown, /\[Widget omitted: Top Contenders Cards\]/);
    assert.ok(rec.capture.warnings.some((w) => /omitted .* interactive widget/i.test(w)));
  } finally {
    env.cleanup();
  }
});

test('Slice 5.6: Client-only redirect unwrapping (/url?q=, /goto?url=) makes 0 fetch calls, rejects javascript:, deduplicates, and feeds DSX.curate', async () => {
  let fetches = 0;
  const html = [
    '<body>',
    '  <div class="CKgc1d" data-scope-id="turn" data-complete="true">',
    '    <span jsname="y5v2y">Sources test</span>',
    '    <div data-container-id="main-col" jsname="KFl8ub">',
    '      <div class="n6owBd">Read <a href="https://www.google.com/url?q=https%3A%2F%2Frealpython.com%2Fguide%2F&sa=U">Real Python</a>, <a href="/goto?url=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ%3Fsi%3Dtrk">Video</a>, <a href="javascript:evil()">XSS</a>, and <a href="data:text/html,bad">Data</a>.</div>',
    '    </div>',
    '    <div data-container-id="rhs-col">',
    '      <a class="vIWmYe" aria-label="Duplicate Real Python" href="https://realpython.com/guide/"></a>',
    '    </div>',
    '  </div>',
    '</body>'
  ].join('\n');

  const env = bootAiModeWorld('https://www.google.com/search?udm=50&mtid=CiteThread12345', html, () => { fetches++; throw new Error('Forbidden fetch'); });
  try {
    const rec = await globalThis.DSX.adapters.googleAiMode.captureConversation({ pollIntervalMs: 10, timeoutMs: 200, stablePolls: 2 });
    assert.equal(fetches, 0);
    const sourceBullets = (rec.messages[1].markdown.split('### Sources\n')[1] || '').trim().split('\n').filter(Boolean);
    assert.equal(sourceBullets.length, 2);
    assert.doesNotMatch(rec.messages[1].markdown, /javascript:|data:text/i);

    const curated = globalThis.DSX.curate.extractLinks([rec]);
    assert.equal(curated.length, 2);
    assert.ok(curated.some((l) => l.canonicalUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
  } finally {
    env.cleanup();
  }
});

test('Slice 5.7: Streaming-stability checkpoint waits for Stop button to hide, and flags incomplete on timeout', async () => {
  const html = [
    '<body>',
    '  <div class="CKgc1d" id="t1" data-scope-id="turn">',
    '    <span jsname="y5v2y">Stream test</span>',
    '    <div data-container-id="main-col" jsname="KFl8ub"><div class="n6owBd" id="ans">Chunk 1</div></div>',
    '  </div>',
    '  <button id="stopBtn" class="uMMzHc sisB6e Mmkrwb" aria-label="Stop" data-xid="ljhwxf"></button>',
    '</body>'
  ].join('\n');

  const envOk = bootAiModeWorld('https://www.google.com/search?udm=50&mtid=SettleOk12345', html);
  try {
    setTimeout(() => {
      envOk.dom.window.document.getElementById('ans').textContent = 'Chunk 1 + Final Chunk';
      envOk.dom.window.document.getElementById('t1').setAttribute('data-complete', 'true');
      envOk.dom.window.document.getElementById('stopBtn').classList.add('Z3UdVc');
    }, 30);
    const recOk = await globalThis.DSX.adapters.googleAiMode.captureConversation({ pollIntervalMs: 15, timeoutMs: 400, stablePolls: 3 });
    assert.equal(recOk.capture.complete, true);
    assert.match(recOk.messages[1].markdown, /Final Chunk/);
  } finally {
    envOk.cleanup();
  }

  const envTimeout = bootAiModeWorld('https://www.google.com/search?udm=50&mtid=SettleTimeout12', html);
  try {
    const recTo = await globalThis.DSX.adapters.googleAiMode.captureConversation({ pollIntervalMs: 15, timeoutMs: 60, stablePolls: 3 });
    assert.equal(recTo.capture.complete, false);
    assert.ok(recTo.capture.warnings.includes('Response may be truncated (stream did not settle); refresh and retry'));
  } finally {
    envTimeout.cleanup();
  }
});

test('Slice 5.8: AbortSignal & Cancel collection stop streaming poll immediately with { code: "ABORTED" }', async () => {
  const html = '<body><div class="CKgc1d" data-scope-id="turn"><span jsname="y5v2y">Hi</span></div><button aria-label="Stop" data-xid="ljhwxf"></button></body>';
  const env = bootAiModeWorld('https://www.google.com/search?udm=50&mtid=CancelPoll12345', html);
  try {
    let stopFlag = false;
    setTimeout(() => { stopFlag = true; }, 25);
    await assert.rejects(
      globalThis.DSX.adapters.googleAiMode.captureConversation({
        pollIntervalMs: 15,
        timeoutMs: 1000,
        shouldStop: () => stopFlag
      }),
      (e) => e && e.code === 'ABORTED'
    );
  } finally {
    env.cleanup();
  }
});

test('Slice 5.9: Auth & Challenge gates throw structured { code: "AUTH" } and non-retryable { code: "CHALLENGE" }', async () => {
  const envAuth = bootAiModeWorld(
    'https://www.google.com/search?udm=50',
    '<body><a href="https://accounts.google.com/ServiceLogin?continue=https://www.google.com/search%3Fudm%3D50">Sign in</a></body>'
  );
  try {
    await assert.rejects(
      globalThis.DSX.adapters.googleAiMode.captureConversation({ pollIntervalMs: 10, timeoutMs: 50 }),
      (e) => e && e.code === 'AUTH'
    );
  } finally {
    envAuth.cleanup();
  }

  const envChallenge = bootAiModeWorld(
    'https://www.google.com/sorry/index?continue=https://www.google.com/search%3Fudm%3D50',
    '<body><form action="/sorry/index"><div id="captcha-form"></div></form></body>'
  );
  try {
    await assert.rejects(
      globalThis.DSX.adapters.googleAiMode.captureConversation({ pollIntervalMs: 10, timeoutMs: 50 }),
      (e) => e && e.code === 'CHALLENGE'
    );
  } finally {
    envChallenge.cleanup();
  }
});
