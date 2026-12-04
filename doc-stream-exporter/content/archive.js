/* Local archive analysis: transparent P1-P4 project priority heuristics + separate Personal Knowledge ("iron in the plastic") extraction.
 * Does NOT send conversation text to any remote AI service and NEVER performs automatic deletion. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});
  const archive = (DSX.archive = {});

  const PRIORITY_RULES = [
    {
      level: 'P1',
      words: ['must', 'required', 'critical', 'deadline', 'due date', 'final decision', 'approved', 'do not', 'never', 'submission', 'goal', 'architecture', 'specification', 'schema', 'security', 'invariant']
    },
    {
      level: 'P2',
      words: ['project', 'task', 'implementation', 'feature', 'workflow', 'plan', 'decision', 'requirement', 'deliverable', 'milestone', 'module', 'refactor', 'test', 'api', 'design']
    }
  ];

  const TROUBLESHOOTING_NOISE = /\b(try again|still broken|same error|syntax error|typo|temporary test|ignore previous|oops)\b/i;
  const CODE_OR_ARTIFACT_SIGNAL = /```|\b(function|class|SELECT|CREATE TABLE|manifest\.json|\.js\b|\.py\b|\.pdf\b)\b/;

  const KNOWLEDGE_RULES = [
    { type: 'constraint', pattern: /\b(i don't want|i do not want|don't|do not|never|must not|avoid|only|without)\b/i },
    { type: 'preference', pattern: /\b(i prefer|i like|i dislike|i hate|i want|my style)\b/i },
    { type: 'goal', pattern: /\b(my goal|i aim to|i am trying to|i want to achieve|we are building)\b/i },
    { type: 'decision', pattern: /\b(i decided|we decided|i chose|we chose|i approved|i agreed)\b/i },
    { type: 'original_idea', pattern: /\b(what if we|my idea is|i was thinking|can we build|imagine if|concept:)\b/i },
    { type: 'reflection_or_lesson', pattern: /\b(i learned|i realized|i realised|the lesson is|key takeaway|iron in (?:the )?(?:junk of )?plastic|observation:)\b/i },
    { type: 'personal_context', pattern: /\b(i am|i'm|i study|i work|i use|i have|remember that)\b/i }
  ];

  function cleanText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function getSpeaker(text, explicitRole) {
    if (explicitRole === 'user' || explicitRole === 'assistant') return explicitRole;
    const match = String(text || '').match(/^(You|User|ChatGPT|Assistant|Gemini):\s*/i);
    if (!match) return 'unknown';
    return /^(You|User)$/i.test(match[1]) ? 'user' : 'assistant';
  }

  function getPriority(text, hasLinkedAttachment) {
    const lower = text.toLowerCase();
    const p1 = PRIORITY_RULES[0].words.filter((word) => lower.includes(word));
    const p2 = PRIORITY_RULES[1].words.filter((word) => lower.includes(word));
    const hasArtifact = CODE_OR_ARTIFACT_SIGNAL.test(text) || !!hasLinkedAttachment;

    if (p1.length) {
      return {
        priority: 'P1',
        reason: 'Contains explicit importance, constraint, goal, architecture, or deadline language.',
        signals: p1.concat(hasLinkedAttachment ? ['linked_attachment'] : [])
      };
    }
    if (p2.length || hasArtifact) {
      const sigs = p2.slice();
      if (hasLinkedAttachment) sigs.push('linked_attachment');
      else if (hasArtifact && !sigs.length) sigs.push('code_or_artifact');
      return {
        priority: 'P2',
        reason: 'Contains project, task, implementation, planning, or technical artifact content.',
        signals: sigs
      };
    }
    if (TROUBLESHOOTING_NOISE.test(text) && text.length < 180) {
      return {
        priority: 'P3',
        reason: 'Appears to be transient troubleshooting or retry chatter that may be redundant.',
        signals: ['troubleshooting_chatter']
      };
    }
    if (text.length < 45) {
      return {
        priority: 'P4',
        reason: 'Short section with little standalone archival context.',
        signals: []
      };
    }
    return {
      priority: 'P3',
      reason: 'Potentially useful supporting context without a stronger priority signal.',
      signals: []
    };
  }

  function scoreAndUncertainty(text, signals) {
    let score = 0.4;
    if (text.length >= 120) score += 0.1;
    if (signals.length) score += Math.min(0.35, signals.length * 0.12);
    if (/\b(i|we)\b/i.test(text)) score += 0.05;
    const heuristicScore = Math.min(0.95, Number(score.toFixed(2)));
    const uncertainty = heuristicScore >= 0.72 ? 'low' : (heuristicScore >= 0.52 ? 'medium' : 'high');
    return { heuristicScore, uncertainty };
  }

  function findKnowledge(text) {
    const results = [];
    const seenStatements = new Set();
    const sentences = text.split(/(?<=[.!?])\s+|\n+/);
    for (const sentence of sentences) {
      const statement = cleanText(sentence);
      if (!statement || statement.length < 12) continue;
      const key = statement.toLowerCase();
      if (seenStatements.has(key)) continue;
      const rule = KNOWLEDGE_RULES.find((item) => item.pattern.test(statement));
      if (!rule) continue;
      if (rule.type === 'personal_context') {
        if (statement.length < 24 && !/\bremember that\b/i.test(statement)) continue;
        if (/^(i have done (that|this|it)|i('m| am) (ready|done|here|back|ok|okay)|i did (that|it)|i use (it|this|that))[.!]?$/i.test(statement)) continue;
      }
      seenStatements.add(key);
      results.push({ type: rule.type, statement });
    }
    return results;
  }

  archive.analyze = function (segments, metadata) {
    metadata = metadata || {};
    const extractedAt = metadata.capturedAt || new Date().toISOString();
    const title = cleanText(metadata.title) || 'Untitled conversation';
    const sourceUrl = metadata.sourceUrl || null;
    const attachments = Array.isArray(metadata.attachments) ? metadata.attachments : [];
    const linkedRefs = new Set();
    attachments.forEach((a) => {
      if (a.messageId) linkedRefs.add('id:' + a.messageId);
      if (a.messageRef) linkedRefs.add(a.messageRef);
      (a.messageRefs || []).forEach((r) => linkedRefs.add(r));
    });

    const projectArchive = [];
    const personalKnowledge = [];

    (Array.isArray(segments) ? segments : []).forEach((segment, index) => {
      const raw = String((segment && segment.text) || '');
      const text = cleanText(raw);
      if (!text) return;

      const sourceRef = segment.id == null ? index + 1 : segment.id;
      const msgRef = segment.messageRef || (segment.messageId ? 'id:' + segment.messageId : null);
      const hasAtt = !!(msgRef && linkedRefs.has(msgRef));
      const priority = getPriority(text, hasAtt);
      const metrics = scoreAndUncertainty(text, priority.signals);
      const speaker = getSpeaker(raw, segment.role);
      const origDate = segment.date || segment.createdAt || segment.timestamp || null;

      projectArchive.push({
        sectionRef: sourceRef,
        messageId: segment.messageId || null,
        parentId: segment.parentId || null,
        messageRef: msgRef,
        order: segment.order || index + 1,
        date: origDate,
        speaker,
        priority: priority.priority,
        reason: priority.reason,
        heuristicScore: metrics.heuristicScore,
        uncertainty: metrics.uncertainty,
        hasLinkedAttachment: hasAtt,
        disposition: 'include',
        evidence: text.slice(0, 240),
        signals: priority.signals
      });

      if (speaker === 'user') {
        findKnowledge(raw.replace(/^(You|User):\s*/i, '')).forEach((item) => {
          personalKnowledge.push({
            sectionRef: sourceRef,
            sourceTitle: title,
            sourceUrl,
            messageId: segment.messageId || null,
            messageRef: msgRef,
            order: segment.order || index + 1,
            date: origDate,
            originalDate: origDate,
            originalDateStatus: origDate ? 'source_timestamp' : 'unavailable',
            extractedAt,
            extractType: 'direct_user_extract',
            projectSectionPriority: priority.priority,
            type: item.type,
            statement: item.statement,
            heuristicScore: item.statement.length >= 35 ? 0.85 : 0.65
          });
        });
      }
    });

    const counts = { P1: 0, P2: 0, P3: 0, P4: 0 };
    projectArchive.forEach((item) => { counts[item.priority] = (counts[item.priority] || 0) + 1; });
    const overallPriority = counts.P1 > 0 ? 'P1'
      : (counts.P2 > 0 || attachments.length > 0 ? 'P2'
        : (counts.P3 > 0 ? 'P3' : 'P4'));
    const topItem = projectArchive.find((i) => i.priority === overallPriority) || projectArchive[0] || null;

    return {
      schemaVersion: 1,
      classificationMethod: 'transparent_keyword_and_artifact_heuristics_not_semantic_ai',
      metadata: {
        title,
        sourceUrl,
        capturedAt: extractedAt,
        projectLabel: cleanText(metadata.projectLabel) || null,
        capture: metadata.capture || null,
        attachmentCount: Number(metadata.attachmentCount != null ? metadata.attachmentCount : attachments.length) || 0,
        attachments: attachments.map((a) => ({
          id: a.source === 'dom' || a.source === 'unfetchable-chip' ? null : a.id || null,
          name: a.name || null, mime: a.mime || null, size: Number(a.size) || 0,
          source: a.source || null, status: a.status || 'unknown', error: a.error || null,
          filePath: a.filePath || null, messageId: a.messageId || null,
          messageIds: Array.isArray(a.messageIds) ? a.messageIds.slice() : [],
          messageRef: a.messageRef || null,
          messageRefs: Array.isArray(a.messageRefs) ? a.messageRefs.slice() : []
        }))
      },
      conversationSummary: {
        overallPriority,
        priorityCounts: counts,
        reason: topItem ? topItem.reason : 'Empty or unclassified conversation.',
        supportingEvidence: topItem ? topItem.evidence : '',
        heuristicScore: topItem ? topItem.heuristicScore : 0.4,
        uncertainty: topItem ? topItem.uncertainty : 'high',
        personalKnowledgeCandidateCount: personalKnowledge.length,
        hasPersonalKnowledgeInLowPriority: personalKnowledge.some((k) => k.projectSectionPriority === 'P3' || k.projectSectionPriority === 'P4')
      },
      projectArchive: {
        description: 'Conversation sections ranked for project-archive review (heuristic rules, not semantic AI).',
        items: projectArchive
      },
      personalKnowledgeArchive: {
        description: 'Separate Personal Knowledge Archive ("iron in the plastic") extracted from user-authored turns without interpretation or psychological labelling.',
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
