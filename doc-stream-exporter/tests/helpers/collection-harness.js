/*
 * Test harness for the collection-start transition.
 *
 * Real: shared.js, content/platforms.js, content/normalize.js, content/archive.js,
 * content/project.js, content/main.js, and fake-indexeddb's transaction engine.
 * Simulated: chrome.storage.local, the page, the UI, the scanner, "page reload".
 *
 * A reload here re-evaluates the modules over the same stored data. It is NOT a
 * browser or process crash and proves nothing about on-disk durability.
 *
 * Failure injection never fabricates events and never calls preventDefault or
 * stopPropagation. It either issues a request that genuinely fails or calls the
 * real transaction.abort(), and records what the transaction then did.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { IDBFactory } = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..', '..');
const MODULES = [
  'shared.js',
  'content/platforms.js',
  'content/normalize.js',
  'content/curate.js',
  'content/importers.js',
  'content/archive.js',
  'content/project.js',
  'content/main.js'
].map((f) => path.join(ROOT, f));
const MAIN_MODULE_INDEX = MODULES.length - 1;
const DB_NAME = 'dsx_project_archive_v1';
const STORE = 'records';
const STATE_KEY = 'dsx_project_collection_v1';
const HOME = 'https://chatgpt.com/';
const GLOBALS = ['indexedDB', 'chrome', 'location', 'document', 'DSX', '__dsxInstalled'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, label, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > end) assert.fail('Timed out after ' + ms + ' ms waiting for: ' + label);
    await sleep(25);
  }
}

/** Observe a promise for a bounded time without leaving the test hanging on it. */
async function settle(promise, ms = 750) {
  let timer;
  const outcome = await Promise.race([
    promise.then((value) => ({ status: 'resolved', value }), (error) => ({ status: 'rejected', error })),
    new Promise((resolve) => { timer = setTimeout(() => resolve({ status: 'pending' }), ms); })
  ]);
  clearTimeout(timer);
  return outcome;
}

const request = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

function createWorld(t) {
  const previous = GLOBALS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  const define = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });

  const factory = new IDBFactory();
  const rawOpen = factory.open.bind(factory);
  const world = {
    storage: {},
    storageFault: null,
    idbFault: null,
    fired: { storageReject: 0, storageHang: 0, deleteError: 0, abortEarly: 0, abortLate: 0 },
    setCalls: 0,
    transactions: [],
    openErrors: []
  };

  // chrome.storage.local stores JSON values, so every read and write is a copy.
  const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  define('chrome', { storage: { local: {
    async get(key) { return key in world.storage ? { [key]: copy(world.storage[key]) } : {}; },
    async set(values) {
      world.setCalls++;
      const fault = world.storageFault;
      world.storageFault = null;
      if (fault === 'reject') { world.fired.storageReject++; throw new Error('INJECTED chrome.storage write failure'); }
      if (fault === 'hang') { world.fired.storageHang++; return new Promise(() => {}); }
      Object.assign(world.storage, copy(values));
    },
    async remove(key) { delete world.storage[key]; }
  } } });

  function instrument(db) {
    const transaction = db.transaction.bind(db);
    db.transaction = (names, mode, options) => {
      const tx = transaction(names, mode, options);
      if (mode !== 'readwrite') return tx;
      const log = { events: [], requests: [] };
      world.transactions.push(log);
      ['complete', 'error', 'abort'].forEach((type) => tx.addEventListener(type, () => log.events.push(type)));
      const objectStore = tx.objectStore.bind(tx);
      tx.objectStore = (name) => {
        const store = objectStore(name);
        const realDelete = store.delete.bind(store);
        let deletes = 0;
        let fault = null;
        let last = null;
        store.delete = (key) => {
          deletes++;
          if (deletes === 1 && world.idbFault) {
            fault = world.idbFault;
            world.idbFault = null;
            // Runs after the caller has queued all its deletes, before any of them executes.
            queueMicrotask(() => {
              if (fault === 'abort-early') { world.fired.abortEarly++; tx.abort(); }
              if (fault === 'abort-late') last.addEventListener('success', () => { world.fired.abortLate++; tx.abort(); });
            });
          }
          let req;
          if (fault === 'delete-error' && deletes === 2) {
            // A genuine failing request: add() over an existing key raises ConstraintError.
            req = store.add({ url: world.collisionKey });
            req.addEventListener('error', () => { world.fired.deleteError++; });
          } else {
            req = realDelete(key);
          }
          const entry = { key, outcome: 'pending' };
          log.requests.push(entry);
          req.addEventListener('success', () => { entry.outcome = 'success'; });
          req.addEventListener('error', () => { entry.outcome = req.error.name; });
          last = req;
          return req;
        };
        return store;
      };
      return tx;
    };
  }

  factory.open = (...args) => {
    const req = rawOpen(...args);
    req.addEventListener('success', () => instrument(req.result));
    req.addEventListener('error', () => world.openErrors.push(req.error.name));
    return req;
  };
  define('indexedDB', factory);

  /** Fresh module instances over the same stored data (a simulated reload). */
  world.reload = function () {
    MODULES.forEach((file) => delete require.cache[file]);
    delete globalThis.DSX;
    delete globalThis.__dsxInstalled;
    MODULES.slice(0, MAIN_MODULE_INDEX).forEach((file) => require(file));
    world.P = globalThis.DSX.project;
    return world.P;
  };

  /** Simulated page load at `href`: runs the real main.js bootstrap. */
  world.boot = function (href = HOME, options = {}) {
    world.reload();
    const url = new URL(href);
    const page = { assigned: [], toasts: [], progressCount: 0, progressOptions: null, scans: 0, scanFailures: 0, download: null, handlers: null };
    define('location', { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, hostname: url.hostname, assign: (to) => page.assigned.push(to) });
    const main = { innerText: 'rendered conversation '.repeat(10), querySelectorAll: () => [{}] };
    define('document', { title: 'test', querySelector: () => main });
    const DSX = globalThis.DSX;
    DSX.ui = {
      mount() {}, buildPanel(handlers) { page.handlers = handlers; }, setResumeEnabled() {},
      toast(message) { page.toasts.push(message); },
      progress(title, options) { page.progressOptions = options || null; page.progressCount++; return { update() {}, close() {} }; },
      projectResult(message, download) { page.download = download; }
    };
    DSX.scanner = { async deepScan() {
      page.scans++;
      if (options.failScan) { page.scanFailures++; throw new Error('INJECTED scan failure'); }
      if (options.onScan) await options.onScan(page);
      return { segments: [{ id: 1, order: 1, text: 'NEW capture of ' + url.pathname }], attachments: options.scanAttachments || [], capture: { complete: true, warnings: [] } };
    } };
    require(MODULES[MAIN_MODULE_INDEX]);
    world.page = page;
    return page;
  };

  /** Run the real download callback and return the bytes of the ZIP it produced. */
  world.download = async function (page) {
    const saved = { create: URL.createObjectURL, revoke: URL.revokeObjectURL, timeout: globalThis.setTimeout, document: globalThis.document };
    let blob = null;
    URL.createObjectURL = (value) => { blob = value; return 'blob:test'; };
    URL.revokeObjectURL = () => {};
    define('document', { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} } });
    globalThis.setTimeout = () => 0; // main.js schedules a 60 s URL revocation
    try { page.download(); } finally {
      globalThis.setTimeout = saved.timeout;
      URL.createObjectURL = saved.create;
      URL.revokeObjectURL = saved.revoke;
      define('document', saved.document);
    }
    assert.ok(blob, 'download callback produced no Blob');
    return readZip(new Uint8Array(await blob.arrayBuffer()));
  };

  world.state = () => copy(world.storage[STATE_KEY]) || null;

  /** Read every record directly, bypassing project.js and the instrumentation. */
  world.dump = async function () {
    if (!(await factory.databases()).some((db) => db.name === DB_NAME)) return [];
    const db = await request(rawOpen(DB_NAME));
    try { return await request(db.transaction(STORE, 'readonly').objectStore(STORE).getAll()); } finally { db.close(); }
  };

  /** Make the next version-1 open fail for real with VersionError. */
  world.raiseDbVersion = async function () {
    (await request(rawOpen(DB_NAME, 2))).close();
  };

  world.snapshot = async () => ({ state: world.state(), records: await world.dump() });

  /** Old state unchanged; every old record present and unchanged. Extra records are allowed. */
  world.assertPreserved = async function (before) {
    assert.deepStrictEqual(world.state(), before.state, 'old queue state changed');
    const after = new Map((await world.dump()).map((r) => [r.url, r]));
    const missing = before.records.filter((r) => !after.has(r.url)).map((r) => r.url);
    assert.deepStrictEqual(missing, [], 'old records were deleted');
    before.records.forEach((r) => assert.deepStrictEqual(after.get(r.url), r, 'old record changed: ' + r.url));
  };

  t.after(() => {
    MODULES.forEach((file) => delete require.cache[file]);
    previous.forEach(([key, descriptor]) => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    });
  });

  world.reload();
  return world;
}

/** Minimal reader for stored (uncompressed) ZIPs. Verifies sizes, names and CRCs. */
function readZip(bytes) {
  const buf = Buffer.from(bytes);
  const crc32 = (data) => {
    let c = 0xffffffff;
    for (const byte of data) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50, 'missing end-of-central-directory');
  const entries = new Map();
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50, 'bad central directory entry');
    assert.equal(buf.readUInt16LE(at + 10), 0, 'only stored entries are expected');
    const size = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    assert.equal(buf.readUInt32LE(local), 0x04034b50, 'bad local header');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    assert.equal(data.length, size, 'truncated entry ' + name);
    assert.equal(crc32(data), buf.readUInt32LE(at + 16), 'CRC mismatch ' + name);
    entries.set(name, data);
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return entries;
}

module.exports = { createWorld, waitFor, settle, HOME };
