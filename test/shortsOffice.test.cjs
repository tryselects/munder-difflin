'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
  realpathSync,
  rmSync,
} = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const load = require('./load-ts.cjs');
const { firstDispatch, shortsTeam, sourceKind, isStudioProvider } = load('src/shared/shortsOffice.ts');
const { nextShortsHome, provisionShortsOffice } = load('src/main/shortsOffice.ts');

const skills = join(__dirname, '..', 'resources', 'skills');
function fixture(t) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'new shorts office ')));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  return {
    parent,
    setup: {
      home: nextShortsHome(parent),
      consent: true,
      provider: 'codex',
      ko: true,
      autoMode: false,
      telemetry: false,
      source: 'https://www.youtube.com/@MrBeast/videos',
    },
  };
}
test('first run offers an actual lead, researcher, editor and reviewer, including the editing of titles', () => {
  const team = shortsTeam(true);
  assert.deepEqual(
    team.map((a) => a.name),
    ['Alex', 'Mia', 'Jay', 'Zoe'],
  );
  assert.deepEqual(
    team.map((a) => a.id),
    ['god', 'researcher', 'editor', 'reviewer'],
  );
  assert.match(team[2].job, /제목·자막/);
  assert.equal(isStudioProvider('claude'), true);
  assert.equal(isStudioProvider('custom'), false);
  for (const bad of [
    '',
    'javascript:alert(1)',
    'http://example.org/file',
    'https://login:pwd@example.org',
    'a.mov',
    '/tmp/input.exe',
    'https://x\ncmd',
  ]) {
    assert.equal(sourceKind(bad), null);
  }
  const channel = 'https://www.youtube.com/@MrBeast/videos';
  assert.equal(sourceKind(channel), 'channel');
  assert.match(firstDispatch(channel, true), /100개.*1~3편/);
  assert.match(firstDispatch(channel, true), /외부 게시나 유료 서비스/);
  assert.equal(sourceKind('https://youtu.be/abcd'), 'url');
  assert.equal(sourceKind('/tmp/촬영 01.MOV'), 'file');
  assert.equal(sourceKind('C:\\Footage\\video.mp4'), 'file');
  assert.doesNotMatch(firstDispatch('https://youtu.be/abcd', false), /100 Shorts/);
});

test('new offices have editable roles, skills and no queued requests. Existing files survive collisions', async (t) => {
  const { parent, setup } = fixture(t);
  const { home } = setup;
  await provisionShortsOffice(setup, skills);
  const roster = JSON.parse(readFileSync(join(home, 'roster.json'), 'utf8'));
  const registry = JSON.parse(readFileSync(join(home, 'hive', 'registry.json'), 'utf8'));
  assert.equal(roster.selectedId, 'god');
  assert.deepEqual(roster.queues, {});
  assert.equal(roster.agents.length, 4);
  assert.equal(registry.godId, 'god');
  assert.deepEqual(readdirSync(join(home, 'outputs')), []);
  for (const { id, name } of shortsTeam(true)) {
    const agent = registry.agents[id];
    assert.equal(agent.name, name);
    assert.equal(agent.provider, 'codex');
    assert.equal(agent.sleeping, true);
    const path = join(home, 'hive', 'agents', id);
    const prompt = readFileSync(join(path, 'studio-role.md'), 'utf8');
    if (id === 'editor') assert.match(prompt, /title.*captions/);
    assert.ok(!prompt.includes(setup.source));
    assert.ok(existsSync(join(path, '.claude', 'skills', 'channel-research', 'SKILL.md')));
  }
  const keep = join(home, 'outputs', 'keep.mp4');
  writeFileSync(keep, 'original');
  assert.equal(nextShortsHome(parent), join(parent, 'Shorts Studio 2'));
  await assert.rejects(provisionShortsOffice(setup, skills), { code: 'EEXIST' });
  assert.equal(readFileSync(keep, 'utf8'), 'original');
});
test('invalid sources and custom commands leave the destination untouched', async (t) => {
  const { parent, setup } = fixture(t);
  await assert.rejects(provisionShortsOffice({ ...setup, source: join(parent, 'missing.mp4') }, skills));
  await assert.rejects(provisionShortsOffice({ ...setup, home: join(parent, 'Another office') }, skills));
  await assert.rejects(provisionShortsOffice({ ...setup, provider: 'custom' }, skills));
  await assert.rejects(provisionShortsOffice({ ...setup, consent: false }, skills));
  assert.deepEqual(readdirSync(parent), []);
});
