const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function loadRuntimeStack(href = 'https://claude.ai/chat/conv-synth-001') {
  const files = [
    'shared.js',
    'content/platforms.js',
    'content/normalize.js',
    'content/scanner.js',
    'content/adapters.js',
    'content/main.js'
  ];
  files.forEach((f) => delete require.cache[path.join(ROOT, f)]);
  delete globalThis.DSX;
  delete globalThis.__dsxInstalled;

  const dom = new JSDOM('<!doctype html><html><head><title>Synthetic Thread - Claude</title></head><body><main></main></body></html>', { url: href });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.location = dom.window.location;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.Node = dom.window.Node;
  globalThis.Element = dom.window.Element;
  globalThis.HTMLElement = dom.window.HTMLElement;

  require(path.join(ROOT, 'shared.js'));
  require(path.join(ROOT, 'content/platforms.js'));
  require(path.join(ROOT, 'content/normalize.js'));
  require(path.join(ROOT, 'content/scanner.js'));
  require(path.join(ROOT, 'content/adapters.js'));

  globalThis.DSX.ui = {
    mount() {},
    buildPanel() {},
    progress() { return { update() {}, close() {} }; },
    openExport() {},
    toast() {},
    setResumeEnabled() {},
    setCancelEnabled() {}
  };
  require(path.join(ROOT, 'content/main.js'));

  return { dom, DSX: globalThis.DSX };
}

test('Contract 1 & 8: manifest.json and background.js load content/normalize.js strictly between content/platforms.js and content/adapters.js with static host_permissions untouched', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const jsOrder = manifest.content_scripts[0].js;
  const idxPlatforms = jsOrder.indexOf('content/platforms.js');
  const idxNormalize = jsOrder.indexOf('content/normalize.js');
  const idxAdapters = jsOrder.indexOf('content/adapters.js');

  assert.ok(idxPlatforms >= 0, 'content/platforms.js present in manifest.json');
  assert.ok(idxNormalize > idxPlatforms, 'content/normalize.js loads after content/platforms.js in manifest.json');
  assert.ok(idxAdapters > idxNormalize, 'content/adapters.js loads after content/normalize.js in manifest.json');

  assert.deepEqual(manifest.host_permissions, [
    'https://chatgpt.com/*',
    'https://chat.openai.com/*',
    'https://gemini.google.com/*',
    'https://*.oaiusercontent.com/*',
    'https://*.googleusercontent.com/*',
    'https://*.blob.core.windows.net/*',
    'https://accounts.google.com/*',
    'https://oauth2.googleapis.com/*',
    'https://www.googleapis.com/*',
    'https://docs.googleapis.com/*',
    'https://github.com/*',
    'https://api.github.com/*'
  ]);
  assert.deepEqual(manifest.optional_host_permissions, ['https://claude.ai/*', 'https://share.gemini.google/*', 'https://vertexaisearch.cloud.google.com/*', 'https://generativelanguage.googleapis.com/*', 'https://www.google.com/*']);

  globalThis.chrome = {
    storage: { local: { async get() { return {}; }, async set() {} } },
    runtime: { id: 'ext-synth', onConnect: { addListener() {} }, onMessage: { addListener() {} } },
    action: { onClicked: { addListener() {} } }
  };
  delete require.cache[path.join(ROOT, 'background.js')];
  const bg = require(path.join(ROOT, 'background.js'));
  const bgOrder = bg.CONTENT_SCRIPT_FILES;
  assert.deepEqual(bgOrder, jsOrder, 'background.js CONTENT_SCRIPT_FILES matches manifest.json content_scripts[0].js byte-for-byte');
});

test('Contract 1: DSX.normalize.conversation emits dsx.normalized/1 schema and preserves legacy segments[] bridge', () => {
  const { dom, DSX } = loadRuntimeStack('https://gemini.google.com/u/2/app/gem-conv-42');
  try {
    const out = DSX.normalize.conversation({
      title: 'Multi-Account Gemini Architecture',
      createdAt: '2026-03-01T10:00:00.000Z',
      updatedAt: '2026-03-01T10:15:00.000Z',
      segments: [
        { id: 'm1', messageId: 'm1', order: 1, role: 'user', timestamp: '2026-03-01T10:01:00.000Z', text: 'You:\n\nExplain dsx.normalized/1' },
        { id: 'm2', messageId: 'm2', order: 2, role: 'assistant', timestamp: '2026-03-01T10:02:00.000Z', text: 'Gemini:\n\nHere is the schema contract.' }
      ],
      attachments: [
        { id: 'att-1', name: 'notes.txt', mime: 'text/plain', inlineText: 'verbatim text body', messageId: 'm1' }
      ],
      artifacts: [
        { id: 'art-1', title: 'Schema Spec', type: 'text/markdown', language: 'markdown', version: 1, versionCount: 1, content: '# Spec', messageId: 'm2' }
      ],
      capture: { method: 'dom', complete: true, warnings: [] }
    }, {
      url: 'https://gemini.google.com/u/2/app/gem-conv-42'
    });

    assert.equal(out.schema, 'dsx.normalized/1');
    assert.deepEqual(out.source, {
      platform: 'gemini',
      kind: 'live',
      url: 'https://gemini.google.com/u/2/app/gem-conv-42',
      conversationId: 'gem-conv-42',
      accountIndex: 2
    });
    assert.equal(out.messages.length, 2);
    assert.equal(out.messages[0].role, 'user');
    assert.equal(out.messages[0].markdown, 'Explain dsx.normalized/1');
    assert.deepEqual(out.messages[0].attachmentIds, ['att-1']);
    assert.deepEqual(out.messages[1].artifactIds, ['art-1']);
    assert.equal(out.attachments[0].inlineText, 'verbatim text body');
    assert.equal(out.artifacts[0].id, 'art-1');
    assert.equal(out.artifacts[0].artifact_id, 'art-1');
    assert.equal(out.capture.method, 'dom');
    assert.equal(out.capture.adapterVersion, '2.1.0');
    assert.equal(out.segments.length, 2);
    assert.ok(DSX.buildBody({ title: out.title, sourceUrl: out.source.url, segments: out.segments }).includes('Explain dsx.normalized/1'));
  } finally {
    dom.window.close();
  }
});

test('Contract 2: mapClaudeConversation golden synthetic fixture walks active leaf, counts sibling branches, preserves verbatim diffs, artifacts v1/v2, widgets, Claude Docs, files_v2, assets, extracted_content, and unknown blocks', () => {
  const { dom, DSX } = loadRuntimeStack('https://claude.ai/chat/conv-golden-01');
  try {
    const verbatimDiff = '```diff\n--- a/app.js\n+++ b/app.js\n@@ -1,3 +1,3 @@\n-const a = 1 === 2;\n+const a = 1 === 1;\n```';
    const fixture = {
      uuid: 'conv-golden-01',
      name: 'Claude Verbatim & Artifacts Golden Fixture',
      created_at: '2026-04-01T08:00:00.000Z',
      updated_at: '2026-04-01T08:30:00.000Z',
      current_leaf_message_uuid: 'msg-4-active',
      chat_messages: [
        {
          uuid: 'msg-1-user',
          parent_message_uuid: '00000000-0000-4000-8000-000000000000',
          sender: 'human',
          created_at: '2026-04-01T08:01:00.000Z',
          content: [
            { type: 'text', text: 'Review my pasted prompt and diff:\n' + verbatimDiff }
          ],
          attachments: [
            {
              id: 'pasted-001',
              file_name: 'pasted_prompt.txt',
              file_type: 'text/plain',
              file_size: 46,
              extracted_content: 'FULL VERBATIM PASTED INPUT (NOT STUBBED!)'
            }
          ],
          files_v2: [
            {
              file_uuid: 'fv2-001',
              file_name: 'architecture-diagram.png',
              file_kind: 'image',
              file_type: 'image/png',
              preview_url: 'https://claude.ai/api/files/fv2-001/preview'
            }
          ]
        },
        {
          uuid: 'msg-2-abandoned-branch',
          parent_message_uuid: 'msg-1-user',
          sender: 'assistant',
          created_at: '2026-04-01T08:02:00.000Z',
          content: [{ type: 'text', text: 'Abandoned regenerated draft that should NOT be in active chain.' }]
        },
        {
          uuid: 'msg-2-active',
          parent_message_uuid: 'msg-1-user',
          sender: 'assistant',
          created_at: '2026-04-01T08:03:00.000Z',
          content: [
            { type: 'thinking', thinking: 'Checking artifact structure and widget layout.' },
            { type: 'text', text: 'Creating v1 specification artifact and interactive widget.' },
            {
              type: 'tool_use',
              id: 'tu-art-v1',
              name: 'artifacts',
              input: {
                command: 'create',
                id: 'spec-doc',
                title: 'Slice 2 Spec',
                type: 'text/markdown',
                language: 'markdown',
                content: '# Slice 2 Spec v1\nInitial draft.'
              }
            },
            {
              type: 'tool_result',
              tool_use_id: 'tu-art-v1',
              name: 'artifacts',
              content: 'Artifact spec-doc created.'
            },
            {
              type: 'tool_use',
              id: 'tu-widget-1',
              name: 'visualize:show_widget',
              input: {
                id: 'telemetry-widget',
                title: 'Queue Telemetry',
                widget_code: '<div>Interactive Widget</div>'
              }
            },
            {
              type: 'original_asset',
              original_asset: {
                uuid: 'orig-asset-1',
                file_name: 'source_capture.json',
                mime_type: 'application/json',
                url: 'https://claude.ai/api/assets/orig-asset-1'
              }
            },
            {
              type: 'document_asset',
              document_asset: {
                uuid: 'doc-asset-1',
                file_name: 'compiled_report.pdf',
                mime_type: 'application/pdf',
                url: 'https://claude.ai/api/assets/doc-asset-1'
              }
            },
            {
              type: 'future_experimental_block',
              payload: { foo: 'bar', nested: [1, 2, 3] }
            }
          ]
        },
        {
          uuid: 'msg-3-user',
          parent_message_uuid: 'msg-2-active',
          sender: 'human',
          created_at: '2026-04-01T08:05:00.000Z',
          content: [{ type: 'text', text: 'Update Slice 2 Spec to v2 and batch write to Claude Docs.' }]
        },
        {
          uuid: 'msg-4-active',
          parent_message_uuid: 'msg-3-user',
          sender: 'assistant',
          created_at: '2026-04-01T08:06:00.000Z',
          content: [
            { type: 'text', text: 'Updated Slice 2 Spec to v2 and synced Claude Docs.' },
            {
              type: 'tool_use',
              id: 'tu-art-v2',
              name: 'artifacts',
              input: {
                command: 'rewrite',
                id: 'spec-doc',
                title: 'Slice 2 Spec',
                type: 'text/markdown',
                language: 'markdown',
                content: '# Slice 2 Spec v2\nFinal locked contract.'
              }
            },
            {
              type: 'tool_use',
              id: 'tu-docs-batch',
              name: 'Claude Docs:batch',
              input: {
                doc_id: 'master-notebook-doc',
                title: 'Master Notebook Log',
                operations: [{ op: 'insert', text: 'Slice 2 verified green.' }]
              }
            }
          ]
        }
      ]
    };

    const normalized = DSX.mapClaudeConversation(fixture, {
      url: 'https://claude.ai/chat/conv-golden-01',
      conversationId: 'conv-golden-01',
      orgId: 'org-synth-999'
    });

    assert.equal(normalized.schema, 'dsx.normalized/1');
    assert.equal(normalized.source.platform, 'claude');
    assert.equal(normalized.source.orgId, 'org-synth-999');

    // Active branch walk: 4 chronological messages, abandoned branch excluded + warned
    assert.deepEqual(normalized.messages.map((m) => m.id), [
      'msg-1-user',
      'msg-2-active',
      'msg-3-user',
      'msg-4-active'
    ]);
    assert.ok(
      normalized.capture.warnings.some((w) => /1 sibling branch\(es\) excluded/.test(w)),
      'warns about 1 excluded sibling branch'
    );

    // Verbatim diff + extracted_content inlineText preserved
    assert.ok(normalized.messages[0].markdown.includes(verbatimDiff), 'code diff preserved verbatim');
    const pastedAtt = normalized.attachments.find((a) => a.id === 'pasted-001');
    assert.ok(pastedAtt, 'extracted_content attachment present');
    assert.equal(pastedAtt.inlineText, 'FULL VERBATIM PASTED INPUT (NOT STUBBED!)');

    // files_v2, original_asset, document_asset preserved
    assert.ok(normalized.attachments.some((a) => a.id === 'fv2-001' && a.source === 'files_v2'));
    assert.ok(normalized.attachments.some((a) => a.id === 'orig-asset-1' && a.source === 'original_asset'));
    assert.ok(normalized.attachments.some((a) => a.id === 'doc-asset-1' && a.source === 'document_asset'));

    // Multi-version artifacts + visualize:show_widget + Claude Docs:batch
    const specVersions = normalized.artifacts.filter((a) => a.id === 'spec-doc');
    assert.equal(specVersions.length, 2);
    assert.equal(specVersions[0].version, 1);
    assert.equal(specVersions[0].versionCount, 2);
    assert.equal(specVersions[1].version, 2);
    assert.equal(specVersions[1].versionCount, 2);
    assert.equal(specVersions[1].artifact_id, 'spec-doc');
    assert.match(normalized.messages[1].markdown, /\[Artifact: Slice 2 Spec v1\]/);
    assert.match(normalized.messages[3].markdown, /\[Artifact: Slice 2 Spec v2\]/);

    assert.ok(normalized.artifacts.some((a) => a.id === 'telemetry-widget' && a.content.includes('Interactive Widget')));
    assert.ok(normalized.artifacts.some((a) => a.id === 'master-notebook-doc' && a.content.includes('Slice 2 verified green.')));

    // thinking, tool_use, tool_result, and unknown block preserved with warning
    const m2Types = normalized.messages[1].blocks.map((b) => b.type);
    assert.ok(m2Types.includes('thinking'));
    assert.ok(m2Types.includes('tool_use'));
    assert.ok(m2Types.includes('tool_result'));
    assert.ok(m2Types.includes('artifact-ref'));
    const unknownBlock = normalized.messages[1].blocks.find((b) => b.type === 'unknown');
    assert.ok(unknownBlock, 'unknown block preserved instead of dropped');
    assert.equal(unknownBlock.raw.type, 'future_experimental_block');
    assert.ok(normalized.capture.warnings.some((w) => w.includes('future_experimental_block')));
  } finally {
    dom.window.close();
  }
});

test('Contract 2 & 3: Claude workspace resolution prefers matching lastActiveOrg cookie only when in org list and caches orgByConversation', async () => {
  const { dom, DSX } = loadRuntimeStack('https://claude.ai/chat/conv-org-test');
  try {
    let orgFetchCalls = 0;
    const mockFetch = async (url) => {
      if (url === 'https://claude.ai/api/organizations') {
        orgFetchCalls++;
        return {
          ok: true,
          status: 200,
          async json() {
            return [
              { uuid: 'org-alpha-111', name: 'Alpha', capabilities: ['chat'] },
              { uuid: 'org-beta-222', name: 'Beta', capabilities: ['chat'] }
            ];
          }
        };
      }
      assert.match(url, /\/api\/organizations\/org-beta-222\/chat_conversations\/conv-org-test\?tree=true&rendering_mode=messages&render_all_tools=true$/);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            uuid: 'conv-org-test',
            name: 'Org Match Chat',
            current_leaf_message_uuid: 'm1',
            chat_messages: [{ uuid: 'm1', sender: 'human', content: [{ type: 'text', text: 'Hello' }] }]
          };
        }
      };
    };

    DSX.adapters.claude.clearOrgCache();
    const res1 = await DSX.adapters.claude.fetchConversation('conv-org-test', {
      fetch: mockFetch,
      cookie: 'foo=1; lastActiveOrg=org-beta-222; bar=2'
    });
    assert.equal(res1.source.orgId, 'org-beta-222');
    assert.equal(orgFetchCalls, 1);

    // Second call for same conversation uses orgByConversation cache without re-fetching /api/organizations
    await DSX.adapters.claude.fetchConversation('conv-org-test', { fetch: mockFetch });
    assert.equal(orgFetchCalls, 1);

    // Stale lastActiveOrg not in returned org list falls back safely to returned orgs[0]
    const staleOrg = await DSX.adapters.claude.resolveOrgUuid('conv-stale-cookie', {
      fetch: mockFetch,
      cookie: 'lastActiveOrg=org-nonexistent-999'
    });
    assert.equal(staleOrg, 'org-alpha-111');
  } finally {
    dom.window.close();
  }
});

test('Contract 3: Claude strict error discipline on 401, 403, 429 (delta-seconds + HTTP-date), and 404 — zero retries and zero DOM fallback', async () => {
  const { dom, DSX } = loadRuntimeStack('https://claude.ai/chat/conv-err-01');
  try {
    let deepScanCalled = 0;
    DSX.scanner.deepScan = async () => {
      deepScanCalled++;
      return { segments: [{ id: 1, order: 1, text: 'Forbidden DOM fallback' }], attachments: [], capture: { complete: true, warnings: [] } };
    };

    // 1. HTTP 401 -> code: 'AUTH', 1 fetch call, zero retry, zero DOM fallback
    let calls401 = 0;
    globalThis.fetch = async () => {
      calls401++;
      return { ok: false, status: 401, headers: { get: () => null } };
    };
    DSX.adapters.claude.clearOrgCache();
    await assert.rejects(
      () => DSX.captureFullConversation(dom.window.document.querySelector('main')),
      (err) => err.code === 'AUTH' && err.status === 401
    );
    assert.equal(calls401, 1, '401 makes exactly 1 fetch call with zero retries');
    assert.equal(deepScanCalled, 0, '401 never triggers DOM fallback');

    // 2. HTTP 403 on chat_conversations with cached org -> code: 'ORG_FORBIDDEN', 1 fetch call, zero getOrgUuid(true) retry
    let calls403 = 0;
    DSX.adapters.claude.orgByConversation.set('conv-err-01', 'org-cached-01');
    globalThis.fetch = async () => {
      calls403++;
      return { ok: false, status: 403, headers: { get: () => null } };
    };
    await assert.rejects(
      () => DSX.captureFullConversation(dom.window.document.querySelector('main')),
      (err) => err.code === 'ORG_FORBIDDEN' && err.status === 403
    );
    assert.equal(calls403, 1, '403 makes exactly 1 fetch call and never retries org resolution');
    assert.equal(deepScanCalled, 0, '403 never triggers DOM fallback');

    // 3a. HTTP 429 with numeric Retry-After delta-seconds
    let calls429Int = 0;
    globalThis.fetch = async () => {
      calls429Int++;
      return {
        ok: false,
        status: 429,
        headers: { get: (h) => (h.toLowerCase() === 'retry-after' ? '12' : null) }
      };
    };
    await assert.rejects(
      () => DSX.captureFullConversation(dom.window.document.querySelector('main')),
      (err) => err.code === 'RATE_LIMIT' && err.status === 429 && err.retryAfterMs === 12000
    );
    assert.equal(calls429Int, 1);
    assert.equal(deepScanCalled, 0);

    // 3b. HTTP 429 with HTTP-date Retry-After header
    const futureIso = new Date(Date.now() + 45000).toUTCString();
    globalThis.fetch = async () => ({
      ok: false,
      status: 429,
      headers: { get: (h) => (h.toLowerCase() === 'retry-after' ? futureIso : null) }
    });
    await assert.rejects(
      () => DSX.captureFullConversation(dom.window.document.querySelector('main')),
      (err) => err.code === 'RATE_LIMIT' && err.status === 429 && typeof err.retryAfterMs === 'number' && err.retryAfterMs > 0 && err.retryAfterMs <= 50000
    );
    assert.equal(deepScanCalled, 0);

    // 4. HTTP 404 -> code: 'NOT_FOUND'
    globalThis.fetch = async () => ({
      ok: false,
      status: 404,
      headers: { get: () => null }
    });
    await assert.rejects(
      () => DSX.captureFullConversation(dom.window.document.querySelector('main')),
      (err) => err.code === 'NOT_FOUND' && err.status === 404
    );
    assert.equal(deepScanCalled, 0);
  } finally {
    dom.window.close();
  }
});

test('Contract 4: claudeDomFallback is restricted to claude.ai/share/{uuid}, sets capture.method === "dom", warns "DOM fallback", and ties complete to scroller confirmation', async () => {
  const { dom, DSX } = loadRuntimeStack('https://claude.ai/share/share-synth-777');
  try {
    const adapter = DSX.getAdapter();
    assert.equal(adapter.id, 'claudeDomFallback');
    assert.equal(adapter.isSharePage(), true);

    // Case A: Scroller confirms end-of-conversation
    DSX.scanner.deepScan = async () => ({
      segments: [
        { id: 's1', order: 1, role: 'user', text: 'You:\n\nShared Claude prompt' },
        { id: 's2', order: 2, role: 'assistant', text: 'Claude:\n\nShared Claude answer' }
      ],
      attachments: [],
      capture: { complete: true, reason: 'reached_end', warnings: [] }
    });

    const completeRes = await DSX.captureFullConversation(dom.window.document.querySelector('main'));
    assert.equal(completeRes.schema, 'dsx.normalized/1');
    assert.equal(completeRes.source.platform, 'claude');
    assert.equal(completeRes.source.kind, 'shared');
    assert.equal(completeRes.capture.method, 'dom');
    assert.ok(completeRes.capture.warnings.includes('DOM fallback'));
    assert.equal(completeRes.capture.complete, true);

    // Case B: Scroller stalls before end -> complete === false
    DSX.scanner.deepScan = async () => ({
      segments: [{ id: 's1', order: 1, role: 'user', text: 'You:\n\nPartial share' }],
      attachments: [],
      capture: { complete: false, reason: 'scroll_stalled', warnings: ['Scanning stopped before the bottom of the conversation could be confirmed.'] }
    });

    const incompleteRes = await DSX.captureFullConversation(dom.window.document.querySelector('main'));
    assert.equal(incompleteRes.capture.method, 'dom');
    assert.ok(incompleteRes.capture.warnings.includes('DOM fallback'));
    assert.equal(incompleteRes.capture.complete, false);
  } finally {
    dom.window.close();
  }
});

test('Contract 6: content/main.js strict /project/{uuid} guard throws structured error and NEVER calls scanPage() when adapter.id === "claude" and !adapter.isSharePage()', async () => {
  const { dom, DSX } = loadRuntimeStack('https://claude.ai/project/proj-synth-888');
  try {
    let scanCalled = 0;
    DSX.scanner.deepScan = async () => {
      scanCalled++;
      return { segments: [{ id: 1, order: 1, text: 'Should never scan' }], attachments: [], capture: { complete: true, warnings: [] } };
    };

    const adapter = DSX.getAdapter();
    assert.equal(adapter.id, 'claude');
    assert.equal(adapter.isSharePage(), false);
    assert.equal(adapter.getConversationId(), '');

    await assert.rejects(
      () => DSX.captureFullConversation(dom.window.document.querySelector('main')),
      (err) => err.code === 'UNSUPPORTED_PATH' || err.code === 'INVALID_CONVERSATION_URL'
    );
    assert.equal(scanCalled, 0, 'scanPage/deepScan was never invoked on claude.ai/project/{uuid}');
  } finally {
    dom.window.close();
  }
});

test('Contract 5 & 3: Gemini Share capture + Google auth loss (accounts.google.com redirect / sign-in interstitial) throws { code: "AUTH" } across Consumer Gemini, Gemini Share, and Gemini Enterprise', async () => {
  // 1. Valid Gemini Share capture
  const shareEnv = loadRuntimeStack('https://share.gemini.google/share-gem-123');
  try {
    shareEnv.dom.window.document.querySelector('main').innerHTML = `
      <div class="query-text">Shared Gemini question</div>
      <message-content>Shared Gemini response with details</message-content>
    `;
    shareEnv.DSX.scanner.deepScan = async (root) => ({
      segments: shareEnv.DSX.scanner.extractSegments(root),
      attachments: [],
      capture: { complete: true, reason: 'reached_end', warnings: [] }
    });
    const captured = await shareEnv.DSX.captureFullConversation(shareEnv.dom.window.document.querySelector('main'));
    assert.equal(captured.schema, 'dsx.normalized/1');
    assert.equal(captured.source.platform, 'gemini');
    assert.equal(captured.source.kind, 'shared');
    assert.equal(captured.source.conversationId, 'share-gem-123');
    assert.equal(captured.messages.length, 2);
  } finally {
    shareEnv.dom.window.close();
  }

  // 2. Auth loss across Consumer Gemini, Gemini Share, and Gemini Enterprise
  const targets = [
    { adapterKey: 'gemini', pageUrl: 'https://gemini.google.com/u/1/app/conv-auth-1' },
    { adapterKey: 'geminiShare', pageUrl: 'https://share.gemini.google/share-auth-2' },
    { adapterKey: 'geminiEnterprise', pageUrl: 'https://vertexaisearch.cloud.google.com/home/cid/cid-1/r/session/sess-auth-3' }
  ];

  for (const tItem of targets) {
    const env = loadRuntimeStack(tItem.pageUrl);
    try {
      // Redirect URL check (accounts.google.com)
      assert.throws(
        () => env.DSX.adapters[tItem.adapterKey].assertAuthenticated(
          env.dom.window.document.body,
          'https://accounts.google.com/v3/signin/identifier?continue=' + encodeURIComponent(tItem.pageUrl)
        ),
        (err) => err.code === 'AUTH'
      );

      // Sign-in interstitial DOM check on active page
      env.dom.window.document.querySelector('main').innerHTML = `
        <form action="https://accounts.google.com/v3/signin/challenge">
          <input type="email" name="identifier" />
        </form>
      `;
      await assert.rejects(
        () => env.DSX.captureFullConversation(env.dom.window.document.querySelector('main')),
        (err) => err.code === 'AUTH'
      );
    } finally {
      env.dom.window.close();
    }
  }
});

test('Contract 5: querySelectorAllDeep pierces nested open shadowRoot trees (ucs-conversation / ucs-summary), extracts turns & attachments, and resists root cycles', async () => {
  const { dom, DSX } = loadRuntimeStack('https://vertexaisearch.cloud.google.com/home/cid/org-cid-01/r/session/sess-vertex-99');
  try {
    const doc = dom.window.document;
    const main = doc.querySelector('main');

    // Outer host: <ucs-conversation> with open shadowRoot
    const convHost = doc.createElement('ucs-conversation');
    main.appendChild(convHost);
    const convShadow = convHost.attachShadow({ mode: 'open' });

    // User turn inside outer shadowRoot
    const userTurn = doc.createElement('div');
    userTurn.setAttribute('data-turn-role', 'user');
    userTurn.setAttribute('data-message-id', 'vtx-u1');
    userTurn.textContent = 'Summarize Q2 engineering milestones and attach the CSV.';
    convShadow.appendChild(userTurn);

    // Inner nested host: <ucs-summary> with its own open shadowRoot + attachment link
    const summaryHost = doc.createElement('ucs-summary');
    summaryHost.setAttribute('data-message-id', 'vtx-a1');
    convShadow.appendChild(summaryHost);
    const summaryShadow = summaryHost.attachShadow({ mode: 'open' });

    const summaryBody = doc.createElement('div');
    summaryBody.textContent = 'Here is the synthesized Q2 milestone summary from Vertex AI Search.';
    const fileLink = doc.createElement('a');
    fileLink.href = 'https://storage.googleusercontent.com/synth-bucket/q2-milestones.csv';
    fileLink.setAttribute('download', 'q2-milestones.csv');
    fileLink.textContent = 'Download q2-milestones.csv';
    summaryBody.appendChild(fileLink);

    // Cycle safety check: attach a synthetic circular shadowRoot reference on a dummy child
    const cycleDummy = doc.createElement('div');
    Object.defineProperty(cycleDummy, 'shadowRoot', { value: convShadow, configurable: true });
    summaryBody.appendChild(cycleDummy);

    summaryShadow.appendChild(summaryBody);

    const deepTurns = DSX.scanner.querySelectorAllDeep(main, '[data-turn-role], ucs-summary');
    assert.equal(deepTurns.length, 2, 'pierces nested shadowRoots without duplicates or infinite recursion');

    const discoveredAtts = DSX.discoverDomAttachments(main);
    assert.equal(discoveredAtts.length, 1);
    assert.equal(discoveredAtts[0].name, 'q2-milestones.csv');
    assert.equal(discoveredAtts[0].messageId, 'vtx-a1');

    // Full Gemini Enterprise capture via captureFullConversation (stubbing scroll loop over real extractSegments + discoverDomAttachments)
    DSX.scanner.deepScan = async (r, hooks) => {
      const segments = DSX.scanner.extractSegments(r);
      const attachments = hooks && hooks.onStep ? hooks.onStep(r) : [];
      return {
        segments,
        attachments,
        capture: { complete: true, reason: 'reached_end', warnings: [] }
      };
    };

    const enterpriseRes = await DSX.captureFullConversation(main);
    assert.equal(enterpriseRes.schema, 'dsx.normalized/1');
    assert.equal(enterpriseRes.source.platform, 'gemini-enterprise');
    assert.equal(enterpriseRes.source.conversationId, 'sess-vertex-99');
    assert.equal(enterpriseRes.messages.length, 2);
    assert.match(enterpriseRes.messages[0].markdown, /Summarize Q2 engineering milestones/);
    assert.match(enterpriseRes.messages[1].markdown, /synthesized Q2 milestone summary/);
    assert.equal(enterpriseRes.attachments.length, 1);
    assert.equal(enterpriseRes.attachments[0].name, 'q2-milestones.csv');
  } finally {
    dom.window.close();
  }
});
