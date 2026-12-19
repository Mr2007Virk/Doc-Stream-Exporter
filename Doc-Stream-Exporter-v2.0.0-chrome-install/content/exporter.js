/* Export pipeline: gathers files, renders curated records, then saves locally or hands off to the background worker. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const ex = (DSX.exporter = {});

  const RAW_CHUNK = 3 * 1024 * 1024; // multiple of 3 -> every base64 chunk decodes on its own
  const MAX_REMOTE_FILE = 40 * 1024 * 1024;
  const MAX_EMBED_CHARS = 300000;

  ex.accounts = () => DSX.rpc({ type: 'dsx:accounts' });
  ex.disconnect = (provider, id) => DSX.rpc({ type: 'dsx:disconnect', provider, id });
  ex.openSettings = () => DSX.rpc({ type: 'dsx:open-options' });

  /** provider: 'google' | 'github'. onCode is called with {user_code, verification_uri} for GitHub. */
  ex.connect = function (provider, onCode, opts) {
    const extra = opts && opts.scope ? { scope: opts.scope } : {};
    return new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: 'dsx-auth' });
      port.onMessage.addListener((m) => {
        if (m.op === 'code') onCode && onCode(m);
        else if (m.op === 'connected') { resolve(m.account); port.disconnect(); }
        else if (m.op === 'error') { reject(new Error(m.message)); port.disconnect(); }
      });
      port.onDisconnect.addListener(() => reject(new Error('Connection to the extension closed.')));
      port.postMessage(Object.assign({ op: 'connect', provider }, extra));
    });
  };

  function saveBlob(name, bytes, mime) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function streamFile(port, idx, name, mime, bytes) {
    port.postMessage({ op: 'file-begin', idx, meta: { name, mime } });
    for (let o = 0; o < bytes.length; o += RAW_CHUNK) {
      port.postMessage({ op: 'file-chunk', idx, b64: DSX.bytesToBase64(bytes.subarray(o, o + RAW_CHUNK)) });
    }
    port.postMessage({ op: 'file-end', idx });
  }

  /**
   * opts: {
   *   title, sourceUrl, segments:[{id,text}], attachments:[att],
   *   layout:'combined'|'parts', partSize, embed, saveFiles,
   *   destination:'local'|'gdrive'|'github',
   *   google:{account, folderName, visibility}, github:{account, mode, repo, visibility, branch, path, message}
   * }
   * hooks: { progress(pct, msg), log(msg) }
   * Resolves with { links:[{label,url}], message }.
   */
  ex.run = async function (opts, hooks) {
    hooks = hooks || {};
    const progress = hooks.progress || (() => {});
    const log = hooks.log || (() => {});
    const safeTitle = DSX.sanitizeFilename(opts.title, 'conversation');
    const remote = opts.destination !== 'local';

    const body = DSX.buildBody({ title: opts.title, sourceUrl: opts.sourceUrl, segments: opts.segments });
    const texts = opts.layout === 'parts' ? DSX.chunkText(body, opts.partSize) : [body];
    const docs = texts.map((text, i) => ({
      name: texts.length === 1 ? `${safeTitle}.txt` : `${safeTitle}_part${String(i + 1).padStart(2, '0')}.txt`,
      text
    }));

    /* 1. fetch attachment bytes when they are saved as files or embedded as text */
    const atts = opts.attachments.map((a, i) => ({ ...a, idx: i, status: 'pending' }));
    const used = new Set();
    atts.forEach((a) => { a.fileName = DSX.uniqueName(DSX.sanitizeFilename(a.name, 'file'), used); });
    const bytesByIdx = new Map();
    if (atts.length && (opts.saveFiles || opts.embed)) {
      for (let i = 0; i < atts.length; i++) {
        const a = atts[i];
        progress(Math.round((i / atts.length) * 40), `Downloading attachment ${i + 1} of ${atts.length}: ${a.name}`);
        try {
          const r = await DSX.downloadAttachment(a);
          if (remote && opts.saveFiles && r.bytes.length > MAX_REMOTE_FILE) throw new Error('larger than 40 MB, skipped for upload');
          a.status = 'ok';
          a.size = r.bytes.length;
          if (!a.mime && r.mime) a.mime = r.mime.split(';')[0];
          bytesByIdx.set(i, r.bytes);
          if (opts.embed && DSX.isTextLike(a.mime, a.name)) {
            a.embeddedText = DSX.decodeUtf8(r.bytes).slice(0, MAX_EMBED_CHARS);
          }
        } catch (e) {
          a.status = 'failed';
          a.error = e.message || String(e);
          log(`Could not download "${a.name}": ${a.error}`);
        }
      }
    }
    const okCount = atts.filter((a) => a.status === 'ok').length;
    if (atts.length) log(`Attachments: ${okCount} of ${atts.length} downloaded.`);

    /* 2a. local output */
    if (!remote) {
      progress(70, 'Building file…');
      const finalDocs = DSX.composeDocs(docs, atts, {
        embed: opts.embed,
        linkFor: (a) => (opts.saveFiles && a.status === 'ok' ? `attachments/${a.fileName}` : '')
      });
      const stamp = DSX.timestamp();
      const files = finalDocs.map((d) => ({ name: d.name, data: DSX.encodeUtf8(d.text) }));
      if (opts.saveFiles) atts.forEach((a, i) => { if (bytesByIdx.has(i)) files.push({ name: `attachments/${a.fileName}`, data: bytesByIdx.get(i) }); });
      if (files.length === 1) {
        saveBlob(`${safeTitle}_${stamp}.txt`, files[0].data, 'text/plain;charset=utf-8');
        progress(100, 'Saved');
        return { links: [], message: `Saved ${safeTitle}_${stamp}.txt` };
      }
      saveBlob(`${safeTitle}_${stamp}.zip`, DSX.makeZip(files), 'application/zip');
      progress(100, 'Saved');
      return { links: [], message: `Saved ${safeTitle}_${stamp}.zip (${files.length} files)` };
    }

    /* 2b. remote output: stream everything to the background worker */
    progress(45, 'Connecting…');
    return new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: 'dsx-export' });
      let finished = false;
      port.onMessage.addListener((m) => {
        if (m.op === 'progress') progress(45 + Math.round((m.pct || 0) * 0.55), m.message);
        else if (m.op === 'log') log(m.message);
        else if (m.op === 'done') { finished = true; resolve(m.result); port.disconnect(); }
        else if (m.op === 'error') { finished = true; reject(new Error(m.message)); port.disconnect(); }
      });
      port.onDisconnect.addListener(() => { if (!finished) reject(new Error('The extension background worker stopped. Try again.')); });

      port.postMessage({
        op: 'job',
        job: {
          destination: opts.destination,
          title: opts.title,
          layout: opts.layout,
          docs,
          attachments: atts.map(({ idx, name, fileName, mime, size, status, error, embeddedText }) => ({ idx, name, fileName, mime, size, status, error, embeddedText })),
          saveAttachmentFiles: !!opts.saveFiles,
          embedAttachments: !!opts.embed,
          account: opts.destination === 'gdrive' ? opts.google.account : opts.github.account,
          google: opts.google,
          github: opts.github
        }
      });
      if (opts.saveFiles) {
        atts.forEach((a, i) => { if (bytesByIdx.has(i)) streamFile(port, i, a.fileName, a.mime || 'application/octet-stream', bytesByIdx.get(i)); });
      }
      port.postMessage({ op: 'run' });
    });
  };

  function renderBundleListText(bundles, links, fmt) {
    const isMd = fmt === 'md';
    const out = [];
    if (isMd) {
      out.push('# Curated Conversation Export');
      out.push('');
    } else {
      out.push('CURATED CONVERSATION EXPORT');
      out.push('='.repeat(72));
      out.push('');
    }

    (Array.isArray(bundles) ? bundles : []).forEach((b, bIdx) => {
      const title = String(b.conversationTitle || 'Conversation') + ' — Bundle ' + (b.bundleIndex || (bIdx + 1));
      const labelStr = Array.isArray(b.labels) && b.labels.length ? (' [' + b.labels.join(', ') + ']') : '';
      if (isMd) {
        out.push('## ' + title + labelStr);
        if (b.startTimestamp) out.push('_Start: ' + b.startTimestamp + (b.endTimestamp ? (' · End: ' + b.endTimestamp) : '') + '_');
        if (b.note) out.push('> Note: ' + b.note);
        out.push('');
      } else {
        out.push('[' + title + ']' + labelStr);
        if (b.startTimestamp) out.push('Start: ' + b.startTimestamp + (b.endTimestamp ? (' | End: ' + b.endTimestamp) : ''));
        if (b.note) out.push('Note: ' + b.note);
        out.push('-'.repeat(60));
      }

      const msgs = Array.isArray(b.windowMessages) ? b.windowMessages : (Array.isArray(b.messages) ? b.messages : []);
      msgs.forEach((m) => {
        const who = String(m.author || (m.role === 'user' ? 'You' : 'Assistant'));
        const ts = m.timestamp ? (' (' + m.timestamp + ')') : '';
        if (isMd) {
          out.push('### ' + who + ts);
          out.push(String(m.text !== undefined ? m.text : (m.markdown || '')));
          out.push('');
        } else {
          out.push(who + ts + ':');
          out.push(String(m.text !== undefined ? m.text : (m.markdown || '')));
          out.push('');
        }
      });
    });

    const linkArr = Array.isArray(links) ? links : [];
    if (linkArr.length) {
      if (isMd) {
        out.push('## Curated Canonical Links (' + linkArr.length + ')');
        out.push('');
        linkArr.forEach((l) => {
          const tags = Array.isArray(l.labels) && l.labels.length ? (' `[' + l.labels.join(', ') + ']`') : '';
          const aiTag = l.aiCategory ? (' _(' + l.aiCategory + (l.aiSummary ? (': ' + l.aiSummary) : '') + ')_') : '';
          const titlePrefix = Array.isArray(l.titles) && l.titles[0] ? (l.titles[0] + ' — ') : '';
          out.push('- ' + titlePrefix + l.canonicalUrl + tags + aiTag);
        });
        out.push('');
      } else {
        out.push('CURATED CANONICAL LINKS (' + linkArr.length + ')');
        out.push('-'.repeat(60));
        linkArr.forEach((l) => {
          const tags = Array.isArray(l.labels) && l.labels.length ? (' [' + l.labels.join(', ') + ']') : '';
          const aiTag = l.aiCategory ? (' (' + l.aiCategory + (l.aiSummary ? (': ' + l.aiSummary) : '') + ')') : '';
          const titlePrefix = Array.isArray(l.titles) && l.titles[0] ? (l.titles[0] + ' — ') : '';
          out.push('* ' + titlePrefix + l.canonicalUrl + tags + aiTag);
        });
        out.push('');
      }
    }
    return out.join('\n');
  }

  ex.renderCurated = function (recordsInput, fmt) {
    const format = ['md', 'txt', 'json'].includes(String(fmt || '').toLowerCase())
      ? String(fmt).toLowerCase()
      : 'md';

    let recSet = recordsInput;
    if (!recSet || recSet.schema !== 'dsx.curated-records/1') {
      if (!DSX.curate || typeof DSX.curate.toRecords !== 'function') {
        throw new Error('DSX.curate is required to materialize raw records into curated output.');
      }
      const convs = Array.isArray(recSet) ? recSet : (recSet ? [recSet] : []);
      const bundles = DSX.curate.bundle(convs);
      const links = DSX.curate.extractLinks(convs);
      recSet = DSX.curate.toRecords(bundles, links, convs);
    }

    const ext = format === 'json' ? 'json' : (format === 'md' ? 'md' : 'txt');
    const primaryContent = format === 'json'
      ? JSON.stringify({
          schema: 'dsx.curated-primary/1',
          automaticDeletion: false,
          bundles: recSet.primary.bundles,
          links: recSet.primary.links
        }, null, 2)
      : renderBundleListText(recSet.primary.bundles, recSet.primary.links, format);

    const hasArchive = (recSet.archive.bundles && recSet.archive.bundles.length > 0) ||
      (recSet.archive.links && recSet.archive.links.length > 0);
    const archiveContent = hasArchive
      ? (format === 'json'
        ? JSON.stringify({
            schema: 'dsx.curated-archive/1',
            automaticDeletion: false,
            bundles: recSet.archive.bundles,
            links: recSet.archive.links
          }, null, 2)
        : renderBundleListText(recSet.archive.bundles, recSet.archive.links, format))
      : null;

    const manifestJson = JSON.stringify(recSet.manifest, null, 2);
    const files = [
      { name: 'curated-export.' + ext, text: primaryContent, data: DSX.encodeUtf8(primaryContent) },
      { name: 'curation-manifest.json', text: manifestJson, data: DSX.encodeUtf8(manifestJson) }
    ];
    if (archiveContent !== null) {
      files.push({
        name: 'archive/archived-items.' + ext,
        text: archiveContent,
        data: DSX.encodeUtf8(archiveContent)
      });
    }

    return {
      format,
      primaryText: primaryContent,
      archiveText: archiveContent,
      manifestJson,
      manifest: recSet.manifest,
      counts: recSet.counts,
      files
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
