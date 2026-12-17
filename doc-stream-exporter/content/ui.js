/* UI shell: shadow-DOM host, floating panel, target picker, progress card, section browser. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const UI = (DSX.ui = {});

  const CSS = `
  :host, * { box-sizing: border-box; }
  * { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .panel, .overlay, .toast, .hl, .hl-label { pointer-events: auto; }
  .panel { position: fixed; right: 16px; bottom: 16px; width: 232px; background: #1b1f27; color: #e8ecf2;
    border: 1px solid #343c4a; border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.45); font-size: 13px; }
  .panel header { display: flex; align-items: center; justify-content: space-between; padding: 9px 12px; cursor: grab;
    border-bottom: 1px solid #343c4a; font-weight: 600; user-select: none; }
  .panel header button { background: none; border: 0; color: #9aa4b5; cursor: pointer; font-size: 16px; line-height: 1; }
  .panel .body { padding: 10px; display: grid; gap: 7px; }
  .panel.min .body { display: none; }
  .btn { background: #242a35; color: #e8ecf2; border: 1px solid #343c4a; border-radius: 7px; padding: 8px 10px; font-size: 13px;
    cursor: pointer; text-align: left; }
  .btn:hover:not(:disabled) { border-color: #5aa9ff; }
  .btn:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid #5aa9ff; outline-offset: 1px; }
  .btn.primary { background: #2f6fd6; border-color: #2f6fd6; color: #fff; text-align: center; font-weight: 600; }
  .btn.primary:hover:not(:disabled) { background: #3b7ce6; }
  .btn:disabled { opacity: .5; cursor: not-allowed; }
  .btn.small { padding: 4px 8px; font-size: 12px; }
  .hint { color: #9aa4b5; font-size: 12px; line-height: 1.4; }
  .hl { position: fixed; border: 2px solid #5aa9ff; background: rgba(90,169,255,.14); pointer-events: none; z-index: 1; border-radius: 3px; }
  .hl-label { position: fixed; background: #2f6fd6; color: #fff; font-size: 11px; padding: 2px 6px; border-radius: 3px; pointer-events: none; z-index: 2; }
  .toast { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); background: #1b1f27; color: #e8ecf2; border: 1px solid #343c4a;
    border-radius: 8px; padding: 8px 14px; font-size: 13px; z-index: 5; }
  .overlay { position: fixed; inset: 0; background: rgba(8,10,14,.62); display: flex; align-items: center; justify-content: center; z-index: 10; }
  .card { background: #1b1f27; color: #e8ecf2; border: 1px solid #343c4a; border-radius: 12px; width: min(680px, 94vw); max-height: 90vh;
    display: flex; flex-direction: column; font-size: 13px; box-shadow: 0 20px 60px rgba(0,0,0,.55); }
  .card.narrow { width: min(420px, 92vw); }
  .card > header { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; border-bottom: 1px solid #343c4a; }
  .card > header h2 { margin: 0; font-size: 16px; font-weight: 650; }
  .card .x { background: none; border: 0; color: #9aa4b5; font-size: 20px; cursor: pointer; }
  .card .scroll { overflow: auto; padding: 4px 18px 14px; }
  .card > footer { display: flex; align-items: center; gap: 8px; justify-content: flex-end; padding: 12px 18px; border-top: 1px solid #343c4a; }
  .card > footer .sum { margin-right: auto; color: #9aa4b5; font-size: 12px; }
  .sec { padding: 12px 0; border-bottom: 1px solid #2a313d; }
  .sec:last-child { border-bottom: 0; }
  .sec h3 { margin: 0 0 8px; font-size: 13px; font-weight: 650; }
  .bar { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap; }
  .bar .grow { flex: 1; }
  .list { max-height: 150px; overflow: auto; border: 1px solid #2a313d; border-radius: 7px; }
  .item { display: flex; gap: 8px; align-items: flex-start; padding: 5px 8px; border-bottom: 1px solid #242a35; }
  .item:last-child { border-bottom: 0; }
  .item .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item .m { color: #9aa4b5; font-size: 11px; white-space: nowrap; }
  .item .bad { color: #ff8e8e; }
  .item .good { color: #7fd6a2; }
  .empty { padding: 10px; color: #9aa4b5; }
  label.row { display: flex; align-items: center; gap: 8px; margin: 5px 0; cursor: pointer; }
  .field { display: grid; gap: 3px; margin: 8px 0; }
  .field > span { color: #9aa4b5; font-size: 12px; }
  input[type=text], input[type=number], select { background: #12151b; color: #e8ecf2; border: 1px solid #343c4a; border-radius: 6px;
    padding: 7px 9px; font-size: 13px; width: 100%; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .dest { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 6px; }
  .dest label { border: 1px solid #343c4a; border-radius: 8px; padding: 9px 10px; cursor: pointer; display: flex; gap: 8px; align-items: center; }
  .dest label.on { border-color: #5aa9ff; background: #202838; }
  .subpanel { border: 1px solid #2a313d; border-radius: 8px; padding: 4px 12px 10px; margin-top: 6px; }
  .code { font: 600 20px ui-monospace, Menlo, Consolas, monospace; letter-spacing: 2px; background: #12151b; border: 1px dashed #5aa9ff;
    border-radius: 8px; padding: 10px; text-align: center; margin: 8px 0; user-select: all; }
  .progress { height: 6px; background: #242a35; border-radius: 4px; overflow: hidden; margin: 10px 0; }
  .progress > i { display: block; height: 100%; width: 0; background: #5aa9ff; transition: width .2s; }
  .log { max-height: 160px; overflow: auto; background: #12151b; border-radius: 7px; padding: 8px 10px; color: #b9c2d0; font-size: 12px; line-height: 1.5; white-space: pre-wrap; }
  .err { color: #ff8e8e; margin: 8px 0; }
  .ok { color: #7fd6a2; margin: 8px 0; }
  a.link { color: #7db8ff; display: inline-block; margin: 2px 10px 2px 0; }
  .warn { color: #f0c36b; font-size: 12px; margin: 6px 0; }
  .dup-badge { color: #f0c36b; font-size: 11px; white-space: normal; }
  `;

  function h(tag, props) {
    const n = document.createElement(tag);
    const later = [];
    for (const [k, v] of Object.entries(props || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled') later.push([k, v]);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (let i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach((kid) => {
        if (kid == null || kid === false) return;
        n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
      });
    }
    later.forEach(([k, v]) => { n[k] = v; });
    return n;
  }
  UI.h = h;

  UI.mount = function () {
    if (UI.host) return;
    const host = document.createElement('div');
    host.id = 'dsx-host';
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const root = host.attachShadow({ mode: 'open' });
    root.append(h('style', { text: CSS }));
    document.documentElement.appendChild(host);
    UI.host = host;
    UI.root = root;
    DSX.uiHost = host;
  };

  UI.toast = function (msg, ms) {
    const t = h('div', { class: 'toast', text: msg });
    UI.root.append(t);
    setTimeout(() => t.remove(), ms || 3500);
  };

  /* ---------- floating panel ---------- */
  UI.showPanel = function () {
    if (!UI.panel) return false;
    UI.panel.style.display = '';
    return true;
  };

  UI.hidePanel = function () {
    if (!UI.panel) return false;
    UI.panel.style.display = 'none';
    return false;
  };

  UI.togglePanel = function () {
    if (!UI.panel) return false;
    const show = UI.panel.style.display === 'none';
    UI.panel.style.display = show ? '' : 'none';
    return show;
  };

  UI.buildPanel = function (handlers) {
    const body = h('div', { class: 'body' },
      h('button', { class: 'btn primary', text: 'Collect project conversations…', onclick: handlers.project }),
      h('button', { class: 'btn', text: 'Import Project / share link…', onclick: handlers.projectLink }),
      h('button', { class: 'btn', text: 'Resume paused collection', disabled: true, onclick: handlers.resume }),
      h('button', { class: 'btn', text: 'Export this conversation', onclick: handlers.whole }),
      h('button', { class: 'btn', text: 'Target an area…', onclick: handlers.target }),
      h('button', { class: 'btn', text: 'Browse page sections…', onclick: handlers.browse }),
      h('button', { class: 'btn', text: 'Build archive review', onclick: handlers.archive }),
      h('button', { class: 'btn small', text: 'Settings', onclick: () => DSX.exporter.openSettings() }),
      h('button', { class: 'btn small', text: 'Cancel collection', disabled: true, onclick: handlers.cancel }),
      h('div', { class: 'hint', text: 'Reads visible conversation content, scrolls through it, and collects accessible files.' })
    );
    const min = h('button', { title: 'Minimise', text: '–' });
    const hideBtn = h('button', { title: 'Hide on this tab', text: '×', onclick: () => UI.hidePanel() });
    const header = h('header', {}, h('span', { text: 'Doc Stream Exporter' }), h('span', {}, min, ' ', hideBtn));
    const panel = h('div', { class: 'panel' }, header, body);
    min.addEventListener('click', () => { panel.classList.toggle('min'); });
    // drag
    let drag = null;
    header.addEventListener('pointerdown', (e) => {
      if (e.target === min) return;
      const r = panel.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      header.setPointerCapture(e.pointerId);
    });
    header.addEventListener('pointermove', (e) => {
      if (!drag) return;
      panel.style.left = Math.max(0, Math.min(innerWidth - 60, e.clientX - drag.dx)) + 'px';
      panel.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - drag.dy)) + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });
    header.addEventListener('pointerup', () => { drag = null; });
    panel.style.display = 'none'; // Opened on demand from the Chrome toolbar action.
    UI.root.append(panel);
    UI.panel = panel;
    UI.resumeButton = body.querySelectorAll('button')[2];
    UI.cancelButton = body.querySelectorAll('button')[8];
  };

  UI.setCancelEnabled = function (enabled) {
    if (UI.cancelButton) UI.cancelButton.disabled = !enabled;
  };

  UI.setResumeEnabled = function (enabled) {
    if (UI.resumeButton) UI.resumeButton.disabled = !enabled;
  };

  /* ---------- structured pause state ---------- */
  // Accepts a CollectionState (uses .pause / .pauseReason) or a bare pause object { code, retryAfterMs, message }.
  UI.describePause = function (input) {
    const pause = (input && input.pause) || (input && input.code ? input : null) || {};
    const code = pause.code || (input && input.pauseReason ? 'PARTIAL' : '');
    const detail = String(pause.message || (input && input.pauseReason) || '').trim();
    let guidance;
    if (code === 'AUTH') guidance = 'Sign in again in this browser, then press “Resume paused collection”. Nothing was skipped.';
    else if (code === 'ORG_FORBIDDEN') guidance = 'This account was refused access to the workspace (HTTP 403). Check your workspace access or switch workspace, then press “Resume paused collection”.';
    else if (code === 'RATE_LIMIT') {
      const ms = (pause.retryAfterMs !== null && pause.retryAfterMs !== undefined && pause.retryAfterMs !== '') ? Number(pause.retryAfterMs) : NaN;
      guidance = Number.isFinite(ms) && ms >= 0
        ? 'Rate limited (HTTP 429). Wait about ' + Math.max(1, Math.ceil(ms / 1000)) + ' s (the server’s Retry-After), then press “Resume paused collection”.'
        : 'Rate limited (HTTP 429). Wait a few minutes, then press “Resume paused collection”.';
    } else if (code === 'NETWORK') guidance = 'A network or server problem interrupted the queue. Check your connection, then press “Resume paused collection”.';
    else if (code === 'STORAGE') guidance = 'Browser storage failed while saving. Nothing was skipped; free up space or reload, then press “Resume paused collection”.';
    else if (code === 'USER') guidance = 'Paused by you. Press “Resume paused collection” when ready.';
    else guidance = 'Collection paused. Review the conversation, then press “Resume paused collection”.';
    return '[' + (code || 'PAUSED') + '] ' + guidance + (detail ? ' ' + detail : '');
  };

  UI.showPauseNotice = function (input) {
    const text = UI.describePause(input);
    UI.toast(text, 15000);
    return text;
  };


  /* ---------- project conversation selection and manual order ---------- */
  UI.projectLinkDialog = function (onSubmit, onInspectCurrent) {
    const close = () => overlay.remove();
    const input = h('input', { type: 'text', value: location.href, placeholder: 'https://chatgpt.com/g/g-p-.../project or /share/...' });
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'card narrow' },
      h('header', {}, h('h2', { text: 'Import ChatGPT Project / Share Link' }), h('button', { class: 'x', text: '×', onclick: close })),
      h('div', { class: 'scroll' },
        h('p', { class: 'hint', text: 'Paste a ChatGPT Project link or share URL. Only conversations and files accessible to your signed-in browser session will be listed; inaccessible items are reported explicitly.' }),
        h('p', { class: 'hint', text: 'Claude, Gemini, and Gemini Enterprise links are accepted too.' }),
        h('div', { class: 'field' }, h('span', { text: 'Project or Share URL' }), input)
      ),
      h('footer', {},
        onInspectCurrent ? h('button', { class: 'btn', text: 'Inspect current page', onclick: () => { close(); onInspectCurrent(); } }) : null,
        h('button', { class: 'btn', text: 'Cancel', onclick: close }),
        h('button', { class: 'btn primary', text: 'Open & discover', onclick: () => {
          const val = (input.value || '').trim();
          if (!val) { UI.toast('Enter a Project or share URL.', 3500); return; }
          close();
          onSubmit(val);
        } }))));
    UI.root.append(overlay);
  };

  UI.projectPicker = function (sections, onStart, onOpenFolder, accessReport) {
    const close = () => overlay.remove();
    const selected = new Map();
    const ordered = [];
    let activeSection = null;
    let activeFolderFilter = null;
    const body = h('div', { class: 'scroll' });
    const footerCount = h('span', { class: 'sum', text: '0 conversations selected' });
    const format = h('select', { 'aria-label': 'Project archive format' },
      h('option', { value: 'structured', text: 'Structured project archive (recommended)' }),
      h('option', { value: 'combined', text: 'One combined document' }));
    const sectionList = h('div', { class: 'list' });
    const conversationList = h('div', { class: 'list', style: 'max-height:34vh' });
    const orderList = h('div', { class: 'list', style: 'max-height:22vh' });

    const count = () => { footerCount.textContent = ordered.length + ' conversations selected'; };

    // Duplicate conversation IDs (e.g. /chat/{id} and /share/{id}) are flagged, never removed or unticked.
    const dupFlags = new Map();
    const normUrlKey = (raw) => {
      try { const u = new URL(String(raw || '')); return u.origin + (u.pathname.replace(/\/+$/, '') || '/'); }
      catch (_) { return String(raw || ''); }
    };
    try {
      const everything = sections.flatMap((section) => section.conversations || []);
      const flagged = DSX.project && typeof DSX.project.flagDuplicateConversationIds === 'function'
        ? DSX.project.flagDuplicateConversationIds(everything) : [];
      flagged.forEach((copy) => {
        if (copy && copy.duplicateWarning) {
          const info = { duplicateWarning: copy.duplicateWarning, duplicateOf: copy.duplicateOf };
          dupFlags.set(copy.url, info);
          dupFlags.set(normUrlKey(copy.url), info);
        }
      });
    } catch (_) { /* flags are advisory */ }
    const flagsFor = (item) => (item && item.duplicateWarning
      ? { duplicateWarning: item.duplicateWarning, duplicateOf: item.duplicateOf }
      : (item ? (dupFlags.get(item.url) || dupFlags.get(normUrlKey(item.url)) || null) : null));

    const renderOrder = () => {
      orderList.replaceChildren();
      ordered.forEach((url, index) => {
        const item = selected.get(url);
        if (!item) return;
        orderList.append(h('div', { class: 'item' },
          h('span', { class: 't', text: (index + 1) + '. ' + item.title }),
          h('button', { class: 'btn small', text: '↑', disabled: index === 0, onclick: () => {
            [ordered[index - 1], ordered[index]] = [ordered[index], ordered[index - 1]];
            renderOrder();
          } }),
          h('button', { class: 'btn small', text: '↓', disabled: index === ordered.length - 1, onclick: () => {
            [ordered[index + 1], ordered[index]] = [ordered[index], ordered[index + 1]];
            renderOrder();
          } })));
      });
      count();
    };

    const addConversation = (item, checked) => {
      if (checked && !selected.has(item.url)) { selected.set(item.url, Object.assign({}, item, flagsFor(item) || {})); ordered.push(item.url); }
      if (!checked && selected.has(item.url)) { selected.delete(item.url); ordered.splice(ordered.indexOf(item.url), 1); }
      count();
      renderOrder();
    };

    const renderConversationList = (section, folderFilter) => {
      activeSection = section;
      activeFolderFilter = folderFilter || null;
      conversationList.replaceChildren();
      const allItems = section.conversations || [];
      const folders = section.folders || [];
      const items = activeFolderFilter
        ? allItems.filter((c) =>
            (activeFolderFilter.projectSlug && c.projectSlug === activeFolderFilter.projectSlug) ||
            (c.projectTitle && c.projectTitle.toLowerCase() === activeFolderFilter.title.toLowerCase()))
        : allItems;

      if (folders.length) {
        const folderHeader = activeFolderFilter
          ? h('div', { class: 'bar' },
              h('span', { class: 'hint', text: 'Showing project: ' + activeFolderFilter.title }),
              h('button', { class: 'btn small', text: 'Show all projects', onclick: () => renderConversationList(section, null) }))
          : h('div', { class: 'hint', text: 'Projects — filter visible chats or click Open folder to load its full project page:' });
        conversationList.append(folderHeader);

        folders.forEach((folder) => {
          const matchingCount = allItems.filter((c) =>
            (folder.projectSlug && c.projectSlug === folder.projectSlug) ||
            (c.projectTitle && c.projectTitle.toLowerCase() === folder.title.toLowerCase())).length;
          const countHint = matchingCount ? ' (' + matchingCount + ' visible)' : '';
          conversationList.append(h('div', { class: 'item' },
            h('span', {
              class: 't',
              style: 'cursor:pointer;',
              text: '📁 ' + folder.title + countHint,
              onclick: () => renderConversationList(section, folder)
            }),
            matchingCount ? h('button', {
              class: 'btn small',
              text: 'Filter (' + matchingCount + ')',
              onclick: () => renderConversationList(section, folder)
            }) : null,
            h('button', { class: 'btn small', text: 'Open folder', onclick: async () => {
              if (!onOpenFolder) { UI.toast('Folder navigation is not available.', 3000); return; }
              try {
                close();
                const refreshed = await onOpenFolder(folder);
                if (Array.isArray(refreshed) && refreshed.length) {
                  UI.projectPicker(refreshed, onStart, onOpenFolder, accessReport);
                }
              } catch (e) { UI.toast('Could not open project folder: ' + e.message, 6000); }
            } })));
        });
      }

      if (!items.length && !folders.length) {
        conversationList.append(h('div', { class: 'empty', text: 'No conversation links detected in this section.' }));
      } else if (activeFolderFilter && !items.length) {
        conversationList.append(h('div', { class: 'empty', text: 'No sidebar chats currently expanded for "' + activeFolderFilter.title + '". Click "Open folder" to open the Project page and load all its conversations.' }));
      }

      items.forEach((item) => {
        const check = h('input', { type: 'checkbox', checked: selected.has(item.url) });
        check.addEventListener('change', () => addConversation(item, check.checked));
        const projBadge = (!activeFolderFilter && item.projectTitle) ? ('[' + item.projectTitle + '] ') : '';
        const dateBadge = item.createdAt ? ('Created: ' + String(item.createdAt).slice(0, 10)) : (selected.has(item.url) ? 'Selected' : '');
        const dup = flagsFor(item);
        conversationList.append(h('div', { class: 'item' },
          h('label', { class: 't' }, check, ' ', projBadge + item.title),
          dup ? h('span', { class: 'dup-badge', title: dup.duplicateWarning, text: '⚠ Duplicate ID — you decide which URL to keep' }) : null,
          h('span', { class: 'm', text: dateBadge })));
      });

      const selectAll = h('button', { class: 'btn small', text: 'Select all shown (' + items.length + ')', onclick: () => {
        items.forEach((item) => addConversation(item, true));
        renderConversationList(section, activeFolderFilter);
      } });
      const clear = h('button', { class: 'btn small', text: 'Clear shown', onclick: () => {
        items.forEach((item) => addConversation(item, false));
        renderConversationList(section, activeFolderFilter);
      } });
      body.querySelector('.section-actions')?.replaceChildren(selectAll, clear);
      renderOrder();
    };

    sections.forEach((section) => {
      const button = h('button', {
        class: 'btn',
        text: section.label + ' (' + ((section.conversations || []).length) + ' conversations' +
          ((section.folders || []).length ? ', ' + section.folders.length + ' projects' : '') + ')',
        onclick: () => renderConversationList(section, null)
      });
      sectionList.append(button);
    });

    const sortCreatedBtn = h('button', { class: 'btn small', text: 'Order selected by earliest created date', onclick: () => {
      if (ordered.length < 2) return;
      const sorted = DSX.project.order(ordered.map((u) => selected.get(u)), 'created_asc');
      ordered.splice(0, ordered.length, ...sorted.map((x) => x.url));
      renderOrder();
      UI.toast('Ordered items with known creation dates oldest-first (items without creation dates kept at end).');
    }});

    const reportBanner = accessReport && Array.isArray(accessReport.warnings)
      ? h('div', { class: 'warn', text: 'Access Discovery: ' + accessReport.accessibleProjectPageConversationCount + ' project-page chat(s), ' + accessReport.accessibleSidebarConversationCount + ' sidebar chat(s), ' + accessReport.visibleProjectFileCount + ' downloadable file(s). ' + accessReport.warnings[0] })
      : null;

    const dupCount = new Set(Array.from(dupFlags.keys()).map(normUrlKey)).size;
    const dupBanner = dupCount
      ? h('div', { class: 'warn', text: dupCount + ' listed URL(s) share a conversation ID with another URL (for example /chat/ and /share/). Nothing is unticked or removed; choose which URL(s) to export.' })
      : null;

    const startButton = h('button', { class: 'btn primary', text: 'Start collection', onclick: () => {
      const conversations = ordered.map((url, index) => Object.assign({}, selected.get(url), { exportOrder: index + 1 }));
      if (!conversations.length) { UI.toast('Select at least one conversation.', 3000); return; }
      close();
      onStart({ conversations, format: format.value || 'structured' });
    }});

    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'card' },
      h('header', {}, h('h2', { text: 'Choose sidebar section / project' }), h('button', { class: 'x', text: '×', onclick: close })),
      body,
      h('footer', {}, footerCount, h('button', { class: 'btn', text: 'Cancel', onclick: close }), startButton)));

    body.append(
      h('p', { class: 'hint', text: 'Pick a section (or filter by Project folder), tick conversations, and arrange your exact export order.' }),
      reportBanner,
      dupBanner,
      sectionList,
      h('div', { class: 'section-actions bar' }),
      h('h3', { text: 'Conversations in selected section' }),
      conversationList,
      h('div', { class: 'bar' }, h('h3', { text: 'Your export order', style: 'margin:0' }), h('span', { class: 'grow' }), sortCreatedBtn),
      orderList,
      format
    );
    UI.root.append(overlay);
    if (sections.length) renderConversationList(sections[0], null);
  };

  /* ---------- completed project collection ---------- */
  UI.projectResult = function (summary, onDownload, triageItems) {
    const items = Array.isArray(triageItems) ? triageItems : [];
    const included = new Set(items.map((it) => it.url));
    const close = () => overlay.remove();
    const body = h('div', { class: 'scroll' }, h('div', { class: 'hint', text: summary }));
    const statusEl = h('div', { class: 'hint' });
    const listHost = h('div', { class: 'sec' });
    const dlBtn = h('button', { class: 'btn primary', text: 'Download ZIP', onclick: () => { onDownload(items.length ? new Set(included) : null); close(); } });
    const renderTriage = () => {
      if (!items.length) return;
      const totalIron = items.reduce((n, it) => n + (it.personalKnowledgeCount || 0), 0);
      const excludedCount = items.length - included.size;
      statusEl.textContent = included.size + ' of ' + items.length + ' chat(s) in Project ZIP · ' + excludedCount + ' excluded · ' + totalIron + ' personal insights always preserved.';
      dlBtn.disabled = included.size === 0;
      listHost.replaceChildren(
        h('h3', { text: 'Optional Priority Triage (P1–P4) before ZIP download' }),
        h('div', { class: 'warn', text: 'Unticking P3–P4 chats removes them from conversations/ in the Project ZIP only. Personal Knowledge ("iron in the plastic") from ALL captured chats stays preserved in personal-knowledge-archive.json, and original remote chats are never deleted.' }),
        h('div', { class: 'bar' },
          h('button', { class: 'btn small', text: 'Include all chats', onclick: () => { items.forEach((it) => included.add(it.url)); renderTriage(); } }),
          h('button', { class: 'btn small', text: 'Exclude P3–P4 low-priority', onclick: () => {
            const core = items.filter((it) => it.priority === 'P1' || it.priority === 'P2');
            if (core.length) {
              included.clear();
              core.forEach((it) => included.add(it.url));
            } else {
              UI.toast('All captured chats are P3–P4; untick individually if you want to drop specific chats.');
            }
            renderTriage();
          }})
        )
      );
      items.forEach((it) => {
        const cb = h('input', { type: 'checkbox', checked: included.has(it.url), onchange: () => { if (cb.checked) included.add(it.url); else included.delete(it.url); renderTriage(); } });
        const ironTag = it.personalKnowledgeCount ? (' · ★ ' + it.personalKnowledgeCount + ' personal insight(s) preserved') : '';
        listHost.append(h('label', { class: 'item' }, cb, h('div', { class: 't', text: '#' + it.exportOrder + ' ' + it.title + ironTag }), h('div', { class: 'm', text: it.priority || 'P2' })));
      });
    };
    if (items.length) { body.append(listHost); renderTriage(); }
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'card' },
      h('header', {}, h('h2', { text: 'Project archive ready' }), h('button', { class: 'x', text: '×', onclick: close })),
      body,
      h('footer', {}, statusEl, h('button', { class: 'btn', text: 'Close', onclick: close }), dlBtn)));
    UI.root.append(overlay);
  };

  /* ---------- target picker ---------- */
  UI.startTarget = function (onPick) {
    UI.stopTarget();
    UI.panel.style.display = 'none';
    let current = null;
    let depthChain = [];
    let depthIdx = 0;
    const box = h('div', { class: 'hl' });
    const label = h('div', { class: 'hl-label' });
    const tip = h('div', { class: 'toast', text: 'Click the area to export. ↑/↓ widen or narrow, Esc cancels.' });
    UI.root.append(box, label, tip);

    const own = (t) => t === UI.host;
    const draw = (el) => {
      current = el;
      if (!el) { box.style.display = label.style.display = 'none'; return; }
      const r = el.getBoundingClientRect();
      Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      label.textContent = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '  ' + Math.round(r.width) + '×' + Math.round(r.height);
      Object.assign(label.style, { display: 'block', left: r.left + 'px', top: Math.max(0, r.top - 20) + 'px' });
    };
    const onMove = (e) => {
      if (own(e.target)) return;
      depthChain = [];
      for (let n = e.target; n && n !== document.documentElement; n = n.parentElement) depthChain.push(n);
      depthIdx = 0;
      draw(depthChain[0]);
    };
    const onClick = (e) => {
      if (own(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = current;
      UI.stopTarget();
      if (el) onPick(el);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { UI.stopTarget(); return; }
      if (e.key === 'ArrowUp' && depthChain.length) { depthIdx = Math.min(depthChain.length - 1, depthIdx + 1); draw(depthChain[depthIdx]); e.preventDefault(); }
      if (e.key === 'ArrowDown' && depthChain.length) { depthIdx = Math.max(0, depthIdx - 1); draw(depthChain[depthIdx]); e.preventDefault(); }
    };
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    UI._stopTarget = () => {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      box.remove(); label.remove(); tip.remove();
      UI.panel.style.display = '';
      UI._stopTarget = null;
    };
  };
  UI.stopTarget = function () { if (UI._stopTarget) UI._stopTarget(); };

  /* ---------- progress card ---------- */
  // options.onCancel (optional): async function that returns false when the cancel did not
  // go ahead (declined or failed). The card then shows a Cancel button that switches to a
  // disabled 'Cancelling…' state while the run stops, and is restored if the cancel did not happen.
  UI.progress = function (title, options) {
    const opts = options || {};
    const fill = h('i');
    const msg = h('div', { class: 'hint', text: 'Starting…' });
    let cancelling = false;
    let cancelButton = null;
    let ticker = null;
    const stopTicker = () => { if (ticker) { clearInterval(ticker); ticker = null; } };
    const parts = [
      h('header', {}, h('h2', { text: title })),
      h('div', { class: 'scroll' }, h('div', { class: 'progress' }, fill), msg)
    ];
    if (typeof opts.onCancel === 'function') {
      cancelButton = h('button', {
        class: 'btn', text: 'Cancel collection',
        onclick: async () => {
          if (cancelling) return;
          stopTicker();
          cancelling = true;
          cancelButton.disabled = true;
          cancelButton.textContent = 'Cancelling…';
          let proceeded = false;
          try { proceeded = (await opts.onCancel()) !== false; } catch (error) { proceeded = false; }
          if (proceeded) {
            msg.textContent = 'Cancelling… stopping after the current step. Nothing further will be saved.';
          } else {
            cancelling = false;
            cancelButton.disabled = false;
            cancelButton.textContent = 'Cancel collection';
          }
        }
      });
      parts.push(h('footer', {}, cancelButton));
    }
    const card = h('div', { class: 'card narrow' }, ...parts);
    const overlay = h('div', { class: 'overlay' }, card);
    UI.root.append(overlay);
    return {
      update(pct, text) {
        stopTicker();
        if (pct != null) fill.style.width = pct + '%';
        if (text && !cancelling) msg.textContent = text;
      },
      // Live Retry-After / backoff countdown; the next update(), Cancel, or close() stops it.
      countdown(ms, text) {
        stopTicker();
        const until = Date.now() + Math.max(0, Number(ms) || 0);
        const tick = () => {
          const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
          if (!cancelling) msg.textContent = String(text || 'Waiting') + ' (' + left + ' s)';
          if (left <= 0) stopTicker();
        };
        tick();
        ticker = setInterval(tick, 1000);
        if (ticker && typeof ticker.unref === 'function') ticker.unref();
      },
      close() { stopTicker(); overlay.remove(); }
    };
  };

  /* ---------- section browser ---------- */
  UI.browse = function (onPick) {
    const sections = DSX.scanner.listSections();
    const close = () => overlay.remove();
    const list = h('div', { class: 'list', style: 'max-height:50vh' },
      sections.length ? sections.map((s) => h('div', { class: 'item' },
        h('div', { class: 't', text: `${s.label}  (${s.length.toLocaleString()} chars)` }),
        h('button', { class: 'btn small', text: 'Use', onclick: () => { close(); onPick(s.el); } }),
        h('button', { class: 'btn small', text: 'Show', onmouseenter: () => { s.el.scrollIntoView({ block: 'center' }); } })
      )) : h('div', { class: 'empty', text: 'No large content areas found. Use "Target an area" instead.' }));
    const overlay = h('div', { class: 'overlay' },
      h('div', { class: 'card narrow' },
        h('header', {}, h('h2', { text: 'Page sections' }), h('button', { class: 'x', text: '×', onclick: close })),
        h('div', { class: 'scroll' }, list)));
    UI.root.append(overlay);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
