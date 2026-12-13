/*
 * Start guard: a new collection cannot begin while a stored collection is running,
 * paused, or complete-but-not-downloaded. Cancelled and exported collections do not
 * block. Records are never deleted by the guard, by Cancel, or by markExported.
 * Fake IndexedDB and a simulated reload only; nothing here runs in real Chrome.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

const OPTS = { timeout: 30000 };
const url = (id) => 'https://chatgpt.com/c/' + id;
const A = url('a');
const B = url('b');
const D = url('d');
const SHARED = url('shared');
const SELECTION = { conversations: [{ url: A, title: 'A' }, { url: B, title: 'B' }] };
const GUARD = /already|has not been downloaded/;

const oldRecord = (u, order) => ({
  url: u, title: 'Title ' + order, exportOrder: order, capturedAt: '2026-01-01T00:00:00.000Z',
  segments: [{ id: 1, order: 1, text: 'OLD capture of ' + new URL(u).pathname }],
  attachments: [{ name: 'f.bin', status: 'downloaded', filePath: 'attachments/001-f.bin', data: new Uint8Array([0, order, 255]) }],
  capture: { complete: true, warnings: [] }
});

async function seed(world, status, extra = {}) {
  const ids = status === 'complete' ? [A, B] : [A, B, D];
  for (const [u, order] of [[A, 1], [B, 2]]) await world.P.saveRecord(oldRecord(u, order));
  await world.P.setState(Object.assign({
    version: 1, status, format: 'structured', startedAt: '2026-01-01T00:00:00.000Z',
    index: status === 'complete' ? ids.length : 2, errors: [],
    conversations: ids.map((u, i) => ({
      id: u, url: u, title: 'Title ' + (i + 1), exportOrder: i + 1,
      status: u === D ? 'pending' : 'complete', error: null
    }))
  }, extra));
  world.setCalls = 0;
  world.transactions.length = 0;
  return world.snapshot();
}

const capture = (text) => ({ segments: [{ id: 1, order: 1, text }], capture: { complete: true, warnings: [] } });

/* ---------- the overlap bug that motivated the guard ---------- */

test('overlap: collection 2 cannot start while collection 1 is unexported, so collection 1 keeps its record', OPTS, async (t) => {
  const world = createWorld(t);
  const s1 = await world.P.begin({ conversations: [{ url: SHARED, title: 'Shared' }] });
  await world.P.completeCurrent(s1, capture('C1'));
  await world.P.finish(s1);
  await assert.rejects(world.P.begin({ conversations: [{ url: SHARED, title: 'Shared' }] }), /has not been downloaded/);
  const kept = await world.P.getRecords([SHARED], s1.collectionId);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].segments[0].text, 'C1');
  assert.equal(world.state().collectionId, s1.collectionId);
});

test('overlap: after the first collection is exported, the same URL may be collected again', OPTS, async (t) => {
  const world = createWorld(t);
  const s1 = await world.P.begin({ conversations: [{ url: SHARED, title: 'Shared' }] });
  await world.P.completeCurrent(s1, capture('C1'));
  await world.P.finish(s1);
  await world.P.markExported(s1);
  const s2 = await world.P.begin({ conversations: [{ url: SHARED, title: 'Shared' }] });
  assert.notEqual(s2.collectionId, s1.collectionId);
  assert.equal(world.state().status, 'running');
});

/* ---------- guard per stored status ---------- */

for (const status of ['running', 'paused']) {
  test(`guard [${status}]: begin is rejected and nothing changes`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    await assert.rejects(world.P.begin(SELECTION), GUARD);
    assert.equal(world.setCalls, 0, 'guard must reject before any state write');
    assert.equal(world.transactions.length, 0, 'guard must reject before any IndexedDB transaction');
    await world.assertPreserved(before);
  });
}

test('guard [complete, not exported]: begin is rejected and nothing changes', OPTS, async (t) => {
  const world = createWorld(t);
  const before = await seed(world, 'complete');
  await assert.rejects(world.P.begin(SELECTION), /has not been downloaded/);
  assert.equal(world.setCalls, 0);
  assert.equal(world.transactions.length, 0);
  await world.assertPreserved(before);
});

test('guard [complete, legacy state with no collectionId or exportedAt]: blocked until cancelled', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'complete');
  assert.equal(world.state().collectionId, undefined);
  await assert.rejects(world.P.begin(SELECTION), /has not been downloaded/);
  await world.P.cancel();
  await world.P.begin(SELECTION);
  assert.equal(world.state().status, 'running');
});

test('guard [complete, exported]: begin is allowed', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'complete', { exportedAt: '2026-01-01T01:00:00.000Z' });
  await world.P.begin(SELECTION);
  assert.equal(world.state().status, 'running');
  assert.equal(world.state().exportedAt, undefined);
});

test('guard [cancelled]: begin is allowed', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'paused');
  await world.P.cancel();
  await world.P.begin(SELECTION);
  assert.equal(world.state().status, 'running');
});

test('guard [no stored state]: begin is allowed', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.begin(SELECTION);
  assert.equal(world.state().status, 'running');
});

test('guard: an unreadable stored state rejects begin instead of starting blind', OPTS, async (t) => {
  const world = createWorld(t);
  const realGet = globalThis.chrome.storage.local.get;
  globalThis.chrome.storage.local.get = async () => { throw new Error('INJECTED storage read failure'); };
  try { await assert.rejects(world.P.begin(SELECTION), /INJECTED storage read failure/); }
  finally { globalThis.chrome.storage.local.get = realGet; }
  assert.equal(world.state(), null);
});

test('guard: invalid selections still report their own error first', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'running');
  await assert.rejects(world.P.begin({ conversations: [] }), /Select at least one conversation/);
});

/* ---------- Cancel ---------- */

for (const status of ['running', 'paused', 'complete']) {
  test(`cancel [${status}]: marks the collection cancelled and deletes no records`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    await world.P.cancel();
    assert.equal(world.state().status, 'cancelled');
    assert.deepStrictEqual(await world.dump(), before.records);
    assert.equal(world.P.blockingReason(world.state()), null);
  });
}

test('cancel: a late capture from another tab is rejected after Cancel and saves nothing', OPTS, async (t) => {
  const world = createWorld(t);
  const state = await world.P.begin(SELECTION);
  const stale = JSON.parse(JSON.stringify(state)); // what a still-capturing tab holds in memory
  await world.P.cancel();
  await world.P.getState();
  const latest = await world.P.getState();
  await assert.rejects(world.P.completeCurrent(latest, capture('LATE')), /no pending conversation/);
  assert.deepStrictEqual(await world.dump(), []);
  assert.equal(stale.status, 'running'); // the stale copy is exactly why the stored state must be re-read
});

/* ---------- markExported ---------- */

test('markExported: stamps a complete collection once, keeps its records, and survives a reload', OPTS, async (t) => {
  const world = createWorld(t);
  const s1 = await world.P.begin({ conversations: [{ url: A, title: 'A' }] });
  await world.P.completeCurrent(s1, capture('C1'));
  await world.P.finish(s1);
  const recordsBefore = await world.dump();
  const stamped = await world.P.markExported(s1);
  assert.ok(Date.parse(stamped.exportedAt));
  const first = world.state().exportedAt;
  await world.P.markExported(s1);
  assert.equal(world.state().exportedAt, first, 'a second call must not change the stamp');
  assert.deepStrictEqual(await world.dump(), recordsBefore);
  world.reload();
  assert.equal(world.P.blockingReason(await world.P.getState()), null);
});

test('markExported: ignores a collection that is not the stored one, or is not complete', OPTS, async (t) => {
  const world = createWorld(t);
  const s1 = await world.P.begin({ conversations: [{ url: A, title: 'A' }] });
  await world.P.markExported(s1); // still running
  assert.equal(world.state().exportedAt, undefined);
  await world.P.completeCurrent(s1, capture('C1'));
  await world.P.finish(s1);
  await world.P.markExported({ collectionId: 'some-other-collection' });
  assert.equal(world.state().exportedAt, undefined);
});

test('markExported: a rejected state write propagates and the collection stays blocking', OPTS, async (t) => {
  const world = createWorld(t);
  const s1 = await world.P.begin({ conversations: [{ url: A, title: 'A' }] });
  await world.P.completeCurrent(s1, capture('C1'));
  await world.P.finish(s1);
  world.storageFault = 'reject';
  await assert.rejects(world.P.markExported(s1), /INJECTED/);
  assert.notEqual(world.P.blockingReason(world.state()), null);
});

/* ---------- the real main.js download path ---------- */

test('download: clicking Download ZIP marks the collection exported, then a new start is allowed', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'paused');
  const page = world.boot(D);
  await waitFor(() => page.handlers, 'panel');
  await page.handlers.resume();
  await waitFor(() => page.download, 'ZIP offer; toasts: ' + page.toasts.join(' | '));
  assert.equal(world.state().status, 'complete');
  await assert.rejects(world.P.begin(SELECTION), /has not been downloaded/);
  await world.download(page);
  await waitFor(() => world.state().exportedAt, 'exportedAt after download');
  await world.P.begin(SELECTION);
  assert.equal(world.state().status, 'running');
});

test('download: a failed exportedAt write still downloads the ZIP and keeps blocking', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'paused');
  const page = world.boot(D);
  await waitFor(() => page.handlers, 'panel');
  await page.handlers.resume();
  await waitFor(() => page.download, 'ZIP offer');
  world.storageFault = 'reject';
  const zip = await world.download(page);
  assert.ok(zip.size > 0);
  await waitFor(() => page.toasts.some((m) => /could not be marked as exported/.test(m)), 'warning toast');
  assert.equal(world.state().exportedAt, undefined);
  await assert.rejects(world.P.begin(SELECTION), /has not been downloaded/);
});

test('cancel handler: with the panel wired, Cancel unblocks a new start and keeps records', OPTS, async (t) => {
  const world = createWorld(t);
  const before = await seed(world, 'paused');
  globalThis.confirm = () => true;
  t.after(() => { delete globalThis.confirm; });
  const page = world.boot(url('unrelated'));
  await waitFor(() => page.handlers, 'panel');
  assert.equal(typeof page.handlers.cancel, 'function');
  await page.handlers.cancel();
  assert.equal(world.state().status, 'cancelled');
  assert.deepStrictEqual(await world.dump(), before.records);
  await world.P.begin(SELECTION);
});

test('cancel handler: declining the confirmation changes nothing', OPTS, async (t) => {
  const world = createWorld(t);
  const before = await seed(world, 'paused');
  globalThis.confirm = () => false;
  t.after(() => { delete globalThis.confirm; });
  const page = world.boot(url('unrelated'));
  await waitFor(() => page.handlers, 'panel');
  await page.handlers.cancel();
  assert.deepStrictEqual(world.state(), before.state);
});

/* ---------- the old queue is still usable after a rejected start ---------- */

for (const status of ['paused', 'running']) {
  test(`after a rejected start [old ${status}] the old collection still finishes and exports in full`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    await assert.rejects(world.P.begin(SELECTION), GUARD);
    await world.assertPreserved(before);
    const page = world.boot(D);
    if (status === 'paused') {
      await waitFor(() => page.handlers, 'panel');
      await page.handlers.resume();
    }
    await waitFor(() => page.download || page.toasts.some((m) => /stopped/i.test(m)), 'export or a stop message');
    assert.ok(page.download, 'no ZIP offered. ' + page.toasts.join(' | '));
    const zip = await world.download(page);
    const saved = [...zip].filter(([n]) => n.endsWith('/conversation.json')).map(([, d]) => JSON.parse(d));
    assert.deepEqual(saved.map((c) => [c.sourceUrl, c.segments[0].text]),
      [[A, 'OLD capture of /c/a'], [B, 'OLD capture of /c/b'], [D, 'NEW capture of /c/d']]);
  });
}
