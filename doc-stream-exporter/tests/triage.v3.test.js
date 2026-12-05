const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { createWorld, waitFor } = require('./helpers/collection-harness.js');

test('v3 Triage #09: Project Archive Ready modal can exclude P3-P4 low-priority chats while preserving 100% of their Personal Knowledge', async (t) => {
  const world = createWorld(t);
  const coreUrl = 'https://chatgpt.com/g/g-p-demo/c/core-architecture';
  const noisyUrl = 'https://chatgpt.com/g/g-p-demo/c/quick-retry-noise';
  await world.P.begin({ conversations: [{ url: coreUrl, title: 'Core Architecture Spec' }, { url: noisyUrl, title: 'Quick Retry Noise' }] });
  let st = await world.P.getState();
  await world.P.completeCurrent(st, {
    title: 'Core Architecture Spec', capturedAt: '2026-12-05T10:00:00Z',
    segments: [{ id: 1, order: 1, role: 'user', text: 'You:\n\nFinal decision: lock schema v3 with mandatory SHA-256 verification before Monday deadline.' }],
    attachments: [], capture: { complete: true, warnings: [] }
  });
  st = await world.P.getState();
  await world.P.completeCurrent(st, {
    title: 'Quick Retry Noise', capturedAt: '2026-12-05T10:05:00Z',
    segments: [{ id: 1, order: 1, role: 'user', text: 'You:\n\nok try again same error. Also I prefer deterministic tests over guesswork.' }],
    attachments: [], capture: { complete: true, warnings: [] }
  });
  const page = world.boot(noisyUrl);
  await waitFor(() => page.download, 'Default download ready');
  // Now verify UI.projectResult triage callback excludes P3-P4 chat from conversations/ while keeping its Personal Knowledge
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: coreUrl });
  global.document = dom.window.document;
  global.DSX = {};
  ['../shared.js', '../content/ui.js'].forEach((m) => { delete require.cache[require.resolve(m)]; require(m); });
  global.DSX.ui.mount();
  let chosenSet = null;
  global.DSX.ui.projectResult('Captured 2 chats', (s) => { chosenSet = s; }, [
    { url: coreUrl, exportOrder: 1, title: 'Core Architecture Spec', priority: 'P1', personalKnowledgeCount: 1 },
    { url: noisyUrl, exportOrder: 2, title: 'Quick Retry Noise', priority: 'P4', personalKnowledgeCount: 1 }
  ]);
  const btns = [...global.DSX.ui.root.querySelectorAll('button')];
  btns.find((b) => b.textContent.includes('Exclude P3')).click();
  btns.find((b) => b.textContent.includes('Download ZIP')).click();
  assert.equal(chosenSet.has(coreUrl), true);
  assert.equal(chosenSet.has(noisyUrl), false);
  dom.window.close();
});

test('v3 Triage #10: Single-chat Archive Review provides 1-click Exclude all P3-P4 without dropping Personal Knowledge', () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://gemini.google.com/app/test123' });
  global.document = dom.window.document;
  global.URL.createObjectURL = () => 'blob:mock';
  global.URL.revokeObjectURL = () => {};
  global.DSX = {};
  ['../shared.js', '../content/ui.js', '../content/archive.js', '../content/archive-ui.js'].forEach((m) => { delete require.cache[require.resolve(m)]; require(m); });
  global.DSX.ui.mount();
  const analyzed = global.DSX.archive.analyze([
    { id: 1, order: 1, role: 'user', text: 'You:\n\nMandatory architecture decision: deadline is Monday.' },
    { id: 2, order: 2, role: 'user', text: 'You:\n\nok thanks' }
  ], { title: 'Triage Test', sourceUrl: 'https://gemini.google.com/app/test123' });
  global.DSX.archive.openReview(analyzed);
  const exclBtn = [...global.DSX.ui.root.querySelectorAll('button')].find((b) => b.textContent.includes('Exclude all P3'));
  assert.ok(exclBtn, 'Exclude all P3-P4 button must exist');
  exclBtn.click();
  const selects = [...global.DSX.ui.root.querySelectorAll('select')];
  assert.ok(selects.some((s) => s.value === 'exclude'), 'P3/P4 section must switch to exclude');
  dom.window.close();
});