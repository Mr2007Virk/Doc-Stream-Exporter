/* The export dialog. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const UI = DSX.ui;
  const h = UI.h;

  UI.openExport = function (data) {
    UI.closeExport && UI.closeExport();
    const adapter = DSX.getAdapter();
    const segSel = new Set(data.segments.map((s) => s.id));
    const atts = data.attachments.slice();
    const attSel = new Set(atts.map((a, i) => i));
    let accounts = { google: [], github: [], config: { google: false, github: false }, partSize: 25000 };
    let running = false;

    /* ----- refs ----- */
    const el = {};
    const radio = (name, value, checked, onchange) =>
      h('input', { type: 'radio', name, value, checked, onchange });
    const field = (label, input) => h('label', { class: 'field' }, h('span', { text: label }), input);

    /* ----- content section ----- */
    el.segList = h('div', { class: 'list' });
    el.segAll = h('input', { type: 'checkbox', checked: true, onchange: () => {
      segSel.clear();
      if (el.segAll.checked) data.segments.forEach((s) => segSel.add(s.id));
      renderSegments();
    } });
    el.segStat = h('span', { class: 'hint' });
    const captureWarnings = data.capture && Array.isArray(data.capture.warnings) ? data.capture.warnings : [];
    el.captureNotice = captureWarnings.length
      ? h('div', { class: 'warn', text: 'Capture warning: ' + captureWarnings.join(' ') })
      : data.capture && data.capture.complete === true
        ? h('div', { class: 'hint', text: 'Capture reached the end of the available source.' })
        : h('div', { class: 'warn', text: 'Capture completeness has not been verified. Review the selected content before exporting.' });

    function renderSegments() {
      el.segList.textContent = '';
      data.segments.forEach((s) => {
        const cb = h('input', { type: 'checkbox', checked: segSel.has(s.id), onchange: () => {
          if (cb.checked) segSel.add(s.id); else segSel.delete(s.id);
          renderSegStat();
        } });
        el.segList.append(h('label', { class: 'item' }, cb,
          h('div', { class: 't', text: s.text.replace(/\s+/g, ' ').slice(0, 110) }),
          h('div', { class: 'm', text: s.text.length.toLocaleString() })));
      });
      if (!data.segments.length) el.segList.append(h('div', { class: 'empty', text: 'Nothing was captured from that area.' }));
      renderSegStat();
    }
    function renderSegStat() {
      const chars = data.segments.filter((s) => segSel.has(s.id)).reduce((n, s) => n + s.text.length, 0);
      el.segStat.textContent = `${segSel.size} of ${data.segments.length} selected · ${chars.toLocaleString()} characters`;
      el.segAll.checked = segSel.size === data.segments.length;
      renderSummary();
    }

    /* ----- attachments section ----- */
    el.attList = h('div', { class: 'list' });
    el.attAll = h('input', { type: 'checkbox', checked: true, onchange: () => {
      attSel.clear();
      if (el.attAll.checked) atts.forEach((a, i) => attSel.add(i));
      renderAtts();
    } });
    el.attStat = h('span', { class: 'hint' });
    el.attMsg = h('div', { class: 'hint' });

    function renderAtts() {
      el.attList.textContent = '';
      atts.forEach((a, i) => {
        const cb = h('input', { type: 'checkbox', checked: attSel.has(i), onchange: () => {
          if (cb.checked) attSel.add(i); else attSel.delete(i);
          renderAttStat();
        } });
        el.attList.append(h('label', { class: 'item' }, cb,
          h('div', { class: 't', title: a.name, text: a.name }),
          h('div', { class: 'm', text: `${a.source} · ${DSX.formatSize(a.size)}` })));
      });
      if (!atts.length) el.attList.append(h('div', { class: 'empty', text: 'No attached files found yet.' }));
      renderAttStat();
    }
    function renderAttStat() {
      el.attStat.textContent = `${attSel.size} of ${atts.length} files selected`;
      el.attAll.checked = atts.length > 0 && attSel.size === atts.length;
      const none = attSel.size === 0;
      el.embed.disabled = none;
      el.saveFiles.disabled = none;
      renderSummary();
    }
    function mergeAtts(found) {
      let added = 0;
      found.forEach((a) => {
        const dupe = atts.some((x) => (x.id && x.id === a.id) || (x.url && x.url === a.url));
        if (!dupe) { atts.push(a); attSel.add(atts.length - 1); added++; }
      });
      renderAtts();
      return added;
    }

    el.detect = adapter && adapter.fetchConversation
      ? h('button', { class: 'btn small', text: 'Find files via ' + adapter.label, onclick: async () => {
        el.detect.disabled = true;
        el.attMsg.textContent = 'Looking up files…';
        try {
          const r = await adapter.fetchConversation();
          el.attMsg.textContent = `Found ${r.attachments.length} file(s); ${mergeAtts(r.attachments)} new.`;
        } catch (e) { el.attMsg.textContent = 'Could not look up files: ' + e.message; }
        el.detect.disabled = false;
      } })
      : null;
    el.rescan = h('button', { class: 'btn small', text: 'Rescan visible page', onclick: () => {
      const n = mergeAtts(DSX.discoverDomAttachments(document.body));
      el.attMsg.textContent = n ? `Added ${n} file(s) found on the page.` : 'No new files found on the visible page.';
    } });

    /* ----- output section ----- */
    el.title = h('input', { type: 'text', value: data.title });
    el.layoutCombined = radio('layout', 'combined', true, syncLayout);
    el.layoutParts = radio('layout', 'parts', false, syncLayout);
    el.partSize = h('input', { type: 'number', min: '1000', step: '1000', value: '25000', disabled: true });
    el.embed = h('input', { type: 'checkbox', checked: false, onchange: renderSummary });
    el.saveFiles = h('input', { type: 'checkbox', checked: true, onchange: renderSummary });
    function syncLayout() { el.partSize.disabled = !el.layoutParts.checked; renderSummary(); }

    /* ----- destination section ----- */
    el.destLocal = radio('dest', 'local', true, syncDest);
    el.destGoogle = radio('dest', 'gdrive', false, syncDest);
    el.destGithub = radio('dest', 'github', false, syncDest);
    const destCard = (input, text) => h('label', {}, input, text);
    el.destCards = [destCard(el.destLocal, 'This computer'), destCard(el.destGoogle, 'Google Drive'), destCard(el.destGithub, 'GitHub')];

    el.gAccount = h('select');
    el.gFolder = h('input', { type: 'text', value: data.title });
    el.gVis = h('select', {}, h('option', { value: 'private', text: 'Private (only you)' }), h('option', { value: 'anyone', text: 'Anyone with the link can view' }));
    el.gMsg = h('div', { class: 'hint' });
    el.gPanel = h('div', { class: 'subpanel' },
      field('Google account', el.gAccount),
      h('div', { class: 'bar' },
        h('button', { class: 'btn small', text: 'Add / switch Google account', onclick: () => connect('google') }),
        el.gMsg),
      h('div', { class: 'grid2' }, field('Drive folder name', el.gFolder), field('Who can open it', el.gVis)),
      h('div', { class: 'hint', text: 'One combined document becomes a Google Doc. Split parts and attachments are uploaded as files in the same folder.' }));

    el.hAccount = h('select');
    el.hScope = h('select', {},
      h('option', { value: 'public_repo', text: 'Public repos only (public_repo — recommended)' }),
      h('option', { value: 'repo', text: 'Public & private repos (repo)' })
    );
    el.hMode = h('select', { onchange: syncGithub }, h('option', { value: 'new', text: 'Create a new repository' }), h('option', { value: 'existing', text: 'Use an existing repository' }));
    el.hRepo = h('input', { type: 'text', value: 'chat-archive' });
    el.hVis = h('select', {}, h('option', { value: 'private', text: 'Private' }), h('option', { value: 'public', text: 'Public' }));
    el.hBranch = h('input', { type: 'text', placeholder: 'default branch' });
    el.hPath = h('input', { type: 'text', placeholder: 'exports/ (optional folder)' });
    el.hMsg = h('div', { class: 'hint' });
    el.hCode = h('div');
    el.hRepoField = field('Repository name', el.hRepo);
    el.hVisField = field('Visibility', el.hVis);
    el.hPanel = h('div', { class: 'subpanel' },
      field('GitHub account', el.hAccount),
      field('OAuth permission scope (or connect a single-repo Fine-Grained PAT in Settings)', el.hScope),
      h('div', { class: 'bar' },
        h('button', { class: 'btn small', text: 'Connect GitHub account', onclick: () => connect('github') }),
        el.hMsg),
      el.hCode,
      h('div', { class: 'grid2' }, field('Repository', el.hMode), el.hRepoField),
      h('div', { class: 'grid2' }, el.hVisField, field('Branch', el.hBranch)),
      field('Folder inside the repo', el.hPath),
      h('div', { class: 'hint', text: 'Everything goes into a single commit. To use another GitHub account, switch accounts on github.com first, then connect.' }));

    function syncGithub() {
      const isNew = el.hMode.value === 'new';
      el.hRepo.placeholder = isNew ? 'chat-archive' : 'owner/name';
      if (isNew && el.hRepo.value.includes('/')) el.hRepo.value = 'chat-archive';
      el.hRepoField.firstChild.textContent = isNew ? 'Repository name' : 'Repository (owner/name)';
      el.hVisField.style.display = isNew ? '' : 'none';
    }
    function syncDest() {
      const d = destination();
      el.gPanel.style.display = d === 'gdrive' ? '' : 'none';
      el.hPanel.style.display = d === 'github' ? '' : 'none';
      el.destCards.forEach((c) => c.classList.toggle('on', c.firstChild.checked));
      renderSummary();
    }
    const destination = () => (el.destGoogle.checked ? 'gdrive' : el.destGithub.checked ? 'github' : 'local');

    function fillAccounts() {
      const fill = (sel, list, empty) => {
        const prev = sel.value;
        sel.textContent = '';
        if (!list.length) sel.append(h('option', { value: '', text: empty }));
        list.forEach((a) => sel.append(h('option', { value: a.id, text: a.label })));
        if (prev && list.some((a) => a.id === prev)) sel.value = prev;
      };
      fill(el.gAccount, accounts.google, 'No Google account connected');
      fill(el.hAccount, accounts.github, 'No GitHub account connected');
      if (!accounts.config.google) el.gMsg.textContent = 'Set your Google Client ID in Settings first.';
      if (accounts.config.githubScope) el.hScope.value = accounts.config.githubScope;
      if (!accounts.config.github) el.hMsg.textContent = 'Add a GitHub Client ID or single-repo Fine-Grained PAT in Settings first.';
    }

    async function connect(provider) {
      const cfgOk = provider === 'google' ? accounts.config.google : Boolean(accounts.config.githubClientId || accounts.config.github);
      const msg = provider === 'google' ? el.gMsg : el.hMsg;
      if (!cfgOk || (provider === 'github' && accounts.config.githubClientId === false)) { DSX.exporter.openSettings(); return; }
      msg.textContent = provider === 'google' ? 'Waiting for Google sign-in…' : 'Contacting GitHub…';
      try {
        const connectOpts = provider === 'github' ? { scope: el.hScope.value } : undefined;
        const acc = await DSX.exporter.connect(provider, (c) => {
          el.hCode.textContent = '';
          el.hCode.append(
            h('div', { class: 'hint', text: 'On GitHub, enter this code to authorize:' }),
            h('div', { class: 'code', text: c.user_code }),
            h('a', { class: 'link', href: c.verification_uri, target: '_blank', rel: 'noopener', text: 'Open ' + c.verification_uri }));
          msg.textContent = 'Waiting for you to authorize…';
        }, connectOpts);
        el.hCode.textContent = '';
        msg.textContent = 'Connected: ' + acc.label;
        accounts = await DSX.exporter.accounts();
        fillAccounts();
        (provider === 'google' ? el.gAccount : el.hAccount).value = acc.id;
      } catch (e) { el.hCode.textContent = ''; msg.textContent = e.message; }
    }

    /* ----- progress / result area ----- */
    el.fill = h('i');
    el.log = h('div', { class: 'log' });
    el.result = h('div');
    el.runArea = h('div', { class: 'sec', style: 'display:none' },
      h('h3', { text: 'Progress' }), h('div', { class: 'progress' }, el.fill), el.log, el.result);

    /* ----- footer ----- */
    el.sum = h('div', { class: 'sum' });
    el.curate = (DSX.archive && typeof DSX.archive.openCuration === 'function')
      ? h('button', { class: 'btn small', text: 'Curate & Import…', onclick: () => {
          DSX.archive.openCuration([{
            title: el.title.value.trim() || data.title || 'Conversation',
            url: data.sourceUrl || 'dsx://current-conversation',
            segments: data.segments.filter((s) => segSel.has(s.id))
          }], { title: el.title.value.trim() || data.title });
        } })
      : null;
    el.export = h('button', { class: 'btn primary', text: 'Export', onclick: start });
    el.cancel = h('button', { class: 'btn', text: 'Close', onclick: () => UI.closeExport() });

    function renderSummary() {
      if (!el.sum) return;
      const d = destination();
      const chunks = el.layoutParts.checked ? 'split into parts' : 'one document';
      const files = attSel.size ? ` + ${attSel.size} file(s)` : '';
      el.sum.textContent = `${segSel.size} sections, ${chunks}${files} → ${d === 'local' ? 'download' : d === 'gdrive' ? 'Google Drive' : 'GitHub'}`;
    }

    /* ----- run ----- */
    function log(line) { el.log.append(document.createTextNode(line + '\n')); el.log.scrollTop = el.log.scrollHeight; }
    function lock(on) {
      el.card.querySelectorAll('input, select, button').forEach((n) => { if (n !== el.cancel) n.disabled = on; });
      if (!on) { renderAttStat(); syncLayout(); }
    }

    async function start() {
      if (running) return;
      const d = destination();
      const segments = data.segments.filter((s) => segSel.has(s.id));
      if (!segments.length && !attSel.size) { UI.toast('Select at least one section or file.'); return; }
      const opts = {
        title: el.title.value.trim() || data.title,
        sourceUrl: data.sourceUrl,
        segments,
        attachments: atts.filter((a, i) => attSel.has(i)),
        layout: el.layoutParts.checked ? 'parts' : 'combined',
        partSize: Math.max(1000, parseInt(el.partSize.value, 10) || 25000),
        embed: el.embed.checked && attSel.size > 0,
        saveFiles: el.saveFiles.checked && attSel.size > 0,
        destination: d,
        google: { account: el.gAccount.value, folderName: el.gFolder.value.trim() || el.title.value.trim(), visibility: el.gVis.value },
        github: { account: el.hAccount.value, mode: el.hMode.value, repo: el.hRepo.value.trim(), visibility: el.hVis.value, branch: el.hBranch.value.trim(), path: el.hPath.value.trim(), message: '' }
      };
      if (d === 'gdrive' && !opts.google.account) { UI.toast('Connect a Google account first.'); return; }
      if (d === 'github') {
        if (!opts.github.account) { UI.toast('Connect a GitHub account first.'); return; }
        if (!opts.github.repo) { UI.toast('Enter a repository.'); return; }
        if (opts.github.mode === 'new' && opts.github.visibility === 'public' &&
          !confirm('This will publish your conversation in a PUBLIC repository that anyone can read. Continue?')) return;
      }
      if (d === 'gdrive' && opts.google.visibility === 'anyone' &&
        !confirm('Anyone with the link will be able to open this export. Continue?')) return;

      running = true;
      lock(true);
      el.runArea.style.display = '';
      el.result.textContent = '';
      el.log.textContent = '';
      el.fill.style.width = '0';
      el.runArea.scrollIntoView({ block: 'nearest' });
      try {
        const res = await DSX.exporter.run(opts, {
          progress: (pct, msg) => { el.fill.style.width = pct + '%'; if (msg) log(msg); },
          log
        });
        el.fill.style.width = '100%';
        el.result.append(h('div', { class: 'ok', text: res.message || 'Done.' }),
          (res.links || []).map((l) => h('a', { class: 'link', href: l.url, target: '_blank', rel: 'noopener', text: l.label })));
      } catch (e) {
        el.result.append(h('div', { class: 'err', text: 'Export failed: ' + e.message }));
      }
      running = false;
      lock(false);
    }

    /* ----- assemble ----- */
    el.card = h('div', { class: 'card', role: 'dialog', 'aria-label': 'Export' },
      h('header', {}, h('h2', { text: 'Export conversation' }), h('button', { class: 'x', title: 'Close', text: '×', onclick: () => UI.closeExport() })),
      h('div', { class: 'scroll' },
        h('div', { class: 'sec' }, h('h3', { text: 'Content' }),
          el.captureNotice,
          h('div', { class: 'bar' }, h('label', { class: 'row' }, el.segAll, 'All sections'), el.segStat), el.segList),
        h('div', { class: 'sec' }, h('h3', { text: 'Attached files' }),
          h('div', { class: 'bar' }, h('label', { class: 'row' }, el.attAll, 'All files'), el.attStat, h('span', { class: 'grow' }), el.detect, el.rescan),
          el.attMsg, el.attList),
        h('div', { class: 'sec' }, h('h3', { text: 'Output' }),
          field('Document title', el.title),
          h('label', { class: 'row' }, el.layoutCombined, 'One combined document'),
          h('label', { class: 'row' }, el.layoutParts, 'Split into parts of ', el.partSize, ' characters'),
          h('label', { class: 'row' }, el.embed, 'Write readable text of attached files into the document'),
          h('label', { class: 'row' }, el.saveFiles, 'Also save the attached files themselves')),
        h('div', { class: 'sec' }, h('h3', { text: 'Save to' }),
          h('div', { class: 'dest' }, el.destCards), el.gPanel, el.hPanel,
          h('div', { class: 'hint', text: 'Local downloads are a single .txt, or a single .zip when files are included.' })),
        el.runArea),
      h('footer', {}, el.sum, el.curate, el.cancel, el.export));

    const overlay = h('div', { class: 'overlay' }, el.card);
    UI.root.append(overlay);
    UI.closeExport = () => { overlay.remove(); UI.closeExport = null; };

    renderSegments();
    renderAtts();
    syncDest();
    syncGithub();
    syncLayout();
    renderSummary();
    DSX.exporter.accounts().then((a) => {
      accounts = a;
      el.partSize.value = a.partSize || 25000;
      fillAccounts();
    }).catch(() => fillAccounts());
    fillAccounts();
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
