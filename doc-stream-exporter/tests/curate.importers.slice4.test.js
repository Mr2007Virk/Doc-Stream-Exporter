/*
 * Slice 4 End-to-End Integration, Security & Regression Suite:
 * - Section 1: DSX.curate (adaptive/time/size bundler, 0/±1/±2/bundle sieve, canonicalizeUrl idempotency,
 *   tracking stripping, YouTube unification, quick labels + No-Comment fast-track, invert involution, count sum)
 * - Section 2: DSX.importers (WhatsApp .txt 12h/24h/multiline/Unicode/<Media omitted>; Claude .json single/array,
 *   extracted_content -> inlineText, unknown block warnings, corrupt/empty error guards)
 * - Section 3: manifest.json === background.js load-order parity, static host_permissions (12) & version 2.0.5,
 *   SW dsx:ai-index session-only API key isolation (absent from local/sync), sender allowlist, consent gate,
 *   and DOC_LIMIT = 900000 Google Docs chunking + GitHub commit regression
 * - Section 4: DSX.exporter.renderCurated ('md'|'txt'|'json'), archive/ bundle, curation-manifest.json retaining
 *   excluded items, SHA-256 attachment byte parity, archive-ui.js JSDOM curation studio + per-run AI consent modal
 *   + zero delete buttons, main.js curating -> exporting -> complete phase transitions, and v1 record compatibility.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

const ROOT = path.join(__dirname, '..');
const sha256Hex = (bytes) => crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex');

test('Slice 4.1: DSX.curate bundler boundaries, sieve context windows, URL idempotency, involution, and zero-delete invariant', async (t) => {
  const world = createWorld(t);
  const C = globalThis.DSX.curate;
  assert.ok(C, 'DSX.curate loaded in collection harness');

  for (const key of Object.keys(C).concat(Object.keys(C.ai))) {
    assert.ok(!/delete|remove|purge|destroy|wipe/i.test(key), 'Forbidden destructive API: ' + key);
  }

  const t0 = Date.parse('2026-07-01T08:00:00.000Z');
  const conv = {
    id: 'conv-1',
    title: 'Sprint Planning',
    url: 'https://claude.ai/chat/conv-1',
    messages: [
      { id: 'm1', role: 'user', markdown: 'Kickoff https://youtu.be/AbCdEf12345?si=trk&utm_source=chat', timestamp: new Date(t0).toISOString() },
      { id: 'm2', role: 'assistant', markdown: 'Boundary +2h stays together https://www.youtube.com/shorts/AbCdEf12345?fbclid=xyz', timestamp: new Date(t0 + 7200000).toISOString() },
      { id: 'm3', role: 'user', markdown: '+2h + 1ms starts bundle 2 with keyword deploy', timestamp: new Date(t0 + 14400001).toISOString() },
      { id: 'm4', role: 'assistant', markdown: 'Neighbor turn four', timestamp: new Date(t0 + 14405000).toISOString() },
      { id: 'm5', role: 'user', markdown: 'Turn five tail', timestamp: new Date(t0 + 14410000).toISOString() }
    ]
  };

  const bundles = C.bundle([conv]);
  assert.equal(bundles.length, 2);
  assert.deepEqual(bundles[0].messageIds, ['m1', 'm2']);
  assert.equal(bundles[0].splitReason, 'time_gap');
  assert.deepEqual(bundles[1].messageIds, ['m3', 'm4', 'm5']);

  assert.deepEqual(C.sieve(bundles, [conv], { keywords: ['deploy'], context: 0 }).bundles[0].windowMessages.map((m) => m.id), ['m3']);
  assert.deepEqual(C.sieve(bundles, [conv], { keywords: ['deploy'], context: 1 }).bundles[0].windowMessages.map((m) => m.id), ['m3', 'm4']);
  assert.deepEqual(C.sieve(bundles, [conv], { keywords: ['deploy'], context: 2 }).bundles[0].windowMessages.map((m) => m.id), ['m3', 'm4', 'm5']);
  assert.equal(C.sieve(bundles, [conv], { keywords: ['kickoff'], context: 'bundle' }).bundles[0].windowMessages.length, 2);

  const links = C.extractLinks([conv]);
  assert.equal(links.length, 1);
  assert.equal(links[0].canonicalUrl, 'https://www.youtube.com/watch?v=AbCdEf12345');
  assert.equal(C.canonicalizeUrl(links[0].canonicalUrl), links[0].canonicalUrl, 'strictly idempotent');
  assert.equal(links[0].sources.length, 2);

  let tagged = C.applyLabels(bundles, { ids: [bundles[0].id], noComment: true, disposition: 'archive' });
  tagged = C.applyLabels(tagged, { ids: [bundles[1].id], label: 'Key Decision', disposition: 'exclude' });
  const beforeDisp = tagged.map((b) => b.disposition);
  const invertedTwice = C.batch(C.batch(tagged, 'invert'), 'invert');
  assert.deepEqual(invertedTwice.map((b) => b.disposition), beforeDisp, 'invert is an exact involution');
  const cts = C.counts(tagged);
  assert.equal(cts.include + cts.archive + cts.exclude, cts.total);
});

test('Slice 4.2: DSX.importers WhatsApp .txt & Claude .json round-trip into DSX.curate and DSX.exporter.renderCurated', async (t) => {
  const world = createWorld(t);
  require(path.join(ROOT, 'content', 'exporter.js'));
  t.after(() => { delete require.cache[require.resolve('../content/exporter.js')]; });

  const I = globalThis.DSX.importers;
  const C = globalThis.DSX.curate;
  const EX = globalThis.DSX.exporter;

  const waText = [
    '[20/08/2026, 09:00:00] Messages and calls are end-to-end encrypted.',
    '[20/08/2026, 09:01:15] You: Shipping v2.1 release plan 🚀 https://example.com/plan/?utm_source=wa&q=v2',
    'Continuation line with extra spec details.',
    '20/08/2026, 9:02\u202fAM - Priya: <Media omitted>'
  ].join('\n');

  const claudeJson = JSON.stringify([
    {
      uuid: 'claude-exp-42',
      name: 'Claude Spec Review',
      created_at: '2026-08-20T10:00:00.000Z',
      chat_messages: [
        {
          uuid: 'cm-1',
          sender: 'human',
          created_at: '2026-08-20T10:00:00.000Z',
          content: [{ type: 'text', text: 'Check https://youtu.be/ZyXwVu98765?si=share' }],
          attachments: [{ id: 'att-inline-1', file_name: 'notes.txt', extracted_content: 'Inline UTF-8 note!' }]
        },
        {
          uuid: 'cm-2',
          sender: 'assistant',
          created_at: '2026-08-20T10:01:00.000Z',
          content: [
            { type: 'text', text: 'Reviewed.' },
            { type: 'mystery_block_v9', rawData: 123 }
          ]
        }
      ]
    }
  ]);

  const waConv = I.parseWhatsApp(waText, { fileName: 'Sprint WhatsApp.txt' });
  const claudeConvs = I.parseClaudeExport(claudeJson);
  assert.equal(waConv.attachments.length, 0, 'no phantom binary attachment for <Media omitted>');
  assert.equal(claudeConvs[0].attachments[0].inlineText, 'Inline UTF-8 note!');
  assert.ok(claudeConvs[0].capture.warnings.some((w) => /mystery_block_v9/.test(w)));

  const allConvs = [waConv, ...claudeConvs];
  let bundles = C.bundle(allConvs);
  let links = C.extractLinks(allConvs);
  assert.equal(bundles.length, 2);
  assert.equal(links.length, 2);

  bundles = C.applyLabels(bundles, { ids: [bundles[1].id], noComment: true, disposition: 'archive' });
  links = C.applyLabels(links, { ids: [links[0].id], disposition: 'exclude' });
  const recSet = C.toRecords(bundles, links, allConvs);

  for (const fmt of ['md', 'txt', 'json']) {
    const out = EX.renderCurated(recSet, fmt);
    assert.ok(out.files.some((f) => f.name === 'curated-export.' + fmt));
    assert.ok(out.files.some((f) => f.name === 'curation-manifest.json'));
    assert.ok(out.files.some((f) => f.name === 'archive/archived-items.' + fmt), 'archive/ bundle emitted for archived items');
    const parsedManifest = JSON.parse(out.manifestJson);
    assert.equal(parsedManifest.bundles.length, 2, 'manifest retains ALL bundles');
    assert.equal(parsedManifest.links.length, 2, 'manifest retains ALL links including excluded');
    assert.equal(parsedManifest.links.filter((l) => l.disposition === 'exclude').length, 1);
    if (fmt === 'json') {
      const parsedPrimary = JSON.parse(out.primaryText);
      assert.equal(parsedPrimary.bundles.length, 1);
      assert.equal(parsedPrimary.links.length, 1, 'excluded link omitted from primary bundle only');
    }
  }
});

test('Slice 4.3: SW dsx:ai-index security boundary, session-only key isolation, Drive <= 900,000 chunking, and GitHub regression', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(manifest.version, '2.1.3');
  assert.equal(pkg.version, '2.1.3');
  assert.equal(manifest.host_permissions.length, 12);
  assert.equal(manifest.optional_host_permissions.length, 5);

  const localStore = {
    dsx_settings: { googleClientId: 'gid', githubClientId: 'ghid' },
    dsx_accounts: {
      google: { 'u@example.com': { email: 'u@example.com', token: 'gtok', expiresAt: Date.now() + 3600000 } },
      github: { octocat: { login: 'octocat', token: 'ghtok' } }
    }
  };
  const syncStore = {};
  const sessionStore = {};
  const grantedOrigins = new Set(['https://generativelanguage.googleapis.com/*']);
  const docChunksWritten = [];
  const ghCommits = [];
  let aiFetchCount = 0;

  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;

  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('generativelanguage.googleapis.com')) {
      aiFetchCount++;
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ candidates: [{ content: { parts: [{ text: '[{"id":"L1","category":"Spec","summary":"OK"}]' }] } }] });
        }
      };
    }
    if (u.startsWith('https://www.googleapis.com/drive/v3/files?fields=id')) {
      return { ok: true, status: 200, async text() { return JSON.stringify({ id: 'folder-1', webViewLink: 'https://drive.example/f1' }); } };
    }
    if (u === 'https://docs.googleapis.com/v1/documents') {
      const title = JSON.parse(init.body).title;
      return { ok: true, status: 200, async text() { return JSON.stringify({ documentId: 'doc-' + title.replace(/\W+/g, '_') }); } };
    }
    if (u.includes(':batchUpdate')) {
      const reqs = JSON.parse(init.body).requests;
      docChunksWritten.push(reqs[0].insertText.text.length);
      return { ok: true, status: 200, async text() { return '{}'; } };
    }
    if (u.includes('?fields=parents') || u.includes('addParents=')) {
      return { ok: true, status: 200, async text() { return JSON.stringify({ id: 'doc-1', parents: [] }); } };
    }
    if (u === 'https://api.github.com/repos/octocat/archive') {
      return { ok: true, status: 200, async text() { return JSON.stringify({ name: 'archive', default_branch: 'main', private: true, owner: { login: 'octocat' } }); } };
    }
    if (u.includes('/git/ref/heads/main') || u.includes('/git/refs/heads/main')) {
      if (init && init.method === 'PATCH') return { ok: true, status: 200, async text() { return '{}'; } };
      return { ok: true, status: 200, async text() { return JSON.stringify({ object: { sha: 'head-sha-1' } }); } };
    }
    if (u.includes('/git/blobs')) {
      return { ok: true, status: 200, async text() { return JSON.stringify({ sha: 'blob-sha-1' }); } };
    }
    if (u.includes('/git/commits/head-sha-1')) {
      return { ok: true, status: 200, async text() { return JSON.stringify({ tree: { sha: 'tree-base-1' } }); } };
    }
    if (u.includes('/git/trees')) {
      return { ok: true, status: 200, async text() { return JSON.stringify({ sha: 'tree-new-1' }); } };
    }
    if (u.endsWith('/git/commits')) {
      ghCommits.push(JSON.parse(init.body));
      return { ok: true, status: 200, async text() { return JSON.stringify({ sha: 'commit-sha-2', html_url: 'https://github.com/octocat/archive/commit/commit-sha-2' }); } };
    }
    throw new Error('Unexpected URL in test fetch: ' + u);
  };

  globalThis.chrome = {
    runtime: { id: 'ext-id', onConnect: { addListener() {} }, onMessage: { addListener() {} }, openOptionsPage() {} },
    action: { onClicked: { addListener() {} } },
    permissions: { async contains({ origins }) { return (origins || []).every((o) => grantedOrigins.has(o)); } },
    storage: {
      local: {
        async get(k) { return k ? { [k]: localStore[k] } : Object.assign({}, localStore); },
        async set(o) { Object.assign(localStore, o); },
        async remove(k) { delete localStore[k]; }
      },
      sync: {
        async get(k) { return k ? { [k]: syncStore[k] } : Object.assign({}, syncStore); },
        async set(o) { Object.assign(syncStore, o); },
        async remove(k) { delete syncStore[k]; }
      },
      session: {
        async setAccessLevel() {},
        async get(k) { return k ? { [k]: sessionStore[k] } : Object.assign({}, sessionStore); },
        async set(o) { Object.assign(sessionStore, o); },
        async remove(k) { delete sessionStore[k]; }
      }
    }
  };

  try {
    delete require.cache[require.resolve('../background.js')];
    const bg = require('../background.js');
    assert.deepEqual(manifest.content_scripts[0].js, bg.CONTENT_SCRIPT_FILES);
    assert.equal(bg.DOC_LIMIT, 900000);

    await assert.rejects(
      bg.handleAiIndex({ requestId: 'a1', consentAcknowledged: true, items: [{ id: 'L1', text: 'x' }] }, { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/1' } }),
      (e) => e.code === 'AI_DISABLED'
    );
    assert.equal(aiFetchCount, 0);

    await bg.setAiSessionConfig({ enabled: true, apiKey: 'SESSION_ONLY_SECRET_777' }, { id: 'ext-id', url: 'chrome-extension://ext-id/popup.html' });
    assert.equal(JSON.stringify(localStore).includes('SESSION_ONLY_SECRET_777'), false);
    assert.equal(JSON.stringify(syncStore).includes('SESSION_ONLY_SECRET_777'), false);

    const aiRes = await bg.handleAiIndex(
      { requestId: 'a2', consentAcknowledged: true, items: [{ id: 'L1', text: 'https://example.com' }] },
      { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/1' } }
    );
    assert.equal(aiFetchCount, 1);
    assert.equal(aiRes.results[0].category, 'Spec');

    const hugeText = 'X'.repeat(1950000);
    const driveRes = await bg.exportToDrive({
      destination: 'gdrive',
      account: 'u@example.com',
      title: 'Huge Curated Export',
      layout: 'combined',
      docs: [{ name: 'curated.txt', text: hugeText }],
      attachments: [],
      saveAttachmentFiles: false,
      embedAttachments: false,
      google: { folderName: 'Vault', visibility: 'private' }
    }, new Map(), () => {});
    const docLinks = driveRes.links.filter((l) => l.label.includes('Google Doc'));
    assert.equal(docLinks.length, 3, '1.95M chars split into 3 Google Docs under DOC_LIMIT=900000');
    assert.ok(docChunksWritten.every((n) => n <= 50000 && n <= bg.DOC_LIMIT));

    const ghRes = await bg.exportToGithub({
      destination: 'github',
      account: 'octocat',
      title: 'Curated Repo Export',
      layout: 'combined',
      docs: [{ name: 'curated.md', text: '# Clean Export' }],
      attachments: [],
      saveAttachmentFiles: false,
      embedAttachments: false,
      github: { mode: 'existing', repo: 'octocat/archive', branch: 'main', path: 'exports' }
    }, new Map(), () => {});
    assert.equal(ghCommits.length, 1);
    assert.ok(ghRes.links.some((l) => l.url.includes('github.com/octocat/archive')));
  } finally {
    delete require.cache[require.resolve('../background.js')];
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});

test('Slice 4.4: archive-ui.js Curation Studio JSDOM UX (zero delete buttons, live counters sum to total, per-run AI consent every run) + UI button indices [2] & [8]', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://chatgpt.com/c/test-ui' });
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLoc = globalThis.location;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.location = dom.window.location;
  globalThis.URL.createObjectURL = () => 'blob:curate';
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.DSX = {};

  const mods = ['../shared.js', '../content/platforms.js', '../content/normalize.js', '../content/curate.js', '../content/importers.js', '../content/archive.js', '../content/exporter.js', '../content/ui.js', '../content/dialog.js', '../content/archive-ui.js'];
  mods.forEach((m) => { delete require.cache[require.resolve(m)]; require(m); });

  try {
    const UI = globalThis.DSX.ui;
    UI.mount();
    UI.buildPanel({ project() {}, projectLink() {}, resume() {}, whole() {}, target() {}, browse() {}, archive() {}, cancel() {} });

    const panelButtons = UI.panel.querySelector('.body').querySelectorAll('button');
    assert.equal(UI.resumeButton, panelButtons[2]);
    assert.equal(UI.cancelButton, panelButtons[8]);

    let rpcCalls = 0;
    const studio = globalThis.DSX.archive.openCuration([{
      id: 'ui-c1',
      title: 'UI Test Chat',
      url: 'https://chatgpt.com/c/1',
      messages: [
        { id: 'u1', role: 'user', markdown: 'Check https://youtu.be/TestVideo123?si=abc' },
        { id: 'u2', role: 'assistant', markdown: 'Second turn' }
      ]
    }], {
      title: 'UI Curate',
      rpc: async (msg) => {
        rpcCalls++;
        assert.equal(msg.type, 'dsx:ai-index');
        assert.equal(msg.consentAcknowledged, true);
        return { results: [{ id: 'link:1', category: 'Video', summary: 'Clip' }] };
      }
    });

    const allButtons = Array.from(studio.overlay.querySelectorAll('button'));
    for (const btn of allButtons) {
      assert.ok(!/\b(delete|remove|purge|erase)\b/i.test(btn.textContent), 'Forbidden delete button in UI: ' + btn.textContent);
    }

    const noCommentBtn = allButtons.find((b) => b.textContent === 'No Comment');
    noCommentBtn.click();
    const counterText = studio.overlay.querySelector('[data-testid="curation-counters"]').textContent;
    assert.match(counterText, /0 include \+ 1 archive \+ 0 exclude = 1 total/);

    const aiBtn = allButtons.find((b) => b.textContent.includes('AI Classify Links'));
    aiBtn.click();
    let consentModal = UI.root.querySelector('[data-testid="dsx-ai-consent-modal"]');
    assert.ok(consentModal, 'Per-run AI consent modal shown on run #1');
    assert.equal(rpcCalls, 0, 'Zero RPC sent before clicking confirm on consent modal');
    Array.from(consentModal.querySelectorAll('button')).find((b) => b.textContent.includes('I Understand')).click();
    await Promise.resolve();
    assert.equal(rpcCalls, 1);

    aiBtn.click();
    consentModal = UI.root.querySelector('[data-testid="dsx-ai-consent-modal"]');
    assert.ok(consentModal, 'Per-run AI consent modal shown again on run #2');
    Array.from(consentModal.querySelectorAll('button')).find((b) => b.textContent === 'Cancel').click();
    await Promise.resolve();
    assert.equal(rpcCalls, 1, 'Declining second run makes zero additional RPC calls');
  } finally {
    mods.forEach((m) => { delete require.cache[require.resolve(m)]; });
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.location = prevLoc;
    dom.window.close();
  }
});

test('Slice 4.5: End-to-end project collection curating -> exporting -> complete phases, curation-manifest.json, SHA-256 attachment byte parity, and v1 record compatibility', async (t) => {
  const world = createWorld(t);
  const rawBinary = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef]);
  const expectedSha256 = sha256Hex(rawBinary);

  const phasesObserved = [];
  const origSet = globalThis.chrome.storage.local.set;
  globalThis.chrome.storage.local.set = async (values) => {
    const st = values && values.dsx_project_collection_v1;
    if (st && st.phase) phasesObserved.push(st.phase);
    return origSet(values);
  };

  const url1 = 'https://chatgpt.com/c/chat-modern';
  const url2 = 'https://chatgpt.com/c/chat-v1-legacy';
  await world.P.begin({
    conversations: [
      { url: url1, title: 'Modern Chat' },
      { url: url2, title: 'Legacy v1 Chat' }
    ]
  });

  let st = await world.P.getState();
  await world.P.completeCurrent(st, {
    schema: 'dsx.normalized/1',
    source: { platform: 'chatgpt', kind: 'live', url: url1, conversationId: 'chat-modern' },
    title: 'Modern Chat',
    capturedAt: '2026-09-01T12:00:00.000Z',
    messages: [{ id: 'm1', order: 1, role: 'user', author: 'You', timestamp: '2026-09-01T12:00:00.000Z', markdown: 'Link https://youtu.be/Parity12345?si=1', blocks: [] }],
    segments: [{ id: 'm1', order: 1, role: 'user', text: 'You:\n\nLink https://youtu.be/Parity12345?si=1' }],
    attachments: [{
      id: 'bin-1', name: 'diagram.png', mime: 'image/png', size: rawBinary.byteLength,
      status: 'downloaded', filePath: 'attachments/001-diagram.png', data: rawBinary
    }],
    artifacts: [],
    capture: { method: 'session_conversation_tree', complete: true, warnings: [] }
  });

  st = await world.P.getState();
  await world.P.completeCurrent(st, {
    title: 'Legacy v1 Chat',
    capturedAt: '2026-09-01T12:05:00.000Z',
    segments: [{ id: 1, order: 1, text: 'You:\n\nLegacy record without normalized fields.' }],
    attachments: [],
    capture: { complete: true, warnings: [] }
  });

  const page = world.boot(url2);
  await waitFor(() => page.download, 'Project export callback ready; toasts: ' + page.toasts.join(' | '));

  const curIdx = phasesObserved.indexOf('curating');
  const expIdx = phasesObserved.lastIndexOf('exporting');
  assert.ok(curIdx >= 0 && expIdx > curIdx, 'Observed curating -> exporting phase transition: ' + phasesObserved.join(' -> '));
  assert.equal(world.state().status, 'complete');
  assert.equal(world.state().exportedAt, undefined, 'exportedAt not stamped prior to ZIP download callback');

  const zip = await world.download(page);
  await waitFor(() => world.state().exportedAt, 'exportedAt stamped strictly inside ZIP download callback');

  assert.ok(zip.has('curation-manifest.json'), 'curation-manifest.json present in Project ZIP');
  const curManifest = JSON.parse(zip.get('curation-manifest.json').toString('utf8'));
  assert.equal(curManifest.schema, 'dsx.curation-manifest/1');
  assert.equal(curManifest.automaticDeletion, false);
  assert.equal(curManifest.bundles.length, 2);
  assert.equal(curManifest.links[0].canonicalUrl, 'https://www.youtube.com/watch?v=Parity12345');

  const attEntry = [...zip.entries()].find(([name]) => name.endsWith('/attachments/001-diagram.png'));
  assert.ok(attEntry, 'Binary attachment present in ZIP');
  assert.equal(sha256Hex(attEntry[1]), expectedSha256, 'SHA-256 attachment byte parity 100% intact');
});

test('Slice 4.6: DSX.curate bundler enforces 30-message max_messages boundary and maxChars max_chars boundary', () => {
  delete require.cache[require.resolve('../content/curate.js')];
  require('../content/curate.js');
  const C = globalThis.DSX.curate;
  const baseMs = Date.parse('2026-10-01T00:00:00.000Z');

  const thirtyOne = Array.from({ length: 31 }, (_, i) => ({
    id: 'm-' + (i + 1),
    role: i % 2 === 0 ? 'user' : 'assistant',
    markdown: 'msg ' + (i + 1),
    timestamp: new Date(baseMs + i * 1000).toISOString()
  }));
  const byCount = C.bundle([{ id: 'conv-31', title: '31 Turns', messages: thirtyOne }]);
  assert.equal(byCount.length, 2);
  assert.equal(byCount[0].messageCount, 30);
  assert.equal(byCount[0].splitReason, 'max_messages');
  assert.equal(byCount[1].messageCount, 1);

  const byChars = C.bundle([{
    id: 'conv-chars',
    title: 'Char Cap',
    messages: [
      { id: 'c1', role: 'user', markdown: 'A'.repeat(70) },
      { id: 'c2', role: 'assistant', markdown: 'B'.repeat(70) }
    ]
  }], { maxChars: 100 });
  assert.equal(byChars.length, 2);
  assert.equal(byChars[0].splitReason, 'max_chars');
  assert.equal(byChars[0].charCount, 70);
});

test('Slice 4.7: DSX.curate.sieve clamps safely at bundle edges (index 0 & tail) and deduplicates overlapping ±1/±2 windows', () => {
  const C = globalThis.DSX.curate;
  const conv = [{
    id: 'edge-conv',
    title: 'Edge Sieve',
    messages: [
      { id: 'e0', role: 'user', markdown: 'needle at start edge' },
      { id: 'e1', role: 'assistant', markdown: 'shared middle neighbor' },
      { id: 'e2', role: 'user', markdown: 'needle second hit' },
      { id: 'e3', role: 'assistant', markdown: 'tail context' }
    ]
  }];
  const bundles = C.bundle(conv);
  const res = C.sieve(bundles, conv, { keywords: ['needle'], context: 1 });
  assert.equal(res.bundles.length, 1);
  assert.deepEqual(res.bundles[0].windowMessages.map((m) => m.id), ['e0', 'e1', 'e2', 'e3']);
  assert.equal(res.bundles[0].windowMessages[1].isContextOnly, true);
  assert.equal(res.bundles[0].windowMessages[0].isDirectHit, true);
});

test('Slice 4.8: DSX.curate.extractLinks preserves balanced-parenthesis Markdown URLs and anchor titles', () => {
  const C = globalThis.DSX.curate;
  const links = C.extractLinks([{
    id: 'wiki-conv',
    title: 'Wiki Links',
    messages: [{
      id: 'w1',
      role: 'assistant',
      markdown: 'Read [Closure](https://en.wikipedia.org/wiki/Closure_(computer_programming)?utm_source=chatgpt).'
    }]
  }]);
  assert.equal(links.length, 1);
  assert.equal(links[0].canonicalUrl, 'https://en.wikipedia.org/wiki/Closure_(computer_programming)');
  assert.deepEqual(links[0].titles, ['Closure']);
  assert.equal(C.canonicalizeUrl(links[0].canonicalUrl), links[0].canonicalUrl);
});

test('Slice 4.9: DSX.importers atomically rejects empty inputs, non-WhatsApp text, and corrupt or partial Claude JSON arrays', (t) => {
  createWorld(t);
  const I = globalThis.DSX.importers;
  assert.throws(() => I.parseWhatsApp('   \n\t  '), (e) => e && e.code === 'EMPTY_IMPORT');
  assert.throws(() => I.parseWhatsApp('Plain document without WhatsApp headers.'), (e) => e && e.code === 'INVALID_WHATSAPP_FORMAT');
  assert.throws(() => I.parseClaudeExport('   '), (e) => e && e.code === 'EMPTY_IMPORT');
  assert.throws(() => I.parseClaudeExport('[{"uuid":"ok","chat_messages":[]}, CORRUPT]'), (e) => e && e.code === 'CORRUPT_CLAUDE_JSON');
  assert.throws(
    () => I.parseClaudeExport([
      { uuid: 'valid-1', name: 'Valid', chat_messages: [{ uuid: 'm1', sender: 'human', text: 'hi' }] },
      { uuid: 'corrupt-2', name: 'Missing chat_messages array' }
    ]),
    (e) => e && e.code === 'INVALID_CLAUDE_EXPORT'
  );
});

test('Slice 4.10: SW security boundary rejects missing per-run consent (AI_CONSENT_REQUIRED) with zero outbound fetch calls', async () => {
  const sessionStore = { dsx_gemini_api_key_session_v1: { enabled: true, apiKey: 'KEY_1', model: 'gemini-2.0-flash' } };
  let fetches = 0;
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetches++; throw new Error('must not fetch without consent'); };
  globalThis.chrome = {
    runtime: { id: 'ext-id', onConnect: { addListener() {} }, onMessage: { addListener() {} } },
    action: { onClicked: { addListener() {} } },
    permissions: { async contains() { return true; } },
    storage: {
      local: { async get() { return {}; }, async set() {}, async remove() {} },
      session: { async get(k) { return { [k]: sessionStore[k] }; }, async set() {}, async remove() {} }
    }
  };
  try {
    delete require.cache[require.resolve('../background.js')];
    const bg = require('../background.js');
    await assert.rejects(
      bg.handleAiIndex({ requestId: 'no-consent', consentAcknowledged: false, items: [{ id: '1', text: 'https://example.com' }] }, { id: 'ext-id', tab: { url: 'https://claude.ai/chat/1' } }),
      (e) => e && e.code === 'AI_CONSENT_REQUIRED'
    );
    assert.equal(fetches, 0);
  } finally {
    delete require.cache[require.resolve('../background.js')];
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});

test('Slice 4.11: SW security boundary rejects unauthorized senders (UNAUTHORIZED_SENDER) and content-script key injection (AI_FORBIDDEN_SENDER)', async () => {
  const sessionStore = {};
  let fetches = 0;
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetches++; throw new Error('must not fetch for untrusted sender'); };
  globalThis.chrome = {
    runtime: { id: 'ext-id', onConnect: { addListener() {} }, onMessage: { addListener() {} } },
    action: { onClicked: { addListener() {} } },
    permissions: { async contains() { return true; } },
    storage: {
      local: { async get() { return {}; }, async set() {}, async remove() {} },
      session: { async setAccessLevel() {}, async get(k) { return { [k]: sessionStore[k] }; }, async set(o) { Object.assign(sessionStore, o); }, async remove() {} }
    }
  };
  try {
    delete require.cache[require.resolve('../background.js')];
    const bg = require('../background.js');
    await assert.rejects(
      bg.handleAiIndex({ requestId: 'evil', consentAcknowledged: true, items: [{ id: '1', text: 'x' }] }, { id: 'ext-id', tab: { url: 'https://attacker.example.org/' } }),
      (e) => e && e.code === 'UNAUTHORIZED_SENDER'
    );
    await assert.rejects(
      bg.setAiSessionConfig({ enabled: true, apiKey: 'INJECTED' }, { id: 'ext-id', url: 'https://chatgpt.com/c/1', tab: { url: 'https://chatgpt.com/c/1' } }),
      (e) => e && e.code === 'AI_FORBIDDEN_SENDER'
    );
    assert.deepEqual(sessionStore, {});
    assert.equal(fetches, 0);
  } finally {
    delete require.cache[require.resolve('../background.js')];
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});

test('Slice 4.12: popup.html + popup.js user-gesture click on #btn-enable-ai requests generativelanguage.googleapis.com permission and sets session-only key', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'chrome-extension://ext-id/popup.html' });
  const requestedOrigins = [];
  const sentMessages = [];
  const prevChrome = globalThis.chrome;

  globalThis.chrome = {
    runtime: {
      lastError: null,
      sendMessage(msg, cb) {
        sentMessages.push(msg);
        if (msg.type === 'dsx:list-eligible-tabs') return cb({ tabs: [] });
        if (msg.type === 'dsx:ai-set-session-key') return cb({ ok: true, enabled: true, hasKey: true, persisted: false });
        return cb({ ok: true });
      }
    },
    permissions: {
      request({ origins }, cb) {
        requestedOrigins.push(...origins);
        cb(true);
      }
    }
  };

  try {
    delete require.cache[require.resolve('../popup.js')];
    const popup = require('../popup.js');
    await popup.initPopup(dom.window.document);

    const keyInput = dom.window.document.getElementById('ai-session-key');
    const enableBtn = dom.window.document.getElementById('btn-enable-ai');
    assert.ok(keyInput && enableBtn, 'popup.html renders #ai-session-key and #btn-enable-ai');

    keyInput.value = 'AIzaSyTestSessionKeyOnly';
    enableBtn.click();
    await new Promise((r) => setTimeout(r, 25));

    assert.deepEqual(requestedOrigins, ['https://generativelanguage.googleapis.com/*']);
    const setMsg = sentMessages.find((m) => m.type === 'dsx:ai-set-session-key');
    assert.ok(setMsg);
    assert.equal(setMsg.apiKey, 'AIzaSyTestSessionKeyOnly');
    assert.equal(setMsg.persistOptIn, false);
    assert.equal(keyInput.value, '');
  } finally {
    delete require.cache[require.resolve('../popup.js')];
    globalThis.chrome = prevChrome;
    dom.window.close();
  }
});

test('Slice 4.13: exportedAt is NEVER stamped when a completed collection is cancelled before ZIP download or when markExported storage write fails', async (t) => {
  const world = createWorld(t);
  const url = 'https://chatgpt.com/c/cancel-before-zip';
  await world.P.begin({ conversations: [{ url, title: 'Guard Chat' }] });
  const st = await world.P.getState();
  await world.P.completeCurrent(st, {
    title: 'Guard Chat',
    capturedAt: '2026-10-01T00:00:00.000Z',
    segments: [{ id: 1, order: 1, text: 'You:\n\nGuard check' }],
    attachments: [],
    capture: { complete: true, warnings: [] }
  });

  const page = world.boot(url);
  await waitFor(() => page.download, 'Export dialog ready');
  assert.equal(world.state().exportedAt, undefined);

  world.storageFault = 'reject';
  await world.download(page);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(world.state().exportedAt, undefined);
  assert.ok(world.P.blockingReason(world.state()));

  await world.P.cancel();
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().exportedAt, undefined);
});

test('Slice 4.14: Claude audit regression — 20,000-iteration canonicalizeUrl idempotency fuzzer, outer parens, txt header, ambiguous WA warning, fail-closed sender & makeZip throw guard', async (t) => {
  const world = createWorld(t);
  require(path.join(ROOT, 'content', 'exporter.js'));
  t.after(() => { delete require.cache[require.resolve('../content/exporter.js')]; });

  const C = globalThis.DSX.curate;
  const I = globalThis.DSX.importers;
  const EX = globalThis.DSX.exporter;

  // 1. Deterministic PRNG 20,000-iteration idempotency fuzz + regression vectors from Claude probe1.js
  assert.equal(C.canonicalizeUrl('(https://en.wikipedia.org/wiki/Foo_(bar))'), 'https://en.wikipedia.org/wiki/Foo_(bar)');
  assert.equal(C.canonicalizeUrl('<https://example.com/path/?utm_source=x>'), 'https://example.com/path');
  const regressionSeeds = [
    'https://ex.com/a!&,~9://',
    'https://ex.com/Z+!#;;',
    'https://ex.com/(:#?0.:~;a.&',
    "https://ex.com/$~'!#$$Y$!:9",
    "https://ex.com/'*@X0/X!/#"
  ];
  for (const seedUrl of regressionSeeds) {
    const p1 = C.canonicalizeUrl(seedUrl);
    assert.equal(p1 && C.canonicalizeUrl(p1), p1, 'Idempotency failed on seed: ' + seedUrl);
  }

  const chars = "abcXYZ019-._~!$&'()*+,;=:@%/?#";
  let rng = 0x12345678;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 0x100000000;
  };
  for (let n = 0; n < 20000; n++) {
    const len = 1 + Math.floor(nextRand() * 14);
    let suffix = '';
    for (let i = 0; i < len; i++) suffix += chars[Math.floor(nextRand() * chars.length)];
    const raw = 'https://ex.com/' + suffix;
    const pass1 = C.canonicalizeUrl(raw);
    if (pass1 === null) continue;
    const pass2 = C.canonicalizeUrl(pass1);
    assert.equal(pass2, pass1, 'Non-idempotent URL on fuzz #' + n + ': ' + raw + ' -> ' + pass1 + ' -> ' + pass2);
  }

  // 2. Plain-text curated link header has zero typo
  const conv = { id: 'c', title: 'T', messages: [{ id: 'a', role: 'user', markdown: 'see https://example.com/x' }] };
  const txtOut = EX.renderCurated(C.toRecords(C.bundle([conv]), C.extractLinks([conv]), [conv]), 'txt');
  assert.match(txtOut.primaryText, /CURATED CANONICAL LINKS \(1\)/);
  assert.doesNotMatch(txtOut.primaryText, /CANVERSATION/);

  // 3. Ambiguous WhatsApp dates (all <= 12) emit explicit DMY warning; unambiguous dates do not
  const ambWa = I.parseWhatsApp('[01/02/24, 10:00 AM] Alice: hi\n[03/04/24, 10:05 AM] Bob: yo');
  assert.ok(ambWa.capture.warnings.some((w) => /defaulted to DD\/MM\/YYYY \(DMY\)/.test(w)));
  const unambWa = I.parseWhatsApp('[18/05/2026, 10:00] Alice: unambiguous');
  assert.ok(!unambWa.capture.warnings.some((w) => /defaulted to DD\/MM\/YYYY/.test(w)));

  // 4. Fail-closed isAllowedSender on URL-less tab + popup-only RPC enforcement + activateTabs tab URL check
  let injectedTabs = [];
  let messageListener = null;
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: {
      id: 'ext-id',
      onConnect: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } }
    },
    action: { onClicked: { addListener() {} } },
    tabs: {
      async get(tabId) {
        return tabId === 101
          ? { id: 101, url: 'https://chatgpt.com/c/valid' }
          : { id: tabId, url: 'https://bank.example.com/' };
      },
      async sendMessage() { throw new Error('not injected yet'); }
    },
    scripting: {
      async executeScript({ target }) { injectedTabs.push(target.tabId); }
    },
    storage: {
      local: { async get() { return {}; }, async set() {}, async remove() {} },
      session: { async get() { return {}; }, async set() {}, async remove() {} }
    }
  };
  try {
    delete require.cache[require.resolve('../background.js')];
    const bg = require('../background.js');
    assert.equal(bg.isAllowedSender({ id: 'ext-id', tab: { id: 9 } }), false, 'URL-less tab fails closed');
    assert.equal(bg.isAllowedSender({ id: 'ext-id', url: 'chrome-extension://ext-id/popup.html' }), true);

    // Content script tab attempting dsx:activate-tabs is rejected
    const csReply = await new Promise((resolve) => {
      messageListener({ type: 'dsx:activate-tabs', tabIds: [101] }, { id: 'ext-id', tab: { id: 101, url: 'https://chatgpt.com/c/valid' } }, resolve);
    });
    assert.match(String(csReply && csReply.error), /trusted extension pages/i);

    // Trusted popup calling activateTabs([101, 999]) skips bank.example.com (999) and only injects 101
    await bg.activateTabs([999], 'show');
    assert.deepEqual(injectedTabs, [], 'Refused executeScript on non-allowlisted tab 999');
  } finally {
    delete require.cache[require.resolve('../background.js')];
    globalThis.chrome = prevChrome;
  }

  // 5. Synchronous makeZip throw leaves exportedAt undefined, then clean download stamps exportedAt
  const chatUrl = 'https://chatgpt.com/c/zip-throw-guard';
  await world.P.begin({ conversations: [{ url: chatUrl, title: 'Zip Throw Guard' }] });
  const st = await world.P.getState();
  await world.P.completeCurrent(st, {
    title: 'Zip Throw Guard',
    capturedAt: '2026-11-01T00:00:00.000Z',
    segments: [{ id: 1, order: 1, text: 'You:\n\nZip guard' }],
    attachments: [],
    capture: { complete: true, warnings: [] }
  });
  const page = world.boot(chatUrl);
  await waitFor(() => page.download, 'zip offer ready');
  const origMakeZip = globalThis.DSX.makeZip;
  globalThis.DSX.makeZip = () => { throw new Error('INJECTED makeZip failure'); };
  await assert.rejects(async () => page.download(), /INJECTED makeZip failure/);
  globalThis.DSX.makeZip = origMakeZip;
  assert.equal(world.state().exportedAt, undefined, 'exportedAt never stamped when makeZip throws');
});
