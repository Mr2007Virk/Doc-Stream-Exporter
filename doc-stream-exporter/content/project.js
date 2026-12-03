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

  P.discover = function () {
    const roots = Array.from(document.querySelectorAll('nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]'));
    const rootSet = new Set();
    roots.forEach((root) => {
      if (root.closest('#dsx-host')) return;
      if (!Array.from(rootSet).some((existing) => existing.contains(root))) rootSet.add(root);
    });
    const found = new Map();
    rootSet.forEach((root) => root.querySelectorAll('a[href]').forEach((anchor) => {
      if (!isConversationLink(anchor)) return;
      const url = new URL(anchor.href);
      const href = url.origin + url.pathname;
      if (!found.has(href)) found.set(href, {
        id: href, url: href, title: cleanLabel(anchor) || 'Untitled conversation',
        source: 'sidebar', platform: /gemini\.google\.com$/i.test(location.hostname) ? 'Gemini' : 'ChatGPT'
      });
    }));
    return Array.from(found.values());
  };



  /* Discover sidebar content by semantic section instead of flattening every link. */
  P.discoverSections = function () {
    const sidebarCandidates = Array.from(document.querySelectorAll('nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]'))
      .filter((node) => !node.closest('#dsx-host'));
    const sidebar = sidebarCandidates.sort((a, b) => (b.querySelectorAll('a[href]').length - a.querySelectorAll('a[href]').length))[0];
    if (!sidebar) return [];

    const classify = (label) => {
      const value = (label || '').replace(/\\s+/g, ' ').trim().toLowerCase();
      if (/^(pinned|favourites|favorites)$/.test(value)) return 'pinned';
      if (/^(projects?)$/.test(value)) return 'projects';
      if (/^(recents?|recent chats?)$/.test(value)) return 'recents';
      return 'other';
    };
    const headings = Array.from(sidebar.querySelectorAll('h1,h2,h3,h4,[role="heading"],[data-testid*="heading"],button,[aria-label]'));
    const sectionNodes = [];
    headings.forEach((heading) => {
      const label = cleanLabel(heading) || heading.getAttribute('aria-label') || '';
      const type = classify(label);
      if (type === 'other' && !label) return;
      if (type !== 'other' || /^(shared|gpts?|your chats|chats|workspace|folders?)$/i.test(label)) {
        sectionNodes.push({ heading, label, type });
      }
    });

    const links = Array.from(sidebar.querySelectorAll('a[href]')).filter(isConversationLink);
    const sectionFor = (anchor) => {
      // Walk preceding siblings/ancestors to find the nearest recognised section heading.
      let node = anchor;
      while (node && node !== sidebar) {
        let sibling = node.previousElementSibling;
        while (sibling) {
          const text = cleanLabel(sibling);
          const type = classify(text);
          if (type !== 'other') return { type, label: text };
          const nested = Array.from(sibling.querySelectorAll('h1,h2,h3,h4,[role="heading"],button,[aria-label]'))
            .map((el) => ({ label: cleanLabel(el), type: classify(cleanLabel(el)) }))
            .find((item) => item.type !== 'other');
          if (nested) return nested;
          sibling = sibling.previousElementSibling;
        }
        node = node.parentElement;
      }
      // Fallback: inspect the nearest labelled group/container.
      const group = anchor.closest('[role="group"],section,[data-testid*="section"], [class*="group"], [class*="Group"]');
      if (group) {
        const labelNode = group.querySelector('h1,h2,h3,h4,[role="heading"],button,[aria-label]');
        if (labelNode) {
          const label = cleanLabel(labelNode);
          return { type: classify(label), label };
        }
      }
      return { type: 'other', label: 'Uncategorised sidebar items' };
    };

    const sections = new Map();
    const add = (type, label, item) => {
      const key = type + ':' + label.toLowerCase();
      if (!sections.has(key)) sections.set(key, { id: key, type, label, conversations: [] });
      const section = sections.get(key);
      if (!section.conversations.some((entry) => entry.url === item.url)) section.conversations.push(item);
    };
    links.forEach((anchor) => {
      const url = new URL(anchor.href);
      const item = { id: url.origin + url.pathname, url: url.origin + url.pathname,
        title: cleanLabel(anchor) || 'Untitled conversation', source: 'sidebar',
        platform: /gemini\\.google\\.com$/i.test(location.hostname) ? 'Gemini' : 'ChatGPT' };
      const section = sectionFor(anchor);
      add(section.type, section.label || (section.type === 'other' ? 'Other sidebar items' : section.type), item);
    });

    // Project containers are navigational folders, not conversation links. Surface them separately.
    const projectHeading = sectionNodes.find((item) => item.type === 'projects');
    if (projectHeading) {
      const projectRoot = projectHeading.heading.parentElement;
      const scope = projectRoot && projectRoot.parentElement ? projectRoot.parentElement : sidebar;
      const folderCandidates = Array.from(scope.querySelectorAll('a[href],button,[role="button"]'))
        .filter((el) => !isConversationLink(el) && cleanLabel(el) &&
          (/project/i.test(el.getAttribute('aria-label') || '') || /folder/i.test(el.getAttribute('data-testid') || '') ||
           el.querySelector('svg,[data-testid*="folder"], [aria-label*="folder" i"]')));
      const folders = folderCandidates.map((el) => ({ title: cleanLabel(el), elementText: cleanLabel(el),
        url: el.href || null, kind: 'project-folder' }));
      if (folders.length) sections.set('projects:project folders', { id: 'projects:project-folders', type: 'projects', label: 'Project folders', folders, conversations: [] });
    }
    const order = { pinned: 0, projects: 1, recents: 2, other: 3 };
    return Array.from(sections.values()).sort((a, b) => (order[a.type] - order[b.type]) || a.label.localeCompare(b.label));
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
