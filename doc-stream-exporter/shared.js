/* Shared helpers. Loaded by the content scripts AND the background service worker. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});

  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');

  DSX.encodeUtf8 = (s) => enc.encode(s);
  DSX.decodeUtf8 = (b) => dec.decode(b);

  /** Normalize supported browser binary containers without losing view offsets. */
  DSX.normalizeBinary = async function (value) {
    if (value instanceof Uint8Array) return new Uint8Array(value);
    if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    }
    if (typeof Blob !== 'undefined' && value instanceof Blob) return new Uint8Array(await value.arrayBuffer());
    throw new TypeError('Attachment downloader returned no supported binary data.');
  };

  /** Stable, collision-free attachment path within one conversation archive. */
  DSX.attachmentPath = function (index, name) {
    const n = Number(index);
    if (!Number.isInteger(n) || n < 0) throw new TypeError('Attachment index must be a non-negative integer.');
    return 'attachments/' + String(n + 1).padStart(3, '0') + '-' + DSX.sanitizeFilename(name, 'file');
  };

  DSX.sanitizeFilename = function (name, fallback) {
    let n = String(name == null ? '' : name)
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '');
    if (!n) n = fallback || 'file';
    return n.slice(0, 150);
  };

  DSX.timestamp = function (d) {
    d = d || new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
  };

  DSX.formatSize = function (n) {
    if (!n) return 'size unknown';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
  };

  /** Returns a name that is unique (case-insensitive) within `used`, and records it. */
  DSX.uniqueName = function (name, used) {
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    let i = 1;
    while (used.has(candidate.toLowerCase())) { i++; candidate = `${base} (${i})${ext}`; }
    used.add(candidate.toLowerCase());
    return candidate;
  };

  const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|js|mjs|ts|tsx|jsx|py|java|c|h|cpp|hpp|cs|go|rs|rb|php|sh|bat|ps1|sql|yaml|yml|toml|ini|cfg|conf|log|tex|srt|vtt)$/i;
  DSX.isTextLike = (mime, name) =>
    /^text\//i.test(mime || '') || /(json|xml|yaml|javascript|x-sh|csv)/i.test(mime || '') || TEXT_EXT.test(name || '');

  /* ---------- bytes <-> base64 ---------- */
  DSX.bytesToBase64 = function (bytes) {
    let bin = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(bin);
  };
  DSX.base64ToBytes = function (b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  DSX.concatBytes = function (arrays) {
    const total = arrays.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const a of arrays) { out.set(a, o); o += a.length; }
    return out;
  };

  /* ---------- text chunking (lossless: chunks.join('') === text) ---------- */
  DSX.chunkText = function (text, max) {
    max = Math.max(1000, max | 0);
    const out = [];
    let rest = String(text);
    while (rest.length > max) {
      const win = rest.slice(0, max);
      const floor = Math.floor(max * 0.5);
      let cut = win.lastIndexOf('\n\n');
      if (cut >= floor) cut += 2;
      else if ((cut = win.lastIndexOf('\n')) >= floor) cut += 1;
      else if ((cut = win.lastIndexOf(' ')) >= floor) cut += 1;
      else cut = max;
      const code = rest.charCodeAt(cut - 1);
      if (code >= 0xd800 && code <= 0xdbff) cut -= 1; // never split a surrogate pair
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest.length || !out.length) out.push(rest);
    return out;
  };

  /* ---------- document assembly ---------- */
  DSX.buildBody = function ({ title, sourceUrl, segments }) {
    const head = `${title}\nSource: ${sourceUrl || 'n/a'}\nExported: ${new Date().toISOString()}\nSections: ${segments.length}\n\n`;
    return head + segments.map((s) => `----- Section ${s.id} -----\n\n${s.text}`).join('\n\n') + '\n';
  };

  /**
   * attachments: [{name, mime, size, status?, error?, embeddedText?}]
   * opts: { embed:boolean, linkFor:(att)=>string }
   */
  DSX.buildAppendix = function (attachments, opts) {
    if (!attachments || !attachments.length) return '';
    opts = opts || {};
    let out = '\n\n===== ATTACHMENTS =====\n';
    attachments.forEach((a, i) => {
      out += `\n[${i + 1}] ${a.name} (${a.mime || 'unknown type'}, ${DSX.formatSize(a.size)})`;
      const link = opts.linkFor ? opts.linkFor(a) : '';
      if (link) out += `\n    ${link}`;
      if (a.status === 'failed') out += `\n    (could not be downloaded: ${a.error || 'unknown error'})`;
    });
    if (opts.embed) {
      attachments.forEach((a, i) => {
        if (a.embeddedText) out += `\n\n----- Attachment ${i + 1}: ${a.name} -----\n\n${a.embeddedText}\n`;
      });
    }
    return out + '\n';
  };

  /** Appends the attachment appendix to the LAST document. */
  DSX.composeDocs = function (docs, attachments, opts) {
    const out = docs.map((d) => ({ name: d.name, text: d.text }));
    if (attachments && attachments.length && out.length) {
      out[out.length - 1].text += DSX.buildAppendix(attachments, opts);
    }
    return out;
  };

  /* ---------- ZIP (store method, no compression) ---------- */
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  DSX.crc32 = function (bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  /** entries: [{name:string, data:Uint8Array}] -> Uint8Array (.zip) */
  DSX.makeZip = function (entries, date) {
    if (!Array.isArray(entries)) throw new TypeError('ZIP entries must be an array.');
    if (entries.length > 65535) throw new RangeError('ZIP cannot contain more than 65,535 entries.');
    const usedPaths = new Set();
    const normalizedEntries = entries.map((entry) => {
      if (!entry || typeof entry.name !== 'string' || !entry.name || entry.name.startsWith('/') || /^[A-Za-z]:/.test(entry.name) || entry.name.includes(String.fromCharCode(92))) {
        throw new TypeError('ZIP entry names must be non-empty relative paths using forward slashes.');
      }
      const parts = entry.name.split('/');
      if (parts.some((part) => !part || part === '.' || part === '..')) throw new TypeError('ZIP entry path contains an unsafe path segment: ' + entry.name);
      const key = entry.name.normalize('NFC').toLowerCase();
      if (usedPaths.has(key)) throw new Error('Duplicate ZIP entry path: ' + entry.name);
      usedPaths.add(key);
      const nameBytes = enc.encode(entry.name);
      if (nameBytes.length > 65535) throw new RangeError('ZIP entry path is too long: ' + entry.name);
      let data = entry.data;
      if (!(data instanceof Uint8Array)) {
        if (data instanceof ArrayBuffer) data = new Uint8Array(data);
        else if (ArrayBuffer.isView(data)) data = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        else throw new TypeError('ZIP entry data must be binary: ' + entry.name);
      }
      return { name: entry.name, nameBytes, data };
    });
    date = date || new Date();
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const e of normalizedEntries) {
      const name = e.nameBytes;
      const data = e.data;
      if (data.length > 0xffffffff) throw new RangeError('ZIP entry exceeds the supported 4 GiB limit: ' + e.name);
      const crc = DSX.crc32(data);

      const lh = new Uint8Array(30 + name.length);
      const v = new DataView(lh.buffer);
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 20, true);
      v.setUint16(6, 0x0800, true); // UTF-8 names
      v.setUint16(8, 0, true);
      v.setUint16(10, dosTime, true);
      v.setUint16(12, dosDate, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, data.length, true);
      v.setUint32(22, data.length, true);
      v.setUint16(26, name.length, true);
      v.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, data);

      const ch = new Uint8Array(46 + name.length);
      const c = new DataView(ch.buffer);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true);
      c.setUint16(12, dosTime, true);
      c.setUint16(14, dosDate, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);

      const nextOffset = offset + lh.length + data.length;
      if (!Number.isSafeInteger(nextOffset) || nextOffset > 0xffffffff) {
        throw new RangeError('ZIP local data exceeds the supported ZIP32 offset limit.');
      }
      offset = nextOffset;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    if (!Number.isSafeInteger(cdSize) || cdSize > 0xffffffff) throw new RangeError('ZIP central directory exceeds the supported 4 GiB limit.');
    if (offset + cdSize + 22 > 0xffffffff) throw new RangeError('ZIP archive exceeds the supported ZIP32 size limit.');
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return DSX.concatBytes(parts.concat(central, [end]));
  };

  /* ---------- Content-script client state bridge (TRUSTED_CONTEXTS compatible) ---------- */
  const CLIENT_STATE_RESTRICTED_RE = /Access to storage is not allowed|TRUSTED_CONTEXTS|not allowed from this context/i;
  function clientStateRpc(payload) {
    return new Promise((resolve, reject) => {
      if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
        reject(new Error('Extension runtime messaging is unavailable.'));
        return;
      }
      chrome.runtime.sendMessage(payload, (res) => {
        const err = chrome.runtime.lastError;
        if (err) { reject(new Error(err.message)); return; }
        if (res && res.error) { reject(new Error(res.error)); return; }
        resolve(res || {});
      });
    });
  }
  DSX.clientStorage = {
    async get(key) {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local && typeof chrome.storage.local.get === 'function') {
        try {
          const r = await chrome.storage.local.get(key);
          return r && Object.prototype.hasOwnProperty.call(r, key) ? r[key] : null;
        } catch (err) {
          if (!CLIENT_STATE_RESTRICTED_RE.test(String((err && err.message) || err))) throw err;
        }
      }
      const res = await clientStateRpc({ type: 'dsx:client-state', op: 'get', key });
      return res.value !== undefined ? res.value : null;
    },
    async set(key, value) {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local && typeof chrome.storage.local.set === 'function') {
        try {
          await chrome.storage.local.set({ [key]: value });
          return;
        } catch (err) {
          if (!CLIENT_STATE_RESTRICTED_RE.test(String((err && err.message) || err))) throw err;
        }
      }
      await clientStateRpc({ type: 'dsx:client-state', op: 'set', key, value });
    },
    async remove(key) {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local && typeof chrome.storage.local.remove === 'function') {
        try {
          await chrome.storage.local.remove(key);
          return;
        } catch (err) {
          if (!CLIENT_STATE_RESTRICTED_RE.test(String((err && err.message) || err))) throw err;
        }
      }
      await clientStateRpc({ type: 'dsx:client-state', op: 'remove', key });
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
