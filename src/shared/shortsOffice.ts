import { channelUrl } from './officeOutputs';
import { podcastTeam, type StudioProvider } from './studio';
import type { CliMissingState } from './cliMissing';
export const setupTerminal = 'studio-setup-login';

export type AccountStatus =
  | { state: 'missing'; installer: CliMissingState }
  | { state: 'signed-in' | 'signed-out' | 'unknown' };

export interface ShortsSetup {
  home: string;
  consent: boolean;
  provider: StudioProvider;
  autoMode: boolean;
  telemetry: boolean;
  ko: boolean;
  source: string;
}
export function isStudioProvider(provider: unknown): provider is StudioProvider {
  return provider === 'codex' || provider === 'claude';
}

// The office uses the native leader id and real production capabilities.
// The older podcast sandbox's role files intentionally only plan edits.
export function shortsTeam(ko: boolean) {
  const roles = ko
    ? ['팀장', '리서처', '편집자', '검수자']
    : ['Team lead', 'Researcher', 'Editor', 'Reviewer'];
  const jobs = ko
    ? ['방향과 최종 판단', '참고 영상 분석', '영상·제목·자막', '결과 확인']
    : ['Direction and sign-off', 'References and selects', 'Video, title and captions', 'Quality control'];
  return podcastTeam.map((member, i) => ({
    id: member.id === 'producer' ? 'god' : member.id,
    name: member.name,
    title: roles[i],
    job: jobs[i],
    character: ['michael', 'pam', 'toby', 'jim'][i],
    accent: ['lemon', 'lilac', 'peach', 'sky'][i],
  }));
}

export const productionRoles: Record<string, string> = {
  god: 'Lead a Shorts editing office. For a production request, assign source review to researcher, video, title and captions to editor, then independent verification to reviewer. Record the task, decisions, results and handoffs in the shared task board. Report tested output paths and any limitations to the user. Never publish or use paid external services without permission.',
  researcher:
    'Review source material and recommend self-contained moments with timestamps and evidence. For channel research use channel-research on the latest 100 Shorts by metadata, then analyze only 1–3 reusable high performers chosen by the lead. Hand off the evidence to the lead.',
  editor:
    'Edit the selected material into a vertical Short, including title, opening line, captions, timing and framing. Preserve source meaning and audio. Render and check the actual video and sidecar captions when requested. Retain older versions and send paths and edit decisions to the reviewer.',
  reviewer:
    'Independently check the rendered video, timing, framing, sound and caption accuracy against the source and any selected reference. Report concrete problems with times, or a verified pass and evidence. Hand back the verdict to the lead.',
};

export function sourceKind(value: string) {
  const input = value.trim();
  if (!input || input.length > 4096 || /[\x00-\x1f]/.test(input)) return null;
  if (channelUrl(input)) return 'channel';
  if (/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(input) && /\.(mp4|m4v|mov|webm|mkv|avi|mts|mxf)$/i.test(input))
    return 'file';
  try {
    const url = new URL(input);
    if (url.protocol === 'https:' && !url.username && !url.password) return 'url';
  } catch {
    /* a partially typed URL */
  }
  return null;
}

export function firstDispatch(source: string, ko: boolean) {
  const channel = sourceKind(source) === 'channel';
  const prompt = channel
    ? ko
      ? '이 채널의 최신 쇼츠 100개 성과를 비교하고 인기작 중 참고할 만한 1~3편만 정밀 분석한 뒤, 최신 롱폼 한 편으로 쇼츠 1편을 만들어 줘.'
      : 'Compare metadata for the latest 100 Shorts. Analyze only 1–3 useful high performers, then make one Short from the latest long-form upload.'
    : ko
      ? '이 원본에서 가장 흥미로운 구간을 골라 세로 쇼츠 한 편을 만들어 줘.'
      : 'Select a self-contained highlight from this source and produce one vertical Short.';
  return (
    prompt +
    '\n' +
    source.trim() +
    '\n' +
    (ko
      ? '제목과 자막을 넣고 검수한 영상과 자막 파일을 결과물에 저장해 줘. 외부 게시나 유료 서비스 사용은 하지 마.'
      : 'Include a title and captions. Save the reviewed video and captions to Outputs. Do not publish or use paid external services.')
  );
}
