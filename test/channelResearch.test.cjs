const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const load = require('./load-ts.cjs');
const { listOutputs } = load('src/main/officeOutputs.ts');
const { outputProjects, scopeReferences } = load('src/shared/studioLibrary.ts');
const { channelUrl, channelBrief, chatText, CHANNEL_REPORT, SCENE_REPORT } = load(
  'src/shared/officeOutputs.ts',
);

test('only channel URLs create an analysis order and internal instructions stay out of chat', () => {
  const url = channelUrl('https://www.youtube.com/@MrBeast/videos');
  assert.equal(url, 'https://www.youtube.com/@MrBeast/shorts');
  assert.equal(
    channelUrl('https://youtube.com/@채널명/shorts?feature=shared'),
    'https://www.youtube.com/@채널명/shorts',
  );
  for (const bad of [
    'https://youtube.com/shorts/1',
    'https://youtube.com.evil/@foo',
    'https://youtube.com/@foo;echo',
    'http://localhost/',
  ])
    assert.equal(channelUrl(bad), undefined);
  const msg = channelBrief(url, true, '/test dir');
  assert.match(msg, /selection.json/);
  assert.doesNotMatch(chatText(msg), /Studio research|SKILL.md/);
  assert.match(chatText(msg), /1~3편/);
});
test('channel landing opens the report and only selected evidence is enumerated', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shorts-channel-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'channel-research', 'Example');
  for (const id of ['abcd1234567', 'efgh1234567']) {
    const ref = path.join(project, 'references', id);
    fs.mkdirSync(path.join(ref, 'ref_stems'), { recursive: true });
    fs.writeFileSync(path.join(ref, 'ref_stems', 'music.wav'), 'data');
    fs.writeFileSync(path.join(ref, 'reference.mp4'), 'test');
    fs.writeFileSync(path.join(ref, SCENE_REPORT), 'evidence');
  }
  fs.writeFileSync(path.join(project, CHANNEL_REPORT), 'report');
  const landing = await listOutputs(dir);
  assert.equal(landing.references.Example.length, 2);
  assert.equal(landing.files.length, 1);
  assert.equal((await listOutputs(dir, 'Example/../../')).files.length, 1);
  const detail = await listOutputs(dir, 'Example/abcd1234567');
  assert.equal(detail.files.length, 4);
  assert.ok(detail.files.every((f) => !f.relative.includes('efgh1234567')));
  const projects = outputProjects(detail.files, [], ['researcher']);
  assert.equal(projects.length, 1);
  assert.equal(projects[0].sections.scenes.length, 1);
  assert.equal(projects[0].primary.file.relative, 'channel-research/Example/' + CHANNEL_REPORT);
});

test('renderer can switch references after a reload of a previous Classic process', () => {
  const prefix = 'channel-research/Example/';
  const list = {
    files: [CHANNEL_REPORT, 'references/aaaaaaaaaaa/frames.jpg', 'references/bbbbbbbbbbb/frames.jpg'].map(
      (relative) => ({ relative: prefix + relative }),
    ),
    limited: false,
  };
  const result = scopeReferences(list, 'Example/bbbbbbbbbbb');
  assert.deepEqual(result.references.Example, ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.equal(result.files.length, 2);
  assert.equal(result.files[1].relative, prefix + 'references/bbbbbbbbbbb/frames.jpg');
});

test('production binds the exact analysis folder and keeps the internal brief out of chat', () => {
  const { referenceBrief, usesReference } = load('src/shared/officeOutputs.ts');
  const order = referenceBrief('/skills path', 'MrBeast-123', 'rqsRdfdN4uI');
  assert.match(order, /outputs\/channel-research\/MrBeast-123/);
  assert.match(order, /rqsRdfdN4uI/);
  assert.match(order, /reference-short-editor-v0/);
  assert.match(order, /fresh independent judge/);
  assert.match(order, /review.py judge before review.py release/);
  assert.match(referenceBrief('/skills', 'Other'), /PD selects/);
  assert.equal(chatText('작업' + order), '작업');
  assert.throws(() => referenceBrief('/skill', '../old', 'rqsRdfdN4uI'));
  assert.throws(() => referenceBrief('/skill', 'run', '../abc'));
  assert.ok(usesReference('이 분석 결과로 쇼츠 제작해 줘'));
  assert.ok(usesReference('use the reference for a short'));
  assert.equal(usesReference('일정이 어떻게 돼?'), false);
});
