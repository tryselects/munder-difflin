const { test } = require('node:test');
const assert = require('node:assert/strict');
const { outputProjects, mentionsFile } = require('./load-ts.cjs')('src/shared/studioLibrary.ts');
const file = (relative, modified = 1) => ({
  relative,
  id: relative,
  modified,
  kind: relative.endsWith('.mp4') ? 'video' : 'text',
});
const v2 = file('editor/conv-a/v02/my film-v02.mp4', 100);
const v10 = file('editor/conv-a/v10/my film-v10.mp4');
const delivery = {
  act: 'done',
  to: 'human',
  subject: 'Our short',
  body: 'Final: /a b/outputs/' + v10.relative + ' 입니다.',
};
const owners = ['editor', 'reviewer', 'writer'];

test('groups across artists, keeps all files and starts at the delivered film even after new drafts', () => {
  const files = [
    file('reviewer/conv-a/v10/review.md', 500),
    file('writer/conv-a/v01/script.srt'),
    file('editor/conv-a/v02/check.md'),
    file('editor/conv-a/v10/captions.ass'),
    file('editor/conv-a/v11/my film-v11.mp4'),
    file('editor/conv-a/v02/another film-v02.mp4'),
    v2,
    v10,
  ];
  const [p, other] = outputProjects([...files, file('editor/conv-b/v01/other.mp4')], [delivery], owners);
  assert.equal(other.key, 'conv-b');
  assert.equal(p.title, 'Our short');
  assert.equal(p.primary.file, v10);
  assert.equal(p.primary.delivered, true);
  assert.equal(p.sections.previous.length, 2);
  assert.equal(p.sections.videos.length, 3);
  assert.equal(p.sections.review.length, 1);
  assert.equal(p.sections.captions.length, 2);
  assert.equal(
    new Set(
      Object.values(p.sections)
        .flat()
        .map((e) => e.file.id),
    ).size,
    files.length,
  );
});
test('uses numeric versions and never infers delivery from a path prefix, draft, or internal message', () => {
  assert.equal(mentionsFile({ ...delivery, body: delivery.body.replace('.mp4', '.mp4.bak') }, v10), false);
  const [p] = outputProjects(
    [v2, v10],
    [
      { ...delivery, to: 'editor' },
      { ...delivery, act: 'request' },
    ],
    owners,
  );
  assert.equal(p.primary.file, v10);
  assert.equal(p.primary.delivered, false);
});
test('supports loose files and manually named folders', () => {
  const projects = outputProjects(
    [file('clip.mp4'), file('writer/episode/script.txt'), file('editor/episode/film.mp4')],
    [],
    owners,
  );
  assert.equal(projects.length, 2);
  assert.equal(projects.find((p) => p.key === 'episode').entries.length, 2);
});

const { latestOutputs, workOrders, subtitleCues } = require('./load-ts.cjs')('src/shared/studioLibrary.ts');
test('gallery keeps the latest version of every film, not an earlier delivery or its review artifacts', () => {
  const v11 = file('editor/conv-a/v11/my film-v11.mp4');
  const second = file('editor/conv-a/v02/second-v02.mp4');
  const [g] = outputProjects(
    [v2, v10, v11, second, file('reviewer/conv-a/v10/check.md')],
    [delivery],
    owners,
  );
  assert.deepEqual(
    latestOutputs(g)
      .map((e) => e.file.id)
      .sort(),
    [second.id, v11.id].sort(),
  );
  assert.equal(g.entries.length, 5);
});
test('orders join by exact conversation or folder, never by channel or recency', () => {
  const groups = outputProjects(
    [
      v10,
      file('editor/conv-aa/v01/other.mp4'),
      file('editor/long-123/v01/third.mp4'),
      file('channel-research/demo/채널 분석 보고서.md'),
    ],
    [],
    owners,
  );
  const steps = [
    'conv-a · notes',
    'conv-a · brief',
    'conv-aa · brief',
    'long-123 · brief',
    'conv-research · outputs/channel-research/demo/',
    '',
  ].map((description, i) => ({
    id: String(i),
    title: 'Channel | Step ' + i,
    description,
    status: i ? 'done' : 'blocked',
    createdAt: '2026-01-01',
  }));
  const jobs = workOrders(steps, groups);
  assert.equal(jobs.length, 5);
  assert.equal(jobs[0].status, 'blocked');
  assert.deepEqual(
    jobs.map((j) => j.related.map((g) => g.key)),
    [['conv-a'], ['conv-aa'], ['long-123'], ['channel-research/demo'], []],
  );
  assert.equal(jobs[0].items.length, 2);
});
test('reads multiline SRT and WebVTT cue starts and skips invalid blocks', () => {
  assert.deepEqual(
    subtitleCues(
      'WEBVTT\r\n\r\n1\r\n00:00:03,456 --> 00:00:04,000\r\n첫\r\n장면\r\n\r\n00:11.010 --> 00:13.090\r\n<b>두 번째</b>\n\ninvalid',
    ),
    [
      { at: 3.456, text: '첫 장면' },
      { at: 11.01, text: '두 번째' },
    ],
  );
});

test('a review file attached to a delivery stays in the inspector, not the gallery', () => {
  const review = file('editor/conv-a/v10/검수.md');
  const [group] = outputProjects(
    [v10, review],
    [{ ...delivery, body: delivery.body + ' outputs/' + review.relative }],
    owners,
  );
  assert.equal(group.sections.review[0].file, review);
  assert.deepEqual(
    latestOutputs(group).map((entry) => entry.file),
    [v10],
  );
});

test('working notes stay accessible in a film but standalone documents remain visible', () => {
  const notes = [file('writer/conv-a/title-v1.md'), file('researcher/conv-a/selection-v1.md')];
  const [film] = outputProjects([v10, ...notes], [delivery], owners);
  assert.equal(film.entries.length, 3);
  assert.deepEqual(
    latestOutputs(film).map((entry) => entry.file),
    [v10],
  );
  const [docs] = outputProjects(notes, [], owners);
  assert.equal(latestOutputs(docs).length, 2);
});

test('previous materials stay attributed and attached when their original creator is archived', () => {
  const { previousMaterials, resultSummary } = require('./load-ts.cjs')('src/shared/studioLibrary.ts');
  const previous = ['title.md', 'captions.srt', 'timing.json'].map((f) =>
    file('retired/episode-111/v01/' + f),
  );
  const latest = [file('editor/episode-111/v02/short.mp4'), file('editor/episode-111/v02/short.srt')];
  for (const ids of [['editor', 'retired'], ['editor']]) {
    const groups = outputProjects([...previous, ...latest], [], ids);
    assert.equal(groups.length, 1);
    const [group] = groups;
    assert.equal(group.key, 'episode-111');
    assert.deepEqual(
      latestOutputs(group).map((e) => e.file),
      latest,
    );
    assert.deepEqual(new Set(previousMaterials(group).map((e) => e.file)), new Set(previous));
    assert.equal(group.entries.length, 5);
    const [task] = workOrders(
      [
        {
          id: 'SST-16',
          title: '재제작 | 편집',
          status: 'done',
          description: 'episode-111 · source',
          createdAt: '2026-01-01',
        },
      ],
      groups,
    );
    assert.equal(task.related[0], group);
  }
  const written = '5.61초에서 1.67초로 줄여 표정을 살렸다. Zoe에게 인계. outputs/editor/v04/short.mp4';
  assert.equal(resultSummary(written), '5.61초에서 1.67초로 줄여 표정을 살렸다. Zoe에게 인계.');
});

test('separate captions of the same age stay available, regardless of the name of the author', () => {
  const inputs = [
    'jay/job/v03/main.mp4',
    'jay/job/v03/main.srt',
    'mia/job/v03/ko.srt',
    'mia/job/v02/dialogue.srt',
  ].map((f) => file(f));
  const [group] = outputProjects(inputs, [], ['jay', 'mia']);
  assert.deepEqual(new Set(latestOutputs(group).map((e) => e.file)), new Set(inputs.slice(0, 3)));
});
