/* Review and export the locally generated archive analysis. */
(function (g) {
  'use strict';
  const DSX = g.DSX;
  const UI = DSX.ui;
  const h = UI.h;

  DSX.archive.openReview = function (result) {
    const chosen = new Set(result.projectArchive.items.map((x) => 'p:' + x.sectionRef));
    const knowledgeChosen = new Set(result.personalKnowledgeArchive.items.map((x, i) => 'k:' + i));
    const body = h('div', { class: 'scroll' });
    const status = h('div', { class: 'hint' });
    const makeGroup = (heading, items, selected, keyFn, labelFn) => {
      const group = h('div', { class: 'sec' }, h('h3', { text: heading }));
      if (!items.length) group.append(h('div', { class: 'empty', text: 'No candidates found.' }));
      items.forEach((item, index) => {
        const key = keyFn(item, index);
        const cb = h('input', { type: 'checkbox', checked: selected.has(key), onchange: () => {
          if (cb.checked) selected.add(key); else selected.delete(key);
          updateStatus();
        }});
        group.append(h('label', { class: 'item' }, cb,
          h('div', { class: 't', text: labelFn(item) }),
          h('div', { class: 'm', text: item.priority || item.type || '' })));
      });
      return group;
    };
    const projectGroup = makeGroup('Project archive · priority review', result.projectArchive.items, chosen,
      (x) => 'p:' + x.sectionRef,
      (x) => x.evidence + ' — ' + x.reason + ' Heuristic score: ' + x.heuristicScore);
    const knowledgeGroup = makeGroup('Personal knowledge · review candidates', result.personalKnowledgeArchive.items, knowledgeChosen,
      (_, i) => 'k:' + i,
      (x) => x.statement + ' (from section ' + x.sectionRef + ')');
    const updateStatus = () => {
      status.textContent = chosen.size + ' project sections and ' + knowledgeChosen.size + ' personal-knowledge candidates selected.';
    };
    updateStatus();
    body.append(h('div', { class: 'warn', text: 'These are heuristic suggestions, not verified facts. Review each item. Nothing is deleted or uploaded.' }));
    const captureWarnings = result.metadata && result.metadata.capture && result.metadata.capture.warnings;
    if (Array.isArray(captureWarnings) && captureWarnings.length) {
      body.append(h('div', { class: 'warn', text: 'Capture warnings: ' + captureWarnings.join(' ') }));
    }
    body.append(projectGroup, knowledgeGroup);
    const exportBtn = h('button', { class: 'btn primary', text: 'Download reviewed archive', onclick: () => {
      const output = JSON.parse(JSON.stringify(result));
      output.projectArchive.items = output.projectArchive.items.filter((x) => chosen.has('p:' + x.sectionRef));
      output.personalKnowledgeArchive.items = output.personalKnowledgeArchive.items.filter((x, i) => knowledgeChosen.has('k:' + i));
      output.review = { reviewed: true, exportedAt: new Date().toISOString(), automaticDeletion: false, sourceOrderPreserved: true };
      const blob = new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: (DSX.sanitizeFilename(result.metadata.title, 'conversation') + '-archive.json') });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      UI.toast('Reviewed archive downloaded.');
    }});
    const close = () => overlay.remove();
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'card' },
      h('header', {}, h('h2', { text: 'Review archive analysis' }), h('button', { class: 'x', text: '×', onclick: close })),
      body,
      h('footer', {}, status, h('button', { class: 'btn', text: 'Close', onclick: close }), exportBtn)));
    UI.root.append(overlay);
  };
})(globalThis);
