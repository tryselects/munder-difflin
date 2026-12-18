import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_DOCUMENT, latestTasks, type StudioDoc, type StudioAction, MAX_QUESTION, legacyPodcastTeam, podcastTeam, validateSetup, type StudioId, type StudioProvider, type StudioSetup, type StudioState, type StudioTurn } from '../shared/studio';

type Reply = (provider: StudioProvider, cwd: string, prompt: string, signal: AbortSignal) => Promise<string>;

function readHistory(cwd: string): StudioTurn[] {
  const file = join(cwd, 'conversation.json');
  if (!existsSync(file)) return [];
  const turns = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(turns) || !turns.every(t => typeof t?.question === 'string' && typeof t?.answer === 'string')) {
    throw new Error('대화 파일을 읽을 수 없어요. conversation.json을 확인해 주세요.');
  }
  return turns;
}

// A studio is scoped to this Electron profile, never to a pre-existing Classic hive.
// Member IDs and paths always come from the bundled preset, not renderer input.
export class Studio {
  private readonly active = new Map<StudioId, AbortController>();
  private readonly root: string;
  constructor(private readonly profile: string, private readonly templates: string, private readonly reply: Reply) {
    this.root = join(profile, 'studio');
  }

  load(): StudioState | null {
    if (!existsSync(this.root)) return null;
    const setup = validateSetup(JSON.parse(readFileSync(join(this.root, 'team.json'), 'utf8')));
    // Older team.json files only store the preset name, so use the original seat on disk.
    const team = existsSync(join(this.root, 'copywriter', 'AGENT.md')) ? legacyPodcastTeam : podcastTeam;
    const members = team.map(member => {
      const cwd = join(this.root, member.id);
      return { ...member, cwd, history: readHistory(cwd) };
    });
    return { ...setup, members };
  }

  create(input: StudioSetup): StudioState {
    const setup = validateSetup(input);
    const current = this.load();
    if (current) {
      if (current.name !== setup.name || current.provider !== setup.provider) throw new Error('이미 스튜디오가 있어요. 앱을 다시 열어 주세요.');
      return current;
    }
    mkdirSync(this.profile, { recursive: true });
    const stage = mkdtempSync(join(this.profile, '.studio-'));
    try {
      for (const member of podcastTeam) {
        const dir = join(stage, member.id);
        cpSync(join(this.templates, setup.preset, member.id), dir, { recursive: true });
        for (const file of ['AGENT.md', join('skills', member.guide, 'SKILL.md')]) {
          if (!readFileSync(join(dir, file), 'utf8').trim()) throw new Error('역할 또는 스킬 파일이 비어 있어요.');
        }
        writeFileSync(join(dir, 'memory.md'), '# ' + member.name + '\n', 'utf8');
      }
      writeFileSync(join(stage, 'team.json'), JSON.stringify(setup, null, 2));
      renameSync(stage, this.root);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
    return this.load()!;
  }

  update(input: StudioSetup): StudioState {
    const setup = validateSetup(input);
    if (!this.load() || this.active.size) throw new Error('팀원의 답변이 끝난 뒤 설정을 바꿔 주세요.');
    const file = join(this.root, 'team.json');
    writeFileSync(file + '.tmp', JSON.stringify(setup, null, 2));
    renameSync(file + '.tmp', file);
    return this.load()!;
  }

  member(id: StudioId) {
    const member = this.load()?.members.find(m => m.id === id);
    if (!member) throw new Error('등록된 팀원이 아니에요.');
    return member;
  }

  document(id: StudioId, doc: StudioDoc, edit?: { previous: string; value: string }): string {
    const member = this.member(id);
    const path = doc === 'memory' ? 'memory.md' : doc === 'role' ? 'AGENT.md'
      : doc === 'skill' ? join('skills', member.guide, 'SKILL.md') : null;
    if (!path) throw new Error('지원하지 않는 문서예요.');
    const file = join(member.cwd, path);
    const previous = readFileSync(file, 'utf8');
    if (!edit) return previous;
    if (previous !== edit.previous) throw new Error('파일이 변경됐어요. 작성한 내용을 복사한 뒤 다시 열어 주세요.');
    if (typeof edit.value !== 'string' || edit.value.length > MAX_DOCUMENT || (doc !== 'memory' && !edit.value.trim())) {
      throw new Error('문서 내용을 확인해 주세요.');
    }
    writeFileSync(file + '.tmp', edit.value, { mode: 0o600 });
    renameSync(file + '.tmp', file);
    return edit.value;
  }

  cancelAll() {
    for (const request of this.active.values()) request.abort();
  }

  async ask(id: StudioId, input: string, action?: StudioAction): Promise<StudioTurn> {
    const state = this.load();
    const member = state?.members.find(m => m.id === id);
    if (!state || !member) throw new Error('등록된 팀원이 아니에요.');
    const question = typeof input === 'string' ? input.trim() : '';
    if (!question || question.length > MAX_QUESTION) throw new Error('메시지를 1~4,000자로 입력해 주세요.');
    if (this.active.has(id)) throw new Error('이전 메시지에 답하고 있어요.');
    const { cwd, history } = member;
    const previous = action?.kind === 'answer'
      ? latestTasks(history).find(turn => turn.task.id === action.taskId) : undefined;
    if (action && action.kind !== 'start' &&
        (action.kind !== 'answer' || !previous?.task.waiting || previous.answer !== action.expected)) {
      throw new Error('이미 처리했거나 변경된 질문이에요.');
    }
    const task = action ? previous?.task ?? { id: randomUUID(), brief: question, waiting: false } : undefined;
    const read = (path: string) => readFileSync(join(cwd, path), 'utf8').slice(0, MAX_DOCUMENT);
    const prompt = [
      '당신은 팟캐스트 쇼츠 제작팀의 ' + member.name + '입니다. 회사 이름은 ' + JSON.stringify(state.name) + '입니다.',
      '현재는 대화만 가능합니다. 도구를 쓰거나 다른 팀원에게 연락하지 마세요. 실제로 실행하지 않은 작업은 계획으로 표현하세요.',
      read('AGENT.md'), read(join('skills', member.guide, 'SKILL.md')), read('memory.md'),
      '이 팀원과의 최근 대화', JSON.stringify(history.slice(-8)).slice(-16000),
      ...(task ? ['담당 작업', task.brief,
        '진행에 꼭 필요한 정보가 빠졌으면 답변 첫머리에 ASK: 를 붙여 한 가지만 질문하세요. 그 외에는 작업 결과만 주세요.',
        ...(previous ? ['직전에 물어본 내용', previous.answer] : [])] : []),
      '사용자의 새 메시지', question
    ].join('\n\n');
    const request = new AbortController();
    this.active.set(id, request);
    try {
      const answer = (await this.reply(state.provider, cwd, prompt, request.signal)).trim();
      if (!answer || request.signal.aborted) throw new Error('응답을 받지 못했어요. 다시 시도해 주세요.');
      const waiting = !!task && /^ASK[:：]\s*\S/i.test(answer);
      const turn: StudioTurn = { question, answer: waiting ? answer.replace(/^ASK[:：]\s*/i, '') : answer };
      if (task) turn.task = { ...task, waiting };
      const file = join(cwd, 'conversation.json');
      // A question must not disappear simply because 100 later messages arrived.
      const full = [...history, turn];
      const waitingIds = new Set(latestTasks(full).filter(t => t.task.waiting).map(t => t.task.id));
      const kept = full.filter((t, index) => index >= full.length - 100 || (t.task && waitingIds.has(t.task.id)));
      writeFileSync(file + '.tmp', JSON.stringify(kept), { mode: 0o600 });
      renameSync(file + '.tmp', file);
      return turn;
    } finally {
      this.active.delete(id);
    }
  }
}
