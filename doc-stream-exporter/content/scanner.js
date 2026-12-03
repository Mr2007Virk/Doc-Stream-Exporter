/* DOM scanning: turns a chosen page area into text segments. */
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
  const EXPANDER_TEXT = /^(show more|see more|read more|view more|expand|load more|\u2026|\.\.\.)$/i;

  const isOwn = (n) => !!(DSX.uiHost && (n === DSX.uiHost || DSX.uiHost.contains(n)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function speakerOf(node) {
    const r = node.getAttribute && node.getAttribute('data-message-author-role');
    if (r) return r === 'user' ? 'You' : r === 'assistant' ? 'ChatGPT' : r;
    if (node.matches && node.matches('.query-text')) return 'You';
    if (node.matches && node.matches('message-content')) return 'Gemini';
    return '';
  }

  function keyFor(node, text) {
    const id = node.getAttribute && (node.getAttribute('data-message-id') || node.getAttribute('data-id'));
    if (id) return 'id:' + id;
    return 't:' + text.slice(0, 120);
  }

  /** Visible text segments under `root`, outermost matches only (single pass, O(n)). */
  S.extractSegments = function (root) {
    const out = [];
    let lastKept = null;
    root.querySelectorAll(SEGMENT_SELECTOR).forEach((node) => {
      if (isOwn(node)) return;
      if (lastKept && lastKept.contains(node)) return;
      const raw = (node.innerText || node.textContent || '').trim();
      if (raw.length < 2) return;
      lastKept = node;
      const who = node.matches(WRAPPER_SELECTOR) ? speakerOf(node) : '';
      const key = keyFor(node, raw);
      const messageId = node.getAttribute('data-message-id') || node.getAttribute('data-id') || null;
      const timeNode = node.querySelector && node.querySelector('time[datetime]');
      const timestamp = node.getAttribute('data-message-created-at') || node.getAttribute('data-timestamp') || (timeNode && timeNode.getAttribute('datetime')) || null;
      const role = node.getAttribute('data-message-author-role') || (who === 'You' ? 'user' : who === 'ChatGPT' || who === 'Gemini' ? 'assistant' : null);
      const text = who ? who + ':\n\n' + raw : raw;
      out.push({ key, id: messageId || key, messageId, messageRef: key, timestamp, createdAt: timestamp, role, text });
    });
    return out;
  };

  S.findScrollableAncestor = function (el) {
    const isScrollable = (node) => {
      if (!node || !node.scrollHeight || !node.clientHeight || node.scrollHeight <= node.clientHeight + 4) return false;
      const style = g.getComputedStyle ? g.getComputedStyle(node) : getComputedStyle(node);
      return /(auto|scroll|overlay)/.test(style.overflowY || '');
    };

    // Prefer a nested conversation scroller when the host places the actual
    // message history inside <main> instead of making <main> itself scroll.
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

  /** Click ONLY obvious "show more" text buttons (never aria-expanded toggles, menus, etc.). */
  S.expandTruncated = async function (root) {
    let clicked = 0;
    root.querySelectorAll('button, [role="button"], summary').forEach((b) => {
      if (isOwn(b)) return;
      const t = (b.innerText || b.textContent || '').trim();
      if (t.length > 0 && t.length < 24 && EXPANDER_TEXT.test(t)) { try { b.click(); clicked++; } catch (e) { /* ignore */ } }
    });
    if (clicked) await sleep(250);
  };

  /**
   * Scrolls the container top->bottom, harvesting segments (and attachments via onStep)
   * so virtualised/lazy-loaded conversations are still captured in order.
   */
  S.deepScan = async function (root, hooks) {
    hooks = hooks || {};
    const scroller = S.findScrollableAncestor(root);
    const map = new Map();
    const order = [];
    const attachments = [];
    const attachmentMap = new Map();

    const harvest = () => {
      S.extractSegments(root).forEach((s) => {
        const previous = map.get(s.key);
        if (!previous) { map.set(s.key, s); order.push(s.key); }
        else if (s.text.length > previous.text.length) map.set(s.key, Object.assign({}, previous, s));
      });
      if (hooks.onStep) {
        (hooks.onStep(root) || []).forEach((a) => {
          const k = a.id || a.url;
          if (!k) return;
          const previous = attachmentMap.get(k);
          if (!previous) {
            if (a.messageId) a.messageIds = a.messageIds || [a.messageId];
            attachmentMap.set(k, a);
            attachments.push(a);
          } else {
            const related = a.messageId || (Array.isArray(a.messageIds) && a.messageIds[0]);
            if (related) {
              previous.messageIds = previous.messageIds || (previous.messageId ? [previous.messageId] : []);
              if (!previous.messageIds.includes(related)) previous.messageIds.push(related);
            }
            (a.messageRefs || (a.messageRef ? [a.messageRef] : [])).forEach((ref) => {
              previous.messageRefs = previous.messageRefs || (previous.messageRef ? [previous.messageRef] : []);
              if (!previous.messageRefs.includes(ref)) previous.messageRefs.push(ref);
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
          await sleep(400); // let the last lazy chunk render
          harvest();
          break;
        }
      }
    } finally {
      // Restore the user's position even if expansion, harvesting or a hook fails.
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

  /** Candidate content areas for the "Browse sections" picker. */
  S.listSections = function () {
    const found = [];
    const seen = new Set();
    document.querySelectorAll('main, article, section, [role="main"], [role="article"], div[class*="thread"], div[class*="conversation"], div[class*="chat"], infinite-scroller').forEach((el) => {
      if (isOwn(el) || seen.has(el)) return;
      const len = (el.innerText || '').trim().length;
      if (len < 200) return;
      seen.add(el);
      const label = (el.getAttribute('aria-label') || el.id || el.tagName.toLowerCase()).slice(0, 60);
      found.push({ el, label, length: len });
    });
    return found.sort((a, b) => b.length - a.length).slice(0, 12);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
