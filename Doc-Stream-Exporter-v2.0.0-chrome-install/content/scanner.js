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
    const id = node.getAttribute && node.getAttribute('data-message-id');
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
      const text = who ? `${who}:\n\n${raw}` : raw;
      out.push({ key: keyFor(node, raw), text });
    });
    return out;
  };

  S.findScrollableAncestor = function (el) {
    let n = el;
    while (n && n !== document.documentElement) {
      const st = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 4) return n;
      n = n.parentElement;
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
    const seenAtt = new Set();

    const harvest = () => {
      S.extractSegments(root).forEach((s) => {
        if (!map.has(s.key)) { map.set(s.key, s.text); order.push(s.key); }
        else if (s.text.length > map.get(s.key).length) map.set(s.key, s.text);
      });
      if (hooks.onStep) {
        (hooks.onStep(root) || []).forEach((a) => {
          const k = a.id || a.url;
          if (k && !seenAtt.has(k)) { seenAtt.add(k); attachments.push(a); }
        });
      }
    };

    const startTop = scroller.scrollTop;
    scroller.scrollTop = 0;
    await sleep(350);
    await S.expandTruncated(root);
    harvest();

    let stalls = 0;
    for (let step = 0; step < 800; step++) {
      const before = scroller.scrollTop;
      scroller.scrollTop = before + Math.max(200, scroller.clientHeight * 0.8);
      await sleep(220);
      harvest();
      const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      if (scroller.scrollTop === before) stalls++; else stalls = 0;
      if (hooks.onProgress) hooks.onProgress({ segments: order.length, attachments: attachments.length });
      if (atEnd || stalls >= 3) {
        await sleep(400); // let the last lazy chunk render
        harvest();
        break;
      }
    }
    scroller.scrollTop = startTop;

    const segments = order.map((k, i) => ({ id: i + 1, text: map.get(k) }));
    if (!segments.length) {
      const t = (root.innerText || '').trim();
      if (t) segments.push({ id: 1, text: t });
    }
    return { segments, attachments };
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
