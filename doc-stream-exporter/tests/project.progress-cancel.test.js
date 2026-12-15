/*
 * Cancel from the progress card while a collection is running. Uses the real main.js bootstrap
 * and the real project queue (fake IndexedDB, stubbed scanner). Not a real-Chrome test.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

const OPTS = { timeout: 30000 };
const url = (id) => 'https://chatgpt.com/c/' + id;
const A = url('a');
const B = url('b');
const SEL = { conversations: [{ url: A, title: 'A' }, { url: B, title: 'B' }] };

function withConfirm(t, answer) {
  globalThis.confirm = () => answer;
  t.after(() => { delete globalThis.confirm; });
}
const stopped = (page) => page.toasts.some((m) => /Collection stopped/.test(m));

test('the collection progress card is given an onCancel handler', OPTS, async (t) => {
  const world = createWorld(t);
  await world.P.begin(SEL);
  const page = world.boot(A, { onScan: async () => { assert.equal(typeof page.progressOptions.onCancel, 'function'); } });
  await waitFor(() => page.scans > 0, 'scan started');
  assert.equal(typeof page.progressOptions.onCancel, 'function');
});

test('progress-card Cancel during a capture: stops, saves nothing, stays cancelled, opens nothing', OPTS, async (t) => {
  withConfirm(t, true);
  const world = createWorld(t);
  await world.P.begin(SEL);
  let returned;
  const page = world.boot(A, { onScan: async (p) => { returned = await p.progressOptions.onCancel(); } });
  await waitFor(() => stopped(page), 'stop toast; toasts: ' + page.toasts.join(' | '));
  assert.equal(returned, true);
  assert.equal(world.state().status, 'cancelled');
  assert.equal(world.state().index, 0);
  assert.deepStrictEqual(await world.dump(), []);
  assert.deepEqual(page.assigned, []);
  assert.equal(page.download, null);
});

test('progress-card Cancel declined at the confirmation: collection carries on and finishes', OPTS, async (t) => {
  withConfirm(t, false);
  const world = createWorld(t);
  await world.P.begin({ conversations: [{ url: A, title: 'A' }] });
  let returned;
  const page = world.boot(A, { onScan: async (p) => { returned = await p.progressOptions.onCancel(); } });
  await waitFor(() => page.download, 'ZIP offer; toasts: ' + page.toasts.join(' | '));
  assert.equal(returned, false);
  assert.equal(world.state().status, 'complete');
  assert.equal((await world.dump()).length, 1);
  assert.equal(stopped(page), false);
});

test('progress-card Cancel during attachment downloads stops before the next file and saves nothing', OPTS, async (t) => {
  withConfirm(t, true);
  const world = createWorld(t);
  await world.P.begin({ conversations: [{ url: A, title: 'A' }] });
  let downloads = 0;
  const page = world.boot(A, {
    scanAttachments: [{ name: 'one.bin', source: 'x' }, { name: 'two.bin', source: 'x' }],
    onScan: async (p) => {
      globalThis.DSX.downloadAttachment = async () => {
        downloads++;
        if (downloads === 1) await p.progressOptions.onCancel();
        return { bytes: new Uint8Array([1, 2, 3]), mime: 'application/octet-stream' };
      };
    }
  });
  await waitFor(() => stopped(page), 'stop toast; toasts: ' + page.toasts.join(' | '));
  assert.equal(downloads, 1, 'the second attachment must not be downloaded after Cancel');
  assert.equal(world.state().status, 'cancelled');
  assert.deepStrictEqual(await world.dump(), []);
});

test('after a progress-card Cancel a new collection can start straight away', OPTS, async (t) => {
  withConfirm(t, true);
  const world = createWorld(t);
  await world.P.begin(SEL);
  const page = world.boot(A, { onScan: async (p) => { await p.progressOptions.onCancel(); } });
  await waitFor(() => stopped(page), 'stop toast');
  const next = await world.P.begin({ conversations: [{ url: B, title: 'B' }] });
  assert.equal(world.state().collectionId, next.collectionId);
  assert.equal(world.state().status, 'running');
});

test('a tab that was cancelled does not stop the next collection started in a fresh page load', OPTS, async (t) => {
  withConfirm(t, true);
  const world = createWorld(t);
  await world.P.begin(SEL);
  const first = world.boot(A, { onScan: async (p) => { await p.progressOptions.onCancel(); } });
  await waitFor(() => stopped(first), 'first stop toast');
  await world.P.begin({ conversations: [{ url: B, title: 'B' }] });
  const second = world.boot(B);
  await waitFor(() => second.download, 'second collection finishes; toasts: ' + second.toasts.join(' | '));
  assert.equal(world.state().status, 'complete');
  assert.equal(stopped(second), false);
});
