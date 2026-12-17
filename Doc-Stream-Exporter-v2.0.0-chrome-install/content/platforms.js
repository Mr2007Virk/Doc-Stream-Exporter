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

  if (typeof module !== 'undefined' && module.exports) module.exports = DSX;
})(globalThis);
