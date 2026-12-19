/* Toolbar popup controller: deliberate single-tab, multi-tab, user-gesture optional
 * host permission requests, multi-platform Project/Share/Conversation link routing,
 * and optional user-gesture AI indexing permission + session key configuration. */
(function (g) {
  'use strict';

  if (typeof require === 'function' && (!g.DSX || !g.DSX.platforms)) {
    try { require('./content/platforms.js'); } catch (_) { /* ignore */ }
  }

  const OPTIONAL_HOST_ORIGINS = {
    'claude.ai': 'https://claude.ai/*',
    'share.gemini.google': 'https://share.gemini.google/*',
    'vertexaisearch.cloud.google.com': 'https://vertexaisearch.cloud.google.com/*',
    'generativelanguage.googleapis.com': 'https://generativelanguage.googleapis.com/*',
    'www.google.com': 'https://www.google.com/*'
  };

  function requiredOriginForUrl(rawUrl) {
    if (g.DSX && g.DSX.platforms && typeof g.DSX.platforms.requiresOptionalPermission === 'function') {
      if (!g.DSX.platforms.requiresOptionalPermission(rawUrl)) return null;
      return g.DSX.platforms.originPatternForUrl(rawUrl);
    }
    try {
      const u = new URL(String(rawUrl || '').trim());
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
      return OPTIONAL_HOST_ORIGINS[u.hostname.toLowerCase()] || null;
    } catch (_) {
      return null;
    }
  }

  function requestOriginPermission(origins) {
    const list = (Array.isArray(origins) ? origins : [origins]).filter(Boolean);
    if (!list.length) return Promise.resolve(true);
    if (!g.chrome || !chrome.permissions || typeof chrome.permissions.request !== 'function') {
      return Promise.resolve(true);
    }
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = chrome.permissions.request({ origins: list }, (granted) => {
          const err = chrome.runtime && chrome.runtime.lastError;
          if (err) return reject(new Error(err.message));
          resolve(!!granted);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then((granted) => resolve(!!granted), reject);
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  function rpc(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (res) => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(err.message));
        if (res && res.error) return reject(new Error(res.error));
        resolve(res || {});
      });
    });
  }

  async function ensurePermissionAndRegister(urls) {
    const origins = Array.from(new Set((Array.isArray(urls) ? urls : [urls]).map(requiredOriginForUrl).filter(Boolean)));
    if (!origins.length) return true;
    const granted = await requestOriginPermission(origins);
    if (!granted) {
      throw new Error('Permission was not granted for ' + origins.join(', ') + '.');
    }
    for (const origin of origins) {
      if (origin === OPTIONAL_HOST_ORIGINS['www.google.com']) {
        await rpc({ type: 'dsx:register-platform', platform: 'google-ai-mode' });
      } else if (origin !== OPTIONAL_HOST_ORIGINS['generativelanguage.googleapis.com']) {
        await rpc({ type: 'dsx:register-platform', origins: [origin] });
      }
    }
    return true;
  }

  // Strictly invoked inside a click user-gesture handler to grant www.google.com/* and register dsx-google-ai-mode
  async function enableGoogleAiMode() {
    const origin = OPTIONAL_HOST_ORIGINS['www.google.com'];
    const granted = await requestOriginPermission([origin]);
    if (!granted) {
      throw new Error('Optional permission was not granted for ' + origin + '.');
    }
    return rpc({ type: 'dsx:register-platform', platform: 'google-ai-mode' });
  }

  // Strictly invoked inside a click user-gesture handler when opting into AI link indexing
  async function requestAiIndexingOptIn(apiKey, opts) {
    const options = opts || {};
    const origin = OPTIONAL_HOST_ORIGINS['generativelanguage.googleapis.com'];
    const granted = await requestOriginPermission([origin]);
    if (!granted) {
      throw new Error('Optional permission was not granted for ' + origin + '.');
    }
    return rpc({
      type: 'dsx:ai-set-session-key',
      enabled: true,
      apiKey: String(apiKey || '').trim(),
      model: options.model || 'gemini-2.0-flash',
      persistOptIn: options.persistOptIn === true
    });
  }

  async function initPopup(doc) {
    const currentInfo = doc.getElementById('current-info');
    const openCurrent = doc.getElementById('btn-open-current');
    const hideCurrent = doc.getElementById('btn-hide-current');
    const tabList = doc.getElementById('tab-list');
    const selectAllBtn = doc.getElementById('btn-select-all');
    const activateSelBtn = doc.getElementById('btn-activate-selected');
    const urlInput = doc.getElementById('project-url');
    const importBtn = doc.getElementById('btn-import-link');
    const settingsBtn = doc.getElementById('btn-settings');
    const statusEl = doc.getElementById('status');

    const setStatus = (text, isErr) => {
      statusEl.textContent = text || '';
      statusEl.className = isErr ? 'status err' : 'status';
    };

    let activeEligibleTab = null;
    const checkboxes = [];
    const tabById = new Map();

    try {
      const info = await rpc({ type: 'dsx:list-eligible-tabs' });
      const tabs = Array.isArray(info.tabs) ? info.tabs : [];
      tabs.forEach((t) => tabById.set(Number(t.id), t));
      activeEligibleTab = tabs.find((t) => t.active && t.currentWindow) || null;
      if (activeEligibleTab) {
        currentInfo.textContent = 'Current tab (' + activeEligibleTab.platform + '): ' + activeEligibleTab.title;
        openCurrent.disabled = false;
        hideCurrent.disabled = false;
      } else {
        currentInfo.textContent = 'Current tab is not a supported AI chat page. Pick an eligible tab below or open a Project / share link.';
      }

      tabList.replaceChildren();
      if (!tabs.length) {
        const empty = doc.createElement('div');
        empty.className = 'sub';
        empty.textContent = 'No open ChatGPT, Claude, or Gemini tabs detected.';
        tabList.appendChild(empty);
        activateSelBtn.disabled = true;
        selectAllBtn.disabled = true;
      } else {
        tabs.forEach((tab) => {
          const row = doc.createElement('label');
          row.className = 'tab';
          const cb = doc.createElement('input');
          cb.type = 'checkbox';
          cb.value = String(tab.id);
          cb.checked = !!tab.active;
          const title = doc.createElement('span');
          title.textContent = tab.title || tab.url;
          const badge = doc.createElement('small');
          badge.textContent = tab.platform;
          row.append(cb, title, badge);
          tabList.appendChild(row);
          checkboxes.push(cb);
        });
      }
    } catch (err) {
      setStatus(err.message, true);
    }

    openCurrent.addEventListener('click', async () => {
      if (!activeEligibleTab) return;
      try {
        await ensurePermissionAndRegister([activeEligibleTab.url]);
        await rpc({ type: 'dsx:activate-tabs', tabIds: [activeEligibleTab.id], mode: 'show' });
        setStatus('Opened exporter on current tab.');
      } catch (err) { setStatus(err.message, true); }
    });

    hideCurrent.addEventListener('click', async () => {
      if (!activeEligibleTab) return;
      try {
        await rpc({ type: 'dsx:activate-tabs', tabIds: [activeEligibleTab.id], mode: 'hide' });
        setStatus('Hidden exporter panel on current tab.');
      } catch (err) { setStatus(err.message, true); }
    });

    selectAllBtn.addEventListener('click', () => {
      const allChecked = checkboxes.every((cb) => cb.checked);
      checkboxes.forEach((cb) => { cb.checked = !allChecked; });
    });

    activateSelBtn.addEventListener('click', async () => {
      const ids = checkboxes.filter((cb) => cb.checked).map((cb) => Number(cb.value));
      if (!ids.length) { setStatus('Select at least one eligible tab.', true); return; }
      try {
        const urls = ids.map((id) => (tabById.get(id) && tabById.get(id).url) || '').filter(Boolean);
        await ensurePermissionAndRegister(urls);
        const res = await rpc({ type: 'dsx:activate-tabs', tabIds: ids, mode: 'show' });
        setStatus('Activated exporter in ' + (res.activatedCount || ids.length) + ' tab(s).');
      } catch (err) { setStatus(err.message, true); }
    });

    importBtn.addEventListener('click', async () => {
      const raw = (urlInput.value || '').trim();
      if (!raw) { setStatus('Paste a ChatGPT Project or share link first.', true); return; }
      try {
        await ensurePermissionAndRegister([raw]);
        const res = await rpc({ type: 'dsx:route-link', url: raw });
        setStatus('Opening link for access discovery (' + res.normalizedUrl + ')…');
      } catch (err) { setStatus(err.message, true); }
    });

    settingsBtn.addEventListener('click', () => {
      rpc({ type: 'dsx:open-options' }).catch((err) => setStatus(err.message, true));
    });

    const optionalHostButtons = [
      ['btn-enable-claude', 'https://claude.ai/*', 'Claude'],
      ['btn-enable-gemini-share', 'https://share.gemini.google/*', 'Gemini Share'],
      ['btn-enable-enterprise', 'https://vertexaisearch.cloud.google.com/*', 'Gemini Enterprise']
    ];
    optionalHostButtons.forEach(([btnId, origin, label]) => {
      const elBtn = doc.getElementById(btnId);
      if (elBtn) {
        elBtn.addEventListener('click', async () => {
          try {
            const granted = await requestOriginPermission([origin]);
            if (!granted) throw new Error('Optional permission was not granted for ' + origin + '.');
            await rpc({ type: 'dsx:register-platform', origins: [origin] });
            setStatus('Enabled ' + label + ' host access. Reopen popup to see open ' + label + ' tabs.');
          } catch (err) { setStatus(err.message, true); }
        });
      }
    });

    const googleAiBtn = doc.getElementById('btn-enable-google-ai');
    if (googleAiBtn) {
      googleAiBtn.addEventListener('click', async () => {
        try {
          await enableGoogleAiMode();
          setStatus('Enabled Google Search AI Mode (registered path-scoped content scripts).');
        } catch (err) { setStatus(err.message, true); }
      });
    }

    const aiBtn = doc.getElementById('btn-enable-ai');
    const aiKeyInput = doc.getElementById('ai-session-key');
    if (aiBtn) {
      aiBtn.addEventListener('click', async () => {
        const keyVal = aiKeyInput ? String(aiKeyInput.value || '').trim() : '';
        if (!keyVal) { setStatus('Enter a Gemini API key for this browser session first.', true); return; }
        try {
          await requestAiIndexingOptIn(keyVal, { persistOptIn: false });
          if (aiKeyInput) aiKeyInput.value = '';
          setStatus('Enabled session-only AI link indexing (stored in chrome.storage.session only).');
        } catch (err) { setStatus(err.message, true); }
      });
    }
  }

  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('btn-open-current')) {
    initPopup(document);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { initPopup, requiredOriginForUrl, requestOriginPermission, requestAiIndexingOptIn, enableGoogleAiMode };
  }
})(globalThis);
