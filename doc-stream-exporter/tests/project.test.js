const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

test('project discovery collects unique same-site conversation links from navigation', async () => {
  const dom = new JSDOM(`
    <nav>
      <a href="/c/11111111-1111-4111-8111-111111111111">First discussion</a>
      <a href="/c/22222222-2222-4222-8222-222222222222">Second discussion</a>
      <a href="/c/11111111-1111-4111-8111-111111111111">First discussion duplicate</a>
      <a href="https://example.com/c/33333333-3333-4333-8333-333333333333">External</a>
      <a href="/settings">Settings</a>
    </nav>
    <main><a href="/c/44444444-4444-4444-8444-444444444444">Not in sidebar</a></main>
  `, { url: 'https://chatgpt.com/g/g-p-example/project' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const items = await project.discover();
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((item) => item.title), ['First discussion', 'Second discussion']);
  assert.ok(items.every((item) => item.platform === 'ChatGPT'));
});

test('manual ordering is preserved unless title sorting is explicitly requested', () => {
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const items = [{ title: 'Z' }, { title: 'A' }];
  assert.deepEqual(project.order(items).map((x) => x.title), ['Z', 'A']);
  assert.deepEqual(project.order(items, 'title').map((x) => x.title), ['A', 'Z']);
});

test('Gemini discovery accepts conversation routes and rejects unrelated app pages', async () => {
  const dom = new JSDOM(`
    <aside>
      <a href="/app/conversation-123">Gemini conversation</a>
      <a href="/app/conversation-456">Another conversation</a>
      <a href="/settings">Settings</a>
      <a href="https://example.com/app/conversation-789">External</a>
    </aside>
  `, { url: 'https://gemini.google.com/app/project-home' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const items = await project.discover();
  assert.equal(items.length, 2);
  assert.ok(items.every((item) => item.platform === 'Gemini'));
  assert.deepEqual(items.map((item) => item.title), ['Gemini conversation', 'Another conversation']);
});

test('manual order helper returns a separate array without changing the source list', () => {
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const items = [{ title: 'Third' }, { title: 'First' }, { title: 'Second' }];
  const ordered = project.order(items);
  assert.notEqual(ordered, items);
  assert.deepEqual(items.map((x) => x.title), ['Third', 'First', 'Second']);
  assert.deepEqual(ordered.map((x) => x.title), ['Third', 'First', 'Second']);
});


test('section discovery separates pinned, projects, recents and unclassified conversations', async () => {
  const dom = new JSDOM(`
    <aside>
      <section><h2>Pinned</h2><a href="/c/pinned-1">Pinned item</a></section>
      <section><h2>Projects</h2><div><a href="/c/project-1">Project conversation</a></div></section>
      <section><h2>Recents</h2><a href="/c/recent-1">Recent item</a></section>
      <div><a href="/c/unknown-1">Unclassified item</a></div>
    </aside>
  `, { url: 'https://chatgpt.com/' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const groups = await require('../content/project.js').project.discoverSections();
  const byName = Object.fromEntries(groups.map((group) => [group.name, group.conversations.map((item) => item.title)]));
  assert.deepEqual(byName.Pinned, ['Pinned item']);
  assert.deepEqual(byName.Projects, ['Project conversation']);
  assert.deepEqual(byName.Recents, ['Recent item']);
  assert.deepEqual(byName['Other / unclassified'], ['Unclassified item']);
});


test('project folders are discovered as separate controls, not conversation links', async () => {
  const dom = new JSDOM(`
    <aside>
      <section>
        <h2>Projects</h2>
        <button aria-label="Project folder: Mega-doc-exporter"><svg><path d="M3 4h7l2 2h9v12H3z"></path></svg>Mega-doc-exporter</button>
        <a href="/c/project-chat-1">A conversation in a project</a>
      </section>
    </aside>
  `, { url: 'https://chatgpt.com/' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const groups = await project.discoverSections();
  const projects = groups.find((group) => group.name === 'Projects');
  assert.ok(projects);
  assert.equal(projects.conversations.length, 1);
  assert.equal(projects.folders.length, 1);
  assert.match(projects.folders[0].title, /Mega-doc-exporter/);
  assert.equal(projects.folders[0].kind, 'project-folder');
});

test('opening a discovered folder clicks its control and refreshes sidebar discovery', async () => {
  const dom = new JSDOM(`
    <aside>
      <section><h2>Projects</h2>
        <button aria-label="Project folder: Research">Research</button>
      </section>
    </aside>
  `, { url: 'https://chatgpt.com/' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const groups = await project.discoverSections();
  const folder = groups.find((group) => group.name === 'Projects').folders[0];
  let clicked = false;
  folder.element.addEventListener('click', () => { clicked = true; });
  const refreshed = await project.openFolder(folder);
  assert.equal(clicked, true);
  assert.ok(Array.isArray(refreshed));
});


test('project folder labels normalize repeated whitespace from accessible names', async () => {
  const dom = new JSDOM(`
    <aside>
      <section><h2>Projects</h2>
        <button aria-label="Project folder:   Mega-doc-exporter   Archive">Open</button>
      </section>
    </aside>
  `, { url: 'https://chatgpt.com/' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const groups = await require('../content/project.js').project.discoverSections();
  const folder = groups.find((group) => group.name === 'Projects').folders[0];
  assert.equal(folder.title, 'Project folder: Mega-doc-exporter Archive');
});


test('opening a project folder waits for asynchronously inserted conversation links', async () => {
  const dom = new JSDOM(`
    <aside>
      <section><h2>Projects</h2>
        <button aria-label="Project folder: Async Research">Async Research</button>
      </section>
    </aside>
  `, { url: 'https://chatgpt.com/' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const groups = await project.discoverSections();
  const folder = groups.find((group) => group.name === 'Projects').folders[0];
  folder.element.addEventListener('click', () => {
    setTimeout(() => {
      const link = dom.window.document.createElement('a');
      link.href = '/c/async-project-conversation';
      link.textContent = 'Newly loaded project conversation';
      folder.element.closest('aside').appendChild(link);
    }, 30);
  });
  const refreshed = await project.openFolder(folder);
  const projects = refreshed.find((group) => group.name === 'Projects');
  assert.ok(projects);
  assert.ok(projects.conversations.some((item) => item.url.endsWith('/c/async-project-conversation')));
});

test('same-named project folders remain distinct when stable project IDs differ', async () => {
  const dom = new JSDOM(`
    <aside>
      <section><h2>Projects</h2>
        <button data-project-id="project-a" aria-label="Project folder: Shared">Shared</button>
        <button data-project-id="project-b" aria-label="Project folder: Shared">Shared</button>
      </section>
    </aside>
  `, { url: 'https://chatgpt.com/' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const groups = await require('../content/project.js').project.discoverSections();
  const folders = groups.find((group) => group.name === 'Projects').folders;
  assert.equal(folders.length, 2);
  assert.notEqual(folders[0].id, folders[1].id);
});


test('queue failure advances exactly one item and records the failure', async () => {
  const previousChrome = global.chrome;
  const storage = {};
  global.chrome = { storage: { local: {
    async get(key) { return { [key]: storage[key] }; },
    async set(value) { Object.assign(storage, value); },
    async remove(key) { delete storage[key]; }
  } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = {
    status: 'running', index: 0, errors: [],
    conversations: [
      { url: 'https://chatgpt.com/c/one', title: 'First', exportOrder: 1, status: 'pending' },
      { url: 'https://chatgpt.com/c/two', title: 'Second', exportOrder: 2, status: 'pending' }
    ]
  };
  try {
    await project.setState(state);
    await project.failCurrent(state, 'Page did not load');
    const saved = await project.getState();
    assert.equal(saved.index, 1);
    assert.equal(saved.conversations[0].status, 'failed');
    assert.equal(saved.conversations[0].error, 'Page did not load');
    assert.equal(saved.conversations[1].status, 'pending');
    assert.equal(saved.errors.length, 1);
    assert.equal(project.current(saved).url, 'https://chatgpt.com/c/two');
  } finally {
    global.chrome = previousChrome;
  }
});

test('cancel preserves queue records and marks the state cancelled', async () => {
  const previousChrome = global.chrome;
  const storage = {};
  global.chrome = { storage: { local: {
    async get(key) { return { [key]: storage[key] }; },
    async set(value) { Object.assign(storage, value); },
    async remove(key) { delete storage[key]; }
  } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = { status: 'running', index: 0, errors: [], conversations: [{ url: 'https://chatgpt.com/c/one', status: 'pending' }] };
  try {
    await project.setState(state);
    const cancelled = await project.cancel();
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.conversations.length, 1);
    assert.equal((await project.getState()).status, 'cancelled');
  } finally {
    global.chrome = previousChrome;
  }
});

test('finish marks the queue complete without changing conversation order', async () => {
  const previousChrome = global.chrome;
  const storage = {};
  global.chrome = { storage: { local: {
    async get(key) { return { [key]: storage[key] }; },
    async set(value) { Object.assign(storage, value); },
    async remove(key) { delete storage[key]; }
  } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = { status: 'running', index: 2, errors: [], conversations: [
    { url: 'https://chatgpt.com/c/one', exportOrder: 1 },
    { url: 'https://chatgpt.com/c/two', exportOrder: 2 }
  ] };
  try {
    await project.setState(state);
    const finished = await project.finish(state);
    assert.equal(finished.status, 'complete');
    assert.ok(finished.completedAt);
    assert.deepEqual(finished.conversations.map((item) => item.exportOrder), [1, 2]);
  } finally {
    global.chrome = previousChrome;
  }
});


test('begin rejects duplicate conversation URLs before clearing existing records', async () => {
  const previousChrome = global.chrome;
  const storage = {};
  global.chrome = { storage: { local: {
    async get(key) { return { [key]: storage[key] }; },
    async set(value) { Object.assign(storage, value); },
    async remove(key) { delete storage[key]; }
  } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  let clearCalls = 0;
  const originalClearRecords = project.clearRecords;
  project.clearRecords = async () => { clearCalls++; };
  try {
    await assert.rejects(project.begin({ conversations: [
      { url: 'https://chatgpt.com/c/duplicate' },
      { url: 'https://chatgpt.com/c/duplicate?source=sidebar' }
    ] }), /selected more than once/i);
    assert.equal(clearCalls, 0);
    assert.equal(await project.getState(), null);
  } finally {
    project.clearRecords = originalClearRecords;
    global.chrome = previousChrome;
  }
});

test('begin rejects non-HTTPS and malformed conversation URLs before clearing records', async () => {
  const previousChrome = global.chrome;
  global.chrome = { storage: { local: { async get() { return {}; }, async set() {}, async remove() {} } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  let clearCalls = 0;
  const originalClearRecords = project.clearRecords;
  project.clearRecords = async () => { clearCalls++; };
  try {
    await assert.rejects(project.begin({ conversations: [{ url: 'http://chatgpt.com/c/insecure' }] }), /HTTPS/i);
    await assert.rejects(project.begin({ conversations: [{ url: 'not a url' }] }), /invalid URL/i);
    assert.equal(clearCalls, 0);
  } finally {
    project.clearRecords = originalClearRecords;
    global.chrome = previousChrome;
  }
});

test('finish refuses to complete a queue that still has pending conversations', async () => {
  const previousChrome = global.chrome;
  const storage = {};
  global.chrome = { storage: { local: {
    async get(key) { return { [key]: storage[key] }; },
    async set(value) { Object.assign(storage, value); },
    async remove(key) { delete storage[key]; }
  } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = { status: 'running', index: 0, errors: [], conversations: [
    { url: 'https://chatgpt.com/c/one', status: 'pending' }
  ] };
  try {
    await assert.rejects(project.finish(state), /remain pending/i);
    assert.equal((await project.getState()), null);
  } finally {
    global.chrome = previousChrome;
  }
});


test('completeCurrent does not advance in-memory queue when Chrome state persistence fails', async () => {
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = {
    status: 'running', index: 0,
    conversations: [{ url: 'https://chatgpt.com/c/one', title: 'One', exportOrder: 1, status: 'pending', error: null }]
  };
  let saved = null;
  let shouldFail = true;
  const originalSave = project.saveRecord;
  const originalSet = project.setState;
  const originalGet = project.getState;
  project.getState = async () => state; // the stored queue still matches this tab's copy
  project.saveRecord = async (record) => { saved = record; };
  project.setState = async (next) => {
    if (shouldFail) throw new Error('simulated chrome.storage failure');
    return next;
  };
  try {
    await assert.rejects(project.completeCurrent(state, { segments: [{ text: 'captured' }] }), /simulated chrome.storage failure/);
    assert.ok(saved, 'IndexedDB save was attempted before state persistence');
    assert.equal(state.index, 0);
    assert.equal(state.conversations[0].status, 'pending');
    shouldFail = false;
    await project.completeCurrent(state, saved);
    assert.equal(state.index, 1);
    assert.equal(state.conversations[0].status, 'complete');
  } finally {
    project.saveRecord = originalSave;
    project.setState = originalSet;
    project.getState = originalGet;
  }
});


test('failCurrent does not advance queue state when Chrome storage rejects the write', async () => {
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = {
    status: 'running', index: 0, errors: [],
    conversations: [{ url: 'https://chatgpt.com/c/one', title: 'One', status: 'pending', error: null }]
  };
  const originalSet = project.setState;
  const originalGet = project.getState;
  project.getState = async () => state; // the stored queue still matches this tab's copy
  project.setState = async () => { throw new Error('simulated storage failure'); };
  try {
    await assert.rejects(project.failCurrent(state, 'capture failed'), /simulated storage failure/);
    assert.equal(state.index, 0);
    assert.equal(state.conversations[0].status, 'pending');
    assert.equal(state.errors.length, 0);
  } finally {
    project.setState = originalSet;
    project.getState = originalGet;
  }
});


test('pause records a durable reason without advancing or marking the current conversation complete', async () => {
  const previousChrome = global.chrome;
  const storage = {};
  global.chrome = { storage: { local: {
    async get(key) { return { [key]: storage[key] }; },
    async set(value) { Object.assign(storage, value); },
    async remove(key) { delete storage[key]; }
  } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = {
    status: 'running', index: 0, errors: [],
    conversations: [
      { url: 'https://chatgpt.com/c/one', title: 'First', status: 'pending' },
      { url: 'https://chatgpt.com/c/two', title: 'Second', status: 'pending' }
    ]
  };
  try {
    await project.setState(state);
    await project.pause(state, 'Scanner did not confirm the end.');
    const saved = await project.getState();
    assert.equal(saved.status, 'paused');
    assert.match(saved.pauseReason, /did not confirm/);
    assert.equal(saved.index, 0);
    assert.equal(saved.conversations[0].status, 'pending');
    assert.equal(saved.conversations[1].status, 'pending');
  } finally {
    global.chrome = previousChrome;
  }
});

test('pause refuses to change a non-running queue', async () => {
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  await assert.rejects(project.pause({ status: 'complete', index: 0, conversations: [] }, 'reason'), /running collection/i);
});


test('resume changes only a paused queue back to running without advancing its index', async () => {
  const previousChrome = global.chrome;
  const storage = {};
  global.chrome = { storage: { local: {
    async get(key) { return { [key]: storage[key] }; },
    async set(value) { Object.assign(storage, value); },
    async remove(key) { delete storage[key]; }
  } } };
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  const state = {
    status: 'paused', index: 1, pauseReason: 'Incomplete scan', errors: [],
    conversations: [
      { url: 'https://chatgpt.com/c/one', status: 'complete' },
      { url: 'https://chatgpt.com/c/two', status: 'pending' }
    ]
  };
  try {
    await project.setState(state);
    await project.resume(state);
    const saved = await project.getState();
    assert.equal(saved.status, 'running');
    assert.equal(saved.pauseReason, null);
    assert.equal(saved.index, 1);
    assert.equal(saved.conversations[0].status, 'complete');
    assert.equal(saved.conversations[1].status, 'pending');
  } finally {
    global.chrome = previousChrome;
  }
});

test('resume refuses to change a queue that is not paused', async () => {
  global.DSX = {};
  delete require.cache[require.resolve('../content/project.js')];
  const project = require('../content/project.js').project;
  await assert.rejects(project.resume({ status: 'running', index: 0, conversations: [] }), /paused collection/i);
});
