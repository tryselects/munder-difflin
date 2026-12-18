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

const { studioTimeline, pendingDispatches } = require('./load-ts.cjs')('src/shared/studioChat.ts');
const { buildInboxWake } = require('./load-ts.cjs')('src/shared/hiveNudge.ts');
const { chatText, deliveryBrief } = require('./load-ts.cjs')('src/shared/officeOutputs.ts');
function message(n, from, to, body, act = 'request') {
  return {
    id: 'msg-' + n,
    subject: 'update',
    body,
    from,
    to,
    act,
    conversation: 'conv-test',
    created_at: new Date(n * 1000).toISOString(),
  };
}
const request = message(1, 'human', 'god', 'make a short' + deliveryBrief('/office/outputs'));
const assignment = message(2, 'god', 'editor', 'edit');
const returned = message(3, 'editor', 'god', 'ready', 'done');
const done = message(4, 'god', 'human', 'outputs/editor/conv-test/v03/a.mp4', 'done');

test('dispatch persists without a sent log, with scoped handoffs and a delivery link', () => {
  const mail = [done, returned, assignment, request, request, message(5, 'writer', 'reviewer', 'private')];
  const rows = studioTimeline([], mail, 'god');
  assert.equal(rows.length, 3);
  assert.ok(rows[0].mine);
  assert.equal(chatText(rows[0].text), 'make a short');
  assert.deepEqual(rows[1].handoffs, [assignment, returned]);
  assert.equal(rows[2].delivery, done);
  assert.deepEqual(studioTimeline([], mail, 'editor')[0].handoffs, [assignment, returned]);
  assert.deepEqual(studioTimeline([], mail, 'absent'), []);
});
test('only a complete, single pending human dispatch admits live assistant updates', () => {
  const wake = (msgs) => user(buildInboxWake(msgs).text, 1000);
  const items = [
    wake([request]),
    reply('started', 1100),
    wake([assignment]),
    reply('internal', 1200),
    wake([request, assignment]),
    reply('mixed', 1300),
  ];
  const chat = (mail) =>
    conversationRows(items, [], 0, false, pendingDispatches(mail, 'god')).map((row) => row.text);
  assert.deepEqual(chat([request]), ['started']);
  assert.deepEqual(chat([request, done]), []);
  assert.deepEqual(chat([]), []);
});

const { lastDirectMessage } = require('./load-ts.cjs')('src/shared/studioChat.ts');
test('DM list scopes replies to the recipient and excludes internal traffic', () => {
  const mail = [request, assignment, returned, done];
  const turns = [user('internal', 5000), reply('not a DM', 5500)];
  assert.equal(lastDirectMessage('editor', [], mail, turns, 5000), undefined);
  assert.equal(lastDirectMessage('god', [], mail, turns, 5000).text, done.body);
  const log = [{ id: '1', text: 'choose a cut', ts: 6000, status: 'sent' }];
  assert.equal(lastDirectMessage('editor', log, mail, turns, 6500), undefined);
  const messages = [
    ...turns,
    user('choose a cut', 6100),
    reply('cut two', 6200),
    user('auto', 6300),
    reply('internal', 6400),
  ];
  assert.equal(lastDirectMessage('editor', log, mail, messages, 5000).text, 'cut two');
  log.push({ id: '2', text: 'try cut three', ts: 7000, status: 'queued' });
  assert.equal(lastDirectMessage('editor', log, mail, messages, 5000).status, 'queued');
  log[1].status = 'dropped';
  assert.equal(lastDirectMessage('editor', log, mail, messages, 5000).text, 'cut two');
});
