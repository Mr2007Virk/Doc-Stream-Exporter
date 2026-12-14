/* Project sidebar discovery, real /g/g-p-... Project routing, and resumable user-ordered collection. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const P = (DSX.project = {});
  const CHATGPT_CONVERSATION_PATH = /^(?:\/g\/g-p-[^/]+)?\/c\/[^/]+\/?$/i;
  const CHATGPT_PROJECT_HOME_PATH = /^\/g\/(g-p-[^/]+)(?:\/project)?\/?$/i;
  const GEMINI_CONVERSATION_PATH = /^\/app\/[^/]+(?:\/.*)?$/i;
  const STATE_KEY = 'dsx_project_collection_v1';
  const DB_NAME = 'dsx_project_archive_v1';
  const STORE_NAME = 'records';

  const NON_FOLDER_UI_LABEL = /^(new chat|add new project|create project|new project|project sidebar options|project options|project settings|project actions\b|new chat in\b|more options|more|options|library|plugins|images|scheduled|explore|gpts|codex|sora|show more|see more|upgrade|settings)\b/i;

  function cleanLabel(el) {
    const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const title = el.getAttribute('title') || el.getAttribute('aria-label') || '';
    return (text || title).replace(/\s+/g, ' ').trim().slice(0, 180);
  }

  function cleanProjectCardTitle(anchor) {
    if (!anchor) return 'Project conversation';
    // Prefer explicit title/heading child if ChatGPT renders multi-line project cards (avatar + title + snippet + date)
    if (anchor.querySelectorAll) {
      const titleEl = anchor.querySelector('[data-testid*="title" i], h1, h2, h3, h4, strong, [class*="font-semibold"], [class*="font-medium"]');
      if (titleEl) {
        const t = (titleEl.innerText || titleEl.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && !/^[A-Z]{1,2}$/.test(t)) return t.slice(0, 180);
      }
    }
    const rawLines = String(anchor.innerText || anchor.textContent || '')
      .split(/\r?\n+/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const filtered = rawLines.filter((l, idx) => {
      if (idx === 0 && /^[A-Z]{1,2}$/.test(l) && rawLines.length > 1) return false;
      if (/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(,\s*\d{4})?$/i.test(l) && rawLines.length > 1) return false;
      return true;
    });
    if (filtered.length) return filtered[0].slice(0, 180);
    return cleanLabel(anchor) || 'Project conversation';
  }

  function extractProjectSlug(pathname) {
    const m = String(pathname || '').match(/^\/g\/(g-p-[^/]+)/i);
    return m ? m[1].toLowerCase() : null;
  }

  function humanizeProjectSlug(slug) {
    if (!slug) return null;
    const stripped = slug.replace(/^g-p-[0-9a-f]{16,}-?/i, '').replace(/-/g, ' ').trim();
    return stripped ? (stripped.charAt(0).toUpperCase() + stripped.slice(1)) : slug;
  }

  function isConversationLink(anchor) {
    if (!anchor || !anchor.href || anchor.closest('#dsx-host')) return false;
    let url;
    try { url = new URL(anchor.href, location.href); } catch (_) { return false; }
    if (url.origin !== location.origin) return false;
    const isGemini = /gemini\.google\.com$/i.test(location.hostname);
    return (isGemini ? GEMINI_CONVERSATION_PATH : CHATGPT_CONVERSATION_PATH).test(url.pathname);
  }

  function sectionLabel(anchor, root, pathname) {
    const projSlug = extractProjectSlug(pathname);
    const explicit = [anchor.getAttribute('aria-label'), anchor.getAttribute('data-testid'), anchor.getAttribute('title')].filter(Boolean).join(' ').toLowerCase();
    if (/pinned|pin-/.test(explicit)) return 'Pinned';

    for (let node = anchor; node && node !== root; node = node.parentElement) {
      const attrs = [node.getAttribute('aria-label'), node.getAttribute('data-testid'), node.getAttribute('data-section')].filter(Boolean).join(' ').toLowerCase();
      const heading = node.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > [role="heading"], :scope > [data-testid*="heading"]');
      const headingText = heading ? (heading.innerText || heading.textContent || '') : '';
      const label = (attrs + ' ' + headingText).toLowerCase();
      if (/pinned/.test(label)) return 'Pinned';
      if (projSlug) return 'Projects';
      if (/recent/.test(label)) return 'Recents';
      if (/project/.test(label)) return 'Projects';
    }
    if (projSlug) return 'Projects';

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
      const url = new URL(anchor.href, location.href);
      const href = url.origin + url.pathname;
      const projSlug = extractProjectSlug(url.pathname);
      const section = sectionLabel(anchor, root, url.pathname);
      const timeEl = anchor.querySelector && anchor.querySelector('time[datetime]');
      const rawCreated = anchor.getAttribute('data-create-time') || anchor.getAttribute('data-created-at') || (timeEl && timeEl.getAttribute('datetime')) || null;
      const rawUsed = anchor.getAttribute('data-update-time') || anchor.getAttribute('data-last-used') || null;
      const item = {
        id: href,
        url: href,
        title: cleanLabel(anchor) || 'Untitled conversation',
        source: 'sidebar',
        platform: /gemini\.google\.com$/i.test(location.hostname) ? 'Gemini' : 'ChatGPT',
        projectSlug: projSlug,
        projectTitle: humanizeProjectSlug(projSlug),
        createdAt: rawCreated || null,
        lastUsedAt: rawUsed || null
      };
      const existing = seen.get(href);
      if (existing) {
        if ((existing.section === 'Other / unclassified' || (existing.section === 'Recents' && section === 'Projects')) && section !== existing.section) {
          groups.get(existing.section).splice(groups.get(existing.section).indexOf(existing.item), 1);
          if (!groups.has(section)) groups.set(section, []);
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

  function isInsideProjectsArea(el, root) {
    for (let node = el; node && node !== root; node = node.parentElement) {
      const attrs = [node.getAttribute('aria-label'), node.getAttribute('data-testid'), node.getAttribute('data-section')].filter(Boolean).join(' ').toLowerCase();
      if (/project/.test(attrs)) return true;
      const heading = node.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > [role="heading"], :scope > [data-testid*="heading"]');
      if (heading && /project/i.test(heading.innerText || heading.textContent || '')) return true;
      let sib = node.previousElementSibling;
      while (sib) {
        const t = (sib.innerText || sib.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && t.length < 40 && /^projects\b/i.test(t)) return true;
        sib = sib.previousElementSibling;
      }
    }
    return false;
  }

  function discoverFolderControls(root) {
    const found = [];
    const seen = new Set();

    root.querySelectorAll('a[href]').forEach((a) => {
      if (a.closest('#dsx-host')) return;
      let u;
      try { u = new URL(a.href, location.href); } catch (_) { return; }
      if (u.origin !== location.origin) return;
      const m = u.pathname.match(CHATGPT_PROJECT_HOME_PATH);
      if (!m) return;
      const slug = m[1].toLowerCase();
      const label = cleanLabel(a) || humanizeProjectSlug(slug);
      if (!label || NON_FOLDER_UI_LABEL.test(label)) return;
      const key = 'slug:' + slug;
      if (seen.has(key)) return;
      seen.add(key);
      const projUrl = u.origin + '/g/' + m[1] + '/project';
      found.push({
        id: 'folder:' + key,
        title: label,
        projectSlug: slug,
        projectUrl: projUrl,
        element: a,
        kind: 'project-folder'
      });
    });

    const candidates = root.querySelectorAll('button, [role="button"], [data-project-id], [data-projectid], [data-testid*="project"]');
    candidates.forEach((el) => {
      if (el.closest('#dsx-host') || el.querySelector('a[href]') || el.closest('a[href]')) return;
      if (el.getAttribute('aria-haspopup') === 'menu' || el.getAttribute('aria-haspopup') === 'dialog') return;
      const visibleText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const ariaLabel = (el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
      if (visibleText && NON_FOLDER_UI_LABEL.test(visibleText)) return;
      if (ariaLabel && NON_FOLDER_UI_LABEL.test(ariaLabel)) return;

      const preferredLabel = (ariaLabel && (!visibleText || /^(open|expand|toggle|\.\.\.|…|\+)$/i.test(visibleText) || ariaLabel.length > visibleText.length))
        ? ariaLabel
        : (visibleText || ariaLabel);
      if (!preferredLabel || preferredLabel.length > 120 || NON_FOLDER_UI_LABEL.test(preferredLabel)) return;

      const explicitProjectAttr = [
        el.getAttribute('data-project-id'),
        el.getAttribute('data-projectid'),
        el.getAttribute('data-testid'),
        el.getAttribute('aria-label'),
        el.getAttribute('title')
      ].filter(Boolean).join(' ').toLowerCase();

      if (!/project|folder/.test(explicitProjectAttr) && !isInsideProjectsArea(el, root)) return;
      if (!visibleText && !/^project\s+folder\s*:/i.test(ariaLabel) && !el.getAttribute('data-project-id') && !el.getAttribute('data-projectid')) return;

      const identity = [
        el.getAttribute('data-project-id'),
        el.getAttribute('data-projectid'),
        el.getAttribute('data-id'),
        el.getAttribute('data-testid'),
        el.getAttribute('aria-controls')
      ].find((value) => value && value.trim());
      const key = identity ? 'identity:' + identity.trim().toLowerCase() : 'label:' + preferredLabel.toLowerCase();
      if (seen.has(key)) return;
      if (!identity && found.some((f) => f.title.toLowerCase() === preferredLabel.toLowerCase())) return;
      seen.add(key);
      found.push({ id: 'folder:' + key, title: preferredLabel, projectSlug: null, projectUrl: null, element: el, kind: 'project-folder' });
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
      try {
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
      } finally {
        scroller.scrollTop = originalTop;
      }
      await wait(40);
    }

    const result = Array.from(groups, ([name, conversations]) => ({ name, label: name, conversations }));
    const projectGroup = result.find((group) => group.name === 'Projects');
    if (projectGroup) {
      projectGroup.folders = [];
      for (const root of rootSet) projectGroup.folders.push(...discoverFolderControls(root));
      projectGroup.conversations.forEach((conv) => {
        if (conv.projectSlug && !projectGroup.folders.some((f) => f.projectSlug === conv.projectSlug || f.title.toLowerCase() === (conv.projectTitle || '').toLowerCase())) {
          projectGroup.folders.push({
            id: 'folder:slug:' + conv.projectSlug,
            title: conv.projectTitle || conv.projectSlug,
            projectSlug: conv.projectSlug,
            projectUrl: location.origin + '/g/' + conv.projectSlug + '/project',
            element: null,
            kind: 'project-folder'
          });
        }
      });
      const uniqueFolders = new Map();
      projectGroup.folders.forEach((folder) => {
        if (!uniqueFolders.has(folder.id)) uniqueFolders.set(folder.id, folder);
      });
      projectGroup.folders = Array.from(uniqueFolders.values());
    }
    return result.filter((group) => group.conversations.length || (group.folders && group.folders.length));
  };

  P.openFolder = async function (folder) {
    if (!folder) throw new Error('No project folder specified.');
    if (!folder.element || !folder.element.isConnected) {
      if (folder.projectUrl) {
        if (g.chrome && chrome.storage && chrome.storage.local) {
          await chrome.storage.local.set({ dsx_pending_project_import: { url: folder.projectUrl, requestedAt: new Date().toISOString() } });
        }
        location.assign(folder.projectUrl);
        return [];
      }
      throw new Error('This project folder control is no longer available. Refresh sidebar discovery and try again.');
    }
    const root = folder.element.closest('nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]') || folder.element.parentElement;
    let observer;
    let changed = false;
    const mutation = new Promise((resolve) => {
      const Observer = root && root.ownerDocument && root.ownerDocument.defaultView
        ? root.ownerDocument.defaultView.MutationObserver
        : g.MutationObserver;
      if (!root || typeof Observer === 'undefined') { resolve(false); return; }
      let quietTimer;
      const hardTimer = setTimeout(() => { clearTimeout(quietTimer); resolve(changed); }, 1800);
      observer = new Observer(() => {
        changed = true;
        clearTimeout(quietTimer);
        quietTimer = setTimeout(() => { clearTimeout(hardTimer); resolve(true); }, 250);
      });
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'aria-current', 'data-state'] });
    });
    if (folder.projectUrl && g.chrome && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({ dsx_pending_project_import: { url: folder.projectUrl, requestedAt: new Date().toISOString() } });
    }
    folder.element.click();
    await mutation;
    if (observer) observer.disconnect();
    if (!changed) await wait(450);
    if (folder.projectSlug && location.pathname.toLowerCase().includes(folder.projectSlug)) {
      if (g.chrome && chrome.storage && chrome.storage.local) {
        await chrome.storage.local.remove('dsx_pending_project_import');
      }
      const pageDisc = await P.discoverProjectPage();
      return pageDisc.sections;
    }
    return P.discoverSections();
  };

  P.discover = async function () {
    const sections = await P.discoverSections();
    return sections.flatMap((group) => group.conversations);
  };

  P.parseProjectLink = function (rawUrl) {
    let u;
    try { u = new URL(String(rawUrl || '').trim(), location.href); }
    catch (_) { throw new Error('Enter a valid HTTPS ChatGPT Project or share link.'); }
    if (u.protocol !== 'https:' || u.username || u.password) {
      throw new Error('Project and share links must use HTTPS without credentials.');
    }
    if (!/(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/i.test(u.hostname)) {
      throw new Error('Only ChatGPT (chatgpt.com / chat.openai.com) Project and share links are supported.');
    }
    if (!/^\/(g\/g-p-[^/]+|projects?(?:\/|$)|share\/|c\/)/i.test(u.pathname)) {
      throw new Error('Link must point to a ChatGPT Project (/g/g-p-...), /project, or /share/ page.');
    }
    return u.origin + u.pathname.replace(/\/+$/, '') + u.search;
  };

  P.discoverProjectPage = async function (opts) {
    opts = opts || {};
    const maxWait = Number(opts.waitMs) || 0;
    const started = Date.now();
    while (Date.now() - started < maxWait) {
      const m = document.querySelector('main') || document.querySelector('[role="main"]');
      const hasLinks = m && Array.from(m.querySelectorAll('a[href]')).some((a) => {
        try { return /^(?:\/g\/g-p-[^/]+)?\/(c|share)\/[^/]+\/?$/i.test(new URL(a.href, location.href).pathname); }
        catch (_) { return false; }
      });
      if (hasLinks) { await wait(300); break; }
      await wait(350);
    }
    const sidebarSections = await P.discoverSections();
    const mainRoot = document.querySelector('main') || document.querySelector('[role="main"]') || document.body;
    const pageConversations = [];
    const seen = new Set();

    if (mainRoot && mainRoot.querySelectorAll) {
      mainRoot.querySelectorAll('a[href]').forEach((anchor) => {
        if (anchor.closest('#dsx-host')) return;
        let url;
        try { url = new URL(anchor.href, location.href); } catch (_) { return; }
        if (url.origin !== location.origin) return;
        if (!/^(?:\/g\/g-p-[^/]+)?\/(c|share)\/[^/]+\/?$/i.test(url.pathname)) return;
        const href = url.origin + url.pathname;
        if (seen.has(href)) return;
        seen.add(href);
        const card = anchor.closest('article, li, [data-testid*="project"], [data-testid*="conversation"]') || anchor;
        const timeEl = card.querySelector && card.querySelector('time[datetime]');
        const createdAt = anchor.getAttribute('data-create-time') || card.getAttribute('data-create-time') || (timeEl && timeEl.getAttribute('datetime')) || null;
        const lastUsedAt = anchor.getAttribute('data-update-time') || card.getAttribute('data-update-time') || null;
        pageConversations.push({
          id: href,
          url: href,
          title: cleanProjectCardTitle(anchor),
          source: 'project-page',
          platform: 'ChatGPT',
          createdAt: createdAt || null,
          lastUsedAt: lastUsedAt || null
        });
      });
    }

    const visibleAttachments = (DSX.discoverDomAttachments && mainRoot) ? DSX.discoverDomAttachments(mainRoot) : [];
    const unfetchableChips = visibleAttachments.filter((a) => a.source === 'unfetchable-chip').map((a) => a.name);
    const pageText = (mainRoot && (mainRoot.innerText || mainRoot.textContent) || '').trim();
    const accessWarnings = [];
    if (/sign in|log in to continue|you do not have access|not found|unavailable|permission/i.test(pageText) && !pageConversations.length) {
      accessWarnings.push('This Project or share view appears restricted, unavailable, or requires signing in with an authorized account.');
    }
    if (unfetchableChips.length) {
      accessWarnings.push(unfetchableChips.length + ' project file chip(s) appear without direct download links (' + unfetchableChips.slice(0, 5).join(', ') + ').');
    }
    accessWarnings.push('Only conversations and files visibly accessible to your signed-in browser session are listed; private project items not exposed by ChatGPT cannot be accessed.');

    const sections = [];
    if (pageConversations.length) {
      sections.push({
        name: 'Project Link View',
        label: 'Project Link View',
        conversations: pageConversations
      });
    }
    sidebarSections.forEach((sec) => sections.push(sec));

    return {
      sourceUrl: location.href,
      sections,
      accessReport: {
        accessibleProjectPageConversationCount: pageConversations.length,
        accessibleSidebarConversationCount: sidebarSections.reduce((s, g) => s + (g.conversations || []).length, 0),
        visibleProjectFileCount: visibleAttachments.filter((a) => a.source !== 'unfetchable-chip').length,
        unfetchableProjectChipCount: unfetchableChips.length,
        warnings: accessWarnings
      }
    };
  };

  P.buildChronologyIndex = function (conversations, recordsByUrl) {
    const entries = (conversations || []).map((conv) => {
      const rec = recordsByUrl && recordsByUrl.get ? recordsByUrl.get(conv.url) : null;
      const segDates = ((rec && rec.segments) || [])
        .map((s) => s.createdAt || s.timestamp || null)
        .filter((d) => d && !Number.isNaN(Date.parse(d)));
      segDates.sort((a, b) => Date.parse(a) - Date.parse(b));

      const rawCreated = (conv.createdAt && !Number.isNaN(Date.parse(conv.createdAt)))
        ? conv.createdAt
        : (segDates[0] || null);
      const lastUsedAt = conv.lastUsedAt || (segDates.length ? segDates[segDates.length - 1] : null);
      const fallbackDate = (rec && rec.capturedAt) || null;

      return {
        userExportOrder: conv.exportOrder,
        title: conv.title,
        url: conv.url,
        status: conv.status,
        createdAt: rawCreated,
        creationDateStatus: rawCreated ? 'verified_source_timestamp' : 'unavailable',
        lastUsedOrMessageDate: lastUsedAt,
        fallbackDate: rawCreated ? null : fallbackDate,
        fallbackDateLabel: rawCreated ? null : (fallbackDate ? 'capture_time_fallback_not_creation_date' : 'unavailable'),
        attachmentCount: rec && Array.isArray(rec.attachments) ? rec.attachments.length : 0
      };
    });

    const chronologicalOldestFirst = entries.slice().sort((a, b) => {
      if (a.createdAt && b.createdAt) return Date.parse(a.createdAt) - Date.parse(b.createdAt);
      if (a.createdAt && !b.createdAt) return -1;
      if (!a.createdAt && b.createdAt) return 1;
      return (a.userExportOrder || 0) - (b.userExportOrder || 0);
    }).map((item, idx) => Object.assign({ chronologicalRank: idx + 1 }, item));

    return {
      schemaVersion: 1,
      note: 'User export order is authoritative for archive folders. Chronological order sorts by actual creation timestamp (oldest first) when available and marks missing creation timestamps explicitly as unavailable rather than substituting capture dates.',
      availableCreationTimestampCount: entries.filter((e) => !!e.createdAt).length,
      unavailableCreationTimestampCount: entries.filter((e) => !e.createdAt).length,
      chronologicalOldestFirst
    };
  };

  P.order = function (items, mode) {
    const copy = items.slice();
    if (mode === 'title') {
      copy.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else if (mode === 'created_asc') {
      copy.sort((a, b) => {
        const ta = a.createdAt && !Number.isNaN(Date.parse(a.createdAt)) ? Date.parse(a.createdAt) : Infinity;
        const tb = b.createdAt && !Number.isNaN(Date.parse(b.createdAt)) ? Date.parse(b.createdAt) : Infinity;
        if (ta !== tb) return ta - tb;
        return 0;
      });
    }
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

  let collectionSeq = 0;
  function makeCollectionId() {
    collectionSeq += 1;
    return 'col_' + Date.now() + '_' + collectionSeq + '_' + Math.random().toString(36).slice(2, 8);
  }

  function stagingKey(collectionId, url) {
    return '__stage__:' + collectionId + ':' + url;
  }

  P.getRecords = async function (urls, collectionId) {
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
          const rec = req.result;
          if (rec) {
            const matchesScope = collectionId !== undefined
              ? rec.collectionId === collectionId
              : !rec.collectionId;
            if (matchesScope) records[index] = rec;
          }
          if (--remaining === 0) { db.close(); resolve(records.filter(Boolean)); }
        };
        req.onerror = () => { db.close(); reject(req.error || new Error('Could not read saved conversation data.')); };
      });
      tx.onabort = () => { db.close(); reject(tx.error || new Error('Reading saved conversation data was aborted.')); };
    });
  };

  P.clearRecords = async function (urls) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, val) => { if (!settled) { settled = true; db.close(); fn(val); } };
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      urls.forEach((url) => store.delete(url));
      tx.oncomplete = () => done(resolve);
      tx.onerror = () => done(reject, tx.error || new Error('Could not clear the previous project archive.'));
      tx.onabort = () => done(reject, tx.error || new Error('Clearing project archive transaction was aborted.'));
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

  // A stored collection blocks a new start while it is running, paused, or complete
  // but not yet exported. Cancelled and exported collections never block.
  P.blockingReason = function (state) {
    if (!state) return null;
    if (state.status === 'running' || state.status === 'paused') {
      return 'A collection is already ' + state.status + '. Resume and finish it, or press Cancel collection, before starting a new one.';
    }
    if (state.status === 'complete' && !state.exportedAt) {
      return 'A finished collection has not been downloaded yet. Download its ZIP, or press Cancel collection, before starting a new one.';
    }
    return null;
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
        createdAt: item.createdAt || null, lastUsedAt: item.lastUsedAt || null,
        status: 'pending', error: null
      };
    });
    const format = selection.format || 'structured';
    if (!['structured', 'combined'].includes(format)) throw new Error('Choose a supported archive format.');
    const existing = await P.getState();
    const blocked = P.blockingReason(existing);
    if (blocked) throw new Error(blocked);
    const collectionId = makeCollectionId();
    // Probe IndexedDB readwrite readiness on isolated staging keys ONLY so prior committed
    // archive records are never deleted if transaction aborts or Chrome storage write fails.
    const stageKeys = conversations.map((item) => stagingKey(collectionId, item.url));
    if (stageKeys.length === 1) stageKeys.push(stagingKey(collectionId, '__sentinel__'));
    await P.clearRecords(stageKeys);
    const state = {
      version: 1, collectionId, status: 'running', format,
      startedAt: new Date().toISOString(), conversations, index: 0, errors: []
    };
    await P.setState(state);
    return state;
  };

  P.current = function (state) {
    return state && state.conversations ? state.conversations[state.index] || null : null;
  };

  // Re-reads the stored queue and refuses to write unless it is still the same running
  // collection at the same position. A tab holds its queue in memory while it captures,
  // so Cancel (or another tab) may have changed the stored state in the meantime.
  // chrome.storage has no compare-and-set, so a small window remains between this
  // read and the write that follows it.
  async function assertStoredRunning(state, what) {
    const stored = await P.getState();
    if (!stored || stored.status !== 'running' || stored.collectionId !== state.collectionId || stored.index !== state.index) {
      const error = new Error('This collection was cancelled or changed in another tab, so ' + what + ' was not saved.');
      error.code = 'DSX_COLLECTION_CHANGED';
      throw error;
    }
  }

  P.completeCurrent = async function (state, record) {
    const current = P.current(state);
    if (!state || state.status !== 'running' || !current || current.status !== 'pending') {
      throw new Error('There is no pending conversation in this collection to complete.');
    }
    await assertStoredRunning(state, 'this conversation');
    const resolvedTitle = (record && typeof record.title === 'string' && record.title.trim())
      ? record.title.trim()
      : current.title;
    const recordPayload = Object.assign({}, record, { url: current.url, title: resolvedTitle, exportOrder: current.exportOrder });
    if (state.collectionId !== undefined) recordPayload.collectionId = state.collectionId;
    await P.saveRecord(recordPayload);
    await assertStoredRunning(state, 'this conversation');
    // Persist a separate next-state snapshot first. If Chrome storage rejects
    // the write, the caller's in-memory queue remains pending and can recover
    // the already-committed IndexedDB record without an accidental skip.
    const nextState = Object.assign({}, state, {
      conversations: state.conversations.map((item, index) => index === state.index
        ? Object.assign({}, item, { title: resolvedTitle, status: 'complete', error: null })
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
    await assertStoredRunning(state, 'this failure');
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
    await assertStoredRunning(state, 'the finished collection');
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
    await assertStoredRunning(state, 'the pause');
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

  // Marks the stored collection as downloaded. It only stamps the state; records are never deleted.
  P.markExported = async function (state) {
    const stored = await P.getState();
    if (!stored || !state || stored.status !== 'complete' || stored.collectionId !== state.collectionId) return stored;
    if (stored.exportedAt) return stored;
    const nextState = Object.assign({}, stored, {
      exportedAt: new Date().toISOString(),
      conversations: (stored.conversations || []).map((item) => Object.assign({}, item)),
      errors: (stored.errors || []).slice()
    });
    await P.setState(nextState);
    return nextState;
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
