/*
 * Stale in-memory queue: a capturing tab holds its queue state in memory while Cancel
 * (or another tab) changes the stored state. Every queue writer must re-read the stored
 * state and refuse to overwrite it. These tests keep the OLD in-memory object and use it
 * after the stored state changed, which is the real condition. Fake IndexedDB only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

const OPTS = { timeout: 30000 };
const url = (id) => 'https://chatgpt.com/c/' + id;
const A = url('a');
const B = url('b');
const SEL = { conversations: [{ url: A, title: 'A' }, { url: B, title: 'B' }] };
const cap = (text) => ({ segments: [{ id: 1, order: 1, text }], capture: { complete: true, warnings: [] } });
const CHANGED = (e) => e && e.code === 'DSX_COLLECTION_CHANGED';

test('stale completeCurrent after Cancel is rejected: nothing saved, stored state stays cancelled', OPTS, async (t) => {
  const world = createWorld(t);
  const stale = await world.P.begin(SEL); // this tab's in-memory copy, status running
  await world.P.cancel();
  await assert.rejects(world.P.completeCurrent(stale, cap('LATE')), CHANGED);
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 0);
  assert.deepStrictEqual(await world.dump(), []);
  assert.equal(stale.index, 0, 'in-memory copy must not advance');
});

test('stale completeCurrent after Cancel and a NEW collection is rejected and leaves the new one alone', OPTS, async (t) => {
  const world = createWorld(t);
  const stale = await world.P.begin(SEL);
  await world.P.cancel();
  const fresh = await world.P.begin({ conversations: [{ url: A, title: 'A' }] });
  assert.notEqual(fresh.collectionId, stale.collectionId);
  await assert.rejects(world.P.completeCurrent(stale, cap('LATE')), CHANGED);
  assert.equal(world.state().collectionId, fresh.collectionId);
  assert.equal(world.state().status, 'running');
  assert.equal(world.state().index, 0);
  assert.deepStrictEqual(await world.dump(), []);
});

test('stale failCurrent / pause / finish after Cancel are rejected and stored state stays cancelled', OPTS, async (t) => {
  const world = createWorld(t);
  const s = await world.P.begin({ conversations: [{ url: A, title: 'A' }] });
  const copy = () => JSON.parse(JSON.stringify(s));
  const forFail = copy();
  const forPause = copy();
  const forFinish = copy();
  forFinish.index = forFinish.conversations.length; // tab that already captured everything
  forFinish.conversations[0].status = 'complete';
  await world.P.cancel();
  await assert.rejects(world.P.failCurrent(forFail, 'x'), CHANGED);
  await assert.rejects(world.P.pause(forPause, 'x'), CHANGED);
  await assert.rejects(world.P.finish(forFinish), CHANGED);
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 0);
  assert.deepEqual(world.state().errors, []);
});

test('a stale tab behind another tab is rejected instead of saving the same conversation twice', OPTS, async (t) => {
  const world = createWorld(t);
  const tabA = await world.P.begin(SEL);
  const tabB = JSON.parse(JSON.stringify(tabA));
  await world.P.completeCurrent(tabB, cap('FROM_TAB_B'));
  assert.equal(world.state().index, 1);
  await assert.rejects(world.P.completeCurrent(tabA, cap('FROM_TAB_A')), CHANGED);
  assert.equal(world.state().index, 1);
  const rec = (await world.P.getRecords([A], tabA.collectionId))[0];
  assert.equal(rec.segments[0].text, 'FROM_TAB_B');
});

test('Cancel landing between the record save and the state write: state stays cancelled, queue not advanced', OPTS, async (t) => {
  const world = createWorld(t);
  const state = await world.P.begin(SEL);
  const realSave = world.P.saveRecord;
  world.P.saveRecord = async (record) => { await realSave(record); await world.P.cancel(); };
  try { await assert.rejects(world.P.completeCurrent(state, cap('RACE')), CHANGED); }
  finally { world.P.saveRecord = realSave; }
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 0);
  assert.equal(state.index, 0);
});

test('unchanged storage: complete, fail, pause-free finish and legacy (no collectionId) queues still work', OPTS, async (t) => {
  const world = createWorld(t);
  const s = await world.P.begin(SEL);
  await world.P.completeCurrent(s, cap('ONE'));
  await world.P.failCurrent(s, 'second failed');
  await world.P.finish(s);
  assert.equal(world.state().status, 'complete');
  assert.equal(world.state().errors.length, 1);

  const legacy = createWorld(t);
  await legacy.P.setState({
    version: 1, status: 'running', format: 'structured', startedAt: '2026-01-01T00:00:00.000Z', index: 0, errors: [],
    conversations: [{ id: A, url: A, title: 'A', exportOrder: 1, status: 'pending', error: null }]
  });
  const loaded = await legacy.P.getState();
  assert.equal(loaded.collectionId, undefined);
  await legacy.P.completeCurrent(loaded, cap('LEGACY'));
  await legacy.P.finish(loaded);
  assert.equal(legacy.state().status, 'complete');
});

test('main.js: Cancel pressed during a capture stops the run, keeps cancelled, saves nothing, opens nothing', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.begin(SEL);
  const page = world.boot(A, { onScan: async () => { await world.P.cancel(); } });
  await waitFor(() => page.toasts.some((m) => /Collection stopped/.test(m)), 'stop toast; toasts: ' + page.toasts.join(' | '));
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 0);
  assert.deepStrictEqual(await world.dump(), []);
  assert.deepEqual(page.assigned, [], 'must not navigate on to the next conversation');
  assert.equal(page.download, null);
  assert.equal(page.scanFailures, 0);
});

test('main.js: after Cancel and a new start, the old tab does not touch the new collection', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.begin(SEL);
  let fresh = null;
  const page = world.boot(A, {
    onScan: async () => {
      await world.P.cancel();
      fresh = await world.P.begin({ conversations: [{ url: B, title: 'B' }] });
    }
  });
  await waitFor(() => page.toasts.some((m) => /Collection stopped/.test(m)), 'stop toast; toasts: ' + page.toasts.join(' | '));
  assert.equal(world.state().collectionId, fresh.collectionId);
  assert.equal(world.state().status, 'running');
  assert.equal(world.state().index, 0);
  assert.equal(world.state().errors.length, 0, 'old tab must not record a failure on the new collection');
  assert.deepStrictEqual(await world.dump(), []);
  assert.deepEqual(page.assigned, []);
});
