const test = require('node:test');
const assert = require('node:assert/strict');
const archive = require('../content/archive.js');

test('archive analysis preserves order, references, and source dates', () => {
  const result = archive.analyze([
    { id: 'm-1', date: '2026-11-30T10:00:00Z', text: 'You: I prefer short explanations.' },
    { id: 'm-2', date: '2026-11-30T10:05:00Z', text: 'ChatGPT: The project implementation plan is ready.' }
  ], { title: 'Study project', sourceUrl: 'https://example.test/chat' });

  assert.equal(result.projectArchive.items.length, 2);
  assert.equal(result.projectArchive.items[0].sectionRef, 'm-1');
  assert.equal(result.projectArchive.items[0].date, '2026-11-30T10:00:00Z');
  assert.equal(result.projectArchive.items[1].order, 2);
  assert.equal(result.projectArchive.items[1].priority, 'P2');
  assert.equal(result.metadata.title, 'Study project');
});

test('explicit requirements and constraints receive P1 with evidence', () => {
  const result = archive.analyze([
    { id: 7, text: 'You: The submission deadline is Friday. Do not remove the original source.' }
  ]);
  const item = result.projectArchive.items[0];
  assert.equal(item.priority, 'P1');
  assert.match(item.reason, /explicit importance/);
  assert.match(item.evidence, /Do not remove/);
  assert.ok(item.heuristicScore > 0.4);
  assert.equal(item.confidence, undefined);
});

test('personal knowledge is extracted only from user-authored sections', () => {
  const result = archive.analyze([
    { id: 'u1', text: 'You: I prefer short explanations. I do not want automatic deletion.' },
    { id: 'a1', text: 'ChatGPT: I recommend a different preference for the user.' }
  ]);
  assert.equal(result.personalKnowledgeArchive.items.length, 2);
  assert.ok(result.personalKnowledgeArchive.items.every((item) => item.sectionRef === 'u1'));
  assert.deepEqual(result.personalKnowledgeArchive.items.map((item) => item.type), ['preference', 'constraint']);
});

test('review is required and automatic deletion remains disabled', () => {
  const result = archive.analyze([]);
  assert.equal(result.review.requiredBeforeExport, true);
  assert.equal(result.review.automaticDeletion, false);
  assert.equal(result.review.sourceOrderPreserved, true);
});


test('attachment export metadata preserves download status, failure reason and archive path', () => {
  const result = archive.analyze([], { attachments: [
    { name: 'good.pdf', source: 'dom', status: 'downloaded', size: 12, filePath: 'attachments/001-good.pdf' },
    { name: 'locked.pdf', source: 'dom', status: 'failed', error: 'HTTP 403', size: 0 }
  ] });
  assert.deepEqual(result.metadata.attachments.map((item) => item.status), ['downloaded', 'failed']);
  assert.equal(result.metadata.attachments[0].filePath, 'attachments/001-good.pdf');
  assert.equal(result.metadata.attachments[1].error, 'HTTP 403');
});
