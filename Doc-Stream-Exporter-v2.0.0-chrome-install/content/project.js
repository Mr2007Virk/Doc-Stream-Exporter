/* Project sidebar discovery, multi-platform Project/share routing, CollectionState v1/v2,
 * and resumable user-ordered collection (DOM navigation + single-tab P.runApi queue). */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const P = (DSX.project = {});
  const STATE_KEY = 'dsx_project_collection_v1';
  const DB_NAME = 'dsx_project_archive_v1';
  const STORE_NAME = 'records';

  const STATE_VERSIONS = Object.freeze([1, 2]);
  const PHASES = Object.freeze(['discovering', 'queued', 'fetching_api', 'fetching_dom', 'curating', 'exporting']);
  const PLATFORM_IDS = Object.freeze(['chatgpt', 'claude', 'gemini', 'gemini-enterprise', 'import']);
  const MODES = Object.freeze(['api', 'dom']);
  const PAUSE_CODES = Object.freeze(['AUTH', 'RATE_LIMIT', 'ORG_FORBIDDEN', 'NETWORK', 'STORAGE', 'PARTIAL', 'USER']);
  const LOCAL_PLATFORM_LABELS = Object.freeze({ chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', 'gemini-enterprise': 'Gemini Enterprise' });
  const RETRY_LIMIT = 5;
  const PACE_BASE_MS = 600;
  const PACE_JITTER_MS = 300;
  P.STATE_VERSIONS = STATE_VERSIONS;
  P.PHASES = PHASES;
  P.PAUSE_CODES = PAUSE_CODES;

  // Legacy fallback used ONLY when content/platforms.js is not loaded (isolated unit tests that
  // stub DSX = {}). In the extension DSX.platforms.classify is always the authority.
  function legacyClassify(rawUrl) {
    if (!rawUrl) return null;
    const rawStr = String(rawUrl).trim();
    if (!rawStr || /[\\\0]|%(?:2e|2f|5c|00)/i.test(rawStr)) return null;
    let u;
    try { u = new URL(rawStr); } catch (_) { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (/\/\/+/.test(u.pathname)) return null;
    const path = u.pathname.replace(/\/+$/, '');
    if (!path) return null;
    const segs = path.split('/').filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      if (segs[i] === '.' || segs[i] === '..') return null;
    }
    const host = u.hostname.toLowerCase();
    if (host === 'chatgpt.com' || host === 'chat.openai.com') {
      let m = path.match(/^(?:\/g\/(?:g-p-|gp-)[^/]+)?\/c\/([A-Za-z0-9_-]+)$/i);
      if (m) return { platform: 'chatgpt', kind: 'conversation', id: m[1], accountIndex: null, canonicalUrl: u.origin + path };
      m = path.match(/^\/g\/((?:g-p-|gp-)[A-Za-z0-9_-]+)(?:\/project)?$/i);
      if (m) return { platform: 'chatgpt', kind: 'project', id: m[1], accountIndex: null, canonicalUrl: u.origin + path };
      m = path.match(/^\/projects\/([A-Za-z0-9_-]+)$/i);
      if (m) return { platform: 'chatgpt', kind: 'project', id: m[1], accountIndex: null, canonicalUrl: u.origin + path };
      m = path.match(/^\/share\/(?:e\/)?([A-Za-z0-9_-]+)$/i);
      if (m && m[1].toLowerCase() !== 'e') return { platform: 'chatgpt', kind: 'share', id: m[1], accountIndex: null, canonicalUrl: u.origin + path };
      return null;
    }
    if (host === 'claude.ai') {
      let m = path.match(/^\/chat\/([A-Za-z0-9_-]+)$/i);
      if (m) return { platform: 'claude', kind: 'conversation', id: m[1], accountIndex: null, canonicalUrl: 'https://claude.ai/chat/' + m[1] };
      m = path.match(/^\/project\/([A-Za-z0-9_-]+)$/i);
      if (m) return { platform: 'claude', kind: 'project', id: m[1], accountIndex: null, canonicalUrl: 'https://claude.ai/project/' + m[1] };
      m = path.match(/^\/share\/([A-Za-z0-9_-]+)$/i);
      if (m) return { platform: 'claude', kind: 'share', id: m[1], accountIndex: null, canonicalUrl: 'https://claude.ai/share/' + m[1] };
      return null;
    }
    if (host === 'gemini.google.com') {
      const m = path.match(/^(?:\/u\/(\d+))?\/(app|gem|share)\/([A-Za-z0-9_-]+)$/i);
      if (m) {
        const kind = m[2].toLowerCase() === 'app' ? 'conversation' : (m[2].toLowerCase() === 'gem' ? 'project' : 'share');
        return { platform: 'gemini', kind, id: m[3], accountIndex: m[1] !== undefined ? Number(m[1]) : null, canonicalUrl: u.origin + path };
      }
      return null;
    }
    if (host === 'share.gemini.google') {
      const m = path.match(/^\/(?:share\/)?([A-Za-z0-9_-]+)$/i);
      if (m && m[1].toLowerCase() !== 'share') return { platform: 'gemini', kind: 'share', id: m[1], accountIndex: null, canonicalUrl: 'https://share.gemini.google/' + m[1] };
      return null;
    }
    if (host === 'vertexaisearch.cloud.google.com') {
      const m = path.match(/^\/home\/cid\/([A-Za-z0-9_-]+)\/r\/session\/([A-Za-z0-9_-]+)$/i);
      if (m) return { platform: 'gemini-enterprise', kind: 'conversation', id: m[2], accountIndex: null, canonicalUrl: u.origin + path };
      return null;
    }
    return null;
  }

  function classifyUrl(rawUrl) {
    if (DSX.platforms && typeof DSX.platforms.classify === 'function') return DSX.platforms.classify(rawUrl);
    return legacyClassify(rawUrl);
  }

  function platformLabel(id) {
    const table = (DSX.platforms && DSX.platforms.PLATFORM_LABELS) || LOCAL_PLATFORM_LABELS;
    return table[id] || LOCAL_PLATFORM_LABELS[id] || String(id || '');
  }

  // Open Shadow-DOM aware query when DSX.scanner provides it; plain querySelectorAll otherwise.
  function queryAllDeep(root, selector) {
    if (!root) return [];
    if (DSX.scanner && typeof DSX.scanner.querySelectorAllDeep === 'function') {
      try { return Array.from(DSX.scanner.querySelectorAllDeep(root, selector) || []); } catch (_) { /* fall through */ }
    }
    return root.querySelectorAll ? Array.from(root.querySelectorAll(selector)) : [];
  }

  function insideDsxHost(el) {
    for (let node = el; node;) {
      if (node.closest && node.closest('#dsx-host')) return true;
      const root = node.getRootNode ? node.getRootNode() : null;
      if (root && root.host) {
        if (root.host.id === 'dsx-host') return true;
        node = root.host;
      } else {
        return false;
      }
    }
    return false;
  }

  function identityOf(rawUrl) {
    try {
      const u = new URL(rawUrl);
      const cleanPath = u.pathname.replace(/\/+$/, '') || '/';
      return u.origin + cleanPath;
    } catch (_) { return String(rawUrl || ''); }
  }

  function toSafeNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  }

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
    const m = String(pathname || '').match(/^\/g\/(g-p-[^/]+|gp-[^/]+)/i);
    return m ? m[1].toLowerCase() : null;
  }

  function humanizeProjectSlug(slug) {
    if (!slug) return null;
    const stripped = slug.replace(/^(?:g-p|gp)-[0-9a-f]{16,}-?/i, '').replace(/-/g, ' ').trim();
    return stripped ? (stripped.charAt(0).toUpperCase() + stripped.slice(1)) : slug;
  }

  function classifyConversationAnchor(anchor, allowedKinds) {
    if (!anchor || !anchor.href || insideDsxHost(anchor)) return null;
    let url;
    try { url = new URL(anchor.href, location.href); } catch (_) { return null; }
    if (url.origin !== location.origin) return null;
    const href = url.origin + url.pathname.replace(/\/+$/, '');
    const classified = classifyUrl(href);
    if (!classified) return null;
    const kinds = allowedKinds || ['conversation'];
    if (kinds.indexOf(classified.kind) < 0) return null;
    return { url, href, classified };
  }

  function sectionLabel(anchor, root, pathname) {
    const projSlug = extractProjectSlug(pathname);
    const explicit = [anchor.getAttribute && anchor.getAttribute('aria-label'), anchor.getAttribute && anchor.getAttribute('data-testid'), anchor.getAttribute && anchor.getAttribute('title')].filter(Boolean).join(' ').toLowerCase();
    if (/pinned|starred|pin-/.test(explicit)) return 'Pinned';

    for (let node = anchor; node && node !== root; node = node.parentElement) {
      const attrs = [node.getAttribute && node.getAttribute('aria-label'), node.getAttribute && node.getAttribute('data-testid'), node.getAttribute && node.getAttribute('data-section')].filter(Boolean).join(' ').toLowerCase();
      const heading = node.querySelector ? node.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > [role="heading"], :scope > [data-testid*="heading"]') : null;
      const headingText = heading ? (heading.innerText || heading.textContent || '') : '';
      const label = (attrs + ' ' + headingText).toLowerCase();
      if (/pinned|starred/.test(label)) return 'Pinned';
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
          if (/^(?:pinned|starred)\b/.test(text)) return 'Pinned';
          if (/^projects?\b/.test(text)) return 'Projects';
          if (/^recents?\b/.test(text)) return 'Recents';
        }
        sibling = sibling.previousElementSibling;
      }
    }
    return 'Other / unclassified';
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function collectSidebarLinks(root, groups, seen) {
    queryAllDeep(root, 'a[href]').forEach((anchor) => {
      const hit = classifyConversationAnchor(anchor, ['conversation']);
      if (!hit) return;
      const { url, href, classified } = hit;
      const projSlug = extractProjectSlug(url.pathname);
      const section = sectionLabel(anchor, root, url.pathname);
      const timeEl = anchor.querySelector && anchor.querySelector('time[datetime]');
      const rawCreated = (anchor.getAttribute && (anchor.getAttribute('data-create-time') || anchor.getAttribute('data-created-at'))) || (timeEl && timeEl.getAttribute('datetime')) || null;
      const rawUsed = (anchor.getAttribute && (anchor.getAttribute('data-update-time') || anchor.getAttribute('data-last-used'))) || null;
      const item = {
        id: href,
        url: href,
        title: cleanLabel(anchor) || 'Untitled conversation',
        source: 'sidebar',
        platform: platformLabel(classified.platform),
        platformId: classified.platform,
        kind: classified.kind,
        conversationId: classified.id,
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
      const attrs = [node.getAttribute && node.getAttribute('aria-label'), node.getAttribute && node.getAttribute('data-testid'), node.getAttribute && node.getAttribute('data-section')].filter(Boolean).join(' ').toLowerCase();
      if (/project/.test(attrs)) return true;
      const heading = node.querySelector ? node.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > [role="heading"], :scope > [data-testid*="heading"]') : null;
      if (heading && /project/i.test(heading.innerText || heading.textContent || '')) return true;
      let sib = node.previousElementSibling;
      while (sib) {
        const t = (sib.innerText || sib.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && t.length < 40 && /^projects?\b/i.test(t)) return true;
        sib = sib.previousElementSibling;
      }
    }
    return false;
  }

  function discoverFolderControls(root) {
    const found = [];
    const seen = new Set();

    queryAllDeep(root, 'a[href]').forEach((a) => {
      if (insideDsxHost(a)) return;
      let u;
      try { u = new URL(a.href, location.href); } catch (_) { return; }
      if (u.origin !== location.origin) return;
      const classified = classifyUrl(u.origin + u.pathname.replace(/\/+$/, ''));
      if (!classified || classified.kind !== 'project') return;
      const slug = classified.id.toLowerCase();
      const label = cleanLabel(a) || humanizeProjectSlug(slug);
      if (!label || NON_FOLDER_UI_LABEL.test(label)) return;
      const key = 'slug:' + classified.platform + ':' + slug;
      if (seen.has(key)) return;
      seen.add(key);
      const projUrl = classified.platform === 'chatgpt' && /^\/g\/(?:g-p-|gp-)/i.test(u.pathname)
        ? (u.origin + '/g/' + classified.id + '/project')
        : (u.origin + u.pathname.replace(/\/+$/, ''));
      found.push({
        id: 'folder:' + key,
        title: label,
        projectSlug: slug,
        projectUrl: projUrl,
        element: a,
        kind: 'project-folder'
      });
    });

    const candidates = queryAllDeep(root, 'button, [role="button"], [data-project-id], [data-projectid], [data-testid*="project"]');
    candidates.forEach((el) => {
      if (insideDsxHost(el) || queryAllDeep(el, 'a[href]').length > 0 || (el.closest && el.closest('a[href]'))) return;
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
    const roots = queryAllDeep(document, 'nav, aside, [role="navigation"], [data-testid*="sidebar"], [class*="sidebar"], [class*="Sidebar"]');
    const rootSet = new Set();
    roots.forEach((root) => {
      if (insideDsxHost(root)) return;
      if (!Array.from(rootSet).some((existing) => existing.contains && existing.contains(root))) rootSet.add(root);
    });
    const groups = new Map([
      ['Pinned', []], ['Projects', []], ['Recents', []], ['Other / unclassified', []]
    ]);
    const seen = new Map();

    for (const root of rootSet) {
      const candidates = [root, ...queryAllDeep(root, '*')].filter((el) => {
        if (insideDsxHost(el)) return false;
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
    const nonEmpty = result.filter((group) => group.conversations.length || (group.folders && group.folders.length));
    flagSectionDuplicates(nonEmpty);
    return nonEmpty;
  };

  P.openFolder = async function (folder) {
    if (!folder) throw new Error('No project folder specified.');
    if (!folder.element || !folder.element.isConnected) {
      if (folder.projectUrl) {
        await csSet('dsx_pending_project_import', { url: folder.projectUrl, requestedAt: new Date().toISOString() });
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
    if (folder.projectUrl) {
      await csSet('dsx_pending_project_import', { url: folder.projectUrl, requestedAt: new Date().toISOString() });
    }
    folder.element.click();
    await mutation;
    if (observer) observer.disconnect();
    if (!changed) await wait(450);
    if (folder.projectSlug && location.pathname.toLowerCase().includes(folder.projectSlug)) {
      await csRemove('dsx_pending_project_import');
      const pageDisc = await P.discoverProjectPage();
      return pageDisc.sections;
    }
    return P.discoverSections();
  };

  P.discover = async function () {
    const sections = await P.discoverSections();
    return sections.flatMap((group) => group.conversations);
  };

  // Accepts any HTTPS conversation / Project / share link that DSX.platforms.classify recognises
  // (ChatGPT, Claude, Consumer Gemini incl. /u/{n}/, Gemini Share, Gemini Enterprise). Returns the
  // preserved URL (origin + path without trailing slash + query) so /u/{n}/ account segments and
  // required query strings are never stripped.
  P.parseProjectLink = function (rawUrl) {
    let u;
    try { u = new URL(String(rawUrl || '').trim(), typeof location !== 'undefined' && location.href ? location.href : undefined); }
    catch (_) { throw new Error('Enter a valid HTTPS Project or share link (ChatGPT, Claude, Gemini, or Gemini Enterprise).'); }
    if (u.protocol !== 'https:' || u.username || u.password) {
      throw new Error('Project and share links must use HTTPS without credentials.');
    }
    if (u.port) throw new Error('Project and share links cannot use a custom port.');
    const supportedHost = DSX.platforms && typeof DSX.platforms.detectHostPlatform === 'function'
      ? !!DSX.platforms.detectHostPlatform(u.href)
      : /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$|^claude\.ai$|^(?:gemini\.google\.com|share\.gemini\.google|vertexaisearch\.cloud\.google\.com)$/i.test(u.hostname);
    if (!supportedHost) {
      throw new Error('Only ChatGPT, Claude, Gemini, and Gemini Enterprise Project, conversation, and share links are supported.');
    }
    const classified = classifyUrl(u.href);
    if (!classified) {
      throw new Error('Link must point to a supported Project, conversation, or share page (ChatGPT /c/, /g/g-p-..., /projects/, /share/; Claude /chat/, /project/, /share/; Gemini /app/, /gem/, /share/; Gemini Enterprise /home/cid/{cid}/r/session/{id}).');
    }
    return u.origin + u.pathname.replace(/\/+$/, '') + u.search;
  };

  function findMainRoot() {
    const deep = queryAllDeep(document, 'main, [role="main"], ucs-conversation')[0];
    return deep || document.querySelector('main') || document.querySelector('[role="main"]') || null;
  }

  // Flags (never drops) conversations that share a source conversationId under different URLs,
  // e.g. claude.ai/chat/{id} and claude.ai/share/{id}. Mutates the discovered item objects in place.
  function flagSectionDuplicates(sections) {
    const all = [];
    (sections || []).forEach((sec) => (sec.conversations || []).forEach((item) => all.push(item)));
    const flagged = P.flagDuplicateConversationIds(all);
    flagged.forEach((copy, i) => {
      const item = all[i];
      delete item.duplicateOf;
      delete item.duplicateWarning;
      if (copy.duplicateWarning) {
        item.duplicateWarning = copy.duplicateWarning;
        if (copy.duplicateOf) item.duplicateOf = copy.duplicateOf;
      }
    });
  }

  P.discoverProjectPage = async function (opts) {
    opts = opts || {};
    const maxWait = Number(opts.waitMs) || 0;
    const started = Date.now();
    while (Date.now() - started < maxWait) {
      const m = findMainRoot();
      const hasLinks = m && queryAllDeep(m, 'a[href]').some((a) => !!classifyConversationAnchor(a, ['conversation', 'share']));
      if (hasLinks) { await wait(300); break; }
      await wait(350);
    }
    const sidebarSections = await P.discoverSections();
    const mainRoot = findMainRoot() || document.body;
    const pageConversations = [];
    const seen = new Set();

    if (mainRoot && (mainRoot.querySelectorAll || mainRoot.shadowRoot)) {
      queryAllDeep(mainRoot, 'a[href]').forEach((anchor) => {
        const hit = classifyConversationAnchor(anchor, ['conversation', 'share']);
        if (!hit) return;
        const href = hit.href;
        if (seen.has(href)) return;
        seen.add(href);
        const card = (anchor.closest && anchor.closest('article, li, [data-testid*="project"], [data-testid*="conversation"]')) || anchor;
        const timeEl = card.querySelector && card.querySelector('time[datetime]');
        const createdAt = anchor.getAttribute('data-create-time') || card.getAttribute('data-create-time') || (timeEl && timeEl.getAttribute('datetime')) || null;
        const lastUsedAt = anchor.getAttribute('data-update-time') || card.getAttribute('data-update-time') || null;
        pageConversations.push({
          id: href,
          url: href,
          title: cleanProjectCardTitle(anchor),
          source: 'project-page',
          platform: platformLabel(hit.classified.platform),
          platformId: hit.classified.platform,
          kind: hit.classified.kind,
          conversationId: hit.classified.id,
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
    flagSectionDuplicates(sections);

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

  async function csGet(key) {
    if (DSX && DSX.clientStorage && typeof DSX.clientStorage.get === 'function') return DSX.clientStorage.get(key);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const r = await chrome.storage.local.get(key);
      return r ? r[key] || null : null;
    }
    return null;
  }
  async function csSet(key, val) {
    if (DSX && DSX.clientStorage && typeof DSX.clientStorage.set === 'function') return DSX.clientStorage.set(key, val);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) await chrome.storage.local.set({ [key]: val });
  }
  async function csRemove(key) {
    if (DSX && DSX.clientStorage && typeof DSX.clientStorage.remove === 'function') return DSX.clientStorage.remove(key);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) await chrome.storage.local.remove(key);
  }

  P.getState = async function () {
    return (await csGet(STATE_KEY)) || null;
  };

  P.setState = async function (state) {
    await csSet(STATE_KEY, state);
  };

  P.clearState = async function () {
    await csRemove(STATE_KEY);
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

  // Pure duplicate-ID detector. Groups items by platform + DSX.platforms.classify(url).id and flags
  // collisions between DIFFERENT URLs (for example claude.ai/chat/{id} and claude.ai/share/{id}).
  // Returns shallow copies; it never drops, reorders, or mutates items. The user decides what to keep.
  P.flagDuplicateConversationIds = function (items) {
    const list = Array.isArray(items) ? items : [];
    const groups = new Map();
    list.forEach((item, index) => {
      const classified = item && typeof item.url === 'string' ? classifyUrl(item.url) : null;
      if (!classified || !classified.id || (classified.kind !== 'conversation' && classified.kind !== 'share')) return;
      const key = classified.platform + ':' + classified.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ index, url: identityOf(item.url), kind: classified.kind });
    });
    const flags = new Map();
    groups.forEach((members) => {
      const distinct = Array.from(new Set(members.map((m) => m.url)));
      if (distinct.length < 2) return;
      const first = distinct[0];
      members.forEach((m) => {
        const others = distinct.filter((u) => u !== m.url);
        const flag = {
          duplicateWarning: 'Same conversation ID as ' + others.join(' and ') + '. Both URLs are kept; choose which one(s) to export.'
        };
        if (m.url !== first) flag.duplicateOf = first;
        flags.set(m.index, flag);
      });
    });
    return list.map((item, index) => {
      if (!item || typeof item !== 'object') return item;
      const copy = Object.assign({}, item);
      delete copy.duplicateOf;
      delete copy.duplicateWarning;
      return flags.has(index) ? Object.assign(copy, flags.get(index)) : copy;
    });
  };

  P.begin = async function (selection) {
    if (!selection || !Array.isArray(selection.conversations) || !selection.conversations.length) {
      throw new Error('Select at least one conversation before starting the collection.');
    }
    const seenUrls = new Set();
    const classifiedByIndex = [];
    let conversations = selection.conversations.map((item, index) => {
      if (!item || typeof item.url !== 'string' || !item.url.trim()) {
        throw new Error('Every selected conversation must have a valid URL.');
      }
      let url;
      try { url = new URL(item.url); } catch (_) { throw new Error('A selected conversation has an invalid URL.'); }
      if (url.protocol !== 'https:' || url.username || url.password || url.port) {
        throw new Error('Selected conversation URLs must use HTTPS without credentials or custom ports.');
      }
      const cleanPath = url.pathname.replace(/\/+$/, '') || '/';
      const identity = url.origin + cleanPath;
      if (seenUrls.has(identity)) {
        throw new Error('The same conversation was selected more than once. Remove duplicates and retry.');
      }
      seenUrls.add(identity);
      const classified = classifyUrl(identity);
      classifiedByIndex.push(classified || null);
      const entry = {
        id: item.id || identity, url: identity, title: item.title || 'Untitled conversation', exportOrder: index + 1,
        createdAt: item.createdAt || null, lastUsedAt: item.lastUsedAt || null,
        status: 'pending', error: null
      };
      if (classified) {
        entry.platform = classified.platform;
        entry.kind = classified.kind;
        entry.conversationId = classified.id;
      }
      return entry;
    });
    const format = selection.format || 'structured';
    if (!['structured', 'combined'].includes(format)) throw new Error('Choose a supported archive format.');

    // Platform / mode inference and routing guards (never DOM-scrape a private Claude /chat/).
    if (selection.platform !== undefined && PLATFORM_IDS.indexOf(selection.platform) < 0) {
      throw new Error('Unsupported collection platform: ' + String(selection.platform) + '.');
    }
    if (selection.mode !== undefined && MODES.indexOf(selection.mode) < 0) {
      throw new Error('Unsupported collection mode: ' + String(selection.mode) + '.');
    }
    const platformIds = new Set(classifiedByIndex.filter(Boolean).map((c) => c.platform));
    const platform = selection.platform || (platformIds.size === 1 ? Array.from(platformIds)[0] : (platformIds.size > 1 ? 'import' : undefined));
    const allClaudeChats = classifiedByIndex.length > 0 && classifiedByIndex.every((c) => c && c.platform === 'claude' && c.kind === 'conversation');
    const anyClaudeChat = classifiedByIndex.some((c) => c && c.platform === 'claude' && c.kind === 'conversation');
    const mode = selection.mode || (allClaudeChats ? 'api' : 'dom');
    if (mode === 'api' && !allClaudeChats) {
      throw new Error('API mode only supports Claude /chat/ conversations. Start /share/ or other platforms as a separate collection.');
    }
    if (mode === 'dom' && anyClaudeChat) {
      throw new Error('Claude /chat/ conversations are captured only through the private API, never by page scraping. Start an API collection on claude.ai.');
    }
    conversations = P.flagDuplicateConversationIds(conversations);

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
      version: 2, collectionId, status: 'running', format,
      startedAt: new Date().toISOString(), conversations, index: 0, errors: [],
      phase: 'queued', mode
    };
    if (platform) state.platform = platform;
    if (mode === 'api' || (selection.orgByConversation && typeof selection.orgByConversation === 'object')) {
      state.orgByConversation = {};
      Object.keys(selection.orgByConversation || {}).forEach((key) => {
        if (typeof selection.orgByConversation[key] === 'string' && selection.orgByConversation[key]) state.orgByConversation[key] = selection.orgByConversation[key];
      });
    }
    if (typeof selection.link === 'string' && selection.link.trim() && classifyUrl(selection.link.trim())) {
      state.link = selection.link.trim();
    }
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

  // Moves the queue to another phase without touching status or index.
  P.setPhase = async function (state, phase) {
    if (PHASES.indexOf(phase) < 0) throw new Error('Unknown collection phase: ' + String(phase) + '.');
    if (!state || state.status !== 'running') throw new Error('Only a running collection can change phase.');
    await assertStoredRunning(state, 'the phase change');
    const nextState = Object.assign({}, state, {
      phase,
      conversations: (state.conversations || []).map((item) => Object.assign({}, item)),
      errors: (state.errors || []).slice()
    });
    await P.setState(nextState);
    Object.assign(state, nextState);
    return state;
  };

  // pauseMeta (optional): { code, retryAfterMs, message }. String-only callers keep working:
  // the code defaults to 'PARTIAL' and pauseReason is always populated.
  P.pause = async function (state, reason, pauseMeta) {
    if (!state || state.status !== 'running') throw new Error('Only a running collection can be paused.');
    await assertStoredRunning(state, 'the pause');
    const meta = pauseMeta && typeof pauseMeta === 'object' ? pauseMeta : {};
    const message = String(reason || 'Collection paused because capture completeness could not be verified.');
    const pausedAt = new Date().toISOString();
    const code = PAUSE_CODES.indexOf(meta.code) >= 0 ? meta.code : 'PARTIAL';
    const pause = { code, message: meta.message ? String(meta.message) : message, pausedAt };
    const retryAfterMs = toSafeNumber(meta.retryAfterMs);
    if (code === 'RATE_LIMIT' || retryAfterMs !== null) pause.retryAfterMs = retryAfterMs;
    const nextState = Object.assign({}, state, {
      status: 'paused',
      pauseReason: message,
      pause,
      pausedAt,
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
    delete nextState.pause;
    if (nextState.phase) nextState.phase = 'queued';
    await P.setState(nextState);
    // Object.assign alone would leave a stale `pause` on the caller's in-memory copy.
    delete state.pause;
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

  function defaultSleep(ms, signal) {
    return new Promise((resolve) => {
      if (signal && signal.aborted) { resolve(); return; }
      let timer = null;
      const done = () => {
        clearTimeout(timer);
        if (signal && signal.removeEventListener) signal.removeEventListener('abort', done);
        resolve();
      };
      timer = setTimeout(done, Math.max(0, Number(ms) || 0));
      if (signal && signal.addEventListener) signal.addEventListener('abort', done, { once: true });
    });
  }

  /*
   * Single-tab API queue (Claude /chat/ conversations). Zero location.assign, concurrency 1.
   *
   * hooks (all optional): onProgress(info), shouldStop(), sleep(ms, signal), random(), fetch,
   *   downloadAttachment(att, ctx), onStop({reason, index}), autoFinish (default true).
   *
   * Resolves to the CollectionState; it only rejects when a durable pause could not be written.
   *   status 'paused'                      -> paused with state.pause.code (AUTH, ORG_FORBIDDEN,
   *                                           RATE_LIMIT, NETWORK, STORAGE, PARTIAL); index unchanged
   *   status 'complete'                    -> queue drained and finished (autoFinish)
   *   status 'running', index === length   -> drained, autoFinish === false
   *   status 'running', index < length     -> STOPPED early by shouldStop() or by
   *                                           DSX_COLLECTION_CHANGED (Cancel / another tab). Stored state
   *                                           is never overwritten; hooks.onStop({reason}) is called.
   */
  P.runApi = async function (state, adapter, hooks) {
    hooks = hooks || {};
    if (!state || state.status !== 'running') throw new Error('Only a running collection can run the API queue.');
    if (!adapter || typeof adapter.fetchConversation !== 'function') {
      throw new Error('The API queue needs an adapter that provides fetchConversation().');
    }
    const random = typeof hooks.random === 'function' ? hooks.random : Math.random;
    const stopNow = () => { try { return !!(typeof hooks.shouldStop === 'function' && hooks.shouldStop()); } catch (_) { return false; } };
    const emit = (info) => { if (typeof hooks.onProgress === 'function') { try { hooks.onProgress(info); } catch (_) { /* UI only */ } } };
    const download = typeof hooks.downloadAttachment === 'function'
      ? hooks.downloadAttachment
      : (att, ctx) => DSX.downloadAttachment(att, ctx);
    let requestsMade = 0;

    const stopped = (reason) => {
      if (typeof hooks.onStop === 'function') { try { hooks.onStop({ reason, index: state.index }); } catch (_) { /* UI only */ } }
      return state;
    };

    async function delay(ms) {
      if (stopNow()) return false;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const injected = typeof hooks.sleep === 'function';
      const sleeper = injected ? hooks.sleep : defaultSleep;
      const poll = controller && !injected ? setInterval(() => { if (stopNow()) controller.abort(); }, 200) : null;
      try { await sleeper(ms, controller ? controller.signal : undefined); } finally { if (poll) clearInterval(poll); }
      return !stopNow();
    }

    // Tags storage faults so the outer handler pauses with STORAGE instead of failing the item.
    async function guard(fn) {
      try { return await fn(); }
      catch (error) {
        if (error && error.code === 'DSX_COLLECTION_CHANGED') throw error;
        const wrapped = error instanceof Error ? error : new Error(String(error));
        wrapped.dsxStorageFault = true;
        throw wrapped;
      }
    }

    const position = (current) => ({ index: state.index, total: state.conversations.length, current });

    try {
      while (state.index < state.conversations.length) {
        if (stopNow()) return stopped('stop');
        const current = P.current(state);
        if (!current || current.status !== 'pending') {
          throw new Error('The API queue found a conversation that is not pending at its current position.');
        }

        // Crash-window recovery: IndexedDB already holds this URL for this collection.
        let saved = [];
        try { saved = await P.getRecords([current.url], state.collectionId); }
        catch (error) { throw Object.assign(error instanceof Error ? error : new Error(String(error)), { dsxStorageFault: true }); }
        if (saved.length) {
          if (stopNow()) return stopped('stop');
          await guard(() => P.completeCurrent(state, saved[0]));
          emit(Object.assign(position(current), { phase: 'queued', message: 'Recovered "' + current.title + '" that was already saved.' }));
          if (state.index < state.conversations.length) {
            if (stopNow()) return stopped('stop');
            await guard(() => P.setPhase(state, 'queued'));
          }
          continue;
        }

        if (stopNow()) return stopped('stop');
        await guard(() => P.setPhase(state, 'fetching_api'));

        const classified = classifyUrl(current.url);
        let convId = classified && classified.kind === 'conversation' ? classified.id : '';
        if (!convId && typeof adapter.getConversationId === 'function') {
          try { convId = adapter.getConversationId(current.url) || ''; } catch (_) { convId = ''; }
        }
        if (!convId) {
          if (stopNow()) return stopped('stop');
          await guard(() => P.failCurrent(state, 'INVALID_CONVERSATION_URL: ' + current.url + ' is not a Claude /chat/{uuid} conversation URL.'));
          emit(Object.assign(position(current), { phase: 'queued', message: 'Skipped an invalid conversation URL.' }));
          if (state.index < state.conversations.length) await guard(() => P.setPhase(state, 'queued'));
          continue;
        }

        let orgUuid = state.orgByConversation && state.orgByConversation[convId];
        if (!orgUuid && adapter.orgByConversation && typeof adapter.orgByConversation.get === 'function') {
          orgUuid = adapter.orgByConversation.get(convId);
        }

        // Pace consecutive requests: 600 ms + jitter. No delay before the first request of a run.
        if (requestsMade > 0) {
          const waitMs = PACE_BASE_MS + Math.floor(random() * PACE_JITTER_MS);
          emit(Object.assign(position(current), { phase: 'fetching_api', message: 'Pacing requests (' + waitMs + ' ms)…' }));
          if (!(await delay(waitMs))) return stopped('stop');
        }

        let result = null;
        let itemFailure = null;
        let retries = 0;
        for (;;) {
          if (stopNow()) return stopped('stop');
          requestsMade += 1;
          emit(Object.assign(position(current), { phase: 'fetching_api', attempt: retries, message: 'Fetching "' + current.title + '"…' }));
          try {
            result = await adapter.fetchConversation(convId, { url: current.url, orgUuid, fetch: hooks.fetch });
            break;
          } catch (error) {
            const code = error && error.code;
            const message = (error && error.message) || String(error);
            if (code === 'RATE_LIMIT') {
              if (retries >= RETRY_LIMIT) {
                const retryAfterMs = toSafeNumber(error.retryAfterMs);
                if (stopNow()) return stopped('stop');
                await guard(() => P.pause(state, 'Claude kept returning HTTP 429 (rate limited) after ' + RETRY_LIMIT + ' retries at "' + current.title + '". ' + message, { code: 'RATE_LIMIT', retryAfterMs }));
                emit(Object.assign(position(current), { phase: 'paused', message: 'Paused: rate limited.' }));
                return state;
              }
              retries += 1;
              const waitMs = toSafeNumber(error.retryAfterMs) !== null ? error.retryAfterMs : Math.min(60000, 2000 * Math.pow(2, retries - 1));
              emit(Object.assign(position(current), {
                phase: 'fetching_api', attempt: retries, retryAfterMs: waitMs,
                message: 'Rate limited (HTTP 429). Retry ' + retries + ' of ' + RETRY_LIMIT + ' in ' + Math.ceil(waitMs / 1000) + ' s…'
              }));
              if (!(await delay(waitMs))) return stopped('stop');
              continue;
            }
            if (code === 'AUTH' || code === 'ORG_FORBIDDEN') {
              if (stopNow()) return stopped('stop');
              await guard(() => P.pause(state, message, { code }));
              emit(Object.assign(position(current), { phase: 'paused', message: 'Paused: ' + code }));
              return state;
            }
            if (code === 'NOT_FOUND' || code === 'UNSUPPORTED_PATH' || code === 'INVALID_CONVERSATION_URL' || code === 'SCHEMA_ERROR') {
              itemFailure = code + ': ' + message;
              break;
            }
            // HTTP_ERROR, uncoded TypeError / network failures, or anything unknown: pause for a safe
            // resume. Never DOM-scrape a Claude /chat/ and never silently drop it.
            if (stopNow()) return stopped('stop');
            await guard(() => P.pause(state, 'Network or server problem while fetching "' + current.title + '": ' + message, { code: 'NETWORK' }));
            emit(Object.assign(position(current), { phase: 'paused', message: 'Paused: network problem.' }));
            return state;
          }
        }

        if (!itemFailure && (!result || typeof result !== 'object' || !Array.isArray(result.segments))) {
          itemFailure = 'SCHEMA_ERROR: The Claude API response did not produce conversation segments.';
        }
        if (itemFailure) {
          if (stopNow()) return stopped('stop');
          await guard(() => P.failCurrent(state, itemFailure));
          emit(Object.assign(position(current), { phase: 'queued', message: 'Failed "' + current.title + '"; continuing.' }));
          if (state.index < state.conversations.length) await guard(() => P.setPhase(state, 'queued'));
          continue;
        }

        if (!result.capture || result.capture.complete !== true) {
          if (stopNow()) return stopped('stop');
          const warnings = ((result.capture && result.capture.warnings) || []).join(' ');
          await guard(() => P.pause(state, 'Collection paused at "' + current.title + '" because completeness could not be verified. ' + warnings, { code: 'PARTIAL' }));
          emit(Object.assign(position(current), { phase: 'paused', message: 'Paused: capture incomplete.' }));
          return state;
        }

        // Attachments: sequential; failures stay on the attachment and never abort the conversation.
        const sources = Array.isArray(result.attachments) ? result.attachments : [];
        const attachments = [];
        for (let i = 0; i < sources.length; i++) {
          if (stopNow()) return stopped('stop');
          const source = sources[i];
          const attachment = Object.assign({}, source, { status: 'not-downloaded', data: null, filePath: null });
          try {
            const got = await download(source, { index: i, conversation: current, state });
            const bytes = got && got.bytes;
            attachment.data = DSX.normalizeBinary ? await DSX.normalizeBinary(bytes) : bytes;
            attachment.size = attachment.data && attachment.data.byteLength !== undefined ? attachment.data.byteLength : attachment.size;
            attachment.mime = attachment.mime || (got && got.mime) || '';
            attachment.status = 'downloaded';
            attachment.filePath = DSX.attachmentPath ? DSX.attachmentPath(i, attachment.name) : ('attachments/' + (i + 1) + '-' + (attachment.name || 'file'));
          } catch (error) {
            attachment.status = 'failed';
            attachment.error = (error && error.message) || String(error);
          }
          attachments.push(attachment);
          emit(Object.assign(position(current), { phase: 'fetching_api', message: '"' + current.title + '" — file ' + (i + 1) + ' of ' + sources.length }));
        }

        if (stopNow()) return stopped('stop');
        const source = result.source || {};
        if (source.orgId) {
          if (!state.orgByConversation || typeof state.orgByConversation !== 'object') state.orgByConversation = {};
          state.orgByConversation[convId] = String(source.orgId);
        }
        const record = {
          title: result.title, capturedAt: result.capturedAt || new Date().toISOString(),
          createdAt: result.createdAt || current.createdAt || null, updatedAt: result.updatedAt || null,
          segments: result.segments, attachments, capture: result.capture
        };
        if (result.schema) record.schema = result.schema;
        if (result.source) record.source = result.source;
        if (Array.isArray(result.messages)) record.messages = result.messages;
        if (Array.isArray(result.artifacts)) record.artifacts = result.artifacts;
        record.platform = source.platform || 'claude';
        if (source.kind) record.sourceKind = source.kind;
        if (source.orgId) record.orgId = String(source.orgId);
        await guard(() => P.completeCurrent(state, record));
        emit(Object.assign(position(current), { phase: 'queued', message: 'Saved "' + current.title + '".' }));
        if (state.index < state.conversations.length) {
          if (stopNow()) return stopped('stop');
          await guard(() => P.setPhase(state, 'queued'));
        }
      }

      if (stopNow()) return stopped('stop');
      await guard(() => P.setPhase(state, 'exporting'));
      if (hooks.autoFinish !== false) await guard(() => P.finish(state));
      emit({ index: state.index, total: state.conversations.length, current: null, phase: 'exporting', message: 'Queue finished.' });
      return state;
    } catch (error) {
      if (error && error.code === 'DSX_COLLECTION_CHANGED') return stopped('changed');
      if (error && error.dsxStorageFault) {
        const detail = (error && error.message) || String(error);
        try {
          await P.pause(state, 'Local storage failed (' + detail + '). Nothing was skipped or marked failed; resume once storage works.', { code: 'STORAGE' });
        } catch (pauseError) {
          if (pauseError && pauseError.code === 'DSX_COLLECTION_CHANGED') return stopped('changed');
          error.code = error.code || 'STORAGE';
          throw error;
        }
        emit({ index: state.index, total: state.conversations.length, current: P.current(state), phase: 'paused', message: 'Paused: storage problem.' });
        return state;
      }
      throw error;
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
