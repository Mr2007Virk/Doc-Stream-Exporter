/* Settings page (trusted extension context). */
const KEY = 'dsx_settings';
const $ = (id) => document.getElementById(id);

async function load() {
  const r = await chrome.storage.local.get(KEY);
  const s = r[KEY] || {};
  $('gid').value = s.googleClientId || '';
  $('ghid').value = s.githubClientId || '';
  if ($('ghscope')) $('ghscope').value = s.githubScope === 'repo' ? 'repo' : 'public_repo';
  $('part').value = s.partSize || 25000;
  $('redirect').textContent = chrome.identity.getRedirectURL();
  renderAccounts();
}

async function save() {
  const settings = {
    googleClientId: $('gid').value.trim(),
    githubClientId: $('ghid').value.trim(),
    githubScope: ($('ghscope') && $('ghscope').value === 'repo') ? 'repo' : 'public_repo',
    partSize: Math.max(1000, parseInt($('part').value, 10) || 25000)
  };
  await chrome.storage.local.set({ [KEY]: settings });
  $('status').textContent = 'Saved.';
  setTimeout(() => { $('status').textContent = ''; }, 2500);
}

async function connectPat() {
  const input = $('ghpat');
  const status = $('pat-status');
  const token = (input && input.value || '').trim();
  if (!token) { status.textContent = 'Paste a token first.'; return; }
  status.textContent = 'Verifying…';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'dsx:connect-github-pat', token });
    if (res && res.error) throw new Error(res.error);
    input.value = '';
    status.textContent = 'Connected: ' + res.label;
    renderAccounts();
  } catch (e) {
    status.textContent = e && e.message ? e.message : String(e);
  }
}

async function renderAccounts() {
  const box = $('accounts');
  box.textContent = '';
  let data;
  try { data = await chrome.runtime.sendMessage({ type: 'dsx:accounts' }); } catch (e) { box.textContent = 'Could not load accounts.'; return; }
  const rows = [
    ...(data.google || []).map((a) => ({ provider: 'google', ...a })),
    ...(data.github || []).map((a) => ({ provider: 'github', ...a }))
  ];
  if (!rows.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No accounts connected yet. Local .txt / .md / .json / .zip exports work immediately with zero account setup.';
    box.append(p);
    return;
  }
  rows.forEach((a) => {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('span');
    const scopeSuffix = a.provider === 'github' && a.scope ? ` [${a.scope}]` : '';
    label.textContent = `${a.provider === 'google' ? 'Google' : 'GitHub'}: ${a.label}${scopeSuffix}`;
    const btn = document.createElement('button');
    btn.type = 'button';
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
if ($('connect-pat')) $('connect-pat').addEventListener('click', connectPat);
if ($('copy-redirect')) {
  $('copy-redirect').addEventListener('click', () => {
    const uri = $('redirect').textContent || '';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(uri).then(() => {
        $('status').textContent = 'Copied redirect URI.';
        setTimeout(() => { $('status').textContent = ''; }, 2000);
      });
    }
  });
}
if (typeof document !== 'undefined' && $('gid')) load();
