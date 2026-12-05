const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

test('Cross-check polish: Project-page cards strip avatar initials & preview lines, and completeCurrent promotes authoritative scan title', async (t) => {
  const dom = new JSDOM(`
    <main>
      <a href="/g/g-p-demo/c/chat-1">JS\nExtension Activation Design\nkeep on correcting and working\nDec 4</a>
    </main>
  `, { url: 'https://chatgpt.com/g/g-p-demo/project' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.getComputedStyle = dom.window.getComputedStyle;
  global.DSX = {};
  ['../shared.js', '../content/scanner.js', '../content/adapters.js', '../content/project.js'].forEach((m) => {
    delete require.cache[require.resolve(m)];
    require(m);
  });

  const disc = await global.DSX.project.discoverProjectPage();
  const pageSec = disc.sections.find((s) => s.name === 'Project Link View');
  assert.equal(pageSec.conversations[0].title, 'Extension Activation Design');
  dom.window.close();

  const world = createWorld(t);
  const url = 'https://chatgpt.com/g/g-p-demo/c/chat-1';
  await world.P.begin({ conversations: [{ url, title: 'JS Noisy Card Title snippet' }] });
  const st = await world.P.getState();
  await world.P.completeCurrent(st, {
    title: 'Extension Activation Design',
    capturedAt: '2026-12-04T16:28:00.000Z',
    segments: [{ id: 1, order: 1, role: 'user', text: 'You:\n\ni have done that. My goal is 100% byte-identical archive parity.' }],
    attachments: [],
    capture: { complete: true, method: 'session_conversation_tree', warnings: [] }
  });

  const page = world.boot(url);
  await waitFor(() => page.download, 'ZIP ready');
  const zip = await world.download(page);
  assert.ok([...zip.keys()].some((k) => k.startsWith('conversations/001-Extension Activation Design/')), 'folder must use clean title');
  const manifest = JSON.parse(Buffer.from(zip.get('project-manifest.json')).toString('utf8'));
  assert.match(manifest.captureMethod, /Zero-cost browser-session conversation tree/);

  const pk = JSON.parse(Buffer.from(zip.get('personal-knowledge-archive.json')).toString('utf8'));
  assert.ok(!pk.items.some((i) => /^i have done that/i.test(i.statement)), 'short status acks must be filtered');
  assert.ok(pk.items.some((i) => /100% byte-identical archive parity/.test(i.statement)), 'real goals must be kept');
});

test('Cross-check polish: ChatGPT attachment downloader falls back to ?inline=true or /content when ?inline=false returns HTTP 415', async () => {
  const calls = [];
  global.location = new URL('https://chatgpt.com/g/g-p-demo/c/12345678-1234-1234-1234-123456789abc');
  global.document = { cookie: 'oai-did=dev-1', body: { querySelectorAll: () => [] } };
  global.fetch = async (url) => {
    calls.push(String(url));
    if (url === '/api/auth/session') return { ok: true, status: 200, headers: new Map(), json: async () => ({ accessToken: 'tok' }) };
    if (String(url).includes('inline=false')) return { ok: false, status: 415, headers: new Map() };
    if (String(url).includes('inline=true')) {
      return {
        ok: true, status: 200,
        headers: { get: () => 'application/javascript' },
        arrayBuffer: async () => new TextEncoder().encode('console.log("ok");').buffer
      };
    }
    throw new Error('Unexpected URL: ' + url);
  };
  global.DSX = {};
  delete require.cache[require.resolve('../shared.js')];
  delete require.cache[require.resolve('../content/adapters.js')];
  require('../shared.js');
  const adapters = require('../content/adapters.js');

  const dl = await adapters.adapters.chatgpt.download({ id: 'file-js-1', source: 'upload' });
  assert.equal(new TextDecoder().decode(dl.bytes), 'console.log("ok");');
  assert.ok(calls.some((u) => u.includes('inline=false')) && calls.some((u) => u.includes('inline=true')));
});
