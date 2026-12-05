/* Review, filter (All / P1-P2 / P3-P4), set safe dispositions (Include / Archive / Exclude — never auto-delete),
 * and independently export the Project Archive and Personal Knowledge Archive. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const UI = DSX.ui;
  const h = UI.h;

  function downloadJson(filename, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  DSX.archive.openReview = function (result) {
    const dispositions = new Map(result.projectArchive.items.map((x) => ['p:' + x.sectionRef, 'include']));
    const knowledgeChosen = new Set(result.personalKnowledgeArchive.items.map((_, i) => 'k:' + i));
    let priorityFilter = 'ALL';

    const body = h('div', { class: 'scroll' });
    const status = h('div', { class: 'hint' });
    const projectListHost = h('div', { class: 'sec' });
    const knowledgeListHost = h('div', { class: 'sec' });
    const ironRefs = new Set(result.personalKnowledgeArchive.items.map((k) => String(k.sectionRef)));

    const updateStatus = () => {
      let inc = 0, arc = 0, exc = 0;
      dispositions.forEach((v) => {
        if (v === 'include') inc++;
        else if (v === 'archive') arc++;
        else exc++;
      });
      status.textContent = inc + ' included · ' + arc + ' archived · ' + exc + ' excluded | ' +
        knowledgeChosen.size + ' personal-knowledge items preserved.';
    };

    const renderProjectItems = () => {
      projectListHost.replaceChildren(h('h3', { text: 'Project archive · P1–P4 priority review' }));
      const filterBar = h('div', { class: 'bar' },
        ['ALL', 'P1-P2', 'P3-P4', 'HAS-IRON'].map((mode) => h('button', {
          class: 'btn small' + (priorityFilter === mode ? ' primary' : ''),
          text: mode === 'ALL' ? 'All (' + result.projectArchive.items.length + ')'
            : mode === 'P1-P2' ? 'P1–P2 Core'
            : mode === 'P3-P4' ? 'P3–P4 Low-priority review'
            : 'Contains Personal Knowledge',
          onclick: () => { priorityFilter = mode; renderProjectItems(); }
        }))
      );
      projectListHost.append(filterBar);
      const bulkBar = h('div', { class: 'bar' },
        h('button', { class: 'btn small', text: 'Exclude all P3–P4', onclick: () => {
          result.projectArchive.items.forEach((it) => {
            if (it.priority === 'P3' || it.priority === 'P4') dispositions.set('p:' + it.sectionRef, 'exclude');
          });
          renderProjectItems();
          updateStatus();
          UI.toast('P3–P4 sections excluded from Project export. Personal Knowledge remains preserved.');
        }}),
        h('button', { class: 'btn small', text: 'Include all', onclick: () => {
          result.projectArchive.items.forEach((it) => dispositions.set('p:' + it.sectionRef, 'include'));
          renderProjectItems();
          updateStatus();
        }})
      );
      projectListHost.append(bulkBar);

      const filtered = result.projectArchive.items.filter((item) => {
        if (priorityFilter === 'P1-P2') return item.priority === 'P1' || item.priority === 'P2';
        if (priorityFilter === 'P3-P4') return item.priority === 'P3' || item.priority === 'P4';
        if (priorityFilter === 'HAS-IRON') return ironRefs.has(String(item.sectionRef));
        return true;
      });

      if (!filtered.length) {
        projectListHost.append(h('div', { class: 'empty', text: 'No sections match this filter.' }));
        return;
      }

      filtered.forEach((item) => {
        const key = 'p:' + item.sectionRef;
        const disp = h('select', { style: 'width:auto;padding:3px 6px;font-size:11px;', onchange: () => {
          dispositions.set(key, disp.value);
          updateStatus();
        } },
          h('option', { value: 'include', text: 'Include' }),
          h('option', { value: 'archive', text: 'Archive separately' }),
          h('option', { value: 'exclude', text: 'Exclude from export' })
        );
        disp.value = dispositions.get(key) || 'include';
        const ironTag = ironRefs.has(String(item.sectionRef)) ? ' [★ Personal insight extracted]' : '';
        projectListHost.append(h('div', { class: 'item' },
          disp,
          h('div', { class: 't', text: item.evidence + ' — ' + item.reason + ' (Heuristic score: ' + item.heuristicScore + ', uncertainty: ' + (item.uncertainty || 'medium') + ')' + ironTag }),
          h('div', { class: 'm', text: item.priority })));
      });
    };

    const renderKnowledgeItems = () => {
      knowledgeListHost.replaceChildren(h('h3', { text: 'Personal Knowledge Archive · "Iron in the plastic" (preserved independently)' }));
      if (!result.personalKnowledgeArchive.items.length) {
        knowledgeListHost.append(h('div', { class: 'empty', text: 'No personal-knowledge candidates detected in user turns.' }));
        return;
      }
      result.personalKnowledgeArchive.items.forEach((item, index) => {
        const key = 'k:' + index;
        const cb = h('input', { type: 'checkbox', checked: knowledgeChosen.has(key), onchange: () => {
          if (cb.checked) knowledgeChosen.add(key); else knowledgeChosen.delete(key);
          updateStatus();
        }});
        knowledgeListHost.append(h('label', { class: 'item' }, cb,
          h('div', { class: 't', text: item.statement + ' (section ' + item.sectionRef + ', chat priority ' + (item.projectSectionPriority || 'n/a') + ')' }),
          h('div', { class: 'm', text: item.type })));
      });
    };

    renderProjectItems();
    renderKnowledgeItems();
    updateStatus();

    body.append(h('div', { class: 'warn', text: 'Transparent heuristic rules (not semantic AI). Excluding an item omits it from the exported JSON only — original conversations on ChatGPT/Gemini are NEVER deleted automatically.' }));
    const captureWarnings = result.metadata && result.metadata.capture && result.metadata.capture.warnings;
    if (Array.isArray(captureWarnings) && captureWarnings.length) {
      body.append(h('div', { class: 'warn', text: 'Capture warnings: ' + captureWarnings.join(' ') }));
    }
    body.append(projectListHost, knowledgeListHost);

    const baseSafe = DSX.sanitizeFilename(result.metadata.title, 'conversation');
    const buildReviewed = () => {
      const copy = JSON.parse(JSON.stringify(result));
      copy.projectArchive.items = copy.projectArchive.items
        .map((x) => Object.assign({}, x, { disposition: dispositions.get('p:' + x.sectionRef) || 'include' }))
        .filter((x) => x.disposition !== 'exclude');
      copy.personalKnowledgeArchive.items = copy.personalKnowledgeArchive.items.filter((_, i) => knowledgeChosen.has('k:' + i));
      copy.review = { reviewed: true, exportedAt: new Date().toISOString(), automaticDeletion: false, sourceOrderPreserved: true };
      return copy;
    };

    const exportProjectOnlyBtn = h('button', { class: 'btn small', text: 'Export Project Archive', onclick: () => {
      const full = buildReviewed();
      downloadJson(baseSafe + '-project-archive.json', {
        schemaVersion: 1, metadata: full.metadata, conversationSummary: full.conversationSummary,
        projectArchive: full.projectArchive, review: full.review
      });
      UI.toast('Project Archive downloaded.');
    }});

    const exportPersonalOnlyBtn = h('button', { class: 'btn small', text: 'Export Personal Knowledge', onclick: () => {
      const full = buildReviewed();
      downloadJson(baseSafe + '-personal-knowledge.json', {
        schemaVersion: 1, metadata: { title: full.metadata.title, sourceUrl: full.metadata.sourceUrl, capturedAt: full.metadata.capturedAt },
        personalKnowledgeArchive: full.personalKnowledgeArchive, review: full.review
      });
      UI.toast('Personal Knowledge Archive downloaded.');
    }});

    const exportBothBtn = h('button', { class: 'btn primary', text: 'Download reviewed archive', onclick: () => {
      downloadJson(baseSafe + '-archive.json', buildReviewed());
      UI.toast('Reviewed archive downloaded.');
    }});

    const close = () => overlay.remove();
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'card' },
      h('header', {}, h('h2', { text: 'Review archive analysis' }), h('button', { class: 'x', text: '×', onclick: close })),
      body,
      h('footer', {}, status, exportProjectOnlyBtn, exportPersonalOnlyBtn, h('button', { class: 'btn', text: 'Close', onclick: close }), exportBothBtn)));
    UI.root.append(overlay);
  };
})(globalThis);
