const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

test('Live Recording 1 & 2 regression: real ChatGPT sidebar with /g/g-p-.../c/... chats, 3 hover buttons per project, top nav icons, and UI.projectPicker mount + Open folder', async () => {
  const dom = new JSDOM(`<!doctype html><html><body>
    <nav aria-label="Chat history">
      <div>
        <button aria-label="New chat"><svg><path d="M10 2v16"/></svg>New chat</button>
        <button aria-label="Library"><svg><path d="M3 4h18"/></svg>Library</button>
        <button aria-label="Plugins"><svg><path d="M10 10h4"/></svg>Plugins</button>
      </div>
      <section aria-label="Pinned">
        <a href="/c/pinned-1">Python zip upgrade success</a>
      </section>
      <section aria-label="Projects">
        <div>
          <h2>Projects</h2>
          <button aria-label="Project sidebar options">...</button>
          <button aria-label="Add new project">+</button>
        </div>
        <div>
          <a href="/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/project">Mega-doc-exporter</a>
          <button aria-label="Project actions for Mega-doc-exporter" aria-haspopup="menu">...</button>
          <button aria-label="New chat in Mega-doc-exporter">+</button>
          <a href="/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/c/6b1162f1-eeb4">Documentation status update</a>
          <a href="/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/c/6b0e748e-8954">Extension Activation Design</a>
        </div>
        <div>
          <a href="/g/g-p-6b09bac290888191ab3ab25fa573532d-philosophy-work/project">Philosophy work</a>
          <button aria-label="Project actions for Philosophy work" aria-haspopup="menu">...</button>
          <button aria-label="New chat in Philosophy work">+</button>
          <a href="/g/g-p-6b09bac290888191ab3ab25fa573532d-philosophy-work/c/6ad44423-89b0">Cursed With Knowledge</a>
        </div>
        <button>Show more</button>
      </section>
      <section aria-label="Recents">
        <h2>Recents</h2>
        <a href="/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/c/6b1162f1-eeb4">Documentation status update</a>
        <a href="/c/recent-standalone-1">Assign Section IDs</a>
      </section>
    </nav>
    <main></main>
  </body></html>`, {
    url: 'https://chatgpt.com/g/g-p-6b0e77810024819185e1df06fa7d2ba6-mega-doc-exporter/c/6b1162f1-eeb4',
    pretendToBeVisual: true
  });

  global.document = dom.window.document;
  global.location = dom.window.location;
  global.getComputedStyle = dom.window.getComputedStyle;
  global.MutationObserver = dom.window.MutationObserver;
  global.DSX = {};

  ['../shared.js', '../content/scanner.js', '../content/ui.js', '../content/project.js'].forEach((m) => {
    delete require.cache[require.resolve(m)];
    require(m);
  });

  const sections = await global.DSX.project.discoverSections();
  const pinned = sections.find((s) => s.name === 'Pinned');
  const projects = sections.find((s) => s.name === 'Projects');
  const recents = sections.find((s) => s.name === 'Recents');

  assert.deepEqual(pinned.conversations.map((c) => c.title), ['Python zip upgrade success']);
  assert.deepEqual(projects.folders.map((f) => f.title), ['Mega-doc-exporter', 'Philosophy work']);
  assert.deepEqual(
    projects.conversations.map((c) => c.title),
    ['Documentation status update', 'Extension Activation Design', 'Cursed With Knowledge']
  );
  assert.deepEqual(recents.conversations.map((c) => c.title), ['Assign Section IDs']);

  global.DSX.ui.mount();
  let openFolderCalls = 0;
  global.DSX.ui.projectPicker(sections, () => {}, async () => {
    openFolderCalls++;
    return sections;
  });

  const shadow = global.DSX.uiHost.shadowRoot;
  const projSecBtn = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent.startsWith('Projects ('));
  assert.ok(projSecBtn);
  projSecBtn.click();

  const folderOpenBtn = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Open folder');
  assert.ok(folderOpenBtn);
  await folderOpenBtn.click();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(openFolderCalls, 1);
  const toasts = Array.from(shadow.querySelectorAll('.toast')).map((t) => t.textContent);
  assert.deepEqual(toasts, []);
  dom.window.close();
});

test('Live Recording 3 & 4 regression: DOM scanner walks upward from message node to outer scroller and strips duplicate sr-only prefixes', async () => {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="outer-chat-scroller" style="overflow-y:auto;">
      <main>
        <article class="conversation-turn">
          <div data-message-author-role="user" data-message-id="u1">You said:\nHello world</div>
          <div data-message-author-role="assistant" data-message-id="a1">ChatGPT said:\nHi there!</div>
        </article>
      </main>
    </div>
  </body></html>`, { url: 'https://chatgpt.com/c/outer-scroll-test' });

  global.document = dom.window.document;
  global.location = dom.window.location;
  const outer = dom.window.document.getElementById('outer-chat-scroller');
  Object.defineProperty(outer, 'scrollHeight', { value: 1200, configurable: true });
  Object.defineProperty(outer, 'clientHeight', { value: 400, configurable: true });
  global.getComputedStyle = (n) => ({ overflowY: n === outer ? 'auto' : 'visible' });

  global.DSX = {};
  delete require.cache[require.resolve('../content/scanner.js')];
  require('../content/scanner.js');

  const mainEl = dom.window.document.querySelector('main');
  assert.equal(global.DSX.scanner.findScrollableAncestor(mainEl), outer);

  const segs = global.DSX.scanner.extractSegments(mainEl);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].text, 'You:\n\nHello world');
  assert.equal(segs[1].text, 'ChatGPT:\n\nHi there!');
  dom.window.close();
});
