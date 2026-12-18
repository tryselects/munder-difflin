export const podcastTeam = [
  { id: 'producer', guide: 'production-brief', name: 'Alex', title: '총괄 PD', job: '제작 방향을 정하고 팀의 작업 순서를 짜요.', skill: '제작 기획', avatar: 0, accent: 'lemon' },
  { id: 'researcher', guide: 'highlight-selection', name: 'Mia', title: '리서처', job: '대화에서 혼자 봐도 재밌는 구간을 찾아요.', skill: '하이라이트 선별', avatar: 5, accent: 'mint' },
  { id: 'editor', guide: 'vertical-edit', name: 'Jay', title: '편집자', job: '제목과 자막을 쓰고 컷, 구도, 자막 타이밍을 정해요.', skill: '세로 영상 편집 · 제목과 자막 작성', avatar: 12, accent: 'peach' },
  { id: 'reviewer', guide: 'shorts-review', name: 'Zoe', title: '검수자', job: '잘린 말과 오탈자, 맥락이 달라진 부분을 짚어요.', skill: '편집본 검수', avatar: 19, accent: 'coral' }
] as const;

// Existing five-person studios own their original role and skill files.
export const legacyPodcastTeam = [
  podcastTeam[0],
  podcastTeam[1],
  { id: 'copywriter', guide: 'opening-copy', name: 'Leo', title: '카피라이터', job: '첫 3초에 시선을 잡을 제목과 자막을 써요.', skill: '후킹 문구 작성', avatar: 8, accent: 'sky' },
  { ...podcastTeam[2], job: '컷 경계와 화면 배치, 자막 타이밍을 설계해요.', skill: '세로 영상 편집 설계' },
  podcastTeam[3]
] as const;

export type StudioMember = typeof podcastTeam[number] | typeof legacyPodcastTeam[number];
export type StudioId = StudioMember['id'];
export type StudioProvider = 'codex' | 'claude';
export interface StudioSetup {
  name: string;
  provider: StudioProvider;
  preset: 'podcast';
}
export type StudioDoc = 'memory' | 'role' | 'skill';
export interface StudioTask {
  id: string;
  brief: string;
  waiting: boolean;
}
export interface StudioTurn { question: string; answer: string; task?: StudioTask }
export type StudioAction = { kind: 'start' } | { kind: 'answer'; taskId: string; expected: string };
export const MAX_DOCUMENT = 8000;
export function latestTasks(history: StudioTurn[]) {
  const latest = new Map<string, StudioTurn & { task: StudioTask }>();
  for (const turn of history) if (turn.task) latest.set(turn.task.id, { ...turn, task: turn.task });
  return [...latest.values()].reverse();
}
export interface StudioState extends StudioSetup {
  members: Array<StudioMember & { cwd: string; history: StudioTurn[] }>;
}
export const MAX_QUESTION = 4000;
export function validateSetup(input: StudioSetup): StudioSetup {
  if (input?.preset !== 'podcast' || !['codex', 'claude'].includes(input.provider)) throw new Error('팀과 AI를 다시 선택해 주세요.');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 40 || /[\x00-\x1f\x7f]/.test(name)) throw new Error('회사 이름은 1~40자로 입력해 주세요.');
  return { name, preset: 'podcast', provider: input.provider };
}
