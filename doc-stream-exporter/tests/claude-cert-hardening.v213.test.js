/*
 * v2.1.3 Security & Store Certification Regression Suite (All 6 Claude Audit Findings):
 * 0. chrome.storage.local + session locked to TRUSTED_CONTEXTS on startup; DSX.clientStorage bridges allowlisted queue keys ONLY and blocks dsx_accounts/dsx_settings; GitHub defaults to public_repo + supports Fine-Grained PAT on trusted pages only.
 * 1. "tabs" permission removed from manifest.json; listEligibleTabs ignores undefined tab.url on non-permitted tabs and includes permitted ChatGPT/Claude/Gemini/AI-Mode tabs.
 * 2. fetchForContent sends credentials: 'include' ONLY to chatgpt.com, claude.ai, and gemini.google.com, and credentials: 'omit' to *.blob.core.windows.net, *.oaiusercontent.com, *.googleusercontent.com, etc.
 * 3. options.html + options.js render dynamic redirect URI copy flow, GitHub scope selector, and Fine-Grained PAT flow; docs/SUBMISSION_NOTES.md documents Chrome vs Edge IDs.
 * 4. Real 16x16, 32x32, 48x48, and 128x128 PNG icons verified via binary PNG IHDR headers and manifest.json wiring.
 * 5. Trademark non-affiliation notice and optional Gemini link-indexing privacy disclosure verified across docs & UI.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const EXT_ROOT = path.join(__dirname, '..');
const REPO_ROOT = path.join(EXT_ROOT, '..');

test('Cert 0a: background.js locks BOTH storage.local and storage.session to TRUSTED_CONTEXTS on boot and blocks dsx_accounts via dsx:client-state', async () => {
  const accessCalls = [];
  const backingLocal = {
    dsx_accounts: { github: { octo: { token: 'gho_TOP_SECRET' } } },
    dsx_settings: { githubClientId: 'cid' }
  };
  let onMsg = null;

  globalThis.DSX = {};
  delete require.cache[require.resolve('../shared.js')];
  delete require.cache[require.resolve('../content/platforms.js')];
  require('../shared.js');
  require('../content/platforms.js');

  globalThis.chrome = {
    runtime: {
      id: 'ext-id',
      lastError: null,
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onConnect: { addListener() {} },
      onMessage: { addListener(fn) { onMsg = fn; } },
      sendMessage(msg, cb) {
        onMsg(msg, { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/123' } }, cb);
      }
    },
    action: { onClicked: { addListener() {} } },
    storage: {
      local: {
        async setAccessLevel(opts) { accessCalls.push(['local', opts.accessLevel]); },
        async get(k) { return k in backingLocal ? { [k]: backingLocal[k] } : {}; },
        async set(o) { Object.assign(backingLocal, o); },
        async remove(k) { delete backingLocal[k]; }
      },
      session: {
        async setAccessLevel(opts) { accessCalls.push(['session', opts.accessLevel]); },
        async get() { return {}; },
        async set() {},
        async remove() {}
      }
    }
  };

  delete require.cache[require.resolve('../background.js')];
  const bg = require('../background.js');
  await bg.lockStorageAreasOnBoot();

  assert.ok(accessCalls.some(([area, lvl]) => area === 'local' && lvl === 'TRUSTED_CONTEXTS'));
  assert.ok(accessCalls.some(([area, lvl]) => area === 'session' && lvl === 'TRUSTED_CONTEXTS'));

  await assert.rejects(
    bg.handleClientStateStorage({ op: 'get', key: 'dsx_accounts' }, { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/123' } }),
    (err) => err && err.code === 'FORBIDDEN_STORAGE_KEY'
  );
  await assert.rejects(
    bg.handleClientStateStorage({ op: 'get', key: 'dsx_settings' }, { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/123' } }),
    (err) => err && err.code === 'FORBIDDEN_STORAGE_KEY'
  );

  // Simulate content script where direct chrome.storage.local throws TRUSTED_CONTEXTS error
  globalThis.chrome.storage.local = {
    async get() { throw new Error('Access to storage is not allowed from this context.'); },
    async set() { throw new Error('Access to storage is not allowed from this context.'); },
    async remove() { throw new Error('Access to storage is not allowed from this context.'); }
  };
  // Re-bind background backing store for trusted SW handler while keeping content-script throw simulation
  const swLocal = {
    async get(k) { return k in backingLocal ? { [k]: backingLocal[k] } : {}; },
    async set(o) { Object.assign(backingLocal, o); },
    async remove(k) { delete backingLocal[k]; }
  };
  const restrictedErr = new Error('Access to storage is not allowed from this context.');
  let inSw = false;
  globalThis.chrome.storage.local = {
    async get(k) { if (!inSw) throw restrictedErr; return swLocal.get(k); },
    async set(o) { if (!inSw) throw restrictedErr; return swLocal.set(o); },
    async remove(k) { if (!inSw) throw restrictedErr; return swLocal.remove(k); }
  };
  globalThis.chrome.runtime.sendMessage = (msg, cb) => {
    inSw = true;
    bg.handleClientStateStorage(msg, { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/123' } })
      .then((r) => { inSw = false; cb(r); }, (e) => { inSw = false; cb({ error: e.message }); });
  };

  await globalThis.DSX.clientStorage.set('dsx_pending_project_import', { url: 'https://chatgpt.com/projects/p1' });
  const got = await globalThis.DSX.clientStorage.get('dsx_pending_project_import');
  assert.equal(got.url, 'https://chatgpt.com/projects/p1');
  await globalThis.DSX.clientStorage.remove('dsx_pending_project_import');
  assert.equal(await globalThis.DSX.clientStorage.get('dsx_pending_project_import'), null);
});

test('Cert 0b: GitHub OAuth defaults to least-privilege public_repo, supports opt-in repo, and restricts Fine-Grained PAT to trusted pages', async () => {
  const store = { dsx_settings: { githubClientId: 'Iv1.test' }, dsx_accounts: { google: {}, github: {} } };
  const deviceBodies = [];

  globalThis.chrome = {
    runtime: { id: 'ext-id', onConnect: { addListener() {} }, onMessage: { addListener() {} } },
    action: { onClicked: { addListener() {} } },
    storage: {
      local: {
        async setAccessLevel() {},
        async get(k) { return k in store ? { [k]: store[k] } : {}; },
        async set(o) { Object.assign(store, o); }
      },
      session: { async setAccessLevel() {} }
    }
  };
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u === 'https://github.com/login/device/code') {
      deviceBodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, async text() { return JSON.stringify({ device_code: 'dc1', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 60, interval: 0.01 }); } };
    }
    if (u === 'https://github.com/login/oauth/access_token') {
      return { ok: true, status: 200, async text() { return JSON.stringify({ access_token: 'gho_public_tok' }); } };
    }
    if (u === 'https://api.github.com/user') {
      return { ok: true, status: 200, async text() { return JSON.stringify({ login: 'virkdev', name: 'Virk' }); } };
    }
    throw new Error('Unexpected fetch: ' + u);
  };

  delete require.cache[require.resolve('../background.js')];
  const bg = require('../background.js');
  assert.equal(bg.DEFAULT_GITHUB_SCOPE, 'public_repo');

  const accDefault = await bg.connectGithub(() => {});
  assert.equal(deviceBodies[0].scope, 'public_repo');
  assert.equal(accDefault.scope, 'public_repo');

  const accRepo = await bg.connectGithub(() => {}, 'repo');
  assert.equal(deviceBodies[1].scope, 'repo');
  assert.equal(accRepo.scope, 'repo');

  await assert.rejects(
    bg.connectGithubPat({ token: 'github_pat_123' }, { id: 'ext-id', tab: { url: 'https://chatgpt.com/c/1' } }),
    (err) => err && err.code === 'FORBIDDEN_SENDER'
  );
  const patAcc = await bg.connectGithubPat({ token: 'github_pat_123' }, { id: 'ext-id', url: 'chrome-extension://ext-id/options.html' });
  assert.equal(patAcc.scope, 'fine_grained_pat');
});

test('Cert 1: manifest.json omits "tabs" permission and listEligibleTabs handles host-scoped tab visibility cleanly', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.permissions.includes('tabs'), false, '"tabs" permission removed');
  assert.deepEqual(manifest.permissions, ['storage', 'identity', 'scripting']);

  globalThis.chrome = {
    runtime: { id: 'ext-id', onConnect: { addListener() {} }, onMessage: { addListener() {} } },
    action: { onClicked: { addListener() {} } },
    storage: { local: { async setAccessLevel() {} }, session: { async setAccessLevel() {} } },
    tabs: {
      async query() {
        return [
          { id: 1, active: false }, // Unpermitted tab (url & title omitted by Chrome when 'tabs' is absent)
          { id: 2, url: 'https://chatgpt.com/c/abc-123', title: 'ChatGPT Thread', active: true },
          { id: 3, url: 'https://www.google.com/search?udm=50&mtid=DpEka-mUJomnhvcPwI6o6AE', title: 'AI Mode', active: false }
        ];
      }
    }
  };
  delete require.cache[require.resolve('../background.js')];
  const bg = require('../background.js');
  const res = await bg.listEligibleTabs();
  assert.equal(res.tabs.length, 2);
  assert.deepEqual(res.tabs.map((t) => t.id), [2, 3]);
});

test('Cert 2: fetchForContent sends cookies ONLY to chatgpt.com, claude.ai, and gemini.google.com, and omits cookies on CDN/wildcard hosts', async () => {
  const seen = [];
  globalThis.chrome = {
    runtime: { id: 'ext-id', onConnect: { addListener() {} }, onMessage: { addListener() {} } },
    action: { onClicked: { addListener() {} } },
    storage: { local: { async setAccessLevel() {} }, session: { async setAccessLevel() {} } }
  };
  globalThis.fetch = async (url, init) => {
    seen.push([url, init && init.credentials]);
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'image/png' },
      async arrayBuffer() { return new Uint8Array([1, 2, 3]).buffer; }
    };
  };

  delete require.cache[require.resolve('../background.js')];
  const bg = require('../background.js');

  const mustInclude = [
    'https://chatgpt.com/backend-api/files/f1',
    'https://claude.ai/api/organizations/o1/files/f2',
    'https://gemini.google.com/u/0/app/f3'
  ];
  const mustOmit = [
    'https://files.oaiusercontent.com/file-123?sig=abc',
    'https://oaiacct.blob.core.windows.net/container/img.png?sv=2024',
    'https://lh3.googleusercontent.com/a/asset-99',
    'https://chat.openai.com/c/legacy',
    'https://share.gemini.google/s1',
    'https://vertexaisearch.cloud.google.com/home/cid/c1/r/session/s1'
  ];

  for (const u of mustInclude) {
    await bg.fetchForContent(u);
    assert.equal(seen.at(-1)[1], 'include', 'Expected include for ' + u);
  }
  for (const u of mustOmit) {
    await bg.fetchForContent(u);
    assert.equal(seen.at(-1)[1], 'omit', 'Expected omit for ' + u);
  }
});

test('Cert 3, 4 & 5: Real 16/32/48/128 PNG IHDR dimensions, options redirect UI, trademark disclaimers & Gemini privacy docs', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_ROOT, 'manifest.json'), 'utf8'));
  for (const sz of [16, 32, 48, 128]) {
    const rel = manifest.icons[String(sz)];
    assert.equal(rel, `icons/icon-${sz}.png`);
    assert.equal(manifest.action.default_icon[String(sz)], rel);
    const buf = fs.readFileSync(path.join(EXT_ROOT, rel));
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Valid PNG signature');
    assert.equal(buf.readUInt32BE(16), sz, `PNG width === ${sz}`);
    assert.equal(buf.readUInt32BE(20), sz, `PNG height === ${sz}`);
  }

  const priv = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'PRIVACY_POLICY.md'), 'utf8');
  const listing = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'STORE_LISTING.md'), 'utf8');
  const subNotes = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'SUBMISSION_NOTES.md'), 'utf8');
  const popupHtml = fs.readFileSync(path.join(EXT_ROOT, 'popup.html'), 'utf8');
  const optionsHtml = fs.readFileSync(path.join(EXT_ROOT, 'options.html'), 'utf8');

  assert.match(priv, /generativelanguage\.googleapis\.com/);
  assert.match(priv, /not affiliated with, endorsed by, or sponsored by OpenAI, Google, Anthropic/i);
  assert.match(listing, /Not affiliated with OpenAI, Google, or Anthropic/i);
  assert.match(listing, /blob\.core\.windows\.net/);
  assert.match(subNotes, /Microsoft Edge/i);
  assert.match(subNotes, /getRedirectURL/);
  assert.match(popupHtml, /not affiliated with OpenAI, Google, or Anthropic/i);
  assert.match(optionsHtml, /not affiliated with, endorsed by, or sponsored by OpenAI, Google, or Anthropic/i);

  const dom = new JSDOM(optionsHtml);
  assert.ok(dom.window.document.getElementById('redirect'));
  assert.ok(dom.window.document.getElementById('ghscope'));
  assert.ok(dom.window.document.getElementById('ghpat'));
  dom.window.close();
});
