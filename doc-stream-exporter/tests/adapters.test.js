const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

global.DSX = {};
require('../shared.js');
const adapters = require('../content/adapters.js');

test('ChatGPT zero-cost session parser reconstructs active chain, alternate branches, timestamps, and uploaded PDF/ZIP attachments', () => {
  const parsed = adapters.adapters.chatgpt.parse({
    title: 'Extension Activation Design',
    create_time: 1764660000,
    current_node: 'n2',
    mapping: {
      root: { id: 'root', parent: null, message: null },
      n1: {
        id: 'n1',
        parent: 'root',
        message: {
          id: 'msg-u1',
          author: { role: 'user' },
          create_time: 1764660010,
          content: { parts: ['See my roadmap PDF and zip'] },
          metadata: {
            attachments: [
              { id: 'file-roadmap-1', name: 'Doc_Stream_Exporter_Project_Record_and_Roadmap(1).pdf', mime_type: 'application/pdf', size: 41225 },
              { id: 'file-src-zip', name: 'files.zip', mime_type: 'application/zip', size: 50308 }
            ]
          }
        }
      },
      n2: {
        id: 'n2',
        parent: 'n1',
        message: {
          id: 'msg-a1',
          author: { role: 'assistant' },
          create_time: 1764660020,
          content: { parts: ['Active branch response with sandbox:/mnt/data/output.csv'] },
          metadata: {}
        }
      },
      n2_alt: {
        id: 'n2_alt',
        parent: 'n1',
        message: {
          id: 'msg-a1-alt',
          author: { role: 'assistant' },
          create_time: 1764660015,
          content: { parts: ['Earlier regenerated branch reply'] },
          metadata: {}
        }
      }
    }
  });

  assert.equal(parsed.title, 'Extension Activation Design');
  assert.equal(parsed.segments.length, 3);
  assert.equal(parsed.capture.alternateBranchMessageCount, 1);
  assert.match(parsed.segments[2].text, /\[Alternate branch\]/);
  assert.equal(parsed.attachments.length, 3);
  assert.deepEqual(
    parsed.attachments.map((a) => a.name),
    ['Doc_Stream_Exporter_Project_Record_and_Roadmap(1).pdf', 'files.zip', 'output.csv']
  );
});

test('ChatGPT getConversationId supports both standalone /c/<id> and Project /g/g-p-.../c/<id> URLs', () => {
  assert.equal(
    adapters.adapters.chatgpt.getConversationId('/g/g-p-6b0e7781-mega-doc-exporter/c/6b0e748e-8954-83ee-b658-1ca7f82e4a10'),
    '6b0e748e-8954-83ee-b658-1ca7f82e4a10'
  );
  assert.equal(
    adapters.adapters.chatgpt.getConversationId('/c/69a869f5-5158-83ac-b068-b2fa0414b968'),
    '69a869f5-5158-83ac-b068-b2fa0414b968'
  );
});

test('Gemini adapter remains rendered-page only', () => {
  assert.equal(adapters.adapters.gemini.fetchConversation, null);
});

test('attachment discovery tolerates malformed percent-encoding and ignores inline GitHub blob links', () => {
  const dom = new JSDOM(`
    <main>
      <div data-message-author-role="assistant">
        <a href="https://files.oaiusercontent.com/bad%ZZ.pdf">Download report</a>
        <a href="https://github.com/Mr2007Virk/Doc-Stream-Exporter/blob/main/README.md">README.md</a>
      </div>
    </main>
  `, { url: 'https://chatgpt.com/c/test' });
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.DSX.uiHost = null;
  const found = adapters.discoverDomAttachments(dom.window.document.querySelector('main'));
  assert.equal(found.length, 1);
  assert.ok(found[0].url.endsWith('/bad%ZZ.pdf'));
  dom.window.close();
});
