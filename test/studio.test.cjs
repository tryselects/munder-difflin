'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const { Studio } = loadTs('src/main/studio.ts');
const bundled = path.resolve(__dirname, '../resources/studios');
const setup = { name: '  편집실  ', provider: 'codex', preset: 'podcast' };

function profile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shorts-team-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('four permanent seats restore without calling a provider or overwriting role edits', t => {
  const dir = profile(t);
  const boot = () => new Studio(dir, bundled, assert.fail);
  assert.equal(boot().load(), null);
  const team = boot().create(setup);
  assert.equal(team.name, '편집실');
  assert.deepEqual(team.members.map(m => m.name), ['Alex','Mia','Jay','Zoe']);
  assert.equal(new Set(team.members.map(m => m.cwd)).size, 4);
  assert.equal(fs.existsSync(path.join(dir, 'studio', 'copywriter')), false);
  assert.throws(() => boot().member('copywriter'), /등록된 팀원/);
  for (const m of team.members) {
    assert.ok(fs.readFileSync(path.join(m.cwd, 'AGENT.md'), 'utf8').includes(m.name));
    assert.ok(fs.readFileSync(path.join(m.cwd, 'skills', m.guide, 'SKILL.md'), 'utf8').includes('name: ' + m.guide));
    assert.ok(fs.existsSync(path.join(m.cwd, 'memory.md')));
  }
  const file = path.join(team.members[0].cwd, 'AGENT.md');
  fs.writeFileSync(file, 'custom');
  assert.deepEqual(boot().create(setup), team);
  assert.equal(fs.readFileSync(file, 'utf8'), 'custom');
  assert.throws(() => boot().create({...setup, name: 'new'}));
});

test('the producer assigns titles and captions to the editor, who gets the writing instructions', async t => {
  const studio = new Studio(profile(t), bundled, async (_, cwd, prompt) => prompt);
  studio.create(setup);
  const pd = (await studio.ask('producer', '팀 역할')).answer;
  assert.doesNotMatch(pd, /Leo|카피라이터/);
  assert.match(pd, /Jay.*제목.*자막/);
  const editor = (await studio.ask('editor', '편집안')).answer;
  assert.match(editor, /제목과 첫 문장, 장면별 자막을 직접 작성/);
  assert.match(editor, /자막 문구와 타이밍/);
  assert.match(editor, /원문에 없는 결론을 만들지 않는다/);
});

test('reopening and renaming an existing five-person team retains local roles and history', t => {
  const dir = profile(t);
  const boot = () => new Studio(dir, bundled, assert.fail);
  boot().create(setup);
  const root = path.join(dir, 'studio');
  const leo = path.join(root, 'copywriter');
  fs.mkdirSync(path.join(leo, 'skills', 'opening-copy'), { recursive: true });
  fs.writeFileSync(path.join(leo, 'AGENT.md'), 'custom writer');
  fs.writeFileSync(path.join(leo, 'skills', 'opening-copy', 'SKILL.md'), 'custom skill');
  fs.writeFileSync(path.join(root, 'editor', 'AGENT.md'), 'custom editor');
  const history = [{ question: 'intro', answer: 'hook' }];
  fs.writeFileSync(path.join(leo, 'conversation.json'), JSON.stringify(history));
  const team = boot().update({ ...setup, name: 'old studio' });
  assert.deepEqual(team.members.map(m => m.name), ['Alex', 'Mia', 'Leo', 'Jay', 'Zoe']);
  assert.deepEqual(boot().member('copywriter').history, history);
  assert.equal(boot().document('copywriter', 'role'), 'custom writer');
  assert.equal(boot().document('copywriter', 'skill'), 'custom skill');
  assert.equal(boot().document('editor', 'role'), 'custom editor');
});

test('invalid inputs and incomplete templates never leave a half-created company', async t => {
  const dir = profile(t);
  const studio = new Studio(dir, bundled, assert.fail);
  for (const bad of [{name:' '},{name:'x'.repeat(41)}, {provider:'bash'}, {preset:'../other'}]) {
    assert.throws(() => studio.create({...setup, ...bad}));
  }
  assert.throws(() => new Studio(dir, path.join(dir, 'missing'), assert.fail).create(setup));
  assert.deepEqual(fs.readdirSync(dir), []);
  studio.create(setup);
  await assert.rejects(studio.ask('../producer','test'));
  await assert.rejects(studio.ask('producer','  '));
  await assert.rejects(studio.ask('producer','x'.repeat(4001)));
});

test('only the selected role, skill, memory and its own conversation reach the chosen AI', async t => {
  const dir = profile(t);
  const calls = [];
  const boot = () => new Studio(dir, bundled, async (provider,cwd,prompt) => {
    calls.push({provider,cwd,prompt});
    return 'ok';
  });
  const studio = boot();
  const team = studio.create(setup);
  for (const m of team.members) {
    fs.appendFileSync(path.join(m.cwd, 'memory.md'), 'note-' + m.id);
    await studio.ask(m.id, 'private-' + m.name);
    const {provider,cwd,prompt} = calls.at(-1);
    assert.equal(provider, 'codex');
    assert.equal(cwd, m.cwd);
    for (const expected of [m.name, m.guide, 'note-' + m.id]) assert.ok(prompt.includes(expected));
    if (m.name !== 'Alex') assert.ok(!prompt.includes('private-Alex'));
  }
  const next = boot().update({...setup,name:'new',provider:'claude'});
  assert.equal(next.members[0].history[0].answer, 'ok');
  await boot().ask('producer', 'next');
  assert.equal(calls.at(-1).provider, 'claude');
  assert.ok(calls.at(-1).prompt.includes('private-Alex'));
  assert.equal(boot().member('producer').history.length,2);
  assert.equal(boot().member('editor').history.length,1);
});

test('one request per person, concurrent colleagues and retry after failure', async t => {
  const dir = profile(t);
  let wait = true;
  const studio = new Studio(dir, bundled, async (_,cwd,prompt,signal) => {
    if (!wait) return 'ok';
    return new Promise((resolve,reject) => signal.addEventListener('abort',()=>reject(new Error('aborted'))));
  });
  studio.create(setup);
  const pending = ['producer','editor'].map(id => studio.ask(id,'test'));
  await assert.rejects(studio.ask('editor','double'));
  assert.throws(() => studio.update(setup));
  studio.cancelAll();
  await Promise.all(pending.map(p => assert.rejects(p,/aborted/)));
  assert.deepEqual(studio.member('editor').history,[]);
  wait = false;
  assert.equal((await studio.ask('editor','retry')).answer,'ok');
});

test('pending questions survive restart and only one matching answer resumes the same task', async t => {
  const dir = profile(t);
  const boot = () => new Studio(dir, bundled, async (_,cwd,prompt) =>
    prompt.includes('직전에 물어본 내용') ? '완료' : 'ASK: 길이를 정해주세요.');
  const studio = boot();
  studio.create(setup);
  const turn = await studio.ask('producer','구성안 작성',{kind:'start'});
  assert.equal(turn.task.waiting,true);
  assert.equal(turn.answer,'길이를 정해주세요.');
  const action = {kind:'answer',taskId:turn.task.id,expected:turn.answer};
  await assert.rejects(boot().ask('editor','30초',action));
  await assert.rejects(boot().ask('producer','30초',{...action,expected:'stale'}));
  const result = await boot().ask('producer','30초',action);
  assert.equal(result.task.waiting,false);
  assert.equal(result.task.id,turn.task.id);
  await assert.rejects(boot().ask('producer','duplicate',action));
  const {latestTasks} = loadTs('src/shared/studio.ts');
  assert.deepEqual(latestTasks(boot().member('producer').history),[result]);
});

test('editing a role, skill and memory changes the next prompt and rejects stale writes', async t => {
  const studio = new Studio(profile(t), bundled, async (_,cwd,prompt) => prompt);
  studio.create(setup);
  for (const doc of ['skill','role','memory']) {
    const previous = studio.document('editor',doc);
    const edit = {previous,value:'unique ' + doc};
    studio.document('editor',doc,edit);
    assert.throws(() => studio.document('editor',doc,edit));
  }
  assert.throws(() => studio.document('editor','../other'));
  const {answer} = await studio.ask('editor','다음 작업');
  for (const doc of ['skill','role','memory']) assert.ok(answer.includes('unique '+doc));
});
