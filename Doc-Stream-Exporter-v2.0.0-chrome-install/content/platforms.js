/* Platform URL classifier and permission/registration metadata across ChatGPT, Claude,
 * Consumer Gemini (including /u/{n}/ multi-account and share.gemini.google), and Gemini Enterprise. */
(function (g) {
  'use strict';
  const DSX = (g.DSX = g.DSX || {});
  const P = (DSX.platforms = {});

  P.STATIC_ORIGINS = Object.freeze([
    'https://chatgpt.com/*',
    'https://chat.openai.com/*',
    'https://gemini.google.com/*'
  ]);

  P.OPTIONAL_ORIGINS = Object.freeze([
    'https://claude.ai/*',
    'https://share.gemini.google/*',
    'https://vertexaisearch.cloud.google.com/*',
    'https://generativelanguage.googleapis.com/*'
  ]);

  P.PLATFORM_LABELS = Object.freeze({
    chatgpt: 'ChatGPT',
    claude: 'Claude',
    gemini: 'Gemini',
    'gemini-enterprise': 'Gemini Enterprise'
  });

  P.DYNAMIC_SCRIPT_SPECS = Object.freeze({
    claude: Object.freeze({
      id: 'dsx-content-claude',
      platform: 'claude',
      matches: Object.freeze(['https://claude.ai/*'])
    }),
    'gemini-share': Object.freeze({
      id: 'dsx-content-gemini-share',
      platform: 'gemini',
      matches: Object.freeze(['https://share.gemini.google/*'])
    }),
    'gemini-enterprise': Object.freeze({
      id: 'dsx-content-gemini-enterprise',
      platform: 'gemini-enterprise',
      matches: Object.freeze(['https://vertexaisearch.cloud.google.com/*'])
    })
  });

  const SAFE_ID_RE = /^[A-Za-z0-9_-]+$/;
  const UNSAFE_RAW_RE = /[\\\0]|%(?:2e|2f|5c|00)/i;

  function parseSafeHttpsUrl(rawUrl) {
    if (!rawUrl) return null;
    const rawStr = typeof rawUrl === 'string' ? rawUrl.trim() : (rawUrl instanceof URL ? rawUrl.href : '');
    if (!rawStr || UNSAFE_RAW_RE.test(rawStr)) return null;
    let u;
    try {
      u = new URL(rawStr);
    } catch (_) {
      return null;
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (/\/\/+/.test(u.pathname)) return null;
    const rawSegments = u.pathname.split('/').filter(Boolean);
    for (const seg of rawSegments) {
      if (seg === '.' || seg === '..') return null;
      let decoded = seg;
      try {
        decoded = decodeURIComponent(seg);
      } catch (_) {
        return null;
      }
      if (decoded === '.' || decoded === '..' || /[\\/]/.test(decoded)) return null;
    }
    return u;
  }

  P.classify = function (rawUrl) {
    const u = parseSafeHttpsUrl(rawUrl);
    if (!u) return null;
    const host = u.hostname.toLowerCase();
    const cleanPath = u.pathname.replace(/\/+$/, '');
    if (!cleanPath) return null;

    // 1. ChatGPT (chatgpt.com & legacy chat.openai.com)
    if (host === 'chatgpt.com' || host === 'chat.openai.com') {
      let m = cleanPath.match(/^\/g\/(g-p-[A-Za-z0-9_-]+|gp-[A-Za-z0-9_-]+)\/c\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1]) && SAFE_ID_RE.test(m[2])) {
        return {
          platform: 'chatgpt',
          kind: 'conversation',
          id: m[2],
          accountIndex: null,
          canonicalUrl: 'https://chatgpt.com/g/' + m[1] + '/c/' + m[2]
        };
      }
      m = cleanPath.match(/^\/c\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'chatgpt',
          kind: 'conversation',
          id: m[1],
          accountIndex: null,
          canonicalUrl: 'https://chatgpt.com/c/' + m[1]
        };
      }
      m = cleanPath.match(/^\/g\/(g-p-[A-Za-z0-9_-]+|gp-[A-Za-z0-9_-]+)(\/project)?$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        const suffix = m[2] ? '/project' : '';
        return {
          platform: 'chatgpt',
          kind: 'project',
          id: m[1],
          accountIndex: null,
          canonicalUrl: 'https://chatgpt.com/g/' + m[1] + suffix
        };
      }
      m = cleanPath.match(/^\/projects\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'chatgpt',
          kind: 'project',
          id: m[1],
          accountIndex: null,
          canonicalUrl: 'https://chatgpt.com/projects/' + m[1]
        };
      }
      m = cleanPath.match(/^\/share\/(?:(e)\/)?([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[2]) && m[2].toLowerCase() !== 'e') {
        const prefix = m[1] ? '/share/e/' : '/share/';
        return {
          platform: 'chatgpt',
          kind: 'share',
          id: m[2],
          accountIndex: null,
          canonicalUrl: 'https://chatgpt.com' + prefix + m[2]
        };
      }
      return null;
    }

    // 2. Claude (claude.ai)
    if (host === 'claude.ai') {
      let m = cleanPath.match(/^\/chat\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'claude',
          kind: 'conversation',
          id: m[1],
          accountIndex: null,
          canonicalUrl: 'https://claude.ai/chat/' + m[1]
        };
      }
      m = cleanPath.match(/^\/project\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'claude',
          kind: 'project',
          id: m[1],
          accountIndex: null,
          canonicalUrl: 'https://claude.ai/project/' + m[1]
        };
      }
      m = cleanPath.match(/^\/share\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'claude',
          kind: 'share',
          id: m[1],
          accountIndex: null,
          canonicalUrl: 'https://claude.ai/share/' + m[1]
        };
      }
      return null;
    }

    // 3a. Consumer Gemini (gemini.google.com, including /u/{n}/ multi-account)
    if (host === 'gemini.google.com') {
      let accountIndex = null;
      let subPath = cleanPath;
      const uMatch = cleanPath.match(/^\/u\/([^/]+)(\/.*)?$/i);
      if (uMatch) {
        if (!/^\d+$/.test(uMatch[1])) return null;
        accountIndex = Number(uMatch[1]);
        if (!Number.isSafeInteger(accountIndex) || accountIndex < 0) return null;
        subPath = uMatch[2] || '';
      }
      if (!subPath) return null;
      const acctPrefix = accountIndex !== null ? '/u/' + accountIndex : '';
      let m = subPath.match(/^\/app\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'gemini',
          kind: 'conversation',
          id: m[1],
          accountIndex,
          canonicalUrl: 'https://gemini.google.com' + acctPrefix + '/app/' + m[1]
        };
      }
      m = subPath.match(/^\/gem\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'gemini',
          kind: 'project',
          id: m[1],
          accountIndex,
          canonicalUrl: 'https://gemini.google.com' + acctPrefix + '/gem/' + m[1]
        };
      }
      m = subPath.match(/^\/share\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1])) {
        return {
          platform: 'gemini',
          kind: 'share',
          id: m[1],
          accountIndex,
          canonicalUrl: 'https://gemini.google.com' + acctPrefix + '/share/' + m[1]
        };
      }
      return null;
    }

    // 3b. Consumer Gemini public shares (share.gemini.google/{shareId})
    if (host === 'share.gemini.google') {
      const m = cleanPath.match(/^\/(?:share\/)?([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1]) && m[1].toLowerCase() !== 'share') {
        return {
          platform: 'gemini',
          kind: 'share',
          id: m[1],
          accountIndex: null,
          canonicalUrl: 'https://share.gemini.google/' + m[1]
        };
      }
      return null;
    }

    // 4. Gemini Enterprise (vertexaisearch.cloud.google.com/home/cid/{cid}/r/session/{sessionId})
    if (host === 'vertexaisearch.cloud.google.com') {
      const m = cleanPath.match(/^\/home\/cid\/([A-Za-z0-9_-]+)\/r\/session\/([A-Za-z0-9_-]+)$/i);
      if (m && SAFE_ID_RE.test(m[1]) && SAFE_ID_RE.test(m[2])) {
        return {
          platform: 'gemini-enterprise',
          kind: 'conversation',
          id: m[2],
          accountIndex: null,
          canonicalUrl: 'https://vertexaisearch.cloud.google.com/home/cid/' + m[1] + '/r/session/' + m[2]
        };
      }
      return null;
    }

    return null;
  };

  P.detectHostPlatform = function (rawUrl) {
    const u = parseSafeHttpsUrl(rawUrl);
    if (!u) return null;
    const host = u.hostname.toLowerCase();
    if (host === 'chatgpt.com' || host === 'chat.openai.com') return 'ChatGPT';
    if (host === 'gemini.google.com' || host === 'share.gemini.google') return 'Gemini';
    if (host === 'claude.ai') return 'Claude';
    if (host === 'vertexaisearch.cloud.google.com') return 'Gemini Enterprise';
    return null;
  };

  P.originPatternForUrl = function (rawUrl) {
    const u = parseSafeHttpsUrl(rawUrl);
    if (!u) return null;
    const host = u.hostname.toLowerCase();
    if (host === 'chatgpt.com') return 'https://chatgpt.com/*';
    if (host === 'chat.openai.com') return 'https://chat.openai.com/*';
    if (host === 'gemini.google.com') return 'https://gemini.google.com/*';
    if (host === 'claude.ai') return 'https://claude.ai/*';
    if (host === 'share.gemini.google') return 'https://share.gemini.google/*';
    if (host === 'vertexaisearch.cloud.google.com') return 'https://vertexaisearch.cloud.google.com/*';
    if (host === 'generativelanguage.googleapis.com') return 'https://generativelanguage.googleapis.com/*';
    return null;
  };

  P.requiresOptionalPermission = function (rawUrl) {
    const pattern = P.originPatternForUrl(rawUrl);
    return !!(pattern && P.OPTIONAL_ORIGINS.includes(pattern));
  };

  P.scriptSpecForTarget = function (target) {
    if (!target) return null;
    if (typeof target === 'string') {
      const key = target.trim().toLowerCase();
      if (key === 'claude' || key === 'https://claude.ai/*') return P.DYNAMIC_SCRIPT_SPECS.claude;
      if (key === 'gemini-share' || key === 'https://share.gemini.google/*') return P.DYNAMIC_SCRIPT_SPECS['gemini-share'];
      if (key === 'gemini-enterprise' || key === 'https://vertexaisearch.cloud.google.com/*') return P.DYNAMIC_SCRIPT_SPECS['gemini-enterprise'];
      const u = parseSafeHttpsUrl(target);
      if (u) {
        const host = u.hostname.toLowerCase();
        if (host === 'claude.ai') return P.DYNAMIC_SCRIPT_SPECS.claude;
        if (host === 'share.gemini.google') return P.DYNAMIC_SCRIPT_SPECS['gemini-share'];
        if (host === 'vertexaisearch.cloud.google.com') return P.DYNAMIC_SCRIPT_SPECS['gemini-enterprise'];
      }
      return null;
    }
    if (typeof target === 'object') {
      if (target.url) return P.scriptSpecForTarget(target.url);
      if (target.platform) return P.scriptSpecForTarget(target.platform);
      if (Array.isArray(target.origins) && target.origins.length) return P.scriptSpecForTarget(target.origins[0]);
    }
    return null;
  };


  /* ---------------- Slice 5 (v2.1.1): Google Search AI Mode (DOM-Only) ---------------- */
  const AIMODE_ORIGIN = 'https://www.google.com/*';
  const AIMODE_MATCHES = Object.freeze([
    'https://www.google.com/search*',
    'https://www.google.com/ai*',
    'https://www.google.com/aimode*'
  ]);
  const AIMODE_SAFE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
  const AIMODE_SYNTH_HASH_RE = /^#dsx-turn=([0-9a-f]{8,24})$/i;

  // Volatile / rotating Google Search & AimThreadsService params stripped per Step 0 audit
  const AIMODE_VOLATILE_PARAMS = new Set([
    'sca_esv', 'sxsrf', 'ntc', 'cs', 'sa', 'ved', 'biw', 'bih', 'dpr', 'zs',
    'aep', 'atvm', 'csuir', 'mstk', 'ei', 'oq', 'gs_lp', 'sclient', 'source',
    'sourceid', 'prmd', 'ictx', 'hl', 'gl', 'ie', 'oe', 'uact'
  ]);

  function shortTurnHashHex(firstTurnText) {
    const norm = String(firstTurnText || '').trim().replace(/\s+/g, ' ').toLowerCase();
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < norm.length; i++) {
      const code = norm.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (code + (i & 0xff)), 0x85ebca6b) >>> 0;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(4, '0').slice(0, 4);
  }

  function classifyGoogleAiModeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\\\0]|%(?:2e|2f|5c|00)/i.test(trimmed)) return null;
    let u;
    try { u = new URL(trimmed); } catch (_) { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;

    const host = u.hostname.toLowerCase();
    if (host !== 'www.google.com' && host !== 'google.com') return null;
    if (/\/\/+/.test(u.pathname)) return null;

    const segs = u.pathname.split('/').filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      if (segs[i] === '.' || segs[i] === '..') return null;
    }
    const cleanPath = '/' + segs.join('/');
    const lowerPath = cleanPath.toLowerCase();

    const rawMtid = u.searchParams.get('mtid');
    const validMtid = rawMtid && AIMODE_SAFE_ID_RE.test(rawMtid) ? rawMtid : null;
    const hashMatch = u.hash ? AIMODE_SYNTH_HASH_RE.exec(u.hash) : null;
    const synthHash = hashMatch ? hashMatch[1].toLowerCase() : null;

    // 1. /search requires STRICT searchParams.get('udm') === '50' (rejects missing udm, udm=2/7/28/500, q=udm=50, Shopping ibp=oshop, tbm=*)
    if (lowerPath === '/search') {
      if (u.searchParams.get('udm') !== '50') return null;
      if (u.searchParams.get('ibp') || u.searchParams.get('tbm')) return null;

      const canonParams = new URLSearchParams();
      canonParams.set('udm', '50');
      if (validMtid) canonParams.set('mtid', validMtid);
      const qVal = u.searchParams.get('q');
      if (!validMtid && qVal && qVal.trim()) {
        canonParams.set('q', qVal.trim());
      }
      if (u.searchParams.get('arv') === '1') {
        canonParams.set('arv', '1');
      }

      const id = validMtid || (synthHash ? ('turn-' + synthHash) : null);
      const kind = id ? 'conversation' : 'landing';
      const hashSuffix = (!validMtid && synthHash) ? ('#dsx-turn=' + synthHash) : '';
      return {
        platform: 'google-ai-mode',
        kind,
        id,
        accountIndex: null,
        hasStableThreadId: Boolean(validMtid),
        canonicalUrl: 'https://www.google.com/search?' + canonParams.toString() + hashSuffix
      };
    }

    // 2. /ai, /aimode, or /ai/share/<id> | /aimode/share/<id>
    const aiMatch = cleanPath.match(/^\/(ai|aimode)(?:\/share\/([A-Za-z0-9_-]{6,64}))?$/i);
    if (aiMatch) {
      const rootSeg = aiMatch[1].toLowerCase();
      const shareId = aiMatch[2] || null;
      if (shareId) {
        return {
          platform: 'google-ai-mode',
          kind: 'share',
          id: shareId,
          accountIndex: null,
          hasStableThreadId: true,
          canonicalUrl: 'https://www.google.com/' + rootSeg + '/share/' + shareId
        };
      }
      const canonParams = new URLSearchParams();
      if (validMtid) canonParams.set('mtid', validMtid);
      const qs = canonParams.toString();
      const id = validMtid || (synthHash ? ('turn-' + synthHash) : null);
      const hashSuffix = (!validMtid && synthHash) ? ('#dsx-turn=' + synthHash) : '';
      return {
        platform: 'google-ai-mode',
        kind: id ? 'conversation' : 'landing',
        id,
        accountIndex: null,
        hasStableThreadId: Boolean(validMtid),
        canonicalUrl: 'https://www.google.com/' + rootSeg + (qs ? ('?' + qs) : '') + hashSuffix
      };
    }

    return null;
  }

  const baseClassify = P.classify;
  P.classify = function (rawUrl) {
    const hit = baseClassify ? baseClassify.call(P, rawUrl) : null;
    if (hit) return hit;
    return classifyGoogleAiModeUrl(rawUrl);
  };

  const baseDetectHost = P.detectHostPlatform;
  P.detectHostPlatform = function (rawUrl) {
    const hit = baseDetectHost ? baseDetectHost.call(P, rawUrl) : null;
    if (hit) return hit;
    // CRITICAL: Never match www.google.com by hostname alone; strictly require classify()?.platform === 'google-ai-mode'
    const aiHit = classifyGoogleAiModeUrl(rawUrl);
    return aiHit && aiHit.platform === 'google-ai-mode' ? 'Google AI Mode' : null;
  };

  const baseReqOpt = P.requiresOptionalPermission;
  P.requiresOptionalPermission = function (rawUrl) {
    if (baseReqOpt && baseReqOpt.call(P, rawUrl)) return true;
    const aiHit = classifyGoogleAiModeUrl(rawUrl);
    return Boolean(aiHit && aiHit.platform === 'google-ai-mode');
  };

  const baseOriginPattern = P.originPatternForUrl;
  P.originPatternForUrl = function (rawUrl) {
    const hit = baseOriginPattern ? baseOriginPattern.call(P, rawUrl) : null;
    if (hit) return hit;
    const aiHit = classifyGoogleAiModeUrl(rawUrl);
    return aiHit && aiHit.platform === 'google-ai-mode' ? AIMODE_ORIGIN : null;
  };

  const baseScriptSpec = P.scriptSpecForTarget;
  P.scriptSpecForTarget = function (target) {
    const t = target || {};
    if (t.platform === 'google-ai-mode') {
      return {
        id: 'dsx-google-ai-mode',
        platform: 'google-ai-mode',
        matches: AIMODE_MATCHES.slice(),
        origins: [AIMODE_ORIGIN],
        persistAcrossSessions: true
      };
    }
    if (Array.isArray(t.origins) && t.origins.some((o) => /^https:\/\/(?:www\.)?google\.com\//i.test(String(o || '')))) {
      return {
        id: 'dsx-google-ai-mode',
        platform: 'google-ai-mode',
        matches: AIMODE_MATCHES.slice(),
        origins: [AIMODE_ORIGIN],
        persistAcrossSessions: true
      };
    }
    if (t.url) {
      const aiHit = classifyGoogleAiModeUrl(t.url);
      if (aiHit && aiHit.platform === 'google-ai-mode') {
        return {
          id: 'dsx-google-ai-mode',
          platform: 'google-ai-mode',
          matches: AIMODE_MATCHES.slice(),
          origins: [AIMODE_ORIGIN],
          persistAcrossSessions: true
        };
      }
    }
    return baseScriptSpec ? baseScriptSpec.call(P, target) : null;
  };

  // IndexedDB keyPath: 'url' collision guard when no stable mtid exists in the URL
  P.resolveGoogleAiModeKey = function (rawUrl, firstTurnText, domThreadId) {
    const classified = classifyGoogleAiModeUrl(rawUrl);
    if (!classified) return null;
    const cleanDomId = domThreadId && AIMODE_SAFE_ID_RE.test(String(domThreadId).trim())
      ? String(domThreadId).trim()
      : null;
    if (classified.hasStableThreadId) {
      return {
        url: classified.canonicalUrl,
        conversationId: classified.id,
        synthetic: false,
        warning: null
      };
    }
    if (cleanDomId) {
      const u = new URL(classified.canonicalUrl);
      u.hash = '';
      u.searchParams.delete('q');
      u.searchParams.set('mtid', cleanDomId);
      return {
        url: u.toString(),
        conversationId: cleanDomId,
        synthetic: false,
        warning: null
      };
    }
    const turnHash = shortTurnHashHex(firstTurnText || 'empty-ai-mode-turn');
    const baseNoHash = classified.canonicalUrl.split('#')[0];
    return {
      url: baseNoHash + '#dsx-turn=' + turnHash,
      conversationId: 'turn-' + turnHash,
      synthetic: true,
      warning: 'Synthetic URL key (no thread ID in URL)'
    };
  };
  P.AIMODE_VOLATILE_PARAMS = AIMODE_VOLATILE_PARAMS;

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
