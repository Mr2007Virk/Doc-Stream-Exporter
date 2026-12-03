/* Project sidebar discovery and user-controlled collection order. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const P = (DSX.project = {});
  const CONVERSATION_PATH = /\/(?:c|app\/[^/]+\/chats|chat)\/[^/?#]+/i;

  function cleanLabel(anchor) {
    const text = (anchor.innerText || anchor.textContent || '').replace(/\s+/g, ' ').trim();
    const title = anchor.getAttribute('title') || anchor.getAttribute('aria-label') || '';
    return (text || title).slice(0, 180);
  }

  function isConversationLink(anchor) {
    if (!anchor || !anchor.href || anchor.closest('#dsx-host')) return false;
    let url;
    try { url = new URL(anchor.href, location.href); } catch (_) { return false; }
    if (url.origin !== location.origin) return false;\n    const isGemini = /gemini\\.google\\.com$/.test(location.hostname);\n    if (!(isGemini ? GEMINI_CONVERSATION_PATH : CHATGPT_CONVERSATION_PATH).test(url.pathname)) return false;
    if (url.href.split('#')[0] === location.href.split('#')[0]) return false;
    return true;
  }

  P.discover = function () {
    const roots = Array.from(document.querySelectorAll('nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]'));
    const rootSet = new Set();
    roots.forEach((root) => {
      if (root.closest('#dsx-host')) return;
      // Prefer outer navigation containers but avoid scanning the same subtree twice.
      if (!Array.from(rootSet).some((existing) => existing.contains(root))) rootSet.add(root);
    });
    const found = new Map();
    rootSet.forEach((root) => {
      root.querySelectorAll('a[href]').forEach((anchor) => {
        if (!isConversationLink(anchor)) return;
        const url = new URL(anchor.href);
        const href = url.origin + url.pathname;
        const label = cleanLabel(anchor) || 'Untitled conversation';
        if (!found.has(href)) found.set(href, {
          id: href,
          url: href,
          title: label,
          source: 'sidebar',
          platform: /gemini\.google\.com$/.test(location.hostname) ? 'Gemini' : 'ChatGPT'
        });
      });
    });
    return Array.from(found.values());
  };

  P.order = function (items, mode) {
    const copy = items.slice();
    if (mode === 'title') copy.sort((a, b) => a.title.localeCompare(b.title));
    // Sidebar order is the only reliable default without inventing unavailable dates.
    return copy;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
