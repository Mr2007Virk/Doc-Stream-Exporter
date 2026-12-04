/* DOM scanning: turns a chosen page area into text segments with lossless snapshot reconciliation. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const S = (DSX.scanner = {});

  const SEGMENT_SELECTOR = [
    '[data-message-author-role]', // ChatGPT message wrapper (user + assistant)
    'message-content', '.query-text', // Gemini
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'pre', 'blockquote', 'li', 'table', 'figcaption',
    'div[class*="markdown"]', 'div[class*="message"]', 'div[class*="turn"]'
  ].join(', ');
  const WRAPPER_SELECTOR = '[data-message-author-role], message-content, .query-text';
  const MESSAGE_CONTAINER_SELECTOR = '[data-message-id], [data-id], [data-message-author-role], user-query, model-response, message-content, article, .query-text';
  const EXPANDER_TEXT = /^(show more|see more|read more|view more|expand|load more|\u2026|\.\.\.)$/i;

  const isOwn = (n) => !!(DSX.uiHost && (n === DSX.uiHost || DSX.uiHost.contains(n)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Shared live DOM -> resolved messageRef map (never stored on serialized records, safe for IndexedDB).
  let activeNodeRefs = new WeakMap();

  function explicitMessageId(node) {
    if (!node || !node.getAttribute) return null;
    return node.getAttribute('data-message-id') || node.getAttribute('data-id') || null;
  }

  function speakerOf(node) {
    const r = node.getAttribute && node.getAttribute('data-message-author-role');
    if (r) return r === 'user' ? 'You' : r === 'assistant' ? 'ChatGPT' : r;
    if (node.matches && node.matches('.query-text')) return 'You';
    if (node.matches && node.matches('message-content')) return 'Gemini';
    return '';
  }

  S.resolveMessageRef = function (messageNode, root) {
    if (!messageNode) return null;
    const msgId = explicitMessageId(messageNode) || messageNode.id || null;
    if (msgId) return 'id:' + msgId;
    if (activeNodeRefs.has(messageNode)) return activeNodeRefs.get(messageNode);
    if (root && root.querySelectorAll) {
      let seq = 0;
      const wrappers = root.querySelectorAll(SEGMENT_SELECTOR);
      let lastKept = null;
      for (const n of wrappers) {
        if (isOwn(n)) continue;
        if (lastKept && lastKept.contains(n)) continue;
        const raw = (n.innerText || n.textContent || '').trim();
        if (raw.length < 2) continue;
        lastKept = n;
        if (!explicitMessageId(n)) {
          seq += 1;
          if (!activeNodeRefs.has(n)) activeNodeRefs.set(n, 'seq:' + seq);
        }
      }
      if (activeNodeRefs.has(messageNode)) return activeNodeRefs.get(messageNode);
      const inner = Array.from(messageNode.querySelectorAll ? messageNode.querySelectorAll('*') : []).find((el) => activeNodeRefs.has(el));
      if (inner) {
        const ref = activeNodeRefs.get(inner);
        activeNodeRefs.set(messageNode, ref);
        return ref;
      }
    }
    const text = (messageNode.innerText || messageNode.textContent || '').trim();
    return text ? 'seq:standalone:' + text.length + ':' + text.slice(0, 48) : null;
  };

  function collectRawSnapshot(root) {
    const out = [];
    let lastKept = null;
    let localSeq = 0;
    root.querySelectorAll(SEGMENT_SELECTOR).forEach((node) => {
      if (isOwn(node)) return;
      if (lastKept && lastKept.contains(node)) return;
      if (!node.matches(WRAPPER_SELECTOR) && node.querySelector && node.querySelector(WRAPPER_SELECTOR)) return;
      const rawUnstripped = (node.innerText || node.textContent || '').trim();
      const raw = rawUnstripped.replace(/^(You said:|ChatGPT said:|Gemini said:)\s*/i, '').trim();
      if (raw.length < 2) return;
      lastKept = node;
      const who = node.matches(WRAPPER_SELECTOR) ? speakerOf(node) : '';
      const messageId = explicitMessageId(node);
      if (!messageId) localSeq += 1;
      const defaultKey = messageId ? 'id:' + messageId : 'seq:' + localSeq;
      const timeNode = node.querySelector && node.querySelector('time[datetime]');
      const timestamp = node.getAttribute('data-message-created-at') || node.getAttribute('data-timestamp') || (timeNode && timeNode.getAttribute('datetime')) || null;
      const role = node.getAttribute('data-message-author-role') || (who === 'You' ? 'user' : who === 'ChatGPT' || who === 'Gemini' ? 'assistant' : null);
      const text = who ? who + ':\n\n' + raw : raw;
      out.push({
        node,
        raw,
        segment: { key: defaultKey, id: messageId || defaultKey, messageId, messageRef: defaultKey, timestamp, createdAt: timestamp, role, text }
      });
    });
    return out;
  }

  S.extractSegments = function (root) {
    activeNodeRefs = new WeakMap();
    const snap = collectRawSnapshot(root);
    snap.forEach(({ node, segment }) => {
      activeNodeRefs.set(node, segment.messageRef);
      const container = node.closest && node.closest(MESSAGE_CONTAINER_SELECTOR);
      if (container && !explicitMessageId(container)) activeNodeRefs.set(container, segment.messageRef);
    });
    return snap.map((entry) => entry.segment);
  };

  S.findScrollableAncestor = function (el) {
    const isScrollable = (node) => {
      if (!node || !node.scrollHeight || !node.clientHeight || node.scrollHeight <= node.clientHeight + 4) return false;
      const style = g.getComputedStyle ? g.getComputedStyle(node) : getComputedStyle(node);
      return /(auto|scroll|overlay)/.test(style.overflowY || '');
    };
    const sampleMsg = el && el.querySelector ? el.querySelector(WRAPPER_SELECTOR) : null;
    for (let mNode = sampleMsg && sampleMsg.parentElement; mNode && mNode !== document.documentElement; mNode = mNode.parentElement) {
      if (isScrollable(mNode)) return mNode;
    }
    if (el && el.querySelectorAll) {
      const nested = Array.from(el.querySelectorAll('*')).filter((node) =>
        isScrollable(node) && node.querySelector(WRAPPER_SELECTOR)
      );
      if (nested.length) {
        nested.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
        return nested[0];
      }
    }
    let node = el;
    while (node && node !== document.documentElement) {
      if (isScrollable(node)) return node;
      node = node.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  };

  S.expandTruncated = async function (root) {
    let clicked = 0;
    root.querySelectorAll('button, [role="button"], summary').forEach((b) => {
      if (isOwn(b)) return;
      const t = (b.innerText || b.textContent || '').trim();
      if (t.length > 0 && t.length < 24 && EXPANDER_TEXT.test(t)) { try { b.click(); clicked++; } catch (e) { /* ignore */ } }
    });
    if (clicked) await sleep(250);
  };

  function compatibleUnidentified(prevMeta, curItem) {
    if ((prevMeta.role || null) !== (curItem.segment.role || null)) return false;
    return curItem.raw === prevMeta.raw || curItem.raw.startsWith(prevMeta.raw) || prevMeta.raw.startsWith(curItem.raw);
  }

  S.deepScan = async function (root, hooks) {
    hooks = hooks || {};
    const scroller = S.findScrollableAncestor(root);
    const map = new Map();
    const rawMetaByKey = new Map();
    const nodeIdentity = new WeakMap();
    const order = [];
    const attachments = [];
    const attachmentMap = new Map();
    let prevWindowKeys = [];
    let nextFallbackSeq = 1;

    const harvest = () => {
      activeNodeRefs = new WeakMap();
      const snap = collectRawSnapshot(root);
      const assigned = new Array(snap.length).fill(null);

      for (let i = 0; i < snap.length; i++) {
        const item = snap[i];
        if (item.segment.messageId) {
          assigned[i] = 'id:' + item.segment.messageId;
        } else if (item.node && typeof item.node === 'object' && nodeIdentity.has(item.node)) {
          const prior = nodeIdentity.get(item.node);
          if (compatibleUnidentified(prior, item)) assigned[i] = prior.key;
        }
      }

      const maxOverlap = Math.min(prevWindowKeys.length, snap.length);
      let matchedOverlap = 0;
      for (let len = maxOverlap; len >= 1; len--) {
        let ok = true;
        for (let j = 0; j < len; j++) {
          const prevKey = prevWindowKeys[prevWindowKeys.length - len + j];
          const prevMeta = rawMetaByKey.get(prevKey);
          const curItem = snap[j];
          if (assigned[j] !== null && assigned[j] !== prevKey) { ok = false; break; }
          if (curItem.segment.messageId || (prevMeta && prevMeta.messageId)) {
            if (('id:' + (curItem.segment.messageId || '')) !== prevKey) { ok = false; break; }
          } else if (!prevMeta || !compatibleUnidentified(prevMeta, curItem)) {
            ok = false; break;
          }
        }
        if (ok) { matchedOverlap = len; break; }
      }
      for (let j = 0; j < matchedOverlap; j++) {
        assigned[j] = prevWindowKeys[prevWindowKeys.length - matchedOverlap + j];
      }

      const currentWindowKeys = [];
      for (let i = 0; i < snap.length; i++) {
        const item = snap[i];
        let key = assigned[i];
        if (!key) {
          key = 'seq:' + nextFallbackSeq++;
          assigned[i] = key;
        }
        const seg = Object.assign({}, item.segment, {
          key,
          id: item.segment.messageId || key,
          messageRef: key
        });
        if (!seg.messageId && item.node && typeof item.node === 'object') {
          nodeIdentity.set(item.node, { key, role: seg.role, raw: item.raw });
        }
        if (item.node && typeof item.node === 'object') {
          activeNodeRefs.set(item.node, key);
          const container = item.node.closest && item.node.closest(MESSAGE_CONTAINER_SELECTOR);
          if (container && !explicitMessageId(container)) activeNodeRefs.set(container, key);
        }
        rawMetaByKey.set(key, { messageId: seg.messageId, role: seg.role, raw: item.raw });
        const previous = map.get(key);
        if (!previous) {
          map.set(key, seg);
          order.push(key);
        } else if (seg.text.length > previous.text.length) {
          map.set(key, Object.assign({}, previous, seg));
        }
        currentWindowKeys.push(key);
      }
      if (currentWindowKeys.length) prevWindowKeys = currentWindowKeys;

      if (hooks.onStep) {
        (hooks.onStep(root) || []).forEach((a, idx) => {
          if (!a) return;
          const fallbackRef = a.messageRef || (Array.isArray(a.messageRefs) && a.messageRefs[0]) || 'unlinked';
          const k = a.id || a.url || a.chipKey || ('missing-id:' + fallbackRef + ':' + (a.name || idx));
          const previous = attachmentMap.get(k);
          if (!previous) {
            const allIds = Array.from(new Set([].concat(a.messageIds || [], a.messageId ? [a.messageId] : [])));
            const allRefs = Array.from(new Set([].concat(a.messageRefs || [], a.messageRef ? [a.messageRef] : [])));
            const copy = Object.assign({}, a, {
              messageId: a.messageId || allIds[0] || null,
              messageIds: allIds,
              messageRef: a.messageRef || allRefs[0] || null,
              messageRefs: allRefs
            });
            attachmentMap.set(k, copy);
            attachments.push(copy);
          } else {
            const incomingIds = [].concat(a.messageIds || [], a.messageId ? [a.messageId] : []);
            incomingIds.forEach((idVal) => {
              if (!previous.messageIds.includes(idVal)) previous.messageIds.push(idVal);
              if (!previous.messageId) previous.messageId = idVal;
            });
            const incomingRefs = [].concat(a.messageRefs || [], a.messageRef ? [a.messageRef] : []);
            incomingRefs.forEach((ref) => {
              if (!previous.messageRefs.includes(ref)) previous.messageRefs.push(ref);
              if (!previous.messageRef) previous.messageRef = ref;
            });
          }
        });
      }
    };

    const startTop = scroller.scrollTop;
    let stalls = 0;
    let reachedEnd = false;
    let stalledBeforeEnd = false;
    let limitReached = true;
    let steps = 0;
    try {
      scroller.scrollTop = 0;
      await sleep(350);
      for (let up = 0; up < 60; up++) {
        const prevHeight = scroller.scrollHeight;
        scroller.scrollTop = 0;
        if (prevHeight <= scroller.clientHeight + 4) break;
        await sleep(300);
        if (scroller.scrollHeight <= prevHeight) break;
      }
      await S.expandTruncated(root);
      harvest();

      for (let step = 0; step < 800; step++) {
        steps = step + 1;
        const before = scroller.scrollTop;
        scroller.scrollTop = before + Math.max(200, scroller.clientHeight * 0.8);
        await sleep(220);
        harvest();
        const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
        if (scroller.scrollTop === before) stalls++; else stalls = 0;
        if (hooks.onProgress) hooks.onProgress({ segments: order.length, attachments: attachments.length });
        if (atEnd || stalls >= 3) {
          reachedEnd = atEnd;
          stalledBeforeEnd = !atEnd;
          limitReached = false;
          await sleep(400);
          harvest();
          break;
        }
      }
    } finally {
      scroller.scrollTop = startTop;
    }

    const segments = order.map((k, i) => {
      const item = map.get(k);
      return Object.assign({}, item, { id: item.id || i + 1, order: i + 1 });
    });
    const warnings = [];
    if (stalledBeforeEnd) warnings.push('Scanning stopped before the bottom of the conversation could be confirmed.');
    if (limitReached) warnings.push('The scan reached its safety limit before confirming the end of the conversation.');
    if (!segments.length && (root.innerText || '').trim()) {
      segments.push({ id: 1, order: 1, text: (root.innerText || '').trim() });
      warnings.push('No structured message sections were detected; captured visible page text as a fallback.');
    }
    const missingMessageIdCount = segments.filter((s) => !s.messageId).length;
    const missingTimestampCount = segments.filter((s) => !s.timestamp).length;
    const unlinkedAttachmentCount = attachments.filter((a) => !(a.messageRef || (a.messageRefs && a.messageRefs.length) || (a.messageIds && a.messageIds.length))).length;
    if (missingMessageIdCount) warnings.push(missingMessageIdCount + ' message(s) had no stable source message ID.');
    if (missingTimestampCount) warnings.push(missingTimestampCount + ' message(s) had no source timestamp; captured order is retained.');
    if (unlinkedAttachmentCount) warnings.push(unlinkedAttachmentCount + ' attachment(s) could not be linked to a specific message.');
    const capture = {
      complete: reachedEnd && !stalledBeforeEnd && !limitReached,
      reason: reachedEnd ? 'reached_end' : stalledBeforeEnd ? 'scroll_stalled' : 'scan_limit',
      steps,
      segmentCount: segments.length,
      attachmentCount: attachments.length,
      missingMessageIdCount,
      missingTimestampCount,
      unlinkedAttachmentCount,
      warnings
    };
    return { segments, attachments, capture };
  };

  S.listSections = function () {
    const found = [];
    const seen = new Set();
    document.querySelectorAll('main, article, section, [role="main"], [role="article"], div[class*="thread"], div[class*="conversation"], div[class*="chat"], infinite-scroller').forEach((el) => {
      if (isOwn(el) || seen.has(el)) return;
      const len = (el.innerText || '').trim().length;
      if (len < 200) return;
      seen.add(el);
      const aria = (el.getAttribute('aria-label') || '').trim();
      const cleanId = (el.id && !/^_[a-z0-9_]+$/i.test(el.id)) ? ('#' + el.id) : '';
      const preview = (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 42);
      const label = (aria || cleanId || (el.tagName.toLowerCase() + (preview ? ': "' + preview + '…"' : ''))).slice(0, 65);
      found.push({ el, label, length: len });
    });
    return found.sort((a, b) => b.length - a.length).slice(0, 12);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
