'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const loadTs = require('./load-ts.cjs');
const { outputFolder, listOutputs, inspectOutput } = loadTs('src/main/officeOutputs.ts');

function home(t) {
  const path = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'office outputs ')));
  t.after(() => fs.rmSync(path, { recursive: true, force: true }));
  return path;
}

test('only finished media and text are listed, with a distinct ID for each version and office', async (t) => {
  const root = await outputFolder(home(t));
  const copy = await outputFolder(home(t));
  for (const dir of [root, copy]) {
    fs.mkdirSync(join(dir, 'jay'));
    for (const name of [
      '쇼츠.MP4',
      'cover.png',
      'notes.srt',
      'captions.ass',
      'cuts.json',
      'track.wav',
      '.unfinished.mp4',
      'links.html',
      'script.svg',
    ]) {
      fs.writeFileSync(join(dir, 'jay', name), 'draft');
    }
  }
  const result = await listOutputs(root);
  assert.deepEqual(result.files.map((f) => f.kind).sort(), [
    'audio',
    'image',
    'text',
    'text',
    'text',
    'video',
  ]);
  assert.equal(result.limited, false);
  const first = result.files.find((f) => f.kind === 'video');
  assert.equal(first.relative, 'jay/쇼츠.MP4');
  assert.notEqual(first.id, (await inspectOutput(copy, join(copy, first.relative))).id);
  const path = join(root, first.relative);
  fs.appendFileSync(path, 'revision');
  assert.notEqual(first.id, (await inspectOutput(root, path)).id);
});

test('outputs reject redirected roots and nested links outside the office', async (t) => {
  const office = home(t);
  const outside = home(t);
  const root = await outputFolder(office);
  const path = join(outside, 'private.txt');
  fs.writeFileSync(path, 'private');
  assert.equal(await inspectOutput(root, path), null);
  fs.linkSync(path, join(root, 'linked.txt'));
  fs.symlinkSync(outside, join(root, 'alias'), 'junction');
  if (process.platform !== 'win32') fs.symlinkSync(path, join(root, 'other.txt'));
  assert.deepEqual((await listOutputs(root)).files, []);
  assert.equal(await inspectOutput(root, join(root, 'alias', 'private.txt')), null);
  const redirected = home(t);
  fs.symlinkSync(outside, join(redirected, 'outputs'), 'junction');
  await assert.rejects(outputFolder(redirected));
});

test('seek requests can start at a timestamp, stop early or read just the media index', () => {
  const { mediaRange } = loadTs('src/main/officeOutputs.ts');
  assert.deepEqual(mediaRange(null, 10), { start: 0, end: 9 });
  assert.deepEqual(mediaRange('bytes=3-', 10), { start: 3, end: 9 });
  assert.deepEqual(mediaRange('bytes=2-6', 10), { start: 2, end: 6 });
  assert.deepEqual(mediaRange('bytes=-3', 10), { start: 7, end: 9 });
  for (const range of ['bytes=10-', 'bytes=0-2,4-6', 'bytes=5-2', 'bytes=-0'])
    assert.equal(mediaRange(range, 10), null);
});
