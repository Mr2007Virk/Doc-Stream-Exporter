const test = require('node:test');
const assert = require('node:assert/strict');
const DSX = require('../shared.js');

test('binary normalization preserves Uint8Array bytes and returns an independent copy', async () => {
  const input = new Uint8Array([0, 1, 127, 128, 255]);
  const output = await DSX.normalizeBinary(input);
  assert.deepEqual([...output], [...input]);
  input[0] = 99;
  assert.equal(output[0], 0);
});

test('binary normalization preserves ArrayBuffer and typed-array view boundaries', async () => {
  const buffer = new Uint8Array([10, 20, 30, 40]).buffer;
  assert.deepEqual([...await DSX.normalizeBinary(buffer)], [10, 20, 30, 40]);
  const view = new Uint8Array(buffer, 1, 2);
  assert.deepEqual([...await DSX.normalizeBinary(view)], [20, 30]);
  const dataView = new DataView(buffer, 2, 2);
  assert.deepEqual([...await DSX.normalizeBinary(dataView)], [30, 40]);
});

test('binary normalization supports Blob and preserves valid empty files', async () => {
  const blob = new Blob([new Uint8Array([0, 255])], { type: 'application/octet-stream' });
  assert.deepEqual([...await DSX.normalizeBinary(blob)], [0, 255]);
  assert.equal((await DSX.normalizeBinary(new Uint8Array(0))).byteLength, 0);
});

test('binary normalization rejects missing and unsupported payloads', async () => {
  await assert.rejects(() => DSX.normalizeBinary(undefined), /no supported binary data/);
  await assert.rejects(() => DSX.normalizeBinary('base64'), /no supported binary data/);
});

test('attachment archive paths are safe and unique by index', () => {
  assert.equal(DSX.attachmentPath(0, '../report?.pdf'), 'attachments/001-_report_.pdf');
  assert.equal(DSX.attachmentPath(1, '../report?.pdf'), 'attachments/002-_report_.pdf');
  assert.throws(() => DSX.attachmentPath(-1, 'x'), /non-negative integer/);
});


test('ZIP writer rejects duplicate paths case-insensitively', () => {
  assert.throws(() => DSX.makeZip([
    { name: 'conversations/001-title/conversation.txt', data: new Uint8Array([1]) },
    { name: 'Conversations/001-title/conversation.txt', data: new Uint8Array([2]) }
  ]), /Duplicate ZIP entry path/i);
});

test('ZIP writer rejects absolute, traversal, and backslash paths', () => {
  for (const name of ['/absolute.txt', 'C:/absolute.txt', '../escape.txt', 'folder/../escape.txt', 'folder\\escape.txt']) {
    assert.throws(() => DSX.makeZip([{ name, data: new Uint8Array() }]), /relative paths|unsafe path segment/i);
  }
});

test('ZIP writer accepts empty binary files and rejects non-binary entry data', () => {
  assert.doesNotThrow(() => DSX.makeZip([{ name: 'empty.bin', data: new Uint8Array(0) }]));
  assert.throws(() => DSX.makeZip([{ name: 'bad.bin', data: 'not bytes' }]), /must be binary/i);
});


test('ZIP writer emits valid local, central-directory, and end records with CRC32', () => {
  const payload = DSX.encodeUtf8('123456789');
  assert.equal(DSX.crc32(payload), 0xcbf43926);
  const zip = DSX.makeZip([{ name: 'notes.txt', data: payload }], new Date(2026, 0, 2, 3, 4, 6));
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(14, true), 0xcbf43926);
  const centralOffset = view.getUint32(zip.length - 22 + 16, true);
  assert.equal(view.getUint32(centralOffset, true), 0x02014b50);
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 22 + 8, true), 1);
});


test('ZIP writer uses normalized ArrayBuffer and DataView entry bytes', () => {
  const backing = new Uint8Array([99, 10, 20, 30, 88]);
  const view = new DataView(backing.buffer, 1, 3);
  const zip = DSX.makeZip([
    { name: 'buffer.bin', data: backing.slice(1, 4).buffer },
    { name: 'view.bin', data: view }
  ]);
  const bytes = [...zip];
  const bufferNameAt = bytes.findIndex((value, i) => value === 98 && bytes[i + 1] === 117 && bytes[i + 2] === 102 && bytes[i + 3] === 102 && bytes[i + 4] === 101 && bytes[i + 5] === 114);
  assert.ok(bufferNameAt >= 0);
  assert.ok(bytes.includes(10) && bytes.includes(20) && bytes.includes(30));
});


test('ZIP entries round-trip through an independent structural reader', () => {
  const expected = [
    { name: 'manifest.json', data: DSX.encodeUtf8('{"ok":true}') },
    { name: 'conversations/001-café/conversation.txt', data: DSX.encodeUtf8('hello\nworld') },
    { name: 'attachments/001-empty.bin', data: new Uint8Array(0) }
  ];
  const zip = DSX.makeZip(expected, new Date(2026, 0, 2, 3, 4, 6));
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  assert.equal(view.getUint32(eocd, true), 0x06054b50);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  assert.equal(count, expected.length);
  assert.equal(cdOffset + cdSize, eocd);
  let cursor = cdOffset;
  const actual = [];
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(cursor, true), 0x02014b50);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = DSX.decodeUtf8(zip.subarray(cursor + 46, cursor + 46 + nameLength));
    assert.equal(view.getUint32(localOffset, true), 0x04034b50);
    assert.equal(view.getUint16(localOffset + 8, true), 0, 'store compression method');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const localName = DSX.decodeUtf8(zip.subarray(localOffset + 30, localOffset + 30 + localNameLength));
    assert.equal(localName, name);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = zip.slice(dataStart, dataStart + compressedSize);
    assert.equal(compressedSize, uncompressedSize);
    assert.equal(DSX.crc32(data), crc);
    actual.push({ name, data: [...data] });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  assert.equal(cursor, cdOffset + cdSize);
  assert.deepEqual(actual, expected.map((entry) => ({ name: entry.name, data: [...entry.data] })));
});
