const { test } = require('node:test');
const assert = require('node:assert/strict');
const { conversationRows } = require('./load-ts.cjs')('src/shared/studioChat.ts');
const user = (text, at) => ({ id: String(at), kind: 'user', text, at });
const reply = (text, at) => ({ ...user(text, at), kind: 'assistant' });

test('only answers to human sends appear in chat, including messages queued during startup', () => {
  const log = [
    { id: 'a', text: 'do this', ts: 10, leftAt: 600000, status: 'delivered' },
    { id: 'b', text: 'another office', ts: 1, status: 'sent' },
  ];
  const items = [
    user('boot', 20),
    reply('checking inbox', 30),
    user('do this', 600001),
    reply('done', 600002),
    user('wake', 600005),
    reply('ready', 600006),
  ];
  assert.deepEqual(
    conversationRows(items, log, 5, false).map((r) => r.text),
    ['do this', 'done'],
  );
  assert.deepEqual(
    conversationRows(items, log, 700000, true).map((r) => r.text),
    ['do this', 'checking inbox', 'done', 'ready'],
  );
});
test('a truncated user turn can match and queued text is shown only in the composer', () => {
  const log = [
    { id: 'a', text: 'cut this\r\nscene', ts: 10, status: 'sent' },
    { id: 'b', text: 'queued', ts: 14, status: 'queued' },
  ];
  const items = [{ ...user('cut this …', 11), truncated: true }, reply('ready', 12)];
  assert.deepEqual(
    conversationRows(items, log, 5, false).map((r) => r.text),
    ['cut this\r\nscene', 'ready'],
  );
});
