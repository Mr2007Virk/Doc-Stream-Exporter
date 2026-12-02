const test = require('node:test');
const assert = require('node:assert');

// ---- stubs for the service-worker environment ----
const store = {};
let toolbarClickHandler = null;
const toolbarMessages = [];
globalThis.chrome = {
  action: { onClicked: { addListener(fn) { toolbarClickHandler = fn; } } },
  tabs: { sendMessage(tabId, message) { toolbarMessages.push({ tabId, message }); return Promise.resolve({ ok: true }); } },
  storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) } },
  identity: { getRedirectURL: () => 'https://x.chromiumapp.org/', launchWebAuthFlow: async () => '' },
  runtime: { onConnect: { addListener() {} }, onMessage: { addListener() {} }, openOptionsPage() {} }
};
const DSX = require('../shared.js');
const bg = require('../background.js');

test('Chrome toolbar action sends the panel-toggle message to the active tab', async () => {
  assert.equal(typeof toolbarClickHandler, 'function');
  await toolbarClickHandler({ id: 42 });
  assert.deepEqual(toolbarMessages, [{ tabId: 42, message: { type: 'dsx:toggle-panel' } }]);
});

function mockFetch(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push({ url, method, body: init.body, headers: init.headers });
    for (const [pattern, handler] of routes) {
      if (pattern.test(`${method} ${url}`)) {
        const out = handler({ url, method, init });
        return new Response(JSON.stringify(out.body || {}), { status: out.status || 200 });
      }
    }
    return new Response(JSON.stringify({ message: 'no route ' + method + ' ' + url }), { status: 599 });
  };
  return calls;
}

const baseJob = () => ({
  title: 'My chat',
  layout: 'combined',
  docs: [{ name: 'My chat.txt', text: 'Hello body' }],
  attachments: [
    { idx: 0, name: 'a.csv', fileName: 'a.csv', mime: 'text/csv', size: 3, status: 'ok', embeddedText: '1,2' },
    { idx: 1, name: 'b.pdf', fileName: 'b.pdf', mime: 'application/pdf', size: 3, status: 'ok' }
  ],
  saveAttachmentFiles: true,
  embedAttachments: true
});
const files = () => new Map([
  [0, { meta: { mime: 'text/csv' }, chunks: [DSX.encodeUtf8('1,2')] }],
  [1, { meta: { mime: 'application/pdf' }, chunks: [new Uint8Array([1, 2, 3])] }]
]);

test('GitHub: new private repo, one commit containing doc + attachments', async () => {
  store.dsx_accounts = { github: { alice: { login: 'alice', token: 'tok' } }, google: {} };
  const calls = mockFetch([
    [/^POST .*\/user\/repos$/, () => ({ body: { name: 'chat-archive', private: true, default_branch: 'main', owner: { login: 'alice' } } })],
    [/^GET .*\/git\/ref\/heads\/main$/, () => ({ body: { object: { sha: 'HEAD1' } } })],
    [/^POST .*\/git\/blobs$/, () => ({ body: { sha: 'blob' + Math.random() } })],
    [/^GET .*\/git\/commits\/HEAD1$/, () => ({ body: { tree: { sha: 'TREE0' } } })],
    [/^POST .*\/git\/trees$/, () => ({ body: { sha: 'TREE1' } })],
    [/^POST .*\/git\/commits$/, () => ({ body: { sha: 'COMMIT1', html_url: 'https://github.com/alice/chat-archive/commit/COMMIT1' } })],
    [/^PATCH .*\/git\/refs\/heads\/main$/, () => ({ body: {} })]
  ]);
  const job = { ...baseJob(), destination: 'github', account: 'alice', github: { mode: 'new', repo: 'chat-archive', visibility: 'private', branch: '', path: 'exports', message: '' } };
  const res = await bg.exportToGithub(job, files(), () => {});

  const repoCall = calls.find((c) => c.url.endsWith('/user/repos'));
  assert.strictEqual(JSON.parse(repoCall.body).private, true);
  assert.strictEqual(JSON.parse(repoCall.body).name, 'chat-archive');
  assert.strictEqual(calls.filter((c) => c.url.endsWith('/git/blobs')).length, 3);
  const tree = JSON.parse(calls.find((c) => c.url.endsWith('/git/trees')).body);
  assert.strictEqual(tree.base_tree, 'TREE0');
  assert.deepStrictEqual(tree.tree.map((t) => t.path).sort(), ['exports/My chat.txt', 'exports/attachments/a.csv', 'exports/attachments/b.pdf']);
  assert.strictEqual(calls.filter((c) => c.url.endsWith('/git/commits') && c.method === 'POST').length, 1);
  assert.ok(calls.every((c) => c.headers.Authorization === 'Bearer tok'));
  // the doc blob must contain the appendix with relative links and embedded text
  const docBlob = calls.filter((c) => c.url.endsWith('/git/blobs')).map((c) => DSX.decodeUtf8(DSX.base64ToBytes(JSON.parse(c.body).content))).find((t) => t.includes('Hello body'));
  assert.match(docBlob, /attachments\/a\.csv/);
  assert.match(docBlob, /1,2/);
  assert.match(res.links[0].url, /github\.com\/alice\/chat-archive\/tree\/main\/exports/);
});

test('GitHub: existing repo without commits gives a clear error', async () => {
  store.dsx_accounts = { github: { alice: { login: 'alice', token: 'tok' } }, google: {} };
  mockFetch([
    [/^GET .*\/repos\/alice\/empty$/, () => ({ body: { name: 'empty', private: true, default_branch: 'main', owner: { login: 'alice' } } })],
    [/^GET .*\/git\/ref\/heads\/main$/, () => ({ status: 409, body: { message: 'Git Repository is empty.' } })]
  ]);
  const job = { ...baseJob(), destination: 'github', account: 'alice', github: { mode: 'existing', repo: 'alice/empty', path: '' } };
  await assert.rejects(() => bg.exportToGithub(job, files(), () => {}), /no commits yet/);
});

test('Drive: folder, uploads, Google Doc with links, share anyone', async () => {
  store.dsx_accounts = { google: { 'me@x.com': { email: 'me@x.com', token: 'gtok', expiresAt: Date.now() + 3600000 } }, github: {} };
  let n = 0;
  const calls = mockFetch([
    [/^POST .*\/drive\/v3\/files\?fields=id,webViewLink$/, () => ({ body: { id: 'FOLDER' } })],
    [/^POST .*upload\/drive\/v3\/files\?uploadType=multipart/, () => ({ body: { id: 'FILE' + ++n, webViewLink: 'https://drive.google.com/file/d/FILE' + n + '/view' } })],
    [/^POST https:\/\/docs\.googleapis\.com\/v1\/documents$/, () => ({ body: { documentId: 'DOC1' } })],
    [/^POST .*documents\/DOC1:batchUpdate$/, () => ({ body: {} })],
    [/^GET .*\/drive\/v3\/files\/DOC1\?fields=parents$/, () => ({ body: { parents: ['ROOT'] } })],
    [/^PATCH .*\/drive\/v3\/files\/DOC1\?addParents=FOLDER&removeParents=ROOT/, () => ({ body: {} })],
    [/^POST .*\/permissions$/, () => ({ body: {} })]
  ]);
  const job = { ...baseJob(), destination: 'gdrive', account: 'me@x.com', google: { folderName: 'Exports', visibility: 'anyone' } };
  const res = await bg.exportToDrive(job, files(), () => {});

  assert.strictEqual(JSON.parse(calls[0].body).mimeType, 'application/vnd.google-apps.folder');
  assert.strictEqual(calls.filter((c) => /uploadType=multipart/.test(c.url)).length, 2);
  const update = JSON.parse(calls.find((c) => /batchUpdate/.test(c.url)).body);
  const text = update.requests[0].insertText.text;
  assert.match(text, /Hello body/);
  assert.match(text, /https:\/\/drive\.google\.com\/file\/d\/FILE1\/view/); // link to uploaded attachment
  assert.match(text, /1,2/); // embedded text
  assert.strictEqual(calls.filter((c) => /\/permissions$/.test(c.url)).length, 4); // folder + 2 files + doc
  assert.ok(res.links.some((l) => l.url === 'https://docs.google.com/document/d/DOC1/edit'));
});

test('Drive: embed off + attachments not saved leaves a name-only appendix', async () => {
  store.dsx_accounts = { google: { 'me@x.com': { email: 'me@x.com', token: 'gtok', expiresAt: Date.now() + 3600000 } }, github: {} };
  const calls = mockFetch([
    [/^POST .*\/drive\/v3\/files\?fields=id,webViewLink$/, () => ({ body: { id: 'FOLDER' } })],
    [/^POST https:\/\/docs\.googleapis\.com\/v1\/documents$/, () => ({ body: { documentId: 'DOC2' } })],
    [/^POST .*batchUpdate$/, () => ({ body: {} })],
    [/^GET .*fields=parents$/, () => ({ body: { parents: [] } })],
    [/^PATCH /, () => ({ body: {} })]
  ]);
  const job = { ...baseJob(), embedAttachments: false, saveAttachmentFiles: false, destination: 'gdrive', account: 'me@x.com', google: { folderName: 'E', visibility: 'private' } };
  job.attachments.forEach((a) => delete a.embeddedText);
  await bg.exportToDrive(job, new Map(), () => {});
  assert.strictEqual(calls.filter((c) => /uploadType/.test(c.url)).length, 0);
  assert.strictEqual(calls.filter((c) => /permissions/.test(c.url)).length, 0);
  const text = JSON.parse(calls.find((c) => /batchUpdate/.test(c.url)).body).requests[0].insertText.text;
  assert.match(text, /\[1\] a\.csv/);
  assert.doesNotMatch(text, /1,2/);
});
