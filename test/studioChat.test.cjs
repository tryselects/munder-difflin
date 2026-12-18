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

const { teamTimeline } = require('./load-ts.cjs')('src/shared/studioChat.ts');
test('team chat shows all handoffs and human exchanges in order exactly once', () => {
  const mail = [done, returned, assignment, request, returned];
  const log = {
    editor: [{ id: '1', text: 'choose a cut', ts: 2500, status: 'sent' }],
    reviewer: [{ id: '1', text: 'review it', ts: 5000, status: 'queued' }],
  };
  const history = new Map([
    [
      'editor',
      [user('choose a cut', 2510), reply('cut two', 2600), user('auto', 2700), reply('internal', 2800)],
    ],
  ]);
  const timeline = () => teamTimeline(['god', 'editor', 'reviewer'], mail, log, history, 2000);
  const rows = timeline();
  assert.deepEqual(
    rows.map((r) => [r.from, r.to, chatText(r.text)]),
    [
      ['human', 'god', 'make a short'],
      ['god', 'editor', 'edit'],
      ['human', 'editor', 'choose a cut'],
      ['editor', 'human', 'cut two'],
      ['editor', 'god', 'ready'],
      ['god', 'human', done.body],
      ['human', 'reviewer', 'review it'],
    ],
  );
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert.equal(rows[5].delivery, done);
  assert.equal(rows.at(-1).status, 'queued');
  log.reviewer[0].status = 'dropped';
  assert.equal(timeline().length, 6);
});
test('team chat ignores unrelated old sends and keeps messages from former teammates', () => {
  const other = { id: '2', text: 'different office', ts: 1000, status: 'sent' };
  const rows = teamTimeline(
    ['editor'],
    [message(4, 'former', 'editor', 'handoff')],
    { editor: [other] },
    new Map(),
    3000,
  );
  assert.deepEqual(
    rows.map((r) => r.text),
    ['handoff'],
  );
});

const { withChatRequests } = require('./load-ts.cjs')('src/shared/studioChat.ts');
const task = { id: 'SST-9', title: 'Intro', createdAt: '2026-12-01', status: 'doing', assignee: 'editor' };
test('chat shows only the current open ask as actionable and keeps past decisions in time order', () => {
  const humanQA = [
    { q: 'A?', a: '**Yes**', answeredAt: '2026-12-02' },
    { q: 'B?', dismissedAt: '2026-12-03' },
    { q: 'Earlier open ask' },
    { q: 'Which intro?', askedAt: '2026-12-05', from: 'reviewer' },
  ];
  const message = { id: '1', ts: Date.parse('2026-12-04'), from: 'god', to: 'editor', text: 'Edit' };
  const events = withChatRequests([message], [{ ...task, humanQA }]);
  assert.deepEqual(
    events.map((e) => e.request?.state),
    ['answered', 'dismissed', undefined, 'pending'],
  );
  assert.equal(events[0].request.answer, '**Yes**');
  assert.equal(events[0].from, 'editor');
  assert.equal(events.at(-1).from, 'reviewer');
  assert.equal(events.at(-1).request.taskId, task.id);
  const done = withChatRequests([], [{ ...task, status: 'done', humanQA }]);
  assert.ok(done.every((e) => e.request.state !== 'pending'));
  assert.equal(done.at(-1).request.state, 'closed');
});
test('automatic answer notices are replaced by the recorded answer, ordinary chat is retained', () => {
  const notice = {
    from: 'human',
    to: 'editor',
    ts: 1,
    id: 'mail-0',
    subject: 'HUMAN ANSWER on task "Intro"',
    text: 'The human answered the open question on task SST-9 ("Intro"):\nQ: A?\nA: Yes',
  };
  const normal = { ...notice, id: 'mail-1', text: 'Hey' };
  assert.deepEqual(withChatRequests([notice], []), [notice]);
  const events = withChatRequests([notice, normal], [{ ...task, humanQA: [{ q: 'A?', a: 'Yes' }] }]);
  assert.equal(events.length, 2);
  assert.equal(events[0].id, normal.id);
  assert.equal(events[1].request.answer, 'Yes');
});

const { prepareChatMessage, workBrief, channelBrief } = require('./load-ts.cjs')(
  'src/shared/officeOutputs.ts',
);
const { chatWorkLinks } = require('./load-ts.cjs')('src/shared/studioChat.ts');
const services = {
  teamRoutes: async () => ({ channel: '/skills/research', instructions: '\nUse assigned skills.' }),
  outputFolder: async () => '/studio/outputs',
};

test('the lead receives a single annotated message, while chat shows just the user and attachment', async () => {
  const input = '이 롱폼으로 쇼츠 3개 만들어줘\n\nAttached files:\n- /video/a.mp4 (a.mp4)';
  const { body, conversation } = await prepareChatMessage(
    input,
    { lead: true, deliver: true, suggestion: 'Suggest Jay' },
    services,
  );
  assert.match(conversation, /^conv-[\da-f-]+$/);
  assert.ok(body.includes(workBrief(conversation)));
  assert.match(body, /Suggest Jay/);
  assert.match(body, /reference-short-editor-v0/);
  assert.match(body, /Use assigned skills/);
  assert.ok(body.endsWith(deliveryBrief('/studio/outputs')));
  assert.equal(chatText(body), input);
  assert.equal(body.split('[Studio reference]').length, 2);
  const followup = await prepareChatMessage('진행 상황은?', { lead: true, deliver: false }, {});
  assert.notEqual(followup.conversation, conversation);
  assert.match(followup.body, /For questions or discussion, just reply/);
  assert.equal(chatText(followup.body), '진행 상황은?');
});

test('recipient and command boundaries survive the unified composer', async () => {
  const text = '쇼츠의 제목 수정해 줘';
  const options = { lead: false, deliver: true, suggestion: 'should not leak' };
  const direct = await prepareChatMessage(text, options, { outputFolder: services.outputFolder });
  assert.equal(direct.body, text + deliveryBrief('/studio/outputs'));
  assert.equal(direct.conversation, undefined);
  const raw = await prepareChatMessage(text, { ...options, deliver: false }, {});
  assert.equal(raw.body, text);
  for (const cmd of ['/compact', '/clear', '/review shorts']) {
    assert.deepEqual(await prepareChatMessage(cmd, { lead: true, deliver: true }, {}), { body: cmd });
  }
  const local = await prepareChatMessage(
    '/Users/me/src.mp4 쇼츠로 만들어줘',
    { lead: true, deliver: true },
    services,
  );
  assert.ok(local.body.includes('[Studio reference]'));
  assert.ok(local.body.includes('[Studio delivery]'));
});

test('a missing skill or output directory fails before the queue receives a partial request', async () => {
  const opts = { lead: true, deliver: true };
  await assert.rejects(
    prepareChatMessage('make a short', opts, {
      ...services,
      teamRoutes: async () => {
        throw Error('routes unavailable');
      },
    }),
    /routes unavailable/,
  );
  await assert.rejects(
    prepareChatMessage('make a short', opts, {
      ...services,
      outputFolder: async () => {
        throw Error('bad directory');
      },
    }),
    /output-folder/,
  );
});

test('chat links only real ledger work to the corresponding request and delivery', async () => {
  const { body, conversation } = await prepareChatMessage(
    'edit this',
    { lead: true, deliver: true },
    services,
  );
  const entry = { id: 'new', text: body, ts: 6000, status: 'sent', conversation };
  const timeline = () =>
    teamTimeline(['god'], [request, assignment, returned, done], { god: [entry] }, new Map(), 0);
  const rows = timeline();
  assert.equal(chatWorkLinks(rows, []).size, 0);
  const ledger = [
    { ...task, id: 'SST-10', conversation },
    { ...task, id: 'SST-11', description: 'conv-test · details' },
    { ...task, id: 'SST-12', description: 'conv-test2 · details' },
  ];
  const links = chatWorkLinks(rows, ledger);
  assert.equal(links.size, 3);
  assert.equal(links.get(rows[0].id), 'conv-test');
  assert.equal(links.get(rows[3].id), 'conv-test');
  assert.equal(links.get(rows[4].id), conversation);
  for (const status of ['failed', 'queued', 'dropped']) {
    entry.status = status;
    assert.equal(chatWorkLinks(timeline(), ledger).has(rows[4].id), false);
  }
});

test('one exact handoff links legacy work, never a prefix, a guess or an ambiguous ticket', () => {
  const ledger = [
    { ...task, id: 'SST-1', description: 'my-work · demo' },
    { ...task, id: 'SST-12', conversation: 'conv-else' },
  ];
  const row = { id: 'old', from: 'god', to: 'editor', subject: 'SST-1 | update', text: 'ok' };
  const links = chatWorkLinks(
    [
      row,
      { ...row, id: 'repeat' },
      { ...row, id: 'unrelated', subject: 'SST-11' },
      { ...row, id: 'two', subject: 'SST-1 and SST-12' },
      { ...row, id: 'asked', from: 'human', subject: 'SST-12' },
    ],
    ledger,
  );
  assert.deepEqual([...links], [['old', 'my-work']]);
});

test('channel analysis is readable in chat and keeps the reference evidence contract', () => {
  const url = 'https://www.youtube.com/@example/shorts';
  const body = channelBrief(url, true, '/skills') + workBrief('conv-research');
  const shown = chatText(body);
  assert.ok(shown.endsWith(url));
  assert.match(shown, /100편.*1~3편/);
  assert.doesNotMatch(shown, /Studio |skills|conv-/);
  assert.match(body, /Use ONLY metadata for the 100/);
  assert.match(body, /reference-analysis.md and visual-detail.md/);
});
