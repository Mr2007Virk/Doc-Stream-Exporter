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
    // Fallback: inspect preceding siblings at each ancestor level for visible section headings.
    for (let node = anchor; node && node !== root; node = node.parentElement) {
      let sibling = node.previousElementSibling;
      while (sibling) {
        const text = (sibling.innerText || sibling.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (text && text.length < 80) {
          if (/^pinned\b/.test(text)) return 'Pinned';
          if (/^projects\b/.test(text)) return 'Projects';
          if (/^recents?\b/.test(text)) return 'Recents';
        }
        sibling = sibling.previousElementSibling;
      }
    }
    return 'Other / unclassified';
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function collectSidebarLinks(root, groups, seen) {
    root.querySelectorAll('a[href]').forEach((anchor) => {
      if (!isConversationLink(anchor)) return;
      const url = new URL(anchor.href);
      const href = url.origin + url.pathname;
      const section = sectionLabel(anchor, root);
      const item = {
        id: href, url: href, title: cleanLabel(anchor) || 'Untitled conversation',
        source: 'sidebar', platform: /gemini\.google\.com$/i.test(location.hostname) ? 'Gemini' : 'ChatGPT'
      };
      const existing = seen.get(href);
      // Prefer a confidently classified section over the unclassified fallback.
      if (existing) {
        if (existing.section === 'Other / unclassified' && section !== existing.section) {
          groups.get(existing.section).splice(groups.get(existing.section).indexOf(existing.item), 1);
          groups.get(section).push(item);
          seen.set(href, { section, item });
        }
        return;
      }
      if (!groups.has(section)) groups.set(section, []);
      groups.get(section).push(item);
      seen.set(href, { section, item });
    });
  }

  function discoverFolderControls(root) {
    const found = [];
    const seen = new Set();
    const candidates = root.querySelectorAll('button, [role="button"], [data-testid*="project"], [aria-label*="project" i], [title*="project" i]');
    candidates.forEach((el) => {
      if (el.closest('#dsx-host') || el.querySelector('a[href]')) return;
      const label = (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!label || label.length > 100) return;
      const attrs = [el.getAttribute('data-testid'), el.getAttribute('aria-label'), el.getAttribute('title')].filter(Boolean).join(' ').toLowerCase();
      const hasFolderIcon = !!el.querySelector('svg path[d*="M10"], svg path[d*="M3"]');
      if (!/project|folder/.test(attrs) && !hasFolderIcon) return;
      // Prefer stable project identity when the host exposes one. The visible label is
      // only a fallback; two different projects may legitimately share the same title.
      const identity = [
        el.getAttribute('data-project-id'),
        el.getAttribute('data-projectid'),
        el.getAttribute('data-id'),
        el.getAttribute('data-testid'),
        el.getAttribute('aria-controls'),
        el.getAttribute('href')
      ].find((value) => value && value.trim());
      const key = identity ? 'identity:' + identity.trim().toLowerCase() : 'label:' + label.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ id: 'folder:' + key, title: label, element: el, kind: 'project-folder' });
    });
    return found;
  }

  P.discoverSections = async function () {
    const roots = Array.from(document.querySelectorAll('nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]'));
    const rootSet = new Set();
    roots.forEach((root) => {
      if (root.closest('#dsx-host')) return;
      if (!Array.from(rootSet).some((existing) => existing.contains(root))) rootSet.add(root);
    });
    const groups = new Map([
      ['Pinned', []], ['Projects', []], ['Recents', []], ['Other / unclassified', []]
    ]);
    const seen = new Map();

    for (const root of rootSet) {
      const candidates = [root, ...Array.from(root.querySelectorAll('*'))].filter((el) => {
        if (el.closest('#dsx-host')) return false;
        const style = g.getComputedStyle ? g.getComputedStyle(el) : null;
        return el.scrollHeight > el.clientHeight + 8 && (!style || /(auto|scroll|overlay)/.test(style.overflowY));
      });
      const scroller = candidates.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight))[0] || null;
      if (!scroller) {
        collectSidebarLinks(root, groups, seen);
        continue;
      }
      const originalTop = scroller.scrollTop;
      scroller.scrollTop = 0;
      await wait(80);
      collectSidebarLinks(root, groups, seen);
      let previousTop = -1;
      let steps = 0;
      while (scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 4 && steps < 160) {
        previousTop = scroller.scrollTop;
        scroller.scrollTop = Math.min(scroller.scrollTop + Math.max(160, Math.floor(scroller.clientHeight * 0.75)), scroller.scrollHeight);
        await wait(100);
        collectSidebarLinks(root, groups, seen);
        steps++;
        if (scroller.scrollTop === previousTop) break;
      }
      scroller.scrollTop = originalTop;
      await wait(40);
    }
    const result = Array.from(groups, ([name, conversations]) => ({ name, label: name, conversations }));
    const projectGroup = result.find((group) => group.name === 'Projects');
    if (projectGroup) {
      projectGroup.folders = [];
      for (const root of rootSet) projectGroup.folders.push(...discoverFolderControls(root));
      const uniqueFolders = new Map();
      projectGroup.folders.forEach((folder) => { if (!uniqueFolders.has(folder.id)) uniqueFolders.set(folder.id, folder); });
      projectGroup.folders = Array.from(uniqueFolders.values());
    }
    return result.filter((group) => group.conversations.length || (group.folders && group.folders.length));
  };

  P.openFolder = async function (folder) {
    if (!folder || !folder.element || !folder.element.isConnected) throw new Error('This project folder control is no longer available. Refresh sidebar discovery and try again.');
    const root = folder.element.closest('nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]') || folder.element.parentElement;
    let observer;
    let changed = false;
    const mutation = new Promise((resolve) => {
      const Observer = root && root.ownerDocument && root.ownerDocument.defaultView
        ? root.ownerDocument.defaultView.MutationObserver
        : g.MutationObserver;
      if (!root || typeof Observer === 'undefined') { resolve(false); return; }
      let quietTimer;
      const hardTimer = setTimeout(() => {
        clearTimeout(quietTimer);
        resolve(changed);
      }, 1800);
      observer = new Observer(() => {
        changed = true;
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => { clearTimeout(hardTimer); resolve(true); }, 250);
      });
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'aria-current', 'data-state'] });
    });
    folder.element.click();
    await mutation;
    if (observer) observer.disconnect();
    // A folder can open without changing the sidebar DOM; always rescan after the bounded wait.
    if (!changed) await wait(350);
    return P.discoverSections();
  };

  // Backward-compatible flat discovery for older callers/tests. New UI must use discoverSections().
  P.discover = async function () {
    const sections = await P.discoverSections();
    return sections.flatMap((group) => group.conversations);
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
    if (!selection || !Array.isArray(selection.conversations) || !selection.conversations.length) {
      throw new Error('Select at least one conversation before starting the collection.');
    }
    const seenUrls = new Set();
    const conversations = selection.conversations.map((item, index) => {
      if (!item || typeof item.url !== 'string' || !item.url.trim()) {
        throw new Error('Every selected conversation must have a valid URL.');
      }
      let url;
      try { url = new URL(item.url); } catch (_) { throw new Error('A selected conversation has an invalid URL.'); }
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('Selected conversation URLs must use HTTPS and cannot contain credentials.');
      }
      const identity = url.origin + url.pathname;
      if (seenUrls.has(identity)) {
        throw new Error('The same conversation was selected more than once. Remove duplicates and retry.');
      }
      seenUrls.add(identity);
      return {
        id: item.id || identity, url: identity, title: item.title || 'Untitled conversation', exportOrder: index + 1,
        status: 'pending', error: null
      };
    });
    const format = selection.format || 'structured';
    if (!['structured', 'combined'].includes(format)) throw new Error('Choose a supported archive format.');
    // Validation completes before old records are cleared, so invalid input cannot destroy a prior archive.
    await P.clearRecords(conversations.map((item) => item.url));
    const state = {
      version: 1, status: 'running', format,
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
    if (!state || state.status !== 'running' || !current || current.status !== 'pending') {
      throw new Error('There is no pending conversation in this collection to complete.');
    }
    await P.saveRecord(Object.assign({}, record, { url: current.url, title: current.title, exportOrder: current.exportOrder }));
    // Persist a separate next-state snapshot first. If Chrome storage rejects
    // the write, the caller's in-memory queue remains pending and can recover
    // the already-committed IndexedDB record without an accidental skip.
    const nextState = Object.assign({}, state, {
      conversations: state.conversations.map((item, index) => index === state.index
        ? Object.assign({}, item, { status: 'complete', error: null })
        : Object.assign({}, item)),
      index: state.index + 1
    });
    await P.setState(nextState);
    Object.assign(state, nextState);
    return state;
  };

  P.failCurrent = async function (state, error) {
    const current = P.current(state);
    if (!state || state.status !== 'running' || !current || current.status !== 'pending') return state;
    const message = String(error || 'Unknown capture error');
    const nextState = Object.assign({}, state, {
      conversations: state.conversations.map((item, index) => index === state.index
        ? Object.assign({}, item, { status: 'failed', error: message })
        : Object.assign({}, item)),
      errors: (state.errors || []).concat([{ url: current.url, title: current.title, error: message }]),
      index: state.index + 1
    });
    await P.setState(nextState);
    Object.assign(state, nextState);
    return state;
  };

  P.finish = async function (state) {
    if (!state || state.status !== 'running' || state.index < state.conversations.length) {
      throw new Error('The collection cannot finish while conversations remain pending.');
    }
    const nextState = Object.assign({}, state, {
      status: 'complete',
      completedAt: new Date().toISOString(),
      conversations: state.conversations.map((item) => Object.assign({}, item)),
      errors: (state.errors || []).slice()
    });
    await P.setState(nextState);
    Object.assign(state, nextState);
    return state;
  };

  P.pause = async function (state, reason) {
    if (!state || state.status !== 'running') throw new Error('Only a running collection can be paused.');
    const nextState = Object.assign({}, state, {
      status: 'paused',
      pauseReason: String(reason || 'Collection paused because capture completeness could not be verified.'),
      pausedAt: new Date().toISOString(),
      conversations: (state.conversations || []).map((item) => Object.assign({}, item)),
      errors: (state.errors || []).slice()
    });
    await P.setState(nextState);
    Object.assign(state, nextState);
    return state;
  };

  P.resume = async function (state) {
    if (!state || state.status !== 'paused') throw new Error('Only a paused collection can be resumed.');
    const nextState = Object.assign({}, state, {
      status: 'running',
      resumedAt: new Date().toISOString(),
      pauseReason: null,
      conversations: (state.conversations || []).map((item) => Object.assign({}, item)),
      errors: (state.errors || []).slice()
    });
    await P.setState(nextState);
    Object.assign(state, nextState);
    return state;
  };

  P.cancel = async function () {
    const state = await P.getState();
    if (state) {
      const nextState = Object.assign({}, state, {
        status: 'cancelled',
        conversations: (state.conversations || []).map((item) => Object.assign({}, item)),
        errors: (state.errors || []).slice()
      });
      await P.setState(nextState);
      Object.assign(state, nextState);
    }
    return state;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
