'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const load = require('./load-ts.cjs');
const { TeamDocuments, productionRoutes } = load('src/main/teamDocuments.ts');
const { HiveManager } = load('src/main/hive.ts');
const { standingPrompt } = load('src/shared/teamDocuments.ts');

async function studio(t) {
  const home = fs.mkdtempSync(join(tmpdir(), 'team-documents-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  const bundled = join(home, 'bundled');
  const skill = join(bundled, 'channel-research');
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(join(skill, 'SKILL.md'), 'research');
  fs.writeFileSync(join(skill, 'production.md'), 'production');
  fs.writeFileSync(join(skill, 'style.py'), 'script');
  const metas = [
    { id: 'god', name: 'Alex', role: 'PD', isGod: true, provider: 'claude', cwd: home },
    { id: 'editor', name: 'Jay', role: 'editor', provider: 'codex', cwd: home },
  ];
  const spawn = (meta) => hive.ensureAgent(meta, { skillsDir: bundled });
  for (const meta of metas) await spawn(meta);
  const documents = (meta) =>
    new TeamDocuments(hive.root(), meta.id, bundled, meta.provider, [], home, hive.defaultRolePrompt(meta));
  return {
    home,
    hive,
    bundled,
    skill,
    spawn,
    metas,
    documents,
    alex: documents(metas[0]),
    jay: documents(metas[1]),
  };
}
const edit = (docs, key, text) => docs.save(key, { revision: docs.read(key).revision, text });
const production = { skill: 'channel-research', file: 'production.md' };
test('Alex and a worker see and replace the real role block while preserving the shared startup protocol', async (t) => {
  const { hive, spawn, metas, documents } = await studio(t);
  for (const meta of metas) {
    const docs = documents(meta);
    const original = docs.read('prompt');
    assert.ok(original.text.length > 0);
    assert.ok(hive.launchPrompt(meta.id).includes(original.text));
    const text = 'Updated job for ' + meta.name;
    edit(docs, 'prompt', text);
    assert.equal(documents(meta).roleOverride(), text);
    const injection = await spawn(meta);
    assert.ok(injection.args.some((arg) => arg.includes(text)));
    assert.match(hive.launchPrompt(meta.id), /HIVE PROTOCOL/);
    assert.ok(!hive.launchPrompt(meta.id).includes(original.text));
    edit(docs, 'prompt', original.text);
    assert.equal(docs.roleOverride(), '');
    assert.equal(docs.read('prompt').personal, false);
  }
});
test('studio edits keep scripts and sibling documents, remain private across spawn and route to their owner', async (t) => {
  const { alex, jay, skill, bundled, metas, spawn, documents } = await studio(t);
  const before = jay.read(production);
  const changed = edit(jay, production, 'editor workflow');
  assert.notEqual(changed.path, before.path);
  assert.equal(alex.read(production).text, 'production');
  assert.equal(fs.readFileSync(join(skill, 'production.md'), 'utf8'), 'production');
  assert.equal(fs.readFileSync(join(changed.path, '../style.py'), 'utf8'), 'script');
  assert.equal(jay.read({ skill: 'channel-research', file: 'SKILL.md' }).text, 'research');
  assert.throws(() => jay.save(production, { revision: before.revision, text: 'stale' }), /STALE_DOCUMENT/);
  await spawn(metas[1]);
  assert.equal(documents(metas[1]).read(production).text, 'editor workflow');
  const routes = () =>
    productionRoutes(bundled, [
      { id: 'god', documents: alex },
      { id: 'editor', documents: jay },
    ]);
  assert.equal(routes().channel, skill);
  assert.ok(routes().instructions.includes(jay.personal));
  assert.ok(!routes().instructions.includes(alex.personal));
  edit(alex, production, 'PD workflow');
  assert.equal(routes().channel, join(alex.personal, 'channel-research'));
  const prompt = standingPrompt('editor', 'use English', jay.instructions());
  assert.match(prompt, /use English/);
  assert.ok(prompt.includes(jay.personal));
  assert.ok(!prompt.includes(alex.personal));
});
test('reference skill subdocuments use a private copy and a stale memory save cannot overwrite new entries', async (t) => {
  const { home, jay, alex } = await studio(t);
  const ref = join(home, '.codex/skills/reference-short-editor-v0');
  fs.mkdirSync(join(ref, 'references'), { recursive: true });
  fs.writeFileSync(join(ref, 'SKILL.md'), 'original');
  fs.writeFileSync(join(ref, 'references/cuts.md'), 'cuts');
  const key = { skill: 'reference-short-editor-v0', file: 'references/cuts.md' };
  edit(jay, key, 'new cuts');
  assert.equal(alex.read(key).text, 'cuts');
  assert.equal(jay.read(key).text, 'new cuts');
  const original = alex.read('memory');
  fs.appendFileSync(original.path, 'new note');
  assert.throws(() => alex.save('memory', { revision: original.revision, text: 'stale' }), /STALE_DOCUMENT/);
  assert.ok(alex.read('memory').text.endsWith('new note'));
  edit(alex, 'memory', '## Rules\nRead first.');
  assert.equal(fs.readFileSync(original.path, 'utf8'), '## Rules\nRead first.');
});
test('only regular managed documents can be read and edited', async (t) => {
  const { home, jay, skill, hive, bundled } = await studio(t);
  assert.throws(() => new TeamDocuments(hive.root(), '../god', bundled));
  for (const file of ['../identity.md', 'style.py', '/etc/hosts', 'references/../../memory.md'])
    assert.throws(() => jay.read({ ...production, file }));
  fs.symlinkSync(join(home, 'hive/agents/god/identity.md'), join(skill, 'linked.md'));
  assert.throws(() => jay.read({ ...production, file: 'linked.md' }));
  fs.symlinkSync(home, jay.personal, 'dir');
  assert.throws(() => new TeamDocuments(hive.root(), 'editor', bundled));
});

test('changes reach the existing hook session without repeating the same content on every prompt', async (t) => {
  const { HookServer } = load('src/core/hookServer.ts');
  const { hive, alex } = await studio(t);
  const server = new HookServer(
    hive,
    () => null,
    () => ({}),
    undefined,
    undefined,
    (id) => alex.context('PD', 'Keep the timecodes', hive.launchPrompt(id)),
  );
  const submit = () =>
    server.handle({
      agent_id: 'god',
      hook_event_name: 'UserPromptSubmit',
      session_id: 'example',
      prompt: 'test',
    }).hookSpecificOutput.additionalContext;
  assert.match(submit(), /Keep the timecodes/);
  assert.doesNotMatch(submit(), /Keep the timecodes/);
  edit(alex, 'prompt', 'Direct the team from the board');
  assert.match(submit(), /Direct the team from the board/);
  edit(alex, production, 'Custom direction');
  assert.ok(submit().includes(alex.personal));
  assert.doesNotMatch(submit(), /Custom direction/);
});
