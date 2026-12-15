const test = require('node:test');
const assert = require('node:assert');
let JSDOM;
try { ({ JSDOM } = require('jsdom')); } catch (e) { JSDOM = null; }

test('UI smoke: panel mounts, dialog renders, local export builds a ZIP', { skip: !JSDOM && 'jsdom not installed' }, async () => {
  const dom = new JSDOM(`<!doctype html><html><head><title>My chat - ChatGPT</title></head><body><main>
    <div data-message-author-role="user" data-message-id="u1"><div>Hello there</div></div>
    <div data-message-author-role="assistant" data-message-id="a1"><p>Hi! Here is a file.</p><p>Second paragraph</p><a href="https://files.oaiusercontent.com/x/report.pdf">report.pdf</a></div>
  </main></body></html>`, { url: 'https://chatgpt.com/c/12345678-1234-1234-1234-123456789abc', pretendToBeVisual: true });
  const w = dom.window;

  // globals the content scripts expect
  const g = globalThis;
  const saved = {};
  for (const k of ['document', 'window', 'location', 'getComputedStyle', 'Blob', 'URL', 'HTMLElement', 'confirm']) saved[k] = Object.getOwnPropertyDescriptor(g, k);
  const def = (k, v) => Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  def('document', w.document); def('window', w); def('location', w.location);
  def('getComputedStyle', w.getComputedStyle.bind(w)); def('confirm', () => true);
  const downloads = [];
  const realCreate = URL.createObjectURL;
  URL.createObjectURL = (blob) => { downloads.push(blob); return 'blob:fake'; };
  w.HTMLAnchorElement.prototype.click = function () { downloads.push({ download: this.download }); };

  const sent = [];
  g.chrome = {
    runtime: {
      lastError: null,
      sendMessage: (msg, cb) => { sent.push(msg); cb(msg.type === 'dsx:accounts' ? { google: [], github: [], config: { google: false, github: false }, partSize: 25000 } : {}); },
      connect: () => { throw new Error('no remote in this test'); }
    }
  };
  g.__dsxInstalled = false;

  const path = require('path');
  ['../shared.js', '../content/scanner.js', '../content/adapters.js', '../content/exporter.js', '../content/ui.js', '../content/dialog.js', '../content/main.js']
    .forEach((f) => require(path.join(__dirname, f)));
  const DSX = g.DSX;

  // panel present inside the shadow root
  const host = w.document.getElementById('dsx-host');
  assert.ok(host && host.shadowRoot.querySelector('.panel'));

  // segments extracted from the fake page, user + assistant labelled
  const segs = DSX.scanner.extractSegments(w.document.querySelector('main'));
  assert.strictEqual(segs.length, 2);
  assert.match(segs[0].text, /^You:/);
  assert.match(segs[1].text, /^ChatGPT:/);
  assert.match(segs[1].text, /Second paragraph/);

  // DOM attachment discovery finds the pdf link
  const found = DSX.discoverDomAttachments(w.document.body);
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].name, 'report.pdf');
  assert.strictEqual(found[0].messageId, 'a1');
  assert.deepStrictEqual(found[0].messageRefs, ['id:a1']);

  // Toolbar panel starts hidden and can be opened/closed from the action.
  const panel = host.shadowRoot.querySelector('.panel');
  assert.strictEqual(panel.style.display, 'none');
  assert.strictEqual(DSX.ui.togglePanel(), true);
  assert.strictEqual(panel.style.display, '');
  assert.strictEqual(DSX.ui.togglePanel(), false);

  // Resume and Cancel buttons are each wired to their own setter, not to each other.
  const buttonByText = (text) => [...host.shadowRoot.querySelectorAll('.panel button')].find((b) => b.textContent === text);
  const resumeBtn = buttonByText('Resume paused collection');
  const cancelBtn = buttonByText('Cancel collection');
  assert.ok(resumeBtn && cancelBtn);
  assert.strictEqual(resumeBtn.disabled, true);
  assert.strictEqual(cancelBtn.disabled, true);
  DSX.ui.setCancelEnabled(true);
  assert.strictEqual(cancelBtn.disabled, false);
  assert.strictEqual(resumeBtn.disabled, true);
  DSX.ui.setResumeEnabled(true);
  assert.strictEqual(resumeBtn.disabled, false);
  DSX.ui.setCancelEnabled(false);
  DSX.ui.setResumeEnabled(false);
  assert.strictEqual(cancelBtn.disabled, true);
  assert.strictEqual(resumeBtn.disabled, true);

  // Progress card: no Cancel unless onCancel is given; with it, the button shows 'Cancelling…',
  // blocks repeat clicks, keeps the message, and restores itself if the cancel did not happen.
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const cardButtons = () => [...host.shadowRoot.querySelectorAll('.overlay .card footer button')];
  const plain = DSX.ui.progress('Plain');
  assert.strictEqual(cardButtons().length, 0, 'no Cancel button without onCancel');
  plain.close();

  let calls = 0;
  let outcome = true;
  const prog = DSX.ui.progress('Collecting', { onCancel: async () => { calls++; return outcome; } });
  const btn = cardButtons()[0];
  assert.ok(btn && btn.textContent === 'Cancel collection' && btn.disabled === false);
  btn.click();
  assert.strictEqual(btn.textContent, 'Cancelling…');
  assert.strictEqual(btn.disabled, true);
  await tick();
  btn.click();
  await tick();
  assert.strictEqual(calls, 1, 'second click must not call onCancel again');
  prog.update(null, 'later progress text');
  const hint = host.shadowRoot.querySelector('.overlay .card .hint');
  assert.match(hint.textContent, /Cancelling/, 'progress text must not overwrite the cancelling message');
  prog.close();

  outcome = false;
  const declined = DSX.ui.progress('Collecting', { onCancel: async () => { calls++; return outcome; } });
  const declinedBtn = cardButtons()[0];
  declinedBtn.click();
  await tick();
  assert.strictEqual(declinedBtn.textContent, 'Cancel collection');
  assert.strictEqual(declinedBtn.disabled, false, 'declined cancel restores the button');
  declined.close();

  const failing = DSX.ui.progress('Collecting', { onCancel: async () => { throw new Error('boom'); } });
  const failingBtn = cardButtons()[0];
  failingBtn.click();
  await tick();
  assert.strictEqual(failingBtn.disabled, false, 'failed cancel restores the button');
  failing.close();

  // dialog renders
  DSX.ui.openExport({ segments: segs.map((s, i) => ({ id: i + 1, text: s.text })), attachments: [], title: 'My chat', sourceUrl: location.href });
  await new Promise((r) => setTimeout(r, 20));
  const card = host.shadowRoot.querySelector('.card');
  assert.ok(card);
  assert.match(card.textContent, /Export conversation/);
  assert.match(card.textContent, /2 of 2 selected/);
  assert.match(card.textContent, /Google Drive/);
  assert.match(card.textContent, /GitHub/);

  // run a local export (single doc -> one .txt)
  const res = await DSX.exporter.run({
    title: 'My chat', sourceUrl: location.href, segments: segs.map((s, i) => ({ id: i + 1, text: s.text })),
    attachments: [], layout: 'combined', partSize: 25000, embed: false, saveFiles: false, destination: 'local', google: {}, github: {}
  }, {});
  assert.match(res.message, /Saved My chat_.*\.txt/);
  assert.ok(downloads.some((d) => d.download && d.download.endsWith('.txt')));

  // local export with a text attachment fetched from page -> ZIP
  g.fetch = async () => new Response('a,b\n1,2', { status: 200, headers: { 'content-type': 'text/csv' } });
  const res2 = await DSX.exporter.run({
    title: 'My chat', sourceUrl: location.href, segments: [{ id: 1, text: 'x' }],
    attachments: [{ id: 'u', url: 'https://chatgpt.com/files/a.csv', name: 'a.csv', mime: 'text/csv', size: 0, source: 'dom' }],
    layout: 'parts', partSize: 1000, embed: true, saveFiles: true, destination: 'local', google: {}, github: {}
  }, {});
  assert.match(res2.message, /\.zip \(2 files\)/);

  URL.createObjectURL = realCreate;
  for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(g, k, d); }
});
