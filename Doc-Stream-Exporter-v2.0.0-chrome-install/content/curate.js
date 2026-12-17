/* Pure ChatCurate engine (zero DOM, zero direct network, zero storage/delete APIs).
 * Provides adaptive/time/size message bundling, keyword context sieve, canonical URL
 * deduplication (tracking-param stripping + YouTube unification), quick labels & No-Comment
 * fast-track, exact involution batch actions, and strictly gated RPC AI classification. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});
  const C = (DSX.curate = {});

  C.DISPOSITIONS = Object.freeze(['include', 'archive', 'exclude']);
  C.MODES = Object.freeze(['adaptive', 'time', 'size']);
  C.DEFAULTS = Object.freeze({
    mode: 'adaptive',
    maxGapMs: 7200000, // 2 hours
    maxMessages: 30,
    maxChars: 24000,
    stripParams: Object.freeze(['utm_*', 'fbclid', 'gclid', 'si', 'ref', 'mc_cid', 'mc_eid']),
    preserveParams: Object.freeze(['v', 't', 'q', 'list', 'index']),
    normalizeYouTube: true,
    quickLabels: Object.freeze(['Key Decision', 'Action Item', 'Reference', 'Code / Spec', 'Personal Insight', 'No Comment'])
  });

  const VALID_DISPOSITIONS = new Set(C.DISPOSITIONS);
  const URL_CANDIDATE_RE = /\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/gi;
  const SPEAKER_PREFIX_RE = /^(You|User|ChatGPT|Claude|Gemini|Gemini Enterprise|Assistant|System|Tool|Participant)(\s*\[Alternate branch\])?:\s*\n*/i;
  const YT_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

  function normalizeDisposition(value, fallback) {
    const v = String(value || '').trim().toLowerCase();
    if (VALID_DISPOSITIONS.has(v)) return v;
    return VALID_DISPOSITIONS.has(fallback) ? fallback : 'include';
  }

  function parseTimestampMs(val) {
    if (val === undefined || val === null || val === '') return null;
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val > 1e12 ? val : Math.round(val * 1000);
    }
    const ms = Date.parse(String(val));
    return Number.isNaN(ms) ? null : ms;
  }

  function toIsoOrNull(msOrStr) {
    const ms = parseTimestampMs(msOrStr);
    return ms === null ? null : new Date(ms).toISOString();
  }

  function extractConversationMessages(conv, convIndex) {
    const c = conv || {};
    const convId = String(
      (c.source && c.source.conversationId) ||
      c.conversationId ||
      c.id ||
      c.url ||
      ('conv-' + (convIndex + 1))
    );
    const convUrl = String((c.source && c.source.url) || c.url || c.sourceUrl || ('dsx://conversation/' + convId));
    const convTitle = String(c.title || 'Untitled conversation');

    if (Array.isArray(c.messages) && c.messages.length) {
      return c.messages.map((m, idx) => {
        const msgId = String((m && m.id) || (convId + ':m' + (idx + 1)));
        const role = String((m && m.role) || 'assistant').toLowerCase();
        const author = String((m && m.author) || (role === 'user' ? 'You' : 'Assistant'));
        const text = String((m && m.markdown) !== undefined ? m.markdown : ((m && m.text) || ''));
        const tsIso = toIsoOrNull(m && (m.timestamp || m.createdAt || m.date));
        return {
          conversationIndex: convIndex,
          conversationId: convId,
          conversationUrl: convUrl,
          conversationTitle: convTitle,
          messageIndex: idx,
          order: Number.isInteger(m && m.order) ? m.order : (idx + 1),
          id: msgId,
          role,
          author,
          timestamp: tsIso,
          timestampMs: parseTimestampMs(tsIso),
          text,
          charCount: text.length
        };
      });
    }

    const segments = Array.isArray(c.segments) ? c.segments : [];
    return segments.map((s, idx) => {
      const msgId = String((s && (s.messageId || s.id || s.key)) || (convId + ':s' + (idx + 1)));
      const rawText = String((s && s.text) || '');
      const prefixMatch = SPEAKER_PREFIX_RE.exec(rawText);
      const inferredAuthor = prefixMatch ? prefixMatch[1] : '';
      const role = String((s && s.role) || (/^(you|user)$/i.test(inferredAuthor) ? 'user' : 'assistant')).toLowerCase();
      const author = inferredAuthor || (role === 'user' ? 'You' : 'Assistant');
      const body = rawText.replace(SPEAKER_PREFIX_RE, '');
      const tsIso = toIsoOrNull(s && (s.timestamp || s.createdAt || s.date));
      return {
        conversationIndex: convIndex,
        conversationId: convId,
        conversationUrl: convUrl,
        conversationTitle: convTitle,
        messageIndex: idx,
        order: Number.isInteger(s && s.order) ? s.order : (idx + 1),
        id: msgId,
        role,
        author,
        timestamp: tsIso,
        timestampMs: parseTimestampMs(tsIso),
        text: body,
        rawSegmentText: rawText,
        charCount: body.length
      };
    });
  }

  C.counts = function (items) {
    const list = Array.isArray(items) ? items : [];
    let include = 0;
    let archive = 0;
    let exclude = 0;
    for (let i = 0; i < list.length; i++) {
      const d = normalizeDisposition(list[i] && list[i].disposition, 'include');
      if (d === 'include') include++;
      else if (d === 'archive') archive++;
      else exclude++;
    }
    const counts = { include, archive, exclude, total: list.length };
    if (counts.include + counts.archive + counts.exclude !== counts.total) {
      throw new Error('Curation disposition invariant violated: sum does not equal total.');
    }
    return counts;
  };

  /* ---------------- 1. Adaptive / Time / Size Bundler ---------------- */
  C.bundle = function (conversations, config) {
    const cfg = Object.assign({}, C.DEFAULTS, config || {});
    const mode = C.MODES.includes(cfg.mode) ? cfg.mode : 'adaptive';
    const maxGapMs = (typeof cfg.maxGapMs === 'number' && Number.isFinite(cfg.maxGapMs) && cfg.maxGapMs >= 0)
      ? cfg.maxGapMs
      : C.DEFAULTS.maxGapMs;
    const maxMessages = (typeof cfg.maxMessages === 'number' && Number.isFinite(cfg.maxMessages) && cfg.maxMessages >= 1)
      ? Math.floor(cfg.maxMessages)
      : C.DEFAULTS.maxMessages;
    const maxChars = (typeof cfg.maxChars === 'number' && Number.isFinite(cfg.maxChars) && cfg.maxChars >= 1)
      ? Math.floor(cfg.maxChars)
      : C.DEFAULTS.maxChars;

    const convList = Array.isArray(conversations) ? conversations : (conversations ? [conversations] : []);
    const bundles = [];

    convList.forEach((conv, convIdx) => {
      const msgs = extractConversationMessages(conv, convIdx);
      if (!msgs.length) return;

      let active = [];
      let activeChars = 0;
      let lastKnownTs = null;
      let localBundleSeq = 0;

      const flush = (splitReason) => {
        if (!active.length) return;
        localBundleSeq += 1;
        const firstTs = active.find((m) => m.timestamp !== null);
        const revTs = active.slice().reverse().find((m) => m.timestamp !== null);
        const previewSource = active[0].text.replace(/\s+/g, ' ').trim();
        bundles.push({
          id: 'bundle:' + active[0].conversationId + ':' + localBundleSeq,
          bundleIndex: bundles.length + 1,
          conversationIndex: convIdx,
          conversationId: active[0].conversationId,
          conversationUrl: active[0].conversationUrl,
          conversationTitle: active[0].conversationTitle,
          startOrder: active[0].order,
          endOrder: active[active.length - 1].order,
          startMessageIndex: active[0].messageIndex,
          endMessageIndex: active[active.length - 1].messageIndex,
          startTimestamp: firstTs ? firstTs.timestamp : null,
          endTimestamp: revTs ? revTs.timestamp : null,
          messageIds: active.map((m) => m.id),
          messages: active.map((m) => Object.assign({}, m)),
          messageCount: active.length,
          charCount: activeChars,
          splitReason: splitReason || 'end',
          preview: previewSource.slice(0, 200),
          disposition: 'include',
          labels: [],
          note: '',
          noComment: false
        });
        active = [];
        activeChars = 0;
        lastKnownTs = null;
      };

      for (let i = 0; i < msgs.length; i++) {
        const msg = msgs[i];
        if (active.length > 0) {
          const timeExceeded = (mode === 'adaptive' || mode === 'time') &&
            msg.timestampMs !== null &&
            lastKnownTs !== null &&
            (msg.timestampMs - lastKnownTs > maxGapMs);
          const countExceeded = (mode === 'adaptive' || mode === 'size') &&
            active.length >= maxMessages;
          const charsExceeded = (mode === 'adaptive' || mode === 'size') &&
            (activeChars + msg.charCount > maxChars);

          if (timeExceeded) flush('time_gap');
          else if (countExceeded) flush('max_messages');
          else if (charsExceeded) flush('max_chars');
        }
        active.push(msg);
        activeChars += msg.charCount;
        if (msg.timestampMs !== null) lastKnownTs = msg.timestampMs;
      }
      flush('end');
    });

    return bundles;
  };

  /* ---------------- 2. Keyword & Context Sieve ---------------- */
  C.sieve = function (bundles, conversations, config) {
    const cfg = Object.assign({
      keywords: [],
      match: 'any',
      caseSensitive: false,
      context: 0
    }, config || {});

    const bundleList = Array.isArray(bundles) && bundles.length
      ? bundles
      : C.bundle(conversations, cfg);

    const rawKeywords = Array.isArray(cfg.keywords)
      ? cfg.keywords
      : (typeof cfg.keywords === 'string' ? cfg.keywords.split(',') : []);
    const keywords = rawKeywords
      .map((k) => String(k || '').trim())
      .filter(Boolean)
      .map((k) => (cfg.caseSensitive ? k : k.toLowerCase()));

    const matchMode = cfg.match === 'all' ? 'all' : 'any';
    const contextSpec = cfg.context === 'bundle'
      ? 'bundle'
      : (cfg.context === 2 ? 2 : (cfg.context === 1 ? 1 : 0));

    const matchedBundles = [];
    let totalMatchedMessages = 0;
    let totalWindowMessages = 0;

    bundleList.forEach((b) => {
      const msgs = Array.isArray(b.messages) ? b.messages : [];
      if (!keywords.length) {
        totalMatchedMessages += msgs.length;
        totalWindowMessages += msgs.length;
        matchedBundles.push(Object.assign({}, b, {
          matchedMessageIds: msgs.map((m) => m.id),
          windowMessages: msgs.map((m) => Object.assign({}, m, { isDirectHit: true, isContextOnly: false })),
          matchedKeywords: []
        }));
        return;
      }

      const directHitIndices = new Set();
      const bundleMatchedKw = new Set();

      if (matchMode === 'all') {
        msgs.forEach((m, idx) => {
          const hay = cfg.caseSensitive ? String(m.text || '') : String(m.text || '').toLowerCase();
          const hits = keywords.filter((kw) => hay.includes(kw));
          if (hits.length === keywords.length) {
            directHitIndices.add(idx);
            hits.forEach((kw) => bundleMatchedKw.add(kw));
          }
        });
        if (contextSpec === 'bundle' && directHitIndices.size === 0) {
          const combined = msgs.map((m) => (cfg.caseSensitive ? String(m.text || '') : String(m.text || '').toLowerCase())).join('\n');
          if (keywords.every((kw) => combined.includes(kw))) {
            msgs.forEach((m, idx) => {
              const hay = cfg.caseSensitive ? String(m.text || '') : String(m.text || '').toLowerCase();
              if (keywords.some((kw) => hay.includes(kw))) directHitIndices.add(idx);
            });
            keywords.forEach((kw) => bundleMatchedKw.add(kw));
          }
        }
      } else {
        msgs.forEach((m, idx) => {
          const hay = cfg.caseSensitive ? String(m.text || '') : String(m.text || '').toLowerCase();
          const hits = keywords.filter((kw) => hay.includes(kw));
          if (hits.length > 0) {
            directHitIndices.add(idx);
            hits.forEach((kw) => bundleMatchedKw.add(kw));
          }
        });
      }

      if (directHitIndices.size === 0) return;

      const windowIndices = new Set();
      if (contextSpec === 'bundle') {
        for (let i = 0; i < msgs.length; i++) windowIndices.add(i);
      } else {
        const radius = contextSpec;
        directHitIndices.forEach((hitIdx) => {
          const lo = Math.max(0, hitIdx - radius);
          const hi = Math.min(msgs.length - 1, hitIdx + radius);
          for (let j = lo; j <= hi; j++) windowIndices.add(j);
        });
      }

      const sortedWindowIdx = Array.from(windowIndices).sort((a, b) => a - b);
      const windowMessages = sortedWindowIdx.map((idx) => Object.assign({}, msgs[idx], {
        isDirectHit: directHitIndices.has(idx),
        isContextOnly: !directHitIndices.has(idx)
      }));

      totalMatchedMessages += directHitIndices.size;
      totalWindowMessages += windowMessages.length;

      matchedBundles.push(Object.assign({}, b, {
        matchedMessageIds: Array.from(directHitIndices).sort((a, b) => a - b).map((idx) => msgs[idx].id),
        windowMessages,
        matchedKeywords: Array.from(bundleMatchedKw)
      }));
    });

    return {
      keywords: rawKeywords.map((k) => String(k || '').trim()).filter(Boolean),
      match: matchMode,
      caseSensitive: !!cfg.caseSensitive,
      context: contextSpec,
      bundles: matchedBundles,
      stats: {
        totalBundles: bundleList.length,
        matchedBundleCount: matchedBundles.length,
        matchedMessageCount: totalMatchedMessages,
        windowMessageCount: totalWindowMessages
      }
    };
  };

  /* ---------------- 3. Canonical URL Stripping & Link Extraction ---------------- */
  function trimTrailingUrlPunctuation(raw) {
    let s = String(raw || '').trim();
    while ((s.startsWith('<') && s.endsWith('>')) || /^(\(+https?:\/\/)/i.test(s)) {
      if (s.startsWith('<') && s.endsWith('>')) {
        s = s.slice(1, -1).trim();
      } else if (s.startsWith('(')) {
        s = s.slice(1);
        if (s.endsWith(')')) s = s.slice(0, -1);
        s = s.trim();
      }
    }
    const countChar = (str, ch) => {
      let n = 0;
      for (let i = 0; i < str.length; i++) if (str[i] === ch) n++;
      return n;
    };
    let changed = true;
    while (changed && s) {
      changed = false;
      while (s && /[.,;:!?'">`]$/.test(s)) {
        s = s.slice(0, -1);
        changed = true;
      }
      while (s.endsWith(')') && countChar(s, ')') > countChar(s, '(')) {
        s = s.slice(0, -1);
        changed = true;
      }
      while (s.endsWith(']') && countChar(s, ']') > countChar(s, '[')) {
        s = s.slice(0, -1);
        changed = true;
      }
    }
    return s;
  }

  function collectMarkdownAnchors(text) {
    const anchorsByRaw = new Map();
    const openRe = /\[([^\]]+)\]\((https?:\/\/)/gi;
    let m;
    while ((m = openRe.exec(text))) {
      const label = String(m[1] || '').trim();
      const urlStart = m.index + m[0].length - m[2].length;
      let depth = 0;
      let end = urlStart;
      while (end < text.length) {
        const ch = text[end];
        if (/\s/.test(ch)) break;
        if (ch === '(') depth += 1;
        else if (ch === ')') {
          if (depth === 0) break;
          depth -= 1;
        }
        end += 1;
      }
      const rawUrl = trimTrailingUrlPunctuation(text.slice(urlStart, end));
      if (rawUrl && label) anchorsByRaw.set(rawUrl, label);
    }
    return anchorsByRaw;
  }

  function shouldStripQueryParam(paramName, stripRules, preserveSet) {
    const key = String(paramName || '').toLowerCase();
    if (!key) return true;
    if (preserveSet.has(key)) return false;
    for (let i = 0; i < stripRules.length; i++) {
      const rule = String(stripRules[i] || '').toLowerCase();
      if (!rule) continue;
      if (rule.endsWith('*')) {
        const prefix = rule.slice(0, -1);
        if (prefix && key.startsWith(prefix)) return true;
      } else if (key === rule) {
        return true;
      }
    }
    return false;
  }

  function canonicalizeUrlOnce(rawUrl, config) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const cfg = Object.assign({}, C.DEFAULTS, config || {});
    const stripRules = Array.isArray(cfg.stripParams) ? cfg.stripParams : C.DEFAULTS.stripParams;
    const preserveSet = new Set(
      (Array.isArray(cfg.preserveParams) ? cfg.preserveParams : C.DEFAULTS.preserveParams).map((p) => String(p).toLowerCase())
    );
    const normalizeYouTube = cfg.normalizeYouTube !== false;

    const cleaned = trimTrailingUrlPunctuation(rawUrl);
    if (!cleaned) return null;
    let u;
    try {
      u = new URL(cleaned);
    } catch (_) {
      return null;
    }
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) {
      return null;
    }

    let protocol = u.protocol.toLowerCase();
    let host = u.hostname.toLowerCase();
    let port = u.port;
    if ((protocol === 'https:' && port === '443') || (protocol === 'http:' && port === '80')) {
      port = '';
    }
    let pathname = u.pathname || '/';
    u.hash = '';

    const rawPairs = [];
    u.searchParams.forEach((val, key) => {
      rawPairs.push([key, val]);
    });

    if (normalizeYouTube && !port) {
      let ytId = null;
      if (host === 'youtu.be' || host === 'www.youtu.be') {
        const segs = pathname.split('/').filter(Boolean);
        if (segs.length === 1 && YT_ID_RE.test(segs[0])) {
          ytId = segs[0];
        }
      } else if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
        const shortMatch = pathname.match(/^\/shorts\/([A-Za-z0-9_-]{6,20})\/?$/);
        if (shortMatch) {
          ytId = shortMatch[1];
        } else if (pathname.replace(/\/+$/, '') === '/watch') {
          const vPair = rawPairs.find(([k, v]) => k === 'v' && YT_ID_RE.test(v));
          if (vPair) ytId = vPair[1];
        }
      }

      if (ytId) {
        protocol = 'https:';
        host = 'www.youtube.com';
        pathname = '/watch';
        const extras = rawPairs
          .filter(([k]) => k !== 'v' && !shouldStripQueryParam(k, stripRules, preserveSet))
          .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
        const outParams = new URLSearchParams();
        outParams.append('v', ytId);
        extras.forEach(([k, v]) => outParams.append(k, v));
        const qs = outParams.toString();
        return 'https://www.youtube.com/watch' + (qs ? ('?' + qs) : '');
      }
    }

    if (pathname.length > 1) {
      pathname = pathname.replace(/\/+$/, '') || '/';
    }

    const kept = rawPairs
      .filter(([k]) => !shouldStripQueryParam(k, stripRules, preserveSet))
      .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));

    const searchParams = new URLSearchParams();
    kept.forEach(([k, v]) => searchParams.append(k, v));
    const qs = searchParams.toString();
    const authority = host + (port ? (':' + port) : '');
    return protocol + '//' + authority + pathname + (qs ? ('?' + qs) : '');
  }

  C.canonicalizeUrl = function (rawUrl, config) {
    let cur = canonicalizeUrlOnce(rawUrl, config);
    for (let step = 0; step < 16 && cur !== null; step++) {
      const next = canonicalizeUrlOnce(cur, config);
      if (next === cur) break;
      cur = next;
    }
    return cur;
  };

  C.extractLinks = function (conversations, config) {
    const cfg = Object.assign({}, C.DEFAULTS, config || {});
    const convList = Array.isArray(conversations) ? conversations : (conversations ? [conversations] : []);
    const rawKeywords = Array.isArray(cfg.keywords)
      ? cfg.keywords.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
      : [];
    const byCanonical = new Map();

    convList.forEach((conv, convIdx) => {
      const msgs = extractConversationMessages(conv, convIdx);
      msgs.forEach((msg) => {
        const text = String(msg.text || '');
        if (!text) return;

        const anchorsByRaw = collectMarkdownAnchors(text);

        URL_CANDIDATE_RE.lastIndex = 0;
        let m;
        while ((m = URL_CANDIDATE_RE.exec(text))) {
          const rawCandidate = trimTrailingUrlPunctuation(m[0]);
          const canonical = C.canonicalizeUrl(rawCandidate, cfg);
          if (!canonical) continue;

          let domain = '';
          try { domain = new URL(canonical).hostname.toLowerCase(); } catch (_) { domain = ''; }
          const anchorText = anchorsByRaw.get(rawCandidate) || '';
          const snippetStart = Math.max(0, m.index - 40);
          const snippetEnd = Math.min(text.length, m.index + rawCandidate.length + 60);
          const contextSnippet = text.slice(snippetStart, snippetEnd).replace(/\s+/g, ' ').trim();

          let entry = byCanonical.get(canonical);
          if (!entry) {
            entry = {
              id: 'link:' + (byCanonical.size + 1),
              canonicalUrl: canonical,
              domain,
              rawUrls: [],
              titles: [],
              occurrences: 0,
              sources: [],
              matchedKeywords: [],
              matched: false,
              disposition: 'include',
              labels: [],
              note: '',
              noComment: false,
              aiCategory: null
            };
            byCanonical.set(canonical, entry);
          }

          entry.occurrences += 1;
          if (!entry.rawUrls.includes(rawCandidate)) entry.rawUrls.push(rawCandidate);
          if (anchorText && !entry.titles.includes(anchorText)) entry.titles.push(anchorText);

          const sourceKey = msg.conversationId + ':' + msg.id;
          if (!entry.sources.some((s) => (s.conversationId + ':' + s.messageId) === sourceKey)) {
            entry.sources.push({
              conversationId: msg.conversationId,
              conversationTitle: msg.conversationTitle,
              conversationUrl: msg.conversationUrl,
              messageId: msg.id,
              order: msg.order,
              role: msg.role,
              timestamp: msg.timestamp,
              snippet: contextSnippet
            });
          }

          if (rawKeywords.length) {
            const hay = (canonical + ' ' + anchorText + ' ' + contextSnippet).toLowerCase();
            rawKeywords.forEach((kw) => {
              if (hay.includes(kw) && !entry.matchedKeywords.includes(kw)) {
                entry.matchedKeywords.push(kw);
              }
            });
            entry.matched = entry.matchedKeywords.length > 0;
          } else {
            entry.matched = true;
          }
        }
      });
    });

    const links = Array.from(byCanonical.values());
    if (cfg.splitMatched) {
      return {
        links,
        matched: links.filter((l) => l.matched),
        unmatched: links.filter((l) => !l.matched)
      };
    }
    return links;
  };

  /* ---------------- 4. Quick Labels, No-Comment Fast-Track & Exact Involution Batch ---------------- */
  C.applyLabels = function (items, patch) {
    const list = Array.isArray(items) ? items : [];
    const p = patch || {};
    const targetSet = Array.isArray(p.ids) ? new Set(p.ids.map(String)) : null;

    const addLabels = Array.isArray(p.addLabels)
      ? p.addLabels.map((l) => String(l || '').trim()).filter(Boolean)
      : (typeof p.label === 'string' && p.label.trim() ? [p.label.trim()] : []);
    const removeSet = new Set(
      (Array.isArray(p.removeLabels) ? p.removeLabels : []).map((l) => String(l || '').trim()).filter(Boolean)
    );

    const updated = list.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const itemId = String(item.id || item.canonicalUrl || '');
      if (targetSet && !targetSet.has(itemId)) {
        return Object.assign({}, item, {
          disposition: normalizeDisposition(item.disposition, 'include'),
          labels: Array.isArray(item.labels) ? item.labels.slice() : []
        });
      }

      const existingLabels = Array.isArray(item.labels) ? item.labels.slice() : [];
      const nextLabels = existingLabels.filter((l) => !removeSet.has(l));
      addLabels.forEach((l) => {
        if (!nextLabels.includes(l)) nextLabels.push(l);
      });

      let nextDisposition = normalizeDisposition(
        p.disposition !== undefined ? p.disposition : item.disposition,
        'include'
      );
      let noComment = Boolean(item.noComment);

      if (p.noComment === true) {
        if (!nextLabels.includes('No Comment')) nextLabels.push('No Comment');
        nextDisposition = normalizeDisposition(
          p.disposition !== undefined ? p.disposition : (p.noCommentDisposition || 'archive'),
          'archive'
        );
        noComment = true;
      } else if (p.noComment === false) {
        noComment = false;
      }

      return Object.assign({}, item, {
        labels: nextLabels,
        disposition: nextDisposition,
        note: p.note !== undefined ? String(p.note) : String(item.note || ''),
        noComment
      });
    });

    C.counts(updated);
    return updated;
  };

  C.batch = function (items, action, opts) {
    const list = Array.isArray(items) ? items : [];
    const act = String(action || '').trim().toLowerCase();
    const options = opts || {};
    const filterIds = Array.isArray(options.ids) ? new Set(options.ids.map(String)) : null;

    if (!['include', 'archive', 'exclude', 'include_all', 'archive_all', 'exclude_all', 'invert'].includes(act)) {
      throw new Error('Unsupported batch curation action: ' + String(action));
    }

    const updated = list.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const cur = normalizeDisposition(item.disposition, 'include');
      const itemId = String(item.id || item.canonicalUrl || '');
      if (filterIds && !filterIds.has(itemId)) {
        return Object.assign({}, item, { disposition: cur });
      }
      let next = cur;
      if (act === 'include' || act === 'include_all') next = 'include';
      else if (act === 'archive' || act === 'archive_all') next = 'archive';
      else if (act === 'exclude' || act === 'exclude_all') next = 'exclude';
      else if (act === 'invert') {
        next = cur === 'include' ? 'exclude' : (cur === 'exclude' ? 'include' : 'archive');
      }
      return Object.assign({}, item, { disposition: next });
    });

    C.counts(updated);
    return updated;
  };

  /* ---------------- 5. Curation Records & Manifest Materializer ---------------- */
  C.toRecords = function (bundles, links, conversations, config) {
    const cfg = Object.assign({}, C.DEFAULTS, config || {});
    const bundleList = Array.isArray(bundles) ? bundles : [];
    const linkList = Array.isArray(links)
      ? links
      : (links && Array.isArray(links.links) ? links.links : []);
    const convList = Array.isArray(conversations) ? conversations : (conversations ? [conversations] : []);

    const bundleCounts = C.counts(bundleList);
    const linkCounts = C.counts(linkList);

    const includedBundles = bundleList.filter((b) => normalizeDisposition(b.disposition, 'include') === 'include');
    const archivedBundles = bundleList.filter((b) => normalizeDisposition(b.disposition, 'include') === 'archive');
    const excludedBundles = bundleList.filter((b) => normalizeDisposition(b.disposition, 'include') === 'exclude');

    const includedLinks = linkList.filter((l) => normalizeDisposition(l.disposition, 'include') === 'include');
    const archivedLinks = linkList.filter((l) => normalizeDisposition(l.disposition, 'include') === 'archive');
    const excludedLinks = linkList.filter((l) => normalizeDisposition(l.disposition, 'include') === 'exclude');

    const manifest = {
      schema: 'dsx.curation-manifest/1',
      createdAt: cfg.createdAt || new Date().toISOString(),
      automaticDeletion: false,
      counts: {
        bundles: bundleCounts,
        links: linkCounts
      },
      bundles: bundleList.map((b) => ({
        id: b.id,
        conversationId: b.conversationId,
        conversationTitle: b.conversationTitle,
        conversationUrl: b.conversationUrl,
        startOrder: b.startOrder,
        endOrder: b.endOrder,
        startTimestamp: b.startTimestamp,
        endTimestamp: b.endTimestamp,
        messageCount: b.messageCount,
        charCount: b.charCount,
        disposition: normalizeDisposition(b.disposition, 'include'),
        labels: Array.isArray(b.labels) ? b.labels.slice() : [],
        noComment: !!b.noComment,
        note: String(b.note || '')
      })),
      links: linkList.map((l) => ({
        id: l.id,
        canonicalUrl: l.canonicalUrl,
        domain: l.domain,
        rawUrls: Array.isArray(l.rawUrls) ? l.rawUrls.slice() : [],
        occurrences: l.occurrences || 1,
        disposition: normalizeDisposition(l.disposition, 'include'),
        labels: Array.isArray(l.labels) ? l.labels.slice() : [],
        noComment: !!l.noComment,
        note: String(l.note || ''),
        aiCategory: l.aiCategory || null
      })),
      sourceConversationCount: convList.length
    };

    return {
      schema: 'dsx.curated-records/1',
      primary: {
        bundles: includedBundles,
        links: includedLinks
      },
      archive: {
        bundles: archivedBundles,
        links: archivedLinks
      },
      excluded: {
        bundles: excludedBundles,
        links: excludedLinks
      },
      counts: {
        bundles: bundleCounts,
        links: linkCounts
      },
      manifest
    };
  };

  /* ---------------- 6. Zero-Direct-Network AI Classification Bridge ---------------- */
  C.ai = {
    async classify(links, opts) {
      const linkList = Array.isArray(links) ? links : [];
      const options = opts || {};
      const aiCfg = options.ai || {};

      if (aiCfg.enabled !== true || options.consentAccepted !== true) {
        return {
          enabled: false,
          skipped: true,
          reason: aiCfg.enabled !== true ? 'ai_disabled' : 'consent_not_accepted',
          links: linkList.map((l) => Object.assign({}, l)),
          results: []
        };
      }

      if (!linkList.length) {
        return { enabled: true, skipped: false, links: [], results: [] };
      }

      const rpcFn = typeof options.rpc === 'function'
        ? options.rpc
        : (typeof DSX.rpc === 'function' ? DSX.rpc : null);
      if (!rpcFn) {
        const err = new Error('Background RPC bridge (dsx:ai-index) is not available in this context.');
        err.code = 'RPC_UNAVAILABLE';
        throw err;
      }

      const requestId = String(options.requestId || ('ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)));
      const items = linkList.map((l, idx) => ({
        id: String(l.id || ('link:' + (idx + 1))),
        text: [
          l.canonicalUrl || '',
          Array.isArray(l.titles) ? l.titles.join(' | ') : '',
          Array.isArray(l.sources) && l.sources[0] ? (l.sources[0].snippet || '') : ''
        ].filter(Boolean).join(' — ').slice(0, 500)
      }));

      // Delegates strictly to service-worker RPC message; never reads keys or performs HTTP directly
      const response = await rpcFn({
        type: 'dsx:ai-index',
        requestId,
        consentAcknowledged: true,
        items
      });

      const results = Array.isArray(response && response.results) ? response.results : [];
      const byId = new Map();
      results.forEach((r) => {
        if (r && r.id !== undefined) byId.set(String(r.id), r);
      });

      const enriched = linkList.map((l, idx) => {
        const key = String(l.id || ('link:' + (idx + 1)));
        const hit = byId.get(key);
        if (!hit) return Object.assign({}, l);
        return Object.assign({}, l, {
          aiCategory: hit.category || hit.label || null,
          aiSummary: hit.summary || null
        });
      });

      return {
        enabled: true,
        skipped: false,
        requestId,
        links: enriched,
        results
      };
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
