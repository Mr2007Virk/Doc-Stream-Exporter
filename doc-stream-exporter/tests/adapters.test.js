const test = require('node:test');
const assert = require('node:assert/strict');

global.DSX = {};
const adapters = require('../content/adapters.js');

test('ChatGPT parser preserves message IDs, parent links, timestamps and order', () => {
  const parsed = adapters.adapters.chatgpt.parse({
    title: 'Metadata test',
    current_node: 'assistant-node',
    mapping: {
      'user-node': {
        id: 'user-node',
        parent: null,
        message: {
          id: 'message-user-1',
          create_time: 1796121000,
          author: { role: 'user' },
          content: { parts: ['Please keep the source reference.'] },
          metadata: { attachments: [{ id: 'file-1', name: 'notes.pdf', mime_type: 'application/pdf' }] }
        }
      },
      'assistant-node': {
        id: 'assistant-node',
        parent: 'user-node',
        message: {
          id: 'message-assistant-1',
          create_time: 1796121060,
          author: { role: 'assistant' },
          content: { parts: ['I will preserve it.'] }
        }
      }
    }
  });

  assert.equal(parsed.segments.length, 2);
  assert.equal(parsed.segments[0].id, 'message-user-1');
  assert.equal(parsed.segments[0].messageId, 'message-user-1');
  assert.equal(parsed.segments[0].parentId, null);
  assert.equal(parsed.segments[0].timestamp, 1796121000);
  assert.equal(parsed.segments[1].parentNodeId, 'user-node');
  assert.equal(parsed.segments[1].parentId, 'message-user-1');
  assert.equal(parsed.segments[1].order, undefined);
  assert.equal(parsed.attachments[0].messageId, 'message-user-1');
  assert.deepEqual(parsed.attachments[0].messageIds, ['message-user-1']);
  assert.equal(parsed.attachments[0].messageRef, 'id:message-user-1');
});

test('duplicate ChatGPT attachment keeps all source message relationships', () => {
  const parsed = adapters.adapters.chatgpt.parse({
    current_node: 'node-2',
    mapping: {
      'node-1': {
        id: 'node-1',
        parent: null,
        message: {
          id: 'm-1', author: { role: 'user' },
          content: { parts: ['first'] },
          metadata: { attachments: [{ id: 'same-file', name: 'shared.pdf' }] }
        }
      },
      'node-2': {
        id: 'node-2',
        parent: 'node-1',
        message: {
          id: 'm-2', author: { role: 'user' },
          content: { parts: ['second'] },
          metadata: { attachments: [{ id: 'same-file', name: 'shared.pdf' }] }
        }
      }
    }
  });

  assert.equal(parsed.attachments.length, 1);
  assert.deepEqual(parsed.attachments[0].messageIds, ['m-1', 'm-2']);
  assert.deepEqual(parsed.attachments[0].messageRefs, ['id:m-1', 'id:m-2']);
});
