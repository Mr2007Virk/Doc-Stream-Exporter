/* Project sidebar discovery and resumable, user-ordered collection. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const P = (DSX.project = {});
  const CHATGPT_CONVERSATION_PATH = /^\/c\/[^/]+\/?$/i;
  const GEMINI_CONVERSATION_PATH = /^\/app\/[^/]+(?:\/.*)?$/i;
  const STATE_KEY = 'dsx_project_collection_v1';
  const DB_NAME = 'dsx_project_archive_v1';
  const STORE_NAME = 'records';

  function cleanLabel(anchor) {
    const text = (anchor.innerText || anchor.textContent || '').replace(/\s+/g, ' ').trim();
    const title = anchor.getAttribute('title') || anchor.getAttribute('aria-label') || '';
    return (text || title).slice(0, 180);
  }

  function isConversationLink(anchor) {
    if (!anchor || !anchor.href || anchor.closest('#dsx-host')) return false;
    let url;
    try { url = new URL(anchor.href, location.href); } catch (_) { return false; }
    if (url.origin !== location.origin) return false;
    const isGemini = /gemini\.google\.com$/i.test(location.hostname);
    if (!(isGemini ? GEMINI_CONVERSATION_PATH : CHATGPT_CONVERSATION_PATH).test(url.pathname)) return false;
    if (url.href.split('#')[0] === location.href.split('#')[0]) return false;
    return true;
  }

  function sectionLabel(anchor, root) {
    const explicit = [anchor.getAttribute('aria-label'), anchor.getAttribute('data-testid'), anchor.getAttribute('title')].filter(Boolean).join(' ').toLowerCase();
    if (/pinned|pin-/.test(explicit)) return 'Pinned';
    for (let node = anchor; node && node !== root; node = node.parentElement) {
      const attrs = [node.getAttribute('aria-label'), node.getAttribute('data-testid'), node.getAttribute('data-section'), node.getAttribute('data-testid')].filter(Boolean).join(' ').toLowerCase();
      const heading = node.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > [role="heading"], :scope > [data-testid*="heading"]');
      const headingText = heading ? (heading.innerText || heading.textContent || '') : '';
      const label = (attrs + ' ' + headingText).toLowerCase();
      if (/pinned/.test(label)) return 'Pinned';
      if (/recent/.test(label)) return 'Recents';
      if (/project/.test(label)) return 'Projects';
    }
    // Fallback: inspect nearby preceding section headings without treating the whole sidebar as one group.
    let sibling = anchor;
    while (sibling && sibling !== root) {
      sibling = sibling.previousElementSibling;
      if (!sibling) break;
      const text = (sibling.innerText || sibling.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (text && text.length < 80) {
        if (/^pinned\b/.test(text)) return 'Pinned';
        if (/^projects\b/.test(text)) return 'Projects';
        if (/^recents?\b/.test(text)) return 'Recents';
      }
    }
    return 'Other / unclassified';
  }

  P.discoverSections = function () {
    const roots = Array.from(document.querySelectorAll('nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]'));
    const rootSet = new Set();
    roots.forEach((root) => {
      if (root.closest('#dsx-host')) return;
      if (!Array.from(rootSet).some((existing) => existing.contains(root))) rootSet.add(root);
    });
    const groups = new Map([
      ['Pinned', []], ['Projects', []], ['Recents', []], ['Other / unclassified', []]
    ]);
    const seen = new Set();
    rootSet.forEach((root) => root.querySelectorAll('a[href]').forEach((anchor) => {
      if (!isConversationLink(anchor)) return;
      const url = new URL(anchor.href);
      const href = url.origin + url.pathname;
      if (seen.has(href)) return;
      seen.add(href);
      const item = {
        id: href, url: href, title: cleanLabel(anchor) || 'Untitled conversation',
        source: 'sidebar', platform: /gemini\.google\\.com$/i.test(location.hostname) ? 'Gemini' : 'ChatGPT'
      };
      const section = sectionLabel(anchor, root);
      if (!groups.has(section)) groups.set(section, []);
      groups.get(section).push(item);
    }));
    return Array.from(groups, ([name, conversations]) => ({ name, label: name, conversations })).filter((group) => group.conversations.length);
  };

  // Backward-compatible flat discovery for older callers/tests. New UI must use discoverSections().
  P.discover = function () {
    return P.discoverSections().flatMap((group) => group.conversations);
  };

  P.order = function (items, mode) {
    const copy = items.slice();
    if (mode === 'title') copy.sort((a, b) => a.title.localeCompare(b.title));
    return copy;
  };

  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'url' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open the project archive database.'));
    });
  }

  P.saveRecord = async function (record) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not save conversation data.')); };
      tx.onabort = () => { db.close(); reject(tx.error || new Error('Conversation save was interrupted.')); };
    });
  };

  P.getRecords = async function (urls) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const records = [];
      let remaining = urls.length;
      if (!remaining) { db.close(); resolve(records); return; }
      urls.forEach((url, index) => {
        const req = store.get(url);
        req.onsuccess = () => {
          if (req.result) records[index] = req.result;
          if (--remaining === 0) { db.close(); resolve(records.filter(Boolean)); }
        };
        req.onerror = () => { db.close(); reject(req.error || new Error('Could not read saved conversation data.')); };
      });
    });
  };

  P.clearRecords = async function (urls) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      urls.forEach((url) => store.delete(url));
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not clear the previous project archive.')); };
    });
  };

  P.getState = async function () {
    const result = await chrome.storage.local.get(STATE_KEY);
    return result[STATE_KEY] || null;
  };

  P.setState = async function (state) {
    await chrome.storage.local.set({ [STATE_KEY]: state });
  };

  P.clearState = async function () {
    await chrome.storage.local.remove(STATE_KEY);
  };

  P.begin = async function (selection) {
    const conversations = selection.conversations.map((item, index) => ({
      id: item.id || item.url, url: item.url, title: item.title || 'Untitled conversation', exportOrder: index + 1,
      status: 'pending', error: null
    }));
    await P.clearRecords(conversations.map((item) => item.url));
    const state = {
      version: 1, status: 'running', format: selection.format || 'structured',
      startedAt: new Date().toISOString(), conversations, index: 0, errors: []
    };
    await P.setState(state);
    return state;
  };

  P.current = function (state) {
    return state && state.conversations ? state.conversations[state.index] || null : null;
  };

  P.completeCurrent = async function (state, record) {
    const current = P.current(state);
    if (!current) throw new Error('There is no active conversation in this collection.');
    await P.saveRecord(Object.assign({}, record, { url: current.url, title: current.title, exportOrder: current.exportOrder }));
    current.status = 'complete';
    current.error = null;
    state.index += 1;
    await P.setState(state);
    return state;
  };

  P.failCurrent = async function (state, error) {
    const current = P.current(state);
    if (!current) return state;
    current.status = 'failed';
    current.error = String(error || 'Unknown capture error');
    state.errors.push({ url: current.url, title: current.title, error: current.error });
    state.index += 1;
    await P.setState(state);
    return state;
  };

  P.finish = async function (state) {
    state.status = 'complete';
    state.completedAt = new Date().toISOString();
    await P.setState(state);
    return state;
  };

  P.cancel = async function () {
    const state = await P.getState();
    if (state) { state.status = 'cancelled'; await P.setState(state); }
    return state;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
