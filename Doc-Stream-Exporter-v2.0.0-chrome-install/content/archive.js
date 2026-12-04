/* Local archive analysis. This module does not send conversation text to a service. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});
  const archive = (DSX.archive = {});

  const PRIORITY_RULES = [
    { level: 'P1', words: ['must', 'required', 'critical', 'deadline', 'due date', 'final decision', 'approved', 'do not', 'never', 'submission', 'goal'] },
    { level: 'P2', words: ['project', 'task', 'implementation', 'feature', 'workflow', 'plan', 'decision', 'requirement', 'deliverable', 'milestone'] }
  ];

  const KNOWLEDGE_RULES = [
    { type: 'constraint', pattern: /\b(i don't want|i do not want|don't|do not|never|must not|avoid|only|without)\b/i },
    { type: 'preference', pattern: /\b(i prefer|i like|i dislike|i hate|i want)\b/i },
    { type: 'goal', pattern: /\b(my goal|i aim to|i am trying to|i want to achieve)\b/i },
    { type: 'decision', pattern: /\b(i decided|we decided|i chose|we chose|i approved|i agreed)\b/i },
    { type: 'personal_context', pattern: /\b(i am|i'm|i study|i work|i use|i have|remember that)\b/i }
  ];

  function cleanText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function getSpeaker(text) {
    const match = String(text || '').match(/^(You|User|ChatGPT|Assistant|Gemini):\s*/i);
    if (!match) return 'unknown';
    return /^(You|User)$/i.test(match[1]) ? 'user' : 'assistant';
  }

  function getPriority(text) {
    const lower = text.toLowerCase();
    const p1 = PRIORITY_RULES[0].words.filter((word) => lower.includes(word));
    const p2 = PRIORITY_RULES[1].words.filter((word) => lower.includes(word));
    if (p1.length) return { priority: 'P1', reason: 'Contains explicit importance, constraint, goal, or deadline language.', signals: p1 };
    if (p2.length) return { priority: 'P2', reason: 'Contains project, task, implementation, or planning language.', signals: p2 };
    if (text.length < 45) return { priority: 'P4', reason: 'Short section with little standalone archival context.', signals: [] };
    return { priority: 'P3', reason: 'Potentially useful supporting context without a stronger priority signal.', signals: [] };
  }

  function confidenceFor(text, signals) {
    let score = 0.4;
    if (text.length >= 120) score += 0.1;
    if (signals.length) score += Math.min(0.35, signals.length * 0.12);
    if (/\b(i|we)\b/i.test(text)) score += 0.05;
    return Math.min(0.95, Number(score.toFixed(2)));
  }

  function findKnowledge(text) {
    const results = [];
    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const statement = cleanText(sentence);
      if (!statement) continue;
      const rule = KNOWLEDGE_RULES.find((item) => item.pattern.test(statement));
      if (!rule) continue;
      results.push({ type: rule.type, statement });
    }
    return results;
  }

  archive.analyze = function (segments, metadata) {
    metadata = metadata || {};
    const projectArchive = [];
    const personalKnowledge = [];

    (Array.isArray(segments) ? segments : []).forEach((segment, index) => {
      const raw = String(segment && segment.text || '');
      const text = cleanText(raw);
      if (!text) return;

      const sourceRef = segment.id == null ? index + 1 : segment.id;
      const priority = getPriority(text);
      projectArchive.push({
        sectionRef: sourceRef,
        messageId: segment.messageId || null,
        parentId: segment.parentId || null,
        messageRef: segment.messageRef || null,
        order: segment.order || index + 1,
        date: segment.date || segment.createdAt || segment.timestamp || null,
        speaker: getSpeaker(raw),
        priority: priority.priority,
        reason: priority.reason,
        heuristicScore: confidenceFor(text, priority.signals),
        evidence: text.slice(0, 240),
        signals: priority.signals
      });

      if (getSpeaker(raw) === 'user') {
        findKnowledge(raw.replace(/^(You|User):\s*/i, '')).forEach((item) => {
          personalKnowledge.push({
            sectionRef: sourceRef,
            messageId: segment.messageId || null,
            messageRef: segment.messageRef || null,
            order: segment.order || index + 1,
            date: segment.date || segment.createdAt || segment.timestamp || null,
            type: item.type,
            statement: item.statement,
            heuristicScore: item.statement.length >= 35 ? 0.85 : 0.65
          });
        });
      }
    });

    return {
      schemaVersion: 1,
      metadata: {
        title: cleanText(metadata.title) || 'Untitled conversation',
        sourceUrl: metadata.sourceUrl || null,
        capturedAt: metadata.capturedAt || new Date().toISOString(),
        projectLabel: cleanText(metadata.projectLabel) || null,
        capture: metadata.capture || null,
        attachmentCount: Number(metadata.attachmentCount) || 0,
        attachments: Array.isArray(metadata.attachments) ? metadata.attachments.map((a) => ({
          id: a.source === 'dom' ? null : a.id || null, name: a.name || null, mime: a.mime || null, size: Number(a.size) || 0,
          source: a.source || null, status: a.status || 'unknown', error: a.error || null,
          filePath: a.filePath || null, messageId: a.messageId || null,
          messageIds: Array.isArray(a.messageIds) ? a.messageIds.slice() : [],
          messageRef: a.messageRef || null,
          messageRefs: Array.isArray(a.messageRefs) ? a.messageRefs.slice() : []
        })) : []
      },
      projectArchive: {
        description: 'Conversation sections ranked for project-archive review.',
        items: projectArchive
      },
      personalKnowledgeArchive: {
        description: 'Separate review candidates extracted only from user-authored sections.',
        items: personalKnowledge
      },
      review: {
        requiredBeforeExport: true,
        automaticDeletion: false,
        sourceOrderPreserved: true
      }
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = archive;
})(globalThis);
