/* DOM scanning: turns a chosen page area into text segments with lossless snapshot reconciliation
 * and recursive open Shadow-DOM piercing (for Gemini Enterprise ucs-* custom elements). */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const S = (DSX.scanner = {});

  const SEGMENT_SELECTOR = [
    '[data-message-author-role]', // ChatGPT message wrapper (user + assistant)
    '[data-testid="user-message"]', '.font-claude-message', '.font-claude-response', // Claude share DOM
    'message-content', '.query-text', // Gemini Consumer & Share
    'ucs-summary', '.ucs-summary', 'ucs-message', '[data-turn-role]', // Gemini Enterprise (Vertex)
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'pre', 'blockquote', 'li', 'table', 'figcaption',
    'div[class*="markdown"]', 'div[class*="message"]', 'div[class*="turn"]'
  ].join(', ');
  const WRAPPER_SELECTOR = '[data-message-author-role], [data-testid="user-message"], .font-claude-message, .font-claude-response, message-content, .query-text, ucs-summary, .ucs-summary, ucs-message, [data-turn-role]';
  const MESSAGE_CONTAINER_SELECTOR = '[data-message-id], [data-id], [data-message-author-role], [data-testid="user-message"], .font-claude-message, .font-claude-response, user-query, model-response, message-content, ucs-conversation, ucs-summary, ucs-message, [data-turn-role], article, .query-text';
  const EXPANDER_TEXT = /^(show more|see more|read more|view more|expand|load more|\u2026|\.\.\.)$/i;

  const isOwn = (n) => !!(DSX.uiHost && (n === DSX.uiHost || (DSX.uiHost.contains && DSX.uiHost.contains(n))));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Shared live DOM -> resolved messageRef map (never stored on serialized records, safe for IndexedDB).
  let activeNodeRefs = new WeakMap();

  function ownShadowOf(node) {
    if (!node || typeof node !== 'object') return null;
    const sr = node.shadowRoot;
    if (!sr || typeof sr !== 'object') return null;
    if (sr.host && sr.host !== node) return null;
    return sr;
  }

  /**
   * Recursively queries `selector` across light DOM and nested open shadowRoot trees in pre-order.
   * Uses a WeakSet on visited nodes/roots to prevent cycles and a Set on matched elements to avoid duplicates.
   */
  S.querySelectorAllDeep = function (root, selector) {
    const results = [];
    if (!root || !selector) return results;

    const visitedRoots = new WeakSet();
    const seenNodes = new Set();

    function pushUnique(node) {
      if (node && typeof node === 'object' && !seenNodes.has(node) && !isOwn(node)) {
        seenNodes.add(node);
        results.push(node);
      }
    }

    function hasShadowSomewhere(node, seenCheck) {
      if (!node || typeof node !== 'object' || seenCheck.has(node) || isOwn(node)) return false;
      seenCheck.add(node);
      if (ownShadowOf(node)) return true;
      if (typeof node.querySelectorAll === 'function') {
        let all = [];
        try { all = node.querySelectorAll('*'); } catch (_) { all = []; }
        for (const el of all) {
          if (ownShadowOf(el)) return true;
        }
      }
      return false;
    }

    // Fast path when no open shadowRoot exists under root (preserves native order & minimal test stubs)
    if (!hasShadowSomewhere(root, new WeakSet())) {
      if (typeof root.matches === 'function') {
        try { if (root.matches(selector)) pushUnique(root); } catch (_) { /* ignore */ }
      }
      if (typeof root.querySelectorAll === 'function') {
        let matched = [];
        try { matched = root.querySelectorAll(selector); } catch (_) { matched = []; }
        for (const el of matched) pushUnique(el);
      }
      return results;
    }

    // True pre-order DFS across light DOM and nested open shadowRoot trees
    function walkPreOrder(node) {
      if (!node || typeof node !== 'object') return;
      if (visitedRoots.has(node)) return;
      visitedRoots.add(node);
      if (isOwn(node)) return;

      if (typeof node.matches === 'function') {
        try {
          if (node.matches(selector)) pushUnique(node);
        } catch (_) { /* ignore */ }
      }

      const sr = ownShadowOf(node);
      if (sr) {
        walkPreOrder(sr);
      }

      if (node.children && typeof node.children.length === 'number') {
        for (let i = 0; i < node.children.length; i++) {
          walkPreOrder(node.children[i]);
        }
      } else if (node.childNodes && typeof node.childNodes.length === 'number') {
        for (let i = 0; i < node.childNodes.length; i++) {
          const child = node.childNodes[i];
          if (child && (child.nodeType === 1 || child.nodeType === 9 || child.nodeType === 11 || ownShadowOf(child))) {
            walkPreOrder(child);
          }
        }
      } else if (typeof node.querySelectorAll === 'function') {
        let matched = [];
        try { matched = node.querySelectorAll(selector); } catch (_) { matched = []; }
        for (const el of matched) pushUnique(el);
      }
    }

    walkPreOrder(root);
    return results;
  };
  DSX.querySelectorAllDeep = S.querySelectorAllDeep;

  S.closestDeep = function (node, selector) {
    let cur = node;
    const visited = new WeakSet();
    while (cur && typeof cur === 'object' && !visited.has(cur)) {
      visited.add(cur);
      if (typeof cur.closest === 'function') {
        try {
          const hit = cur.closest(selector);
          if (hit) return hit;
        } catch (_) { /* ignore */ }
      }
      if (typeof cur.matches === 'function') {
        try {
          if (cur.matches(selector)) return cur;
        } catch (_) { /* ignore */ }
      }
      if (cur.parentElement) {
        cur = cur.parentElement;
      } else if (cur.parentNode) {
        cur = cur.parentNode;
      } else if (cur.host) {
        cur = cur.host;
      } else if (typeof cur.getRootNode === 'function') {
        const rn = cur.getRootNode();
        cur = rn && rn !== cur && rn.host ? rn.host : null;
      } else {
        cur = null;
      }
    }
    return null;
  };

  function containsDeep(ancestor, descendant) {
    if (!ancestor || !descendant) return false;
    if (ancestor === descendant) return true;
    if (typeof ancestor.contains === 'function' && ancestor.contains(descendant)) return true;
    let cur = descendant;
    const visited = new WeakSet();
    while (cur && typeof cur === 'object' && !visited.has(cur)) {
      visited.add(cur);
      if (cur === ancestor) return true;
      if (cur.parentNode) {
        cur = cur.parentNode;
      } else if (cur.host) {
        cur = cur.host;
      } else if (typeof cur.getRootNode === 'function') {
        const rn = cur.getRootNode();
        cur = rn && rn !== cur && rn.host ? rn.host : null;
      } else {
        cur = null;
      }
    }
    return false;
  }

  S.extractTextDeep = function (node) {
    if (!node) return '';
    if (!ownShadowOf(node)) {
      const hasShadowDescendant = typeof node.querySelectorAll === 'function' &&
        Array.from(node.querySelectorAll('*')).some((el) => !!ownShadowOf(el));
      if (!hasShadowDescendant) {
        return String(node.innerText || node.textContent || '').trim();
      }
    }
    const visited = new WeakSet();
    function read(n) {
      if (!n || typeof n !== 'object') return '';
      if (visited.has(n)) return '';
      visited.add(n);
      if (isOwn(n)) return '';
      if (n.nodeType === 3) return n.nodeValue || '';
      if (n.nodeType === 8) return '';
      const chunks = [];
      const sr = ownShadowOf(n);
      if (sr) {
        const srText = read(sr);
        if (srText) chunks.push(srText);
      }
      if (n.childNodes && n.childNodes.length) {
        for (const child of n.childNodes) {
          if (child && child.nodeName === 'SLOT' && typeof child.assignedNodes === 'function') {
            const assigned = child.assignedNodes({ flatten: true });
            if (assigned && assigned.length) {
              assigned.forEach((an) => {
                const t = read(an);
                if (t) chunks.push(t);
              });
              continue;
            }
          }
          const t = read(child);
          if (t) chunks.push(t);
        }
      } else if (
        !sr &&
        n.nodeType !== 1 &&
        n.nodeType !== 9 &&
        n.nodeType !== 11 &&
        (typeof n.innerText === 'string' || typeof n.textContent === 'string')
      ) {
        return String(n.innerText || n.textContent || '');
      }
      return chunks.join(' ');
    }
    return read(node).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  };

  function explicitMessageId(node) {
    if (!node || !node.getAttribute) return null;
    return node.getAttribute('data-message-id') || node.getAttribute('data-id') || null;
  }

  function speakerOf(node) {
    const r = node.getAttribute && (node.getAttribute('data-message-author-role') || node.getAttribute('data-turn-role'));
    if (r) {
      const rl = r.toLowerCase();
      if (rl === 'user' || rl === 'human') return 'You';
      if (rl === 'assistant' || rl === 'model') {
        const host = (g.location && g.location.hostname) || '';
        if (/claude\.ai$/i.test(host)) return 'Claude';
        if (/vertexaisearch\.cloud\.google\.com$/i.test(host)) return 'Gemini Enterprise';
        if (/gemini\.google/i.test(host)) return 'Gemini';
        return 'ChatGPT';
      }
      return r;
    }
    if (node.matches) {
      if (node.matches('.query-text, [data-testid="user-message"]')) return 'You';
      if (node.matches('.font-claude-message, .font-claude-response')) return 'Claude';
      if (node.matches('ucs-summary, .ucs-summary')) return 'Gemini Enterprise';
      if (node.matches('ucs-message')) {
        const roleAttr = (node.getAttribute && (node.getAttribute('role') || node.getAttribute('author'))) || '';
        return /user|query/i.test(roleAttr) ? 'You' : 'Gemini Enterprise';
      }
      if (node.matches('message-content')) return 'Gemini';
    }
    return '';
  }

  S.resolveMessageRef = function (messageNode, root) {
    if (!messageNode) return null;
    const msgId = explicitMessageId(messageNode) || messageNode.id || null;
    if (msgId) return 'id:' + msgId;
    if (activeNodeRefs.has(messageNode)) return activeNodeRefs.get(messageNode);
    if (root && (root.querySelectorAll || root.shadowRoot)) {
      let seq = 0;
      const wrappers = S.querySelectorAllDeep(root, SEGMENT_SELECTOR);
      let lastKept = null;
      for (const n of wrappers) {
        if (isOwn(n)) continue;
        if (lastKept && containsDeep(lastKept, n)) continue;
        const raw = S.extractTextDeep(n);
        if (raw.length < 2) continue;
        lastKept = n;
        if (!explicitMessageId(n)) {
          seq += 1;
          if (!activeNodeRefs.has(n)) activeNodeRefs.set(n, 'seq:' + seq);
        }
      }
      if (activeNodeRefs.has(messageNode)) return activeNodeRefs.get(messageNode);
      const inner = S.querySelectorAllDeep(messageNode, '*').find((el) => activeNodeRefs.has(el));
      if (inner) {
        const ref = activeNodeRefs.get(inner);
        activeNodeRefs.set(messageNode, ref);
        return ref;
      }
    }
    const text = S.extractTextDeep(messageNode);
    return text ? 'seq:standalone:' + text.length + ':' + text.slice(0, 48) : null;
  };

  function collectRawSnapshot(root) {
    const out = [];
    let lastKept = null;
    let localSeq = 0;
    S.querySelectorAllDeep(root, SEGMENT_SELECTOR).forEach((node) => {
      if (isOwn(node)) return;
      if (lastKept && containsDeep(lastKept, node)) return;
      const isWrapper = !!(node.matches && node.matches(WRAPPER_SELECTOR));
      if (!isWrapper && S.querySelectorAllDeep(node, WRAPPER_SELECTOR).some((w) => w !== node)) return;
      const rawUnstripped = S.extractTextDeep(node);
      const raw = rawUnstripped.replace(/^(You said:|ChatGPT said:|Gemini said:|Claude said:)\s*/i, '').trim();
      if (raw.length < 2) return;
      lastKept = node;
      const who = isWrapper ? speakerOf(node) : '';
      const messageId = explicitMessageId(node);
      if (!messageId) localSeq += 1;
      const defaultKey = messageId ? 'id:' + messageId : 'seq:' + localSeq;
      const timeNodes = S.querySelectorAllDeep(node, 'time[datetime]');
      const timeNode = timeNodes.length ? timeNodes[0] : null;
      const timestamp = (node.getAttribute && (node.getAttribute('data-message-created-at') || node.getAttribute('data-timestamp'))) ||
        (timeNode && timeNode.getAttribute && timeNode.getAttribute('datetime')) || null;
      const explicitRole = node.getAttribute && (node.getAttribute('data-message-author-role') || node.getAttribute('data-turn-role'));
      const role = explicitRole
        ? (explicitRole.toLowerCase() === 'human' ? 'user' : (explicitRole.toLowerCase() === 'model' ? 'assistant' : explicitRole.toLowerCase()))
        : (who === 'You' ? 'user' : (who === 'ChatGPT' || who === 'Gemini' || who === 'Gemini Enterprise' || who === 'Claude' ? 'assistant' : null));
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
      const container = S.closestDeep(node, MESSAGE_CONTAINER_SELECTOR);
      if (container && !explicitMessageId(container)) activeNodeRefs.set(container, segment.messageRef);
    });
    return snap.map((entry) => entry.segment);
  };

  S.findScrollableAncestor = function (el) {
    const isScrollable = (node) => {
      if (!node || !node.scrollHeight || !node.clientHeight || node.scrollHeight <= node.clientHeight + 4) return false;
      const style = g.getComputedStyle ? g.getComputedStyle(node) : getComputedStyle(node);
      return /(auto|scroll|overlay)/.test((style && style.overflowY) || '');
    };
    const sampleMatches = S.querySelectorAllDeep(el, WRAPPER_SELECTOR);
    const sampleMsg = sampleMatches.length ? sampleMatches[0] : null;
    let mNode = sampleMsg && (sampleMsg.parentElement || (sampleMsg.getRootNode && sampleMsg.getRootNode().host));
    while (mNode && mNode !== document.documentElement) {
      if (isScrollable(mNode)) return mNode;
      mNode = mNode.parentElement || (mNode.getRootNode && mNode.getRootNode().host) || null;
    }
    const nested = S.querySelectorAllDeep(el, '*').filter((node) =>
      isScrollable(node) && S.querySelectorAllDeep(node, WRAPPER_SELECTOR).length > 0
    );
    if (nested.length) {
      nested.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
      return nested[0];
    }
    let node = el;
    while (node && node !== document.documentElement) {
      if (isScrollable(node)) return node;
      node = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
    }
    return document.scrollingElement || document.documentElement;
  };

  S.expandTruncated = async function (root) {
    let clicked = 0;
    S.querySelectorAllDeep(root, 'button, [role="button"], summary').forEach((b) => {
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
          const container = S.closestDeep(item.node, MESSAGE_CONTAINER_SELECTOR);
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
    const fallbackText = S.extractTextDeep(root);
    if (!segments.length && fallbackText) {
      segments.push({ id: 1, order: 1, text: fallbackText });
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
    S.querySelectorAllDeep(document, 'main, article, section, [role="main"], [role="article"], ucs-conversation, div[class*="thread"], div[class*="conversation"], div[class*="chat"], infinite-scroller').forEach((el) => {
      if (isOwn(el) || seen.has(el)) return;
      const text = S.extractTextDeep(el);
      const len = text.length;
      if (len < 200) return;
      seen.add(el);
      const aria = (el.getAttribute && (el.getAttribute('aria-label') || '').trim()) || '';
      const cleanId = (el.id && !/^_[a-z0-9_]+$/i.test(el.id)) ? ('#' + el.id) : '';
      const preview = text.replace(/\s+/g, ' ').trim().slice(0, 42);
      const label = (aria || cleanId || ((el.tagName || 'section').toLowerCase() + (preview ? ': "' + preview + '…"' : ''))).slice(0, 65);
      found.push({ el, label, length: len });
    });
    return found.sort((a, b) => b.length - a.length).slice(0, 12);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
