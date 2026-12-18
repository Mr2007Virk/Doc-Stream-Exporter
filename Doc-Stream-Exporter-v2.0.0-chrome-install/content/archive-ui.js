/* Review, filter (All / P1-P2 / P3-P4), pre-export ChatCurate studio, local file import,
 * per-run AI consent notice, and safe dispositions (Include / Archive / Exclude — zero delete buttons). */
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

  function saveBlobLocal(filename, bytes, mime) {
    const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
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

    const openCurateBtn = (DSX.curate && typeof DSX.curate.bundle === 'function')
      ? h('button', { class: 'btn small', text: 'Curate & Import…', onclick: () => {
          DSX.archive.openCuration([{
            title: result.metadata.title,
            url: result.metadata.sourceUrl || 'dsx://archive-review',
            segments: result.projectArchive.items.map((it) => ({ id: it.sectionRef, order: it.order, role: it.speaker, date: it.date, text: it.evidence }))
          }], { title: result.metadata.title });
        } })
      : null;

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
      h('footer', {}, status, openCurateBtn, exportProjectOnlyBtn, exportPersonalOnlyBtn, h('button', { class: 'btn', text: 'Close', onclick: close }), exportBothBtn)));
    UI.root.append(overlay);
  };

  // Explicit per-run AI consent notice shown EVERY time dsx:ai-index is triggered.
  DSX.archive.promptAiConsent = function (itemCount, onConfirm) {
    const close = () => modal.remove();
    const modal = h('div', { class: 'overlay', 'data-testid': 'dsx-ai-consent-modal' },
      h('div', { class: 'card narrow', role: 'dialog', 'aria-label': 'AI Indexing Consent' },
        h('header', {}, h('h2', { text: 'Per-Run AI Indexing Notice' }), h('button', { class: 'x', text: '×', onclick: close })),
        h('div', { class: 'scroll' },
          h('div', { class: 'warn', text: 'Explicit Per-Run Consent Required: Running AI link classification sends ' + itemCount + ' canonical link URL(s) and short context snippets to Google (generativelanguage.googleapis.com) using your session-only Gemini API key.' }),
          h('p', { class: 'hint', text: 'Your API key lives exclusively in chrome.storage.session (inaccessible to page scripts and never persisted to local/sync storage by default). Original conversations are never modified or deleted.' })
        ),
        h('footer', {},
          h('button', { class: 'btn', text: 'Cancel', onclick: close }),
          h('button', { class: 'btn primary', text: 'I Understand — Send Snippets for This Run', onclick: () => {
            close();
            if (typeof onConfirm === 'function') onConfirm();
          } })
        )
      )
    );
    UI.root.append(modal);
    return modal;
  };

  DSX.archive.openCuration = function (initialConversations, opts) {
    const options = opts || {};
    const C = DSX.curate;
    if (!C) {
      UI.toast('ChatCurate engine (content/curate.js) is not loaded.', 5000);
      return null;
    }

    let conversations = (Array.isArray(initialConversations) ? initialConversations : (initialConversations ? [initialConversations] : [])).slice();
    let bundleMode = 'adaptive';
    let keywordText = '';
    let matchMode = 'any';
    let contextWindow = 0;
    let activeTab = 'bundles';
    let exportFormat = 'md';

    let bundles = C.bundle(conversations, { mode: bundleMode });
    let links = C.extractLinks(conversations);

    const close = () => overlay.remove();
    const counterBanner = h('div', { class: 'hint', 'data-testid': 'curation-counters' });
    const listHost = h('div', { class: 'sec' });

    const refreshCounters = () => {
      const targetList = activeTab === 'bundles' ? bundles : links;
      const cts = C.counts(targetList);
      counterBanner.textContent =
        (activeTab === 'bundles' ? 'Bundles' : 'Canonical Links') + ': ' +
        cts.include + ' include + ' + cts.archive + ' archive + ' + cts.exclude + ' exclude = ' + cts.total + ' total';
    };

    const rebuildFromConversations = () => {
      bundles = C.bundle(conversations, { mode: bundleMode });
      links = C.extractLinks(conversations);
      renderList();
    };

    const fileInput = h('input', {
      type: 'file',
      accept: '.txt,.json,text/plain,application/json',
      style: 'display:none',
      onchange: async () => {
        const files = Array.from(fileInput.files || []);
        if (!files.length || !DSX.importers) return;
        let importedCount = 0;
        for (const f of files) {
          try {
            const rawText = typeof f.text === 'function' ? await f.text() : '';
            const fmt = DSX.importers.detectFormat(f.name, rawText.slice(0, 2000));
            if (fmt === 'whatsapp') {
              conversations.push(DSX.importers.parseWhatsApp(rawText, { fileName: f.name }));
              importedCount += 1;
            } else if (fmt === 'claude-export') {
              const parsedList = DSX.importers.parseClaudeExport(rawText, { fileName: f.name });
              conversations.push(...parsedList);
              importedCount += parsedList.length;
            } else {
              UI.toast('Unrecognized format for ' + f.name + ' (expected WhatsApp .txt or Claude .json).', 5000);
            }
          } catch (err) {
            UI.toast('Import failed for ' + f.name + ': ' + (err.message || String(err)), 6000);
          }
        }
        fileInput.value = '';
        if (importedCount > 0) {
          rebuildFromConversations();
          UI.toast('Imported ' + importedCount + ' conversation(s) locally into curation studio.');
        }
      }
    });

    const kwInput = h('input', {
      type: 'text',
      placeholder: 'Filter keywords (comma-separated)…',
      oninput: () => { keywordText = kwInput.value; renderList(); }
    });

    const contextSelect = h('select', {
      'aria-label': 'Sieve context window',
      style: 'width:auto',
      onchange: () => {
        contextWindow = contextSelect.value === 'bundle' ? 'bundle' : Number(contextSelect.value);
        renderList();
      }
    },
      h('option', { value: '0', text: 'Context: 0 (exact match)' }),
      h('option', { value: '1', text: 'Context: ±1 message' }),
      h('option', { value: '2', text: 'Context: ±2 messages' }),
      h('option', { value: 'bundle', text: 'Context: Entire bundle' })
    );

    const matchSelect = h('select', {
      'aria-label': 'Keyword match mode',
      style: 'width:auto',
      onchange: () => { matchMode = matchSelect.value; renderList(); }
    },
      h('option', { value: 'any', text: 'Match: Any keyword' }),
      h('option', { value: 'all', text: 'Match: All keywords' })
    );

    const modeSelect = h('select', {
      'aria-label': 'Bundling mode',
      style: 'width:auto',
      onchange: () => { bundleMode = modeSelect.value; bundles = C.bundle(conversations, { mode: bundleMode }); renderList(); }
    },
      h('option', { value: 'adaptive', text: 'Bundle: Adaptive (2h / 30 msgs)' }),
      h('option', { value: 'time', text: 'Bundle: Time gap only' }),
      h('option', { value: 'size', text: 'Bundle: Size only' })
    );

    const formatSelect = h('select', {
      'aria-label': 'Curated output format',
      style: 'width:auto',
      onchange: () => { exportFormat = formatSelect.value; }
    },
      h('option', { value: 'md', text: 'Format: Markdown (.md)' }),
      h('option', { value: 'txt', text: 'Format: Plain Text (.txt)' }),
      h('option', { value: 'json', text: 'Format: Structured JSON (.json)' })
    );

    const renderList = () => {
      listHost.replaceChildren();
      refreshCounters();

      if (activeTab === 'bundles') {
        const sieved = C.sieve(bundles, conversations, {
          keywords: keywordText,
          match: matchMode,
          context: contextWindow
        });
        if (!sieved.bundles.length) {
          listHost.append(h('div', { class: 'empty', text: 'No message bundles match the current sieve.' }));
          return;
        }
        sieved.bundles.forEach((sb) => {
          const orig = bundles.find((b) => b.id === sb.id) || sb;
          const dispSelect = h('select', {
            style: 'width:auto;padding:3px 6px;font-size:11px;',
            onchange: () => {
              bundles = C.applyLabels(bundles, { ids: [orig.id], disposition: dispSelect.value });
              renderList();
            }
          },
            h('option', { value: 'include', text: 'Include' }),
            h('option', { value: 'archive', text: 'Archive' }),
            h('option', { value: 'exclude', text: 'Exclude' })
          );
          dispSelect.value = orig.disposition || 'include';

          const quickLabelSelect = h('select', {
            style: 'width:auto;padding:3px 6px;font-size:11px;',
            onchange: () => {
              if (!quickLabelSelect.value) return;
              bundles = C.applyLabels(bundles, { ids: [orig.id], label: quickLabelSelect.value });
              quickLabelSelect.value = '';
              renderList();
            }
          },
            h('option', { value: '', text: '+ Label' }),
            ...C.DEFAULTS.quickLabels.map((lbl) => h('option', { value: lbl, text: lbl }))
          );

          const noCommentBtn = h('button', {
            class: 'btn small',
            text: 'No Comment',
            title: 'Fast-track: stamp "No Comment" and move to Archive',
            onclick: () => {
              bundles = C.applyLabels(bundles, { ids: [orig.id], noComment: true, disposition: 'archive' });
              renderList();
            }
          });

          const tagsText = (orig.labels && orig.labels.length) ? (' [' + orig.labels.join(', ') + '] ') : '';
          const winCount = Array.isArray(sb.windowMessages) ? sb.windowMessages.length : orig.messageCount;
          listHost.append(h('div', { class: 'item' },
            dispSelect,
            h('div', {
              class: 't',
              text: tagsText + orig.conversationTitle + ' (' + winCount + '/' + orig.messageCount + ' msgs): ' + orig.preview
            }),
            quickLabelSelect,
            noCommentBtn
          ));
        });
      } else {
        const kwList = keywordText.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
        const visibleLinks = kwList.length
          ? links.filter((l) => {
              const hay = (l.canonicalUrl + ' ' + (l.titles || []).join(' ') + ' ' + (l.aiCategory || '')).toLowerCase();
              return matchMode === 'all' ? kwList.every((k) => hay.includes(k)) : kwList.some((k) => hay.includes(k));
            })
          : links;

        if (!visibleLinks.length) {
          listHost.append(h('div', { class: 'empty', text: 'No canonical links match the current filter.' }));
          return;
        }
        visibleLinks.forEach((lnk) => {
          const dispSelect = h('select', {
            style: 'width:auto;padding:3px 6px;font-size:11px;',
            onchange: () => {
              links = C.applyLabels(links, { ids: [lnk.id], disposition: dispSelect.value });
              renderList();
            }
          },
            h('option', { value: 'include', text: 'Include' }),
            h('option', { value: 'archive', text: 'Archive' }),
            h('option', { value: 'exclude', text: 'Exclude' })
          );
          dispSelect.value = lnk.disposition || 'include';

          const noCommentBtn = h('button', {
            class: 'btn small',
            text: 'No Comment',
            onclick: () => {
              links = C.applyLabels(links, { ids: [lnk.id], noComment: true, disposition: 'archive' });
              renderList();
            }
          });

          const tagsText = (lnk.labels && lnk.labels.length) ? (' [' + lnk.labels.join(', ') + '] ') : '';
          const aiText = lnk.aiCategory ? (' · AI: ' + lnk.aiCategory) : '';
          listHost.append(h('div', { class: 'item' },
            dispSelect,
            h('div', { class: 't', text: tagsText + lnk.canonicalUrl + ' (' + lnk.sources.length + ' msg refs)' + aiText }),
            noCommentBtn
          ));
        });
      }
    };

    const tabBar = h('div', { class: 'bar' },
      h('button', { class: 'btn small primary', text: 'Bundles View', onclick: (e) => {
        activeTab = 'bundles';
        tabBar.querySelectorAll('button').forEach((b) => b.classList.remove('primary'));
        e.currentTarget.classList.add('primary');
        renderList();
      } }),
      h('button', { class: 'btn small', text: 'Canonical Links Sieve', onclick: (e) => {
        activeTab = 'links';
        tabBar.querySelectorAll('button').forEach((b) => b.classList.remove('primary'));
        e.currentTarget.classList.add('primary');
        renderList();
      } }),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn small', text: 'Import WhatsApp .txt / Claude .json…', onclick: () => fileInput.click() }),
      fileInput,
      h('button', { class: 'btn small', text: 'AI Classify Links…', onclick: () => {
        if (!links.length) { UI.toast('No links to classify.'); return; }
        DSX.archive.promptAiConsent(links.length, async () => {
          try {
            const rpcFn = options.rpc || DSX.rpc;
            const res = await C.ai.classify(links, {
              ai: { enabled: true },
              consentAccepted: true,
              rpc: rpcFn
            });
            links = res.links;
            activeTab = 'links';
            renderList();
            UI.toast('AI link classification complete (' + res.results.length + ' categorized).');
          } catch (err) {
            UI.toast('AI classification failed: ' + (err.message || String(err)), 6500);
          }
        });
      } })
    );

    const batchBar = h('div', { class: 'bar' },
      modeSelect,
      matchSelect,
      contextSelect,
      h('button', { class: 'btn small', text: 'Include All', onclick: () => {
        if (activeTab === 'bundles') bundles = C.batch(bundles, 'include_all');
        else links = C.batch(links, 'include_all');
        renderList();
      } }),
      h('button', { class: 'btn small', text: 'Archive All', onclick: () => {
        if (activeTab === 'bundles') bundles = C.batch(bundles, 'archive_all');
        else links = C.batch(links, 'archive_all');
        renderList();
      } }),
      h('button', { class: 'btn small', text: 'Exclude All', onclick: () => {
        if (activeTab === 'bundles') bundles = C.batch(bundles, 'exclude_all');
        else links = C.batch(links, 'exclude_all');
        renderList();
      } }),
      h('button', { class: 'btn small', text: 'Invert Selection', onclick: () => {
        if (activeTab === 'bundles') bundles = C.batch(bundles, 'invert');
        else links = C.batch(links, 'invert');
        renderList();
      } })
    );

    const downloadCuratedBtn = h('button', {
      class: 'btn primary',
      text: 'Export Curated Bundle (.zip)',
      onclick: () => {
        const recSet = C.toRecords(bundles, links, conversations);
        if (typeof options.onApplyCuration === 'function') {
          options.onApplyCuration(recSet, exportFormat);
        }
        if (DSX.exporter && typeof DSX.exporter.renderCurated === 'function') {
          const rendered = DSX.exporter.renderCurated(recSet, exportFormat);
          const safeBase = DSX.sanitizeFilename(options.title || 'curated-archive', 'curated-archive');
          const zipBytes = DSX.makeZip(rendered.files.map((f) => ({ name: f.name, data: f.data })));
          saveBlobLocal(safeBase + '_' + DSX.timestamp() + '.zip', zipBytes, 'application/zip');
          UI.toast('Curated archive ZIP downloaded (manifest retains all items; zero remote deletes).');
        }
        close();
      }
    });

    const body = h('div', { class: 'scroll' },
      h('div', { class: 'warn', text: 'Pre-Export Curation Studio: "Exclude" omits items from primary bundles only (metadata retained in curation-manifest.json; collected IndexedDB records and original remote chats are NEVER deleted). "Archive" places full items into archive/.' }),
      tabBar,
      kwInput,
      batchBar,
      counterBanner,
      listHost
    );

    const overlay = h('div', { class: 'overlay', 'data-testid': 'dsx-curation-modal' },
      h('div', { class: 'card' },
        h('header', {}, h('h2', { text: 'Curate & Import Conversations' }), h('button', { class: 'x', text: '×', onclick: close })),
        body,
        h('footer', {}, formatSelect, h('button', { class: 'btn', text: 'Close', onclick: close }), downloadCuratedBtn)
      )
    );

    UI.root.append(overlay);
    renderList();
    return {
      overlay,
      getState: () => ({ bundles: bundles.slice(), links: links.slice(), conversations: conversations.slice() })
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
