'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  realpathSync,
  rmSync,
  linkSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { join, dirname } = require('node:path');
const load = require('./load-ts.cjs');
const { readReviews, recordReview } = load('src/main/studioReviews.ts');
const { inspectOutput, listOutputs } = load('src/main/officeOutputs.ts');
const { outputSeries, outputVersion, subtitleCues } = load('src/shared/studioLibrary.ts');
const { nextReview, reviewState, revisionHeader, reviewTime, readRevision } = load(
  'src/shared/studioReview.ts',
);
const { deliveryBrief } = load('src/shared/officeOutputs.ts');
const { draftKey, feedbackScope, readDraft, saveDispatch, settleFeedback } = load(
  'src/renderer/src/store/studioDrafts.ts',
);

function workspace(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'studio reviews ')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
async function make(root, relative) {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'version ' + relative);
  const file = await inspectOutput(root, path);
  return {
    file,
    path,
    submit: (action, previous) => recordReview(root, path, { id: file.id, action, previous }),
  };
}

test('a review follows its cut, reassignment does not split a film, and job IDs remain distinct', () => {
  const series = (relative) => outputSeries({ relative });
  const a = series('jay/shoot-v1/v02/main-v02.mp4');
  assert.equal(a, series('lee/shoot-v1/v03/main-v03.mp4'));
  assert.notEqual(a, series('jay/shoot-v2/v02/main-v02.mp4'));
  assert.notEqual(a, series('jay/shoot-v1/v02/other-v02.mp4'));
  assert.notEqual(a, series('jay/shoot-v1/v02/main-v02.srt'));
  assert.equal(outputVersion('jay/shoot-v2/film.mp4'), 0);
  assert.equal(outputVersion('jay/shoot-v2/v05/short.mp4'), 5);
});

test('two passes, one explicit final per film, durable review events, and stale confirmations refused', async (t) => {
  const root = workspace(t);
  const v2 = await make(root, 'jay/conv-a/v02/clip-v02.mp4');
  const v3 = await make(root, 'other/conv-a/v03/clip-v03.mp4');
  const b = await make(root, 'jay/conv-a/v02/trailer-v02.mp4');
  await assert.rejects(v2.submit('select'));
  await Promise.all([v2.submit('pass'), v3.submit('pass'), b.submit('pass')]);
  assert.equal(reviewState(await readReviews(root)).finals.size, 0);
  const results = await Promise.allSettled([v3.submit('select'), v2.submit('select')]);
  assert.deepEqual(
    results.map((r) => r.status),
    ['fulfilled', 'rejected'],
  );
  await b.submit('select');
  await assert.rejects(v3.submit('withdraw'));
  await v2.submit('select', v3.file.id);
  await assert.rejects(v3.submit('unselect', v3.file.id));
  const log = await readReviews(root);
  const state = reviewState(log);
  assert.equal(log.length, 6);
  assert.equal(state.finals.size, 2);
  assert.equal(state.finals.get(outputSeries(v3.file)).id, v2.file.id);
  assert.equal(state.passed.get(v3.file.id), true);
  assert.equal(state.passed.get(v2.file.id), true);
  assert.equal((await listOutputs(root)).files.length, 3);
  assert.equal((await readReviews(workspace(t))).length, 0);
  await v2.submit('unselect', v2.file.id);
  await v2.submit('withdraw');
  assert.equal(reviewState(await readReviews(root)).passed.get(v2.file.id), false);
  assert.throws(() => nextReview(log, v2.file, { id: v3.file.id, action: 'pass' }));
});

test('replaced files, non-video finals and invalid ledgers cannot silently take over approvals', async (t) => {
  const root = workspace(t);
  const srt = await make(root, 'editor/conv-a/v01/film.srt');
  const film = await make(root, 'editor/conv-a/v01/film.mp4');
  await srt.submit('pass');
  await assert.rejects(srt.submit('select'));
  await film.submit('pass');
  writeFileSync(film.path, 'a different video');
  await assert.rejects(film.submit('select'));
  const newer = await inspectOutput(root, film.path);
  assert.equal(reviewState(await readReviews(root)).passed.has(newer.id), false);
  const path = join(root, '.studio-reviews.json');
  writeFileSync(path, 'not JSON');
  await assert.rejects(srt.submit('withdraw'));
  assert.equal(readFileSync(path, 'utf8'), 'not JSON');
  writeFileSync(path, '[]');
  linkSync(path, join(root, 'another.json'));
  await assert.rejects(readReviews(root));
  await assert.rejects(srt.submit('pass'));
});

test('same-second cues retain milliseconds, version, caption and quote even after playback advances', () => {
  const file = 'jay/film @ "x"/v03/cut-v03.mp4';
  const cues = subtitleCues(
    '8\n00:00:17,050 --> 00:00:17,884\n그렇죠\n\n9\n00:00:17,884 --> 00:00:22,122\n항상 빠른 속도를 원하지만\n',
  );
  const pins = cues.map(({ at, text }, i) => ({ at, cue: { index: i + 8, text } }));
  assert.deepEqual(
    pins.map((p) => reviewTime(p.at)),
    ['00:17.050', '00:17.884'],
  );
  for (const ko of [false, true])
    for (const pin of pins) {
      const msg = revisionHeader(file, pin, ko) + '\n첫 줄\n둘째 줄' + deliveryBrief('/elsewhere/outputs');
      assert.deepEqual(readRevision(msg, file), { pin, body: '첫 줄\n둘째 줄' });
      assert.equal(readRevision(msg, file.replace('v03', 'v02')), null);
    }
  const old = '수정 요청 · "old.mp4" @ 00:17\n의견';
  assert.equal(readRevision(old, 'old.mp4').pin.at, 17);
  assert.equal(readRevision(revisionHeader(file, null, true) + '\nall', file).pin, null);
  assert.equal(reviewTime(59.9999), '01:00.000');
});

test('drafts are isolated by office, task and file. Only the exact successful send may clear its draft', (t) => {
  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const task = { text: '초안', to: 'editor', deliver: true };
  saveDispatch('/one', task);
  assert.deepEqual(readDraft(draftKey('/one', 'dispatch')), task);
  assert.equal(readDraft(draftKey('/two', 'dispatch')), null);
  assert.notEqual(draftKey('/one', 'dispatch:task-1'), draftKey('/one', 'dispatch:task-2'));
  const key = draftKey('/one', feedbackScope('v03'));
  const opinion = {
    text: '수정',
    to: 'editor',
    pin: { at: 17.884, cue: { index: 9, text: '대사' } },
    timed: true,
    pending: 'm1',
  };
  storage.set(key, JSON.stringify(opinion));
  for (const status of ['queued', 'failed', 'dropped'])
    settleFeedback('/one', { id: 'm1', outputId: 'v03', status });
  settleFeedback('/two', { id: 'm1', outputId: 'v03', status: 'sent' });
  settleFeedback('/one', { id: 'm0', outputId: 'v03', status: 'sent' });
  settleFeedback('/one', { id: 'm1', outputId: 'v02', status: 'sent' });
  assert.deepEqual(readDraft(key), opinion);
  settleFeedback('/one', { id: 'm1', outputId: 'v03', status: 'delivered' });
  assert.equal(readDraft(key), null);
  assert.deepEqual(readDraft(draftKey('/one', 'dispatch')), task);
  storage.set(key, '{"text":"draft","to":"editor","pin":{"at":"invalid"}}');
  assert.equal(readDraft(key), null);
});
