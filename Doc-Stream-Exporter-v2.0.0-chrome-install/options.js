/* Settings page. */
const KEY = 'dsx_settings';
const $ = (id) => document.getElementById(id);

async function load() {
  const r = await chrome.storage.local.get(KEY);
  const s = r[KEY] || {};
  $('gid').value = s.googleClientId || '';
  $('ghid').value = s.githubClientId || '';
  $('part').value = s.partSize || 25000;
  $('redirect').textContent = chrome.identity.getRedirectURL();
  renderAccounts();
}

async function save() {
  const settings = {
    googleClientId: $('gid').value.trim(),
    githubClientId: $('ghid').value.trim(),
    partSize: Math.max(1000, parseInt($('part').value, 10) || 25000)
  };
  await chrome.storage.local.set({ [KEY]: settings });
  $('status').textContent = 'Saved.';
  setTimeout(() => { $('status').textContent = ''; }, 2500);
}

async function renderAccounts() {
  const box = $('accounts');
  box.textContent = '';
  let data;
  try { data = await chrome.runtime.sendMessage({ type: 'dsx:accounts' }); } catch (e) { box.textContent = 'Could not load accounts.'; return; }
  const rows = [
    ...data.google.map((a) => ({ provider: 'google', ...a })),
    ...data.github.map((a) => ({ provider: 'github', ...a }))
  ];
  if (!rows.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'No accounts connected yet. Connect one from the export window on ChatGPT or Gemini.'; box.append(p); return; }
  rows.forEach((a) => {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('span');
    label.textContent = `${a.provider === 'google' ? 'Google' : 'GitHub'}: ${a.label}`;
    const btn = document.createElement('button');
    btn.textContent = 'Disconnect';
    btn.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'dsx:disconnect', provider: a.provider, id: a.id });
      renderAccounts();
    });
    row.append(label, btn);
    box.append(row);
  });
}

$('save').addEventListener('click', save);
load();
