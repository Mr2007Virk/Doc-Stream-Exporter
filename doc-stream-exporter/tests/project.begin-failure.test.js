/*
 * Stage 1: collection-start data safety.
 * Each test states the behaviour the product SHOULD have. Some are expected to
 * fail until P.begin() / clearRecords() are fixed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, waitFor, settle, HOME } = require('./helpers/collection-harness.js');

const url = (id) => 'https://chatgpt.com/c/' + id;
const A = url('a'); // old record, re-selected (as a ?query variant)
const B = url('b'); // old record, re-selected
const D = url('d'); // pending in the old paused/running queue
const E = url('e'); // new to the second selection
const C = url('unrelated'); // old record belonging to no queue
const STATES = ['paused', 'running', 'complete'];
const NEW_SELECTION = { conversations: [{ url: A + '?model=x', title: 'A' }, { url: B, title: 'B' }, { url: E, title: 'E' }] };
const OPTS = { timeout: 30000 };

const oldRecord = (u, order) => ({
  url: u, title: 'Title ' + order, exportOrder: order, capturedAt: '2026-01-01T00:00:00.000Z',
  segments: [{ id: 1, order: 1, text: 'OLD capture of ' + new URL(u).pathname }],
  attachments: [{ name: 'f.bin', status: 'downloaded', filePath: 'attachments/001-f.bin', data: new Uint8Array([0, order, 255]) }],
  capture: { complete: true, warnings: [] }
});

async function seed(world, status) {
  const ids = status === 'complete' ? [A, B] : [A, B, D];
  for (const [u, order] of [[A, 1], [B, 2], [C, 9]]) await world.P.saveRecord(oldRecord(u, order));
  await world.P.setState({
    version: 1, status, format: 'structured', startedAt: '2026-01-01T00:00:00.000Z',
    index: status === 'complete' ? ids.length : 2, errors: [],
    conversations: ids.map((u, i) => ({
      id: u, url: u, title: 'Title ' + (i + 1), exportOrder: i + 1,
      status: u === D ? 'pending' : 'complete', error: null
    }))
  });
  world.collisionKey = C;
  world.setCalls = 0;
  world.transactions.length = 0;
  return world.snapshot();
}

const terminal = (world) => waitFor(
  () => world.transactions.length > 0 && world.transactions[0].events.some((e) => e === 'abort' || e === 'complete'),
  'the clear transaction to commit or abort'
);

/* ---------- controls: prove the harness itself behaves ---------- */

test('control: without a fault the clear transaction commits and is logged', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'complete');
  await world.P.clearRecords([A, B]);
  assert.deepEqual(world.transactions[0].events, ['complete']);
  assert.deepEqual(world.transactions[0].requests.map((r) => r.outcome), ['success', 'success']);
  assert.deepEqual((await world.dump()).map((r) => r.url), [C]);
  assert.deepEqual(Object.values(world.fired), [0, 0, 0, 0, 0]);
});

test('control: an untouched paused queue resumes and exports a complete ZIP', OPTS, async (t) => {
  const world = createWorld(t);
  await seed(world, 'paused');
  const page = world.boot(D);
  await waitFor(() => page.handlers, 'panel');
  await page.handlers.resume();
  await waitFor(() => page.download, 'ZIP offer; toasts: ' + page.toasts.join(' | '));
  const zip = await world.download(page);
  assert.equal([...zip.keys()].filter((n) => n.endsWith('/conversation.json')).length, 3);
});

/* ---------- S0 ---------- */

test('S0: first collection saves a pending queue and leaves unrelated records alone', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.saveRecord(oldRecord(C, 9));
  const before = await world.dump();
  await world.P.begin(NEW_SELECTION);
  const state = world.state();
  assert.equal(state.status, 'running');
  assert.equal(state.index, 0);
  assert.deepEqual(state.conversations.map((c) => [c.url, c.status]), [[A, 'pending'], [B, 'pending'], [E, 'pending']]);
  assert.deepStrictEqual(await world.dump(), before);
});

for (const status of STATES) {
  test(`S1 [old ${status}]: rejected state save keeps old state and records`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.storageFault = 'reject';
    await assert.rejects(world.P.begin(NEW_SELECTION), /INJECTED chrome\.storage write failure/);
    assert.equal(world.fired.storageReject, 1, 'fault did not fire');
    await world.assertPreserved(before);
  });

  test(`S2 [old ${status}]: failed delete request rolls the whole clear back`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.idbFault = 'delete-error';
    const outcome = await settle(world.P.begin(NEW_SELECTION));
    await terminal(world);
    assert.equal(world.fired.deleteError, 1, 'fault did not fire');
    const [tx] = world.transactions;
    assert.equal(tx.requests[0].outcome, 'success', 'an earlier delete must have succeeded for rollback to mean anything');
    assert.equal(tx.requests[1].outcome, 'ConstraintError');
    assert.ok(tx.events.includes('abort'), 'transaction did not abort: ' + tx.events);
    assert.ok(!tx.events.includes('complete'));
    assert.equal(outcome.status, 'rejected');
    assert.equal(world.setCalls, 0, 'state was written after a failed clear');
    await world.assertPreserved(before);
  });

  test(`S3a [old ${status}]: abort with requests pending rejects and keeps data`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.idbFault = 'abort-early';
    const outcome = await settle(world.P.begin(NEW_SELECTION));
    await terminal(world);
    assert.equal(world.fired.abortEarly, 1, 'fault did not fire');
    assert.ok(world.transactions[0].events.includes('abort'));
    assert.ok(!world.transactions[0].events.includes('complete'));
    assert.equal(outcome.status, 'rejected');
    assert.equal(world.setCalls, 0);
    await world.assertPreserved(before);
  });

  test(`S3b [old ${status}]: abort with no error event still settles`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.idbFault = 'abort-late';
    const outcome = await settle(world.P.begin(NEW_SELECTION));
    await terminal(world);
    assert.equal(world.fired.abortLate, 1, 'fault did not fire');
    assert.deepEqual(world.transactions[0].events, ['abort'], 'expected an abort with no error event');
    assert.equal(world.setCalls, 0);
    await world.assertPreserved(before);
    assert.equal(outcome.status, 'rejected', 'begin() did not settle after the transaction aborted');
  });

  test(`S4 [old ${status}]: SIMULATED interruption before state save, then reload`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.storageFault = 'hang'; // execution stops here; no error ever reaches the application
    const outcome = await settle(world.P.begin(NEW_SELECTION));
    assert.equal(world.fired.storageHang, 1, 'interruption point was not reached');
    assert.equal(outcome.status, 'pending', 'an interruption must not look like an application error');
    world.reload();
    assert.deepStrictEqual(await world.P.getState(), before.state);
    await world.assertPreserved(before);
  });

  test(`S6 [old ${status}]: records outside the selection survive a rejected save`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.storageFault = 'reject';
    await assert.rejects(world.P.begin(NEW_SELECTION), /INJECTED/);
    assert.equal(world.fired.storageReject, 1);
    assert.deepStrictEqual((await world.dump()).find((r) => r.url === C), before.records.find((r) => r.url === C));
  });

  test(`S6 [old ${status}]: records overlapped by ?query and #hash variants survive a rejected save`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.storageFault = 'reject';
    await assert.rejects(world.P.begin({ conversations: [{ url: A + '?model=x' }, { url: B + '#latest' }] }), /INJECTED/);
    assert.equal(world.fired.storageReject, 1);
    await world.assertPreserved(before);
  });

  test(`S8 [old ${status}]: database that cannot open rejects before any change`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    await world.raiseDbVersion();
    const outcome = await settle(world.P.begin(NEW_SELECTION));
    assert.deepEqual(world.openErrors, ['VersionError'], 'fault did not fire');
    assert.equal(outcome.status, 'rejected');
    assert.equal(world.setCalls, 0);
    await world.assertPreserved(before);
  });
}

/*
 * S5 expected recovery: the saved new queue wins. The next page load opens the
 * first conversation, marks nothing complete from earlier data, and captures it
 * fresh once that page is open.
 */
for (const status of STATES) {
  test(`S5 [old ${status}]: state saved but not navigated recovers on next load`, OPTS, async (t) => {
    const world = createWorld(t);
    await seed(world, status);
    await world.P.begin(NEW_SELECTION); // stop here: location.assign never runs

    const home = world.boot(HOME);
    await waitFor(() => home.assigned.length, 'navigation to the first conversation');
    assert.deepEqual(home.assigned, [A]);
    assert.equal(home.scans, 0);
    assert.equal(world.state().status, 'running');
    assert.equal(world.state().index, 0);
    assert.ok(world.state().conversations.every((c) => c.status === 'pending'));

    const first = world.boot(A);
    await waitFor(() => first.assigned.length, 'capture of A then navigation to B');
    assert.equal(first.scans, 1);
    assert.deepEqual(first.assigned, [B]);
    const record = (await world.dump()).find((r) => r.url === A);
    assert.equal(record.segments[0].text, 'NEW capture of /c/a');
  });
}

for (const status of STATES) {
  test(`S9 [old ${status}]: stale records, including query variants, are never counted as new`, OPTS, async (t) => {
    const world = createWorld(t);
    await seed(world, status);
    const variant = A + '?model=x';
    await world.P.saveRecord(oldRecord(variant, 7)); // record keyed by a pre-canonicalisation URL
    await world.P.begin({ conversations: [{ url: variant, title: 'A' }, { url: B + '#latest', title: 'B' }] });
    assert.deepEqual(world.state().conversations.map((c) => c.url), [A, B]);

    const home = world.boot(HOME);
    await waitFor(() => home.assigned.length || home.download, 'first step of the new collection');
    assert.deepEqual(home.assigned, [A], 'a stale record was accepted instead of opening the conversation');
    assert.equal(world.state().index, 0);

    const first = world.boot(A + '?model=y');
    await waitFor(() => first.assigned.length, 'navigation to B');
    assert.equal(first.scans, 1);
    assert.deepEqual(first.assigned, [B]);

    const second = world.boot(B);
    await waitFor(() => second.download, 'ZIP offer; toasts: ' + second.toasts.join(' | '));
    assert.equal(second.scans, 1);
    assert.deepEqual(world.state().errors, []);

    const records = new Map((await world.dump()).map((r) => [r.url, r]));
    for (const u of [A, B]) {
      assert.equal(records.get(u).segments[0].text, 'NEW capture of ' + new URL(u).pathname);
      assert.notEqual(records.get(u).capturedAt, '2026-01-01T00:00:00.000Z');
    }
    const zip = await world.download(second);
    const saved = [...zip].filter(([n]) => n.endsWith('/conversation.json')).map(([, d]) => JSON.parse(d));
    assert.deepEqual(saved.map((c) => [c.sourceUrl, c.segments[0].text]), [[A, 'NEW capture of /c/a'], [B, 'NEW capture of /c/b']]);
    assert.ok(![...zip.values()].some((d) => d.includes('OLD capture')), 'stale content in ZIP');
  });

  test(`S10 [old ${status}]: failed new capture does not fall back to the old record`, OPTS, async (t) => {
    const world = createWorld(t);
    await seed(world, status);
    await world.P.begin({ conversations: [{ url: A + '?model=x', title: 'A' }, { url: B, title: 'B' }] });

    const first = world.boot(A + '?model=x', { failScan: true });
    await waitFor(() => first.assigned.length, 'navigation to B after the failed capture');
    assert.equal(first.scanFailures, 1, 'fault did not fire');
    assert.deepEqual(world.state().conversations.map((c) => c.status), ['failed', 'pending']);
    assert.match(world.state().conversations[0].error, /INJECTED scan failure/);

    const second = world.boot(B);
    await waitFor(() => second.download, 'ZIP offer; toasts: ' + second.toasts.join(' | '));
    const zip = await world.download(second);
    const saved = [...zip].filter(([n]) => n.endsWith('/conversation.json')).map(([, d]) => JSON.parse(d));
    assert.deepEqual(saved.map((c) => c.sourceUrl), [B]);
    assert.ok(![...zip.values()].some((d) => d.includes('OLD capture')), 'stale content in ZIP');
    assert.deepEqual(JSON.parse(zip.get('project-manifest.json')).failedConversations.map((c) => c.url), [A]);
    assert.equal(world.state().errors.length, 1);
  });
}

/*
 * S11 covers paused and running only. A complete queue has no resume or
 * re-export path in main.js, so there is no product flow to drive for it.
 */
for (const status of ['paused', 'running']) {
  test(`S11 [old ${status}]: after a failed start the old archive still exports in full`, OPTS, async (t) => {
    const world = createWorld(t);
    const before = await seed(world, status);
    world.storageFault = 'reject';
    await assert.rejects(world.P.begin(NEW_SELECTION), /INJECTED/);
    assert.equal(world.fired.storageReject, 1, 'fault did not fire');
    assert.deepStrictEqual(world.state(), before.state);

    const page = world.boot(D); // a running queue continues by itself
    if (status === 'paused') {
      await waitFor(() => page.handlers, 'panel');
      await page.handlers.resume();
    }
    await waitFor(() => page.download || page.toasts.some((m) => /stopped/i.test(m)), 'export or a stop message');
    assert.ok(page.download, 'no ZIP offered. Queue status: ' + world.state().status + '. ' + page.toasts.join(' | '));

    const zip = await world.download(page);
    const saved = [...zip].filter(([n]) => n.endsWith('/conversation.json')).map(([, d]) => JSON.parse(d));
    assert.deepEqual(saved.map((c) => [c.sourceUrl, c.segments[0].text]),
      [[A, 'OLD capture of /c/a'], [B, 'OLD capture of /c/b'], [D, 'NEW capture of /c/d']]);
    for (const [prefix, order] of [['001', 1], ['002', 2]]) {
      const name = [...zip.keys()].find((n) => n.startsWith('conversations/' + prefix) && n.endsWith('attachments/001-f.bin'));
      assert.deepEqual([...zip.get(name)], [0, order, 255], 'old attachment bytes differ');
    }
    assert.equal(world.state().status, 'complete');
    assert.ok(world.state().conversations.every((c) => c.status === 'complete'));
    const after = new Map((await world.dump()).map((r) => [r.url, r]));
    before.records.forEach((r) => assert.deepStrictEqual(after.get(r.url), r));
  });
}
