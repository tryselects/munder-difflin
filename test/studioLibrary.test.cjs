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
