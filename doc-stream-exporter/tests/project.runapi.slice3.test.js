/*
 * Slice 3: single-tab Claude API queue (P.runApi), CollectionState v1/v2, structured pauses,
 * multi-platform routing, duplicate-ID flagging, UI hardening, and main.js connection layer.
 *
 * Synthetic only: fake-indexeddb, simulated chrome.storage.local, JSDOM, a scripted fake adapter,
 * and injected sleep/random hooks (no real waiting, no network, no real Chrome).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

const OPTS = { timeout: 30000 };
const claudeUrl = (id) => 'https://claude.ai/chat/' + id;
const ids = (list) => list.map((id) => ({ url: claudeUrl(id), title: 'Chat ' + id }));
const coded = (code, extra) => Object.assign(new Error(code + ' (simulated)'), { code }, extra || {});
const CHANGED = (e) => e && e.code === 'DSX_COLLECTION_CHANGED';

function okResult(convId, opts, extra) {
  const orgId = (extra && extra.orgId) || opts.orgUuid || 'org-from-api';
  return Object.assign({
    schema: 'dsx.normalized/1',
    source: { platform: 'claude', kind: 'live', url: opts.url || globalThis.location.href, conversationId: convId, orgId },
    title: 'Title ' + convId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    messages: [{ id: 'm1', order: 1, role: 'user', author: 'You', markdown: 'hello ' + convId, blocks: [] }],
    artifacts: [{ id: 'art-' + convId, artifact_id: 'art-' + convId, title: 'Spec ' + convId, type: 'text/markdown', language: 'markdown', version: 1, versionCount: 1, content: '# Spec', messageId: 'm1', url: null, published_url: null }],
    segments: [{ id: 1, order: 1, text: 'You:\n\nhello ' + convId }],
    attachments: [],
    capture: { method: 'api', complete: true, warnings: [] }
  }, extra || {});
}

function makeAdapter(script) {
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const adapter = {
    id: 'claude',
    orgByConversation: new Map(),
    resolveCalls: [],
    getConversationId(u) {
      const m = /^https:\/\/claude\.ai\/chat\/([A-Za-z0-9_-]+)$/.exec(String(u));
      return m ? m[1] : '';
    },
    async resolveOrgUuid(id, options) {
      adapter.resolveCalls.push([id, options]);
      return 'org-resolved';
    },
    async fetchConversation(convId, opts) {
      calls.push({ convId, opts });
      active++;
      maxActive = Math.max(maxActive, active);
      try {
        await Promise.resolve();
        return await (script || ((id, o) => okResult(id, o)))(convId, opts, calls.length, calls);
      } finally {
        active--;
      }
    }
  };
  adapter.calls = calls;
  Object.defineProperty(adapter, 'maxActive', { get: () => maxActive });
  return adapter;
}

function makeHooks(extra) {
  const sleeps = [];
  const progress = [];
  const hooks = Object.assign({
    sleeps,
    progress,
    stops: [],
    sleep: async (ms) => {
      sleeps.push(ms);
      if (hooks.onSleep) await hooks.onSleep(ms);
    },
    random: () => 0,
    onProgress: (info) => progress.push(info),
    onStop: (info) => hooks.stops.push(info)
  }, extra || {});
  return hooks;
}

/** A location whose assign() is a spy, restored after the test. Proves zero navigation / DOM fallback. */
function withLocation(t, href) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const url = new URL(href);
  const loc = {
    assigned: [],
    href: url.href,
    origin: url.origin,
    pathname: url.pathname,
    search: url.search,
    hostname: url.hostname,
    assign(to) { loc.assigned.push(to); }
  };
  Object.defineProperty(globalThis, 'location', { value: loc, configurable: true, writable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'location', previous);
    else delete globalThis.location;
  });
  return loc;
}

function trapScanner() {
  const trap = { scans: 0 };
  globalThis.DSX.scanner = {
    async deepScan() {
      trap.scans++;
      throw new Error('DOM fallback must never run');
    }
  };
  return trap;
}

const byUrl = async (world, state) => new Map(
  (await world.P.getRecords(state.conversations.map((c) => c.url), state.collectionId)).map((r) => [r.url, r])
);

/* 1 ---------------------------------------------------------------- */
test('1. 429 with numeric Retry-After is honoured and the retry succeeds', OPTS, async (t) => {
  const world = createWorld(t);
  const loc = withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a']) });
  const adapter = makeAdapter((id, o, n) => {
    if (n === 1) throw coded('RATE_LIMIT', { retryAfterMs: 1234 });
    return okResult(id, o);
  });
  const hooks = makeHooks();
  const result = await world.P.runApi(state, adapter, hooks);
  assert.equal(result.status, 'complete');
  assert.deepEqual(hooks.sleeps, [1234], 'Retry-After value used verbatim, no pacing before the first item');
  assert.equal(adapter.calls.length, 2);
  assert.ok(hooks.progress.some((p) => p.attempt === 1 && p.retryAfterMs === 1234), 'retry wait reported through onProgress');
  assert.deepEqual(loc.assigned, []);
  assert.equal(world.state().status, 'complete');
});

/* 2 ---------------------------------------------------------------- */
test('2. 429 without Retry-After backs off 2s,4s,8s,16s,32s then pauses RATE_LIMIT; no DOM fallback, index unchanged', OPTS, async (t) => {
  const world = createWorld(t);
  const loc = withLocation(t, 'https://claude.ai/chat/a');
  const trap = trapScanner();
  const state = await world.P.begin({ conversations: ids(['a', 'b']) });
  const adapter = makeAdapter(() => { throw coded('RATE_LIMIT'); });
  const hooks = makeHooks();
  const result = await world.P.runApi(state, adapter, hooks);
  assert.deepEqual(hooks.sleeps, [2000, 4000, 8000, 16000, 32000]);
  assert.equal(adapter.calls.length, 6, '1 attempt + 5 retries');
  assert.equal(result.status, 'paused');
  assert.equal(result.pause.code, 'RATE_LIMIT');
  assert.equal(result.pause.retryAfterMs, null);
  assert.equal(world.state().status, 'paused');
  assert.equal(world.state().pause.code, 'RATE_LIMIT');
  assert.equal(world.state().index, 0);
  assert.equal(world.state().conversations[0].status, 'pending');
  assert.equal(trap.scans, 0);
  assert.deepEqual(loc.assigned, []);
  assert.deepEqual(await world.dump(), []);
});

test('2b. exhausted 429 with a server Retry-After records it on the pause', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a']) });
  const adapter = makeAdapter(() => { throw coded('RATE_LIMIT', { retryAfterMs: 500 }); });
  const hooks = makeHooks();
  const result = await world.P.runApi(state, adapter, hooks);
  assert.deepEqual(hooks.sleeps, [500, 500, 500, 500, 500]);
  assert.equal(result.pause.retryAfterMs, 500);
});

/* 3 ---------------------------------------------------------------- */
test('3. 401 pauses AUTH immediately: one fetch, no retries, no DOM fallback, index unchanged', OPTS, async (t) => {
  const world = createWorld(t);
  const loc = withLocation(t, 'https://claude.ai/chat/a');
  const trap = trapScanner();
  const state = await world.P.begin({ conversations: ids(['a', 'b']) });
  const adapter = makeAdapter(() => { throw coded('AUTH', { status: 401 }); });
  const hooks = makeHooks();
  const result = await world.P.runApi(state, adapter, hooks);
  assert.equal(adapter.calls.length, 1);
  assert.deepEqual(hooks.sleeps, []);
  assert.equal(result.status, 'paused');
  assert.equal(world.state().pause.code, 'AUTH');
  assert.match(world.state().pauseReason, /AUTH/);
  assert.equal(world.state().index, 0);
  assert.equal(trap.scans, 0);
  assert.deepEqual(loc.assigned, []);
});

/* 4 ---------------------------------------------------------------- */
test('4. 403 pauses ORG_FORBIDDEN immediately: one fetch, no resolveOrgUuid(true) loop, no DOM fallback', OPTS, async (t) => {
  const world = createWorld(t);
  const loc = withLocation(t, 'https://claude.ai/chat/a');
  const trap = trapScanner();
  const state = await world.P.begin({ conversations: ids(['a', 'b']) });
  const adapter = makeAdapter(() => { throw coded('ORG_FORBIDDEN', { status: 403 }); });
  const hooks = makeHooks();
  const result = await world.P.runApi(state, adapter, hooks);
  assert.equal(adapter.calls.length, 1);
  assert.deepEqual(adapter.resolveCalls, [], 'runApi never calls resolveOrgUuid itself');
  assert.deepEqual(hooks.sleeps, []);
  assert.equal(result.status, 'paused');
  assert.equal(world.state().pause.code, 'ORG_FORBIDDEN');
  assert.equal(world.state().index, 0);
  assert.equal(trap.scans, 0);
  assert.deepEqual(loc.assigned, []);
});

/* 5 ---------------------------------------------------------------- */
test('5. 404 fails ONLY that item via failCurrent and the remaining items complete', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a', 'b', 'c']) });
  const adapter = makeAdapter((id, o) => {
    if (id === 'a') throw coded('NOT_FOUND', { status: 404 });
    return okResult(id, o);
  });
  const result = await world.P.runApi(state, adapter, makeHooks());
  assert.equal(result.status, 'complete');
  assert.deepEqual(world.state().conversations.map((c) => c.status), ['failed', 'complete', 'complete']);
  assert.equal(world.state().errors.length, 1);
  assert.match(world.state().conversations[0].error, /NOT_FOUND/);
  assert.equal((await world.dump()).length, 2);
});

test('5b. a /share/ URL or invalid URL in an API queue fails only that item and never reaches the private API', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const first = claudeUrl('a');
  const share = 'https://claude.ai/share/zzz';
  await world.P.setState({
    version: 2, collectionId: 'col_manual', status: 'running', format: 'structured', startedAt: '2026-01-01T00:00:00.000Z',
    index: 0, errors: [], mode: 'api', platform: 'claude', phase: 'queued', orgByConversation: {},
    conversations: [
      { id: share, url: share, title: 'Share', exportOrder: 1, status: 'pending', error: null },
      { id: first, url: first, title: 'A', exportOrder: 2, status: 'pending', error: null }
    ]
  });
  const state = await world.P.getState();
  const adapter = makeAdapter();
  const result = await world.P.runApi(state, adapter, makeHooks());
  assert.deepEqual(adapter.calls.map((c) => c.convId), ['a']);
  assert.equal(result.status, 'complete');
  assert.match(world.state().conversations[0].error, /INVALID_CONVERSATION_URL/);
  assert.equal(world.state().conversations[1].status, 'complete');
});

/* 6 ---------------------------------------------------------------- */
test('6. concurrency is 1 and consecutive requests are paced 600-899 ms (none before the first)', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a', 'b', 'c']) });
  const adapter = makeAdapter();
  const seq = [0.5, 0.999];
  const hooks = makeHooks({ random: () => seq.shift() });
  const result = await world.P.runApi(state, adapter, hooks);
  assert.equal(result.status, 'complete');
  assert.equal(adapter.maxActive, 1);
  assert.deepEqual(hooks.sleeps, [750, 899]);
  hooks.sleeps.forEach((ms) => assert.ok(ms >= 600 && ms < 900));
});

/* 7 ---------------------------------------------------------------- */
test('7. adapter receives explicit opts.url === item.url and the persisted orgUuid even when location is /project/{uuid}', OPTS, async (t) => {
  const world = createWorld(t);
  const loc = withLocation(t, 'https://claude.ai/project/11111111-2222-3333-4444-555555555555');
  const state = await world.P.begin({
    conversations: ids(['a', 'b']),
    orgByConversation: { a: 'org-seed-a', b: 'org-seed-b' }
  });
  const fakeFetch = () => { throw new Error('unused'); };
  const adapter = makeAdapter((id, o) => okResult(id, o, { orgId: 'org-returned-' + id }));
  const result = await world.P.runApi(state, adapter, makeHooks({ fetch: fakeFetch }));
  assert.equal(result.status, 'complete');
  assert.deepEqual(adapter.calls.map((c) => c.opts.url), [claudeUrl('a'), claudeUrl('b')]);
  assert.deepEqual(adapter.calls.map((c) => c.opts.orgUuid), ['org-seed-a', 'org-seed-b']);
  assert.ok(adapter.calls.every((c) => c.opts.fetch === fakeFetch));
  assert.deepEqual(world.state().orgByConversation, { a: 'org-returned-a', b: 'org-returned-b' }, 'API org id persisted with the queue snapshot');
  const rec = (await byUrl(world, state)).get(claudeUrl('a'));
  assert.equal(rec.source.url, claudeUrl('a'), 'record source.url is exact, not the /project/ tab URL');
  assert.deepEqual(loc.assigned, []);
});

test('7b. a cached adapter.orgByConversation entry is used when the queue has none', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a']) });
  const adapter = makeAdapter();
  adapter.orgByConversation.set('a', 'org-cached');
  await world.P.runApi(state, adapter, makeHooks());
  assert.equal(adapter.calls[0].opts.orgUuid, 'org-cached');
});

/* 8 ---------------------------------------------------------------- */
test('8a. Cancel landing during an API fetch stops before committing: stays cancelled, nothing saved', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a', 'b']) });
  let cancelled = false;
  const adapter = makeAdapter(async (id, o, n) => {
    if (n === 2) { await world.P.cancel(); cancelled = true; }
    return okResult(id, o);
  });
  const hooks = makeHooks({ shouldStop: () => cancelled });
  const result = await world.P.runApi(state, adapter, hooks);
  assert.equal(result.status, 'running');
  assert.equal(result.index, 1);
  assert.equal(hooks.stops.length, 1);
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 1);
  assert.deepEqual((await world.dump()).map((r) => r.url), [claudeUrl('a')]);
});

test('8b. Cancel during a 429 backoff sleep stops without another fetch or any write', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a']) });
  let cancelled = false;
  const adapter = makeAdapter(() => { throw coded('RATE_LIMIT'); });
  const hooks = makeHooks({
    shouldStop: () => cancelled,
    onSleep: async () => { await world.P.cancel(); cancelled = true; }
  });
  const result = await world.P.runApi(state, adapter, hooks);
  assert.equal(adapter.calls.length, 1);
  assert.equal(hooks.sleeps.length, 1);
  assert.equal(result.index, 0);
  assert.equal(hooks.stops.length, 1);
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 0);
  assert.deepEqual(await world.dump(), []);
});

test('8c. Cancel from another tab (no flag) surfaces as a clean stop, never overwriting stored state', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a', 'b']) });
  const adapter = makeAdapter(async (id, o, n) => {
    if (n === 1) await world.P.cancel();
    return okResult(id, o);
  });
  const hooks = makeHooks();
  const result = await world.P.runApi(state, adapter, hooks);
  assert.equal(result.index, 0);
  assert.deepEqual(hooks.stops.map((s) => s.reason), ['changed']);
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 0);
  assert.equal(adapter.calls.length, 1);
});

test('8d. shouldStop() already true before the first item does nothing', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a']) });
  const before = world.state();
  const adapter = makeAdapter();
  const hooks = makeHooks({ shouldStop: () => true });
  await world.P.runApi(state, adapter, hooks);
  assert.equal(adapter.calls.length, 0);
  assert.deepEqual(world.state(), before);
});

/* 9 ---------------------------------------------------------------- */
test('9. pause then resume continues from the exact paused index and keeps records and orgByConversation', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a', 'b', 'c']) });
  let failB = true;
  const adapter = makeAdapter((id, o) => {
    if (id === 'b' && failB) throw coded('AUTH');
    return okResult(id, o, { orgId: 'org-' + id });
  });
  const first = await world.P.runApi(state, adapter, makeHooks());
  assert.equal(first.status, 'paused');
  assert.equal(world.state().index, 1);
  assert.equal(world.state().orgByConversation.a, 'org-a');
  assert.deepEqual((await world.dump()).map((r) => r.url), [claudeUrl('a')]);

  failB = false;
  const stored = await world.P.getState();
  await world.P.resume(stored);
  assert.equal(world.state().status, 'running');
  assert.equal(world.state().pause, undefined);
  assert.equal(world.state().pauseReason, null);
  assert.ok(world.state().resumedAt);
  assert.equal(world.state().index, 1);
  assert.equal(world.state().orgByConversation.a, 'org-a');

  const before = adapter.calls.length;
  const second = await world.P.runApi(stored, adapter, makeHooks());
  assert.equal(second.status, 'complete');
  assert.deepEqual(adapter.calls.slice(before).map((c) => c.convId), ['b', 'c'], 'resumed at b; a was not fetched again');
  assert.deepEqual((await world.dump()).map((r) => r.url).sort(), [claudeUrl('a'), claudeUrl('b'), claudeUrl('c')]);
  assert.deepEqual(world.state().orgByConversation, { a: 'org-a', b: 'org-b', c: 'org-c' });
});

/* 10 --------------------------------------------------------------- */
test('10. crash-window recovery: an already-saved record is completed without re-fetching', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  const state = await world.P.begin({ conversations: ids(['a', 'b']) });
  await world.P.saveRecord({
    url: claudeUrl('a'), title: 'Saved before crash', exportOrder: 1, collectionId: state.collectionId,
    capturedAt: '2026-01-01T00:00:00.000Z', segments: [{ id: 1, order: 1, text: 'SAVED' }], attachments: [], capture: { complete: true, warnings: [] }
  });
  const adapter = makeAdapter();
  const result = await world.P.runApi(state, adapter, makeHooks());
  assert.equal(result.status, 'complete');
  assert.deepEqual(adapter.calls.map((c) => c.convId), ['b'], 'a was recovered, not fetched');
  const records = await byUrl(world, state);
  assert.equal(records.get(claudeUrl('a')).segments[0].text, 'SAVED');
  assert.equal(world.state().conversations[0].status, 'complete');
});

/* 11 --------------------------------------------------------------- */
test('11a. P.begin routes every platform, infers platform/mode, normalizes trailing slashes, and keeps the start guard', OPTS, async (t) => {
  const world = createWorld(t);
  const claude = await world.P.begin({ conversations: ids(['a', 'b']) });
  assert.equal(claude.version, 2);
  assert.equal(claude.platform, 'claude');
  assert.equal(claude.mode, 'api');
  assert.equal(claude.phase, 'queued');
  assert.deepEqual(claude.orgByConversation, {});
  await assert.rejects(world.P.begin({ conversations: ids(['x']) }), /already running/);
  assert.equal(world.state().collectionId, claude.collectionId);
  await world.P.cancel();

  // Trailing-slash duplicate URLs are caught by P.begin
  await assert.rejects(world.P.begin({
    conversations: [
      { url: 'https://claude.ai/chat/same1', title: 'A' },
      { url: 'https://claude.ai/chat/same1/', title: 'B' }
    ]
  }), /selected more than once/);

  const mixed = await world.P.begin({
    conversations: [
      { url: 'https://chatgpt.com/c/c1', title: 'GPT' },
      { url: 'https://gemini.google.com/u/2/app/g1', title: 'Gemini' },
      { url: 'https://share.gemini.google/s1', title: 'Gemini share' },
      { url: 'https://vertexaisearch.cloud.google.com/home/cid/c9/r/session/e1', title: 'Enterprise' },
      { url: 'https://claude.ai/share/sh1', title: 'Claude share' }
    ]
  });
  assert.equal(mixed.platform, 'import');
  assert.equal(mixed.mode, 'dom');
  assert.deepEqual(mixed.conversations.map((c) => c.platform), ['chatgpt', 'gemini', 'gemini', 'gemini-enterprise', 'claude']);
  assert.ok(mixed.conversations[1].url.includes('/u/2/app/g1'), '/u/{n}/ preserved');
  await world.P.cancel();

  const single = await world.P.begin({ conversations: [{ url: 'https://gemini.google.com/app/only', title: 'G' }] });
  assert.equal(single.platform, 'gemini');
  assert.equal(single.mode, 'dom');
});

test('11b. P.begin never lets a Claude /chat/ near DOM mode, rejects custom ports, and never lets /share/ into API mode', OPTS, async (t) => {
  const world = createWorld(t);
  const before = await world.snapshot();
  await assert.rejects(world.P.begin({ conversations: [{ url: claudeUrl('a'), title: 'A' }, { url: 'https://claude.ai/share/s', title: 'S' }] }), /never by page scraping/);
  await assert.rejects(world.P.begin({ mode: 'dom', conversations: ids(['a']) }), /never by page scraping/);
  await assert.rejects(world.P.begin({ mode: 'api', conversations: [{ url: 'https://claude.ai/share/s', title: 'S' }] }), /API mode only supports/);
  await assert.rejects(world.P.begin({ platform: 'bogus', conversations: ids(['a']) }), /Unsupported collection platform/);
  await assert.rejects(world.P.begin({ conversations: [{ url: 'http://claude.ai/chat/a', title: 'A' }] }), /HTTPS/);
  await assert.rejects(world.P.begin({ conversations: [{ url: 'https://claude.ai:8443/chat/a', title: 'A' }] }), /ports/);
  await world.assertPreserved(before);
});

test('11c. P.parseProjectLink accepts all four platforms and preserves /u/{n}/ and query (even when DSX.platforms is unloaded)', OPTS, async (t) => {
  const world = createWorld(t);
  const P = world.P;
  assert.equal(P.parseProjectLink('https://chatgpt.com/g/g-p-abc123-name/project/'), 'https://chatgpt.com/g/g-p-abc123-name/project');
  assert.equal(P.parseProjectLink('https://chatgpt.com/share/abc?x=1'), 'https://chatgpt.com/share/abc?x=1');
  assert.equal(P.parseProjectLink('https://claude.ai/project/proj-1'), 'https://claude.ai/project/proj-1');
  assert.equal(P.parseProjectLink('https://claude.ai/chat/abc/'), 'https://claude.ai/chat/abc');
  assert.equal(P.parseProjectLink('https://claude.ai/share/abc'), 'https://claude.ai/share/abc');
  assert.equal(P.parseProjectLink('https://gemini.google.com/u/2/app/abc?hl=en'), 'https://gemini.google.com/u/2/app/abc?hl=en');
  assert.equal(P.parseProjectLink('https://gemini.google.com/gem/gem1'), 'https://gemini.google.com/gem/gem1');
  assert.equal(P.parseProjectLink('https://share.gemini.google/abc123'), 'https://share.gemini.google/abc123');
  assert.equal(P.parseProjectLink('https://vertexaisearch.cloud.google.com/home/cid/c1/r/session/s1'), 'https://vertexaisearch.cloud.google.com/home/cid/c1/r/session/s1');
  assert.throws(() => P.parseProjectLink('http://claude.ai/chat/abc'), /HTTPS/);
  assert.throws(() => P.parseProjectLink('https://user:pw@claude.ai/chat/abc'), /HTTPS/);
  assert.throws(() => P.parseProjectLink('https://claude.ai:8443/chat/abc'), /port/);
  assert.throws(() => P.parseProjectLink('https://claude.ai/chat/..%2fadmin'), /supported/);
  assert.throws(() => P.parseProjectLink('https://example.com/chat/abc'), /Only ChatGPT, Claude, Gemini/);
  assert.throws(() => P.parseProjectLink('not a url'), /valid HTTPS/);
});

test('11d. duplicate conversation IDs (/chat/ + /share/) are flagged, never dropped, never mutated', OPTS, async (t) => {
  const world = createWorld(t);
  const items = [
    { url: 'https://claude.ai/chat/dup1', title: 'Chat' },
    { url: 'https://claude.ai/share/dup1', title: 'Share' },
    { url: 'https://claude.ai/chat/other', title: 'Other' }
  ];
  const snapshot = JSON.stringify(items);
  const flagged = world.P.flagDuplicateConversationIds(items);
  assert.equal(flagged.length, 3, 'nothing dropped');
  assert.equal(JSON.stringify(items), snapshot, 'input not mutated');
  assert.ok(flagged[0].duplicateWarning && flagged[1].duplicateWarning);
  assert.equal(flagged[0].duplicateOf, undefined);
  assert.equal(flagged[1].duplicateOf, 'https://claude.ai/chat/dup1');
  assert.equal(flagged[2].duplicateWarning, undefined);
  assert.equal(
    world.P.flagDuplicateConversationIds([{ url: 'https://claude.ai/chat/z' }, { url: 'https://chatgpt.com/c/z' }])[0].duplicateWarning,
    undefined,
    'same id on different platforms is not a collision'
  );

  const started = await world.P.begin({
    conversations: [
      { url: 'https://gemini.google.com/share/sid', title: 'A' },
      { url: 'https://gemini.google.com/app/sid', title: 'B' }
    ]
  });
  assert.equal(started.conversations.length, 2);
  assert.ok(started.conversations.every((c) => c.duplicateWarning));
  assert.equal(world.state().conversations.length, 2);
});

/* 12 --------------------------------------------------------------- */
test('12a. a v1 CollectionState loads unchanged; legacy pause/resume/complete keep v1 shape and records stay legacy', OPTS, async (t) => {
  const world = createWorld(t);
  const url = 'https://chatgpt.com/c/legacy';
  const v1 = {
    version: 1, collectionId: 'col_v1', status: 'running', format: 'structured', startedAt: '2026-01-01T00:00:00.000Z', index: 0, errors: [],
    conversations: [{ id: url, url, title: 'Legacy', exportOrder: 1, status: 'pending', error: null }]
  };
  await world.P.setState(v1);
  const loaded = await world.P.getState();
  assert.deepEqual(loaded, v1);
  assert.equal(loaded.phase, undefined);
  assert.equal(loaded.platform, undefined);

  await world.P.pause(loaded, 'string-only reason');
  assert.equal(world.state().pauseReason, 'string-only reason');
  assert.equal(world.state().pause.code, 'PARTIAL');
  assert.equal(world.state().version, 1);
  await world.P.resume(loaded);
  assert.equal(world.state().pause, undefined);
  assert.equal(world.state().pauseReason, null);
  assert.equal(world.state().phase, undefined);

  await world.P.completeCurrent(loaded, {
    capturedAt: '2026-01-01T00:00:00.000Z',
    segments: [{ id: 1, order: 1, text: 'legacy' }],
    attachments: [],
    capture: { complete: true, warnings: [] }
  });
  const record = (await world.dump())[0];
  assert.equal(record.schema, undefined);
  assert.equal(record.platform, undefined);
  assert.equal(record.collectionId, 'col_v1');
  assert.equal(world.state().version, 1);
});

test('12b. the project archive IndexedDB stays at version 1 with keyPath "url"', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.saveRecord({ url: 'https://claude.ai/chat/a', title: 'x' });
  const db = await new Promise((resolve, reject) => {
    const r = globalThis.indexedDB.open('dsx_project_archive_v1');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    assert.equal(db.version, 1);
    assert.equal(db.transaction('records', 'readonly').objectStore('records').keyPath, 'url');
  } finally {
    db.close();
  }
});

/* 13–19: phases, normalized fields, fault taxonomy, UI hardening, main.js e2e ---- */
test('13. setPhase changes only phase, validates input and is guarded by the stored state', OPTS, async (t) => {
  const world = createWorld(t);
  const state = await world.P.begin({ conversations: ids(['a', 'b']) });
  const stale = JSON.parse(JSON.stringify(state));
  await world.P.setPhase(state, 'fetching_api');
  assert.equal(world.state().phase, 'fetching_api');
  assert.equal(world.state().status, 'running');
  assert.equal(world.state().index, 0);
  assert.equal(state.phase, 'fetching_api', 'in-memory snapshot synced');
  await assert.rejects(world.P.setPhase(state, 'nonsense'), /Unknown collection phase/);
  await world.P.cancel();
  await assert.rejects(world.P.setPhase(stale, 'queued'), CHANGED);
  assert.equal(world.state().status, 'cancelled');
});

test('14. runApi stores normalized fields beside the legacy ones and downloads inlineText with zero network', OPTS, async (t) => {
  const world = createWorld(t);
  withLocation(t, 'https://claude.ai/chat/a');
  require(path.join(__dirname, '..', 'content', 'adapters.js'));
  t.after(() => { delete require.cache[require.resolve('../content/adapters.js')]; });
  const realFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = () => { networkCalls++; throw new Error('network must not be used'); };
  t.after(() => { globalThis.fetch = realFetch; });
  assert.equal(typeof globalThis.DSX.downloadAttachment, 'function');

  const state = await world.P.begin({ conversations: ids(['a']) });
  const adapter = makeAdapter((id, o) => okResult(id, o, {
    attachments: [
      { id: 'att1', name: 'note.txt', mime: 'text/plain', inlineText: 'héllo' },
      { id: 'att2', name: 'broken.bin', url: 'https://claude.ai/files/x' }
    ]
  }));
  const result = await world.P.runApi(state, adapter, makeHooks({
    downloadAttachment: async (att, ctx) => {
      if (att.name === 'broken.bin') throw new Error('attachment host unreachable');
      assert.equal(ctx.index, 0);
      return globalThis.DSX.downloadAttachment(att, ctx);
    }
  }));
  assert.equal(result.status, 'complete');
  assert.equal(networkCalls, 0);
  const rec = (await world.dump())[0];
  assert.equal(rec.schema, 'dsx.normalized/1');
  assert.equal(rec.platform, 'claude');
  assert.equal(rec.sourceKind, 'live');
  assert.equal(rec.orgId, 'org-from-api');
  assert.equal(rec.updatedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(rec.messages.length, 1);
  assert.equal(rec.artifacts.length, 1);
  assert.equal(rec.source.conversationId, 'a');
  assert.equal(rec.url, claudeUrl('a'));
  assert.equal(rec.exportOrder, 1);
  assert.equal(rec.collectionId, state.collectionId);
  assert.equal(Buffer.from(rec.attachments[0].data).toString('utf8'), 'héllo');
  assert.equal(rec.attachments[0].status, 'downloaded');
  assert.equal(rec.attachments[1].status, 'failed');
  assert.match(rec.attachments[1].error, /unreachable/);
  assert.equal(world.state().conversations[0].status, 'complete', 'attachment failure does not fail the conversation');
});

test('15. incomplete capture pauses PARTIAL, a TypeError pauses NETWORK, a storage failure pauses STORAGE; none advance or fail the item', OPTS, async (t) => {
  const world = createWorld(t);
  const loc = withLocation(t, 'https://claude.ai/chat/a');
  const trap = trapScanner();

  let state = await world.P.begin({ conversations: ids(['a']) });
  let result = await world.P.runApi(state, makeAdapter((id, o) => okResult(id, o, { capture: { method: 'api', complete: false, warnings: ['truncated'] } })), makeHooks());
  assert.equal(result.pause.code, 'PARTIAL');
  assert.equal(world.state().index, 0);
  assert.deepEqual(await world.dump(), []);
  await world.P.cancel();

  state = await world.P.begin({ conversations: ids(['a']) });
  result = await world.P.runApi(state, makeAdapter(() => { throw new TypeError('Failed to fetch'); }), makeHooks());
  assert.equal(result.pause.code, 'NETWORK');
  assert.equal(world.state().index, 0);
  assert.equal(world.state().conversations[0].status, 'pending');
  await world.P.cancel();

  state = await world.P.begin({ conversations: ids(['a']) });
  const realSave = world.P.saveRecord;
  world.P.saveRecord = async () => { throw new Error('QuotaExceededError (simulated)'); };
  try { result = await world.P.runApi(state, makeAdapter(), makeHooks()); }
  finally { world.P.saveRecord = realSave; }
  assert.equal(result.pause.code, 'STORAGE');
  assert.equal(world.state().index, 0);
  assert.equal(world.state().conversations[0].status, 'pending');
  assert.equal(world.state().errors.length, 0);
  assert.deepEqual(await world.dump(), []);

  assert.equal(trap.scans, 0);
  assert.deepEqual(loc.assigned, []);
});

test('16. P.pause keeps string callers working and normalises structured metadata', OPTS, async (t) => {
  const world = createWorld(t);
  const state = await world.P.begin({ conversations: ids(['a']) });
  await world.P.pause(state, 'rate limited', { code: 'RATE_LIMIT', retryAfterMs: 4500 });
  assert.deepEqual({ code: world.state().pause.code, retryAfterMs: world.state().pause.retryAfterMs }, { code: 'RATE_LIMIT', retryAfterMs: 4500 });
  assert.equal(world.state().pauseReason, 'rate limited');
  assert.ok(world.state().pause.pausedAt);
  await world.P.resume(state);
  await world.P.pause(state, 'odd', { code: 'NOT_A_CODE' });
  assert.equal(world.state().pause.code, 'PARTIAL');
});

test('17. main.js end-to-end: API-mode Claude queue boots on /project/{uuid} with zero navigations and exports normalized conversation.json + Claude manifest', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.begin({ conversations: ids(['one', 'two']) });
  const adapter = makeAdapter();
  const page = world.boot('https://claude.ai/project/11111111-2222-3333-4444-555555555555');
  globalThis.DSX.adapters = { claude: adapter };

  await waitFor(() => page.download, 'Claude API archive ZIP callback; toasts: ' + page.toasts.join(' | '));
  assert.deepEqual(page.assigned, [], 'zero location.assign navigations during single-tab API queue');
  assert.equal(page.scans, 0, 'zero DOM scans during Claude API queue');

  const zip = await world.download(page);
  const manifest = JSON.parse(zip.get('project-manifest.json'));
  assert.equal(manifest.title, 'Claude project archive');
  assert.equal(manifest.mode, 'api');
  assert.deepEqual(manifest.platforms, ['claude']);
  assert.deepEqual(manifest.captureMethodCounts, { api: 2 });
  assert.match(manifest.captureMethod, /Claude browser-session API conversation tree/);

  const convEntries = [...zip].filter(([name]) => name.endsWith('/conversation.json')).map(([, buf]) => JSON.parse(buf));
  assert.equal(convEntries.length, 2);
  assert.equal(convEntries[0].schema, 'dsx.normalized/1');
  assert.equal(convEntries[0].source.url, claudeUrl('one'));
  assert.equal(convEntries[0].messages.length, 1);
  assert.equal(convEntries[0].artifacts.length, 1);
  assert.equal(convEntries[0].segments.length, 1);
  await waitFor(() => world.state().exportedAt, 'exportedAt stamped after ZIP download');
});

test('18. main.js DOM-mode Google AUTH loss pauses durably at current index instead of calling failCurrent', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.begin({
    conversations: [
      { url: 'https://gemini.google.com/u/1/app/gem-1', title: 'Gem 1' },
      { url: 'https://gemini.google.com/u/1/app/gem-2', title: 'Gem 2' }
    ]
  });
  const page = world.boot('https://gemini.google.com/u/1/app/gem-1', {
    onScan: async () => {
      throw Object.assign(new Error('Google session redirected to accounts.google.com'), { code: 'AUTH' });
    }
  });
  await waitFor(() => world.state().status === 'paused', 'durable AUTH pause; toasts: ' + page.toasts.join(' | '));
  assert.equal(world.state().pause.code, 'AUTH');
  assert.equal(world.state().index, 0, 'queue did NOT skip Gem 1');
  assert.equal(world.state().errors.length, 0, 'Gem 1 was NOT marked failed');
  assert.deepEqual(page.assigned, [], 'did not navigate to Gem 2');
});

test('19. content/ui.js regression: null retryAfterMs does not coerce to 0ms, .dup-badge renders, move-down (↓) swaps order, and countdown cleans up on Cancel', OPTS, async (t) => {
  const world = createWorld(t);
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://claude.ai/chat/a' });
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLoc = globalThis.location;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.location = dom.window.location;
  delete require.cache[require.resolve('../content/ui.js')];
  require('../content/ui.js');
  t.after(() => {
    delete require.cache[require.resolve('../content/ui.js')];
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.location = prevLoc;
    dom.window.close();
  });

  const UI = globalThis.DSX.ui;
  UI.mount();
  UI.buildPanel({ project() {}, projectLink() {}, resume() {}, whole() {}, target() {}, browse() {}, archive() {}, cancel() {} });
  assert.equal(UI.resumeButton.textContent, 'Resume paused collection');
  assert.equal(UI.cancelButton.textContent, 'Cancel collection');

  assert.match(UI.describePause({ pause: { code: 'RATE_LIMIT', retryAfterMs: null } }), /Wait a few minutes/);
  assert.match(UI.describePause({ pause: { code: 'RATE_LIMIT', retryAfterMs: 3100 } }), /Wait about 4 s/);

  let startedSelection = null;
  UI.projectPicker([
    {
      name: 'Recents',
      label: 'Recents',
      conversations: [
        { url: 'https://claude.ai/chat/dup-x/', title: 'First Chat' },
        { url: 'https://claude.ai/share/dup-x', title: 'Second Share' }
      ]
    }
  ], (sel) => { startedSelection = sel; });

  assert.equal(UI.root.querySelectorAll('.dup-badge').length, 2);
  Array.from(UI.root.querySelectorAll('button')).find((b) => /Select all shown/.test(b.textContent)).click();
  Array.from(UI.root.querySelectorAll('button')).filter((b) => b.textContent === '↓')[0].click();
  Array.from(UI.root.querySelectorAll('button')).find((b) => b.textContent === 'Start collection').click();
  assert.deepEqual(
    startedSelection.conversations.map((c) => [c.exportOrder, c.title]),
    [[1, 'Second Share'], [2, 'First Chat']]
  );

  const prog = UI.progress('Countdown test', { onCancel: async () => true });
  prog.countdown(10000, 'Rate limited');
  Array.from(UI.root.querySelectorAll('button')).find((b) => b.textContent === 'Cancel collection').click();
  prog.close();
});
