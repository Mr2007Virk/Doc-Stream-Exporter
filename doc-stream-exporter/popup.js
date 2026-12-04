/* Toolbar popup controller: deliberate single-tab, multi-tab, and Project-link activation. */
(function (g) {
  'use strict';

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

    try {
      const info = await rpc({ type: 'dsx:list-eligible-tabs' });
      const tabs = Array.isArray(info.tabs) ? info.tabs : [];
      activeEligibleTab = tabs.find((t) => t.active && t.currentWindow) || null;

      if (activeEligibleTab) {
        currentInfo.textContent = 'Current tab (' + activeEligibleTab.platform + '): ' + activeEligibleTab.title;
        openCurrent.disabled = false;
        hideCurrent.disabled = false;
      } else {
        currentInfo.textContent = 'Current tab is not a ChatGPT or Gemini page. Pick an eligible tab below or open a Project link.';
      }

      tabList.replaceChildren();
      if (!tabs.length) {
        const empty = doc.createElement('div');
        empty.className = 'sub';
        empty.textContent = 'No open ChatGPT or Gemini tabs detected.';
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
        const res = await rpc({ type: 'dsx:activate-tabs', tabIds: ids, mode: 'show' });
        setStatus('Activated exporter in ' + (res.activatedCount || ids.length) + ' tab(s).');
      } catch (err) { setStatus(err.message, true); }
    });

    importBtn.addEventListener('click', async () => {
      const raw = (urlInput.value || '').trim();
      if (!raw) { setStatus('Paste a ChatGPT Project or share link first.', true); return; }
      try {
        const res = await rpc({ type: 'dsx:open-project-link', url: raw });
        setStatus('Opening project link for access discovery (' + res.normalizedUrl + ')…');
      } catch (err) { setStatus(err.message, true); }
    });

    settingsBtn.addEventListener('click', () => {
      rpc({ type: 'dsx:open-options' }).catch((err) => setStatus(err.message, true));
    });
  }

  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('btn-open-current')) {
    initPopup(document);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { initPopup };
  }
})(globalThis);
