const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const DSX = require('../shared.js');
require('../content/adapters.js'); // for the ChatGPT parser (uses DSX global)

test('chunkText is lossless and respects max', () => {
  const text = Array.from({ length: 400 }, (_, i) => `Paragraph ${i} ` + 'x'.repeat(i % 50)).join('\n\n') + '😀'.repeat(50);
  const chunks = DSX.chunkText(text, 2000);
  assert.strictEqual(chunks.join(''), text);
  chunks.forEach((c) => assert.ok(c.length <= 2000));
  assert.ok(chunks.length > 5);
});

test('chunkText never splits a surrogate pair', () => {
  const text = '😀'.repeat(3000);
  const chunks = DSX.chunkText(text, 1001);
  assert.strictEqual(chunks.join(''), text);
  chunks.forEach((c) => assert.ok(!/[\ud800-\udbff]$/.test(c)));
});

test('base64 round trip', () => {
  const b = new Uint8Array(100000).map((_, i) => (i * 31) % 256);
  assert.deepStrictEqual(DSX.base64ToBytes(DSX.bytesToBase64(b)), b);
});

test('uniqueName and sanitizeFilename', () => {
  const used = new Set();
  assert.strictEqual(DSX.uniqueName('a.txt', used), 'a.txt');
  assert.strictEqual(DSX.uniqueName('A.txt', used), 'A (2).txt');
  assert.strictEqual(DSX.sanitizeFilename('we/ird:na*me?.pdf'), 'we_ird_na_me_.pdf');
});

test('composeDocs appends attachments to the last doc only', () => {
  const docs = [{ name: 'a', text: 'one' }, { name: 'b', text: 'two' }];
  const atts = [
    { name: 'x.csv', mime: 'text/csv', size: 5, embeddedText: 'a,b\n1,2' },
    { name: 'y.png', mime: 'image/png', size: 2048, status: 'failed', error: 'HTTP 403' }
  ];
  const out = DSX.composeDocs(docs, atts, { embed: true, linkFor: (a) => (a.name === 'x.csv' ? 'attachments/x.csv' : '') });
  assert.strictEqual(out[0].text, 'one');
  assert.match(out[1].text, /ATTACHMENTS/);
  assert.match(out[1].text, /attachments\/x\.csv/);
  assert.match(out[1].text, /a,b\n1,2/);
  assert.match(out[1].text, /could not be downloaded: HTTP 403/);
  const noEmbed = DSX.composeDocs(docs, atts, { embed: false });
  assert.doesNotMatch(noEmbed[1].text, /a,b\n1,2/);
});

test('ZIP is readable by an independent unzip tool (python zipfile)', () => {
  const entries = [
    { name: 'doc.txt', data: DSX.encodeUtf8('héllo wörld 😀') },
    { name: 'attachments/bin.dat', data: new Uint8Array(70000).map((_, i) => i % 251) },
    { name: 'attachments/ünï.txt', data: DSX.encodeUtf8('x') }
  ];
  const zip = DSX.makeZip(entries);
  const f = path.join(os.tmpdir(), 'dsx-test.zip');
  fs.writeFileSync(f, zip);
  const { spawnSync } = require('child_process');
  const py = `
import zipfile, sys
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
names = z.namelist()
assert names == ['doc.txt','attachments/bin.dat','attachments/ünï.txt'], names
assert z.read('doc.txt').decode('utf-8') == 'héllo wörld 😀'
assert len(z.read('attachments/bin.dat')) == 70000
print('PYOK')`;
  const r = spawnSync('python3', ['-c', py, f], { encoding: 'utf8' });
  assert.strictEqual(r.stdout.trim(), 'PYOK', r.stderr);
});

test('parseChatGPTConversation: order, attachments, images, sandbox links, dedupe', () => {
  const json = {
    title: 'My chat',
    current_node: 'n3',
    mapping: {
      n0: { id: 'n0', parent: null, message: null },
      n1: { id: 'n1', parent: 'n0', message: { id: 'm1', author: { role: 'user' }, content: { content_type: 'multimodal_text', parts: ['Analyse this', { content_type: 'image_asset_pointer', asset_pointer: 'file-service://file-IMG12345678', size_bytes: 10 }] }, metadata: { attachments: [{ id: 'file-IMG12345678', name: 'photo.png', mime_type: 'image/png', size: 99 }, { id: 'file-DOC', name: 'report.pdf', mime_type: 'application/pdf', size: 500 }] } } },
      n2: { id: 'n2', parent: 'n1', message: { id: 'm2', author: { role: 'system' }, content: { parts: ['hidden'] } } },
      n3: { id: 'n3', parent: 'n2', message: { id: 'm3', author: { role: 'assistant' }, content: { parts: ['Done. [Download](sandbox:/mnt/data/out.csv)'] }, metadata: {} } }
    }
  };
  const r = DSX.adapters.chatgpt.parse(json);
  assert.strictEqual(r.title, 'My chat');
  assert.strictEqual(r.segments.length, 2);
  assert.match(r.segments[0].text, /^You:/);
  assert.match(r.segments[1].text, /^ChatGPT:/);
  assert.strictEqual(r.attachments.length, 3);
  const photo = r.attachments.find((a) => a.id === 'file-IMG12345678');
  assert.strictEqual(photo.name, 'photo.png'); // upload name wins over generated image name
  assert.ok(r.attachments.find((a) => a.source === 'sandbox' && a.sandboxPath === '/mnt/data/out.csv'));
});
