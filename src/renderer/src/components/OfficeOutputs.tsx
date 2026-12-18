import Markdown from 'react-markdown';
import { ReferenceRequest } from './ResearchRequest';
import remarkGfm from 'remark-gfm';
import { useStudioMail } from './useStudioMail';
import type { StudioMail } from '@shared/studioChat';
import { outputName, outputProjects, mentionsFile, scopeReferences } from '@shared/studioLibrary';
import { useEffect, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFolderOpen, LuCheck, LuClapperboard, LuImage, LuFileText, LuMusic } from 'react-icons/lu';
import { useStore, type Agent } from '@/store/store';
import {
  SCENE_REPORT,
  researchRun,
  deliveryBrief,
  type OfficeOutput,
  type OutputList,
} from '@shared/officeOutputs';

const icons = { video: LuClapperboard, image: LuImage, text: LuFileText, audio: LuMusic };
const tag = (id: string) => 'studio.approved.' + id;
function approved(id: string) {
  return localStorage.getItem(tag(id)) === '1';
}
function stamp(seconds: number) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
type Props = { delivery?: StudioMail; agents: Agent[]; leader: Agent; onDispatch: () => void };
function Review({
  file,
  agents,
  leader,
  toggle,
  reference,
  siblings,
  onReference,
}: {
  reference?: string;
  siblings: OfficeOutput[];
  onReference: (id: string) => void;
  file: OfficeOutput;
  agents: Agent[];
  leader: Agent;
  toggle: () => void;
}) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(false);
  const [time, setTime] = useState(0);
  const [comment, setComment] = useState('');
  const research = researchRun(file.relative);
  const [who, setWho] = useState(
    agents.find((a) => (research ? a.id === 'researcher' : file.relative.startsWith(a.id + '/')))?.id ??
      leader.id,
  );
  const [timed, setTimed] = useState(true);
  const url = 'studio-output://preview/' + file.id;
  const media = file.kind === 'video' || file.kind === 'audio';
  const Media = file.kind === 'video' ? 'video' : 'audio';
  useEffect(() => {
    if (file.kind === 'text') void window.cth.outputText(file.id).then(setText, () => setBad(true));
  }, [file.id, file.kind]);
  async function request() {
    if (!comment.trim() || sending) return;
    setSending(true);
    try {
      const folder = await window.cth.outputFolder();
      const list = await window.cth.officeOutputs(reference);
      if (!list.files.some((f) => f.id === file.id) || !useStore.getState().agents.some((a) => a.id === who))
        throw Error();
      const when = media && timed && !bad ? ' @ ' + stamp(time) : '';
      const message =
        (ko ? '수정 요청' : 'Revision request') +
        ' · ' +
        JSON.stringify(file.relative) +
        when +
        '\n' +
        comment.trim() +
        (research
          ? ko
            ? '\n이 채널의 분석 폴더 안에서 자료를 보완하고 기존 근거를 보존해 줘.'
            : '\nUpdate this research folder and preserve the original evidence.'
          : deliveryBrief(folder));
      const state = useStore.getState();
      state.enqueueMessage(who, message, { person: true });
      if (approved(file.id)) toggle();
      state.select(who);
    } catch {
      setError(true);
      setSending(false);
    }
  }
  const done = approved(file.id);
  return (
    <div className="studio-review">
      <header>
        <strong title={file.relative}>{outputName(file)}</strong>
        <button onClick={() => void window.cth.revealOutput(file.id).catch(() => setError(true))}>
          {ko ? '폴더에서 보기' : 'Reveal'}
        </button>
        <button className={done ? 'approved' : 'studio-action'} aria-pressed={done} onClick={toggle}>
          <LuCheck />
          {done ? (ko ? '승인됨' : 'Approved') : ko ? '승인' : 'Approve'}
        </button>
      </header>
      <div className="studio-preview">
        {bad ? (
          <p>
            {ko
              ? '미리보기를 지원하지 않아요. 폴더에서 열어 주세요.'
              : 'Preview unavailable. Open the file from its folder.'}
          </p>
        ) : media ? (
          <Media
            controls
            src={url}
            onError={() => setBad(true)}
            onSeeked={(e) => setTime(e.currentTarget.currentTime)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          />
        ) : file.kind === 'image' ? (
          <img alt={file.relative} src={url} onError={() => setBad(true)} />
        ) : research && file.relative.endsWith('.md') ? (
          <div className="studio-report">
            <Markdown
              skipHtml
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children }) => {
                  const id = href?.match(/^references\/([a-zA-Z0-9_-]{11})\//)?.[1];
                  if (id) return <button onClick={() => onReference(id)}>{children}</button>;
                  if (href && /^https:\/\/www\.youtube\.com\/shorts\/[A-Za-z0-9_-]{11}$/.test(href))
                    return <button onClick={() => void window.cth.openExternal(href)}>{children} ↗</button>;
                  return <span>{children}</span>;
                },
                img: ({ src, alt }) => {
                  const image = siblings.find(
                    (s) =>
                      s.kind === 'image' &&
                      s.relative === file.relative.slice(0, file.relative.lastIndexOf('/') + 1) + src,
                  );
                  return image ? <img alt={alt} src={'studio-output://preview/' + image.id} /> : null;
                },
              }}
            >
              {text}
            </Markdown>
          </div>
        ) : (
          <pre>{text}</pre>
        )}
      </div>
      <textarea
        rows={2}
        value={comment}
        onFocus={(e) => {
          if (timed) e.currentTarget.parentElement?.querySelector<HTMLMediaElement>('audio, video')?.pause();
        }}
        onChange={(e) => setComment(e.target.value)}
        placeholder={ko ? '어떤 부분을 수정할까요?' : 'What should change?'}
      />
      <footer>
        <select
          aria-label={ko ? '받는 사람' : 'Send to'}
          value={who}
          onChange={(e) => setWho(e.target.value)}
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {media && !bad && (
          <label>
            <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
            {stamp(time)}
          </label>
        )}
        <button
          className="studio-action"
          disabled={sending || !comment.trim()}
          onClick={() => void request()}
        >
          {ko ? '수정 요청' : 'Request changes'}
        </button>
      </footer>
      {error && (
        <small role="alert">
          {ko ? '파일이나 팀원을 다시 확인하세요.' : 'Check the file and recipient.'}
        </small>
      )}
    </div>
  );
}

export function OfficeOutputs({ agents, leader, onDispatch, delivery }: Props) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [result, setResult] = useState<OutputList>();
  const [error, setError] = useState(false);
  const { mail } = useStudioMail();
  const [selected, setSelected] = useState<{ project: string; id?: string; reference?: string }>();
  const reference = selected?.reference;
  const [names, setNames] = useState<Record<string, string>>({});
  const projects = useMemo(
    () =>
      outputProjects(
        result?.files ?? [],
        mail,
        agents.map((a) => a.id),
      ),
    [result, mail, agents],
  );
  const [, refresh] = useState(0);
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const next = await window.cth.officeOutputs(reference);
        if (!active) return;
        setResult(scopeReferences(next, reference));

        setError(false);
      } catch {
        if (active) setError(true);
      }
      if (active) timer = setTimeout(load, 4000);
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [reference]);
  const target =
    delivery && !selected
      ? projects.find((p) => p.entries.some((e) => mentionsFile(delivery, e.file)))
      : undefined;
  const project = projects.find((p) => p.key === selected?.project) ?? target ?? projects[0];
  const requested = target?.entries.find((e) => delivery && mentionsFile(delivery, e.file));
  const refIds = project?.run ? result?.references?.[project.run] : undefined;
  const manifest = project?.entries.find((e) => outputName(e.file) === 'videos.json')?.file.id;
  useEffect(() => {
    let active = true;
    setNames({});
    if (manifest)
      void window.cth
        .outputText(manifest)
        .then((text) => {
          const videos = JSON.parse(text).videos;
          if (active && Array.isArray(videos))
            setNames(Object.fromEntries(videos.map((v, i) => [v.id, (v.rank ?? i + 1) + '. ' + v.title])));
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [manifest]);
  function openReference(id: string) {
    if (id && !refIds?.includes(id)) return;
    setSelected({ project: project.key, reference: id ? project.run + '/' + id : undefined });
  }
  const evidence = reference
    ? project?.entries.filter((e) =>
        e.file.relative.startsWith(project.key + '/references/' + reference.split('/')[1] + '/'),
      )
    : undefined;
  const file = selected?.id
    ? project?.entries.find((e) => e.file.id === selected.id)?.file
    : (evidence
        ? (evidence.find((e) => outputName(e.file) === SCENE_REPORT) ?? evidence[0])
        : (requested ?? project?.primary)
      )?.file;
  const choose = (id: string) =>
    setSelected({
      project: project.key,
      id,
      reference: project?.sections.reports.some((e) => e.file.id === id) ? undefined : reference,
    });
  const labels = ko
    ? {
        reports: '채널 분석',
        scenes: '장면표',
        videos: '영상',
        captions: '자막',
        review: '검수 자료',
        assets: project?.run ? '근거 자료' : '제작 자료',
        previous: '이전 버전',
      }
    : {
        reports: 'Channel analysis',
        scenes: 'Scene table',
        videos: 'Videos',
        captions: 'Subtitles',
        review: 'Review',
        assets: project?.run ? 'Evidence' : 'Production files',
        previous: 'Previous versions',
      };
  const sections = project
    ? (Object.keys(labels) as (keyof typeof labels)[]).filter((key) => project.sections[key].length)
    : [];
  function meta(entry: typeof project.primary) {
    const { file, version, delivered } = entry;
    const size =
      file.size > 1024 * 1024
        ? (file.size / 1024 / 1024).toFixed(1) + ' MB'
        : Math.ceil(file.size / 1024) + ' KB';
    return [
      delivered && (ko ? '납품본' : 'Delivered'),
      approved(file.id) && (ko ? '승인됨' : 'Approved'),
      agents.find((a) => file.relative.startsWith(a.id + '/'))?.name,
      version ? 'v' + String(version).padStart(2, '0') : undefined,
      size,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  return (
    <div className="studio-outputs">
      <header>
        <strong>{ko ? '결과물' : 'Outputs'}</strong>
        <small>
          {result &&
            (ko
              ? projects.length + '개 프로젝트 · 파일 ' + result.files.length + '개'
              : projects.length + ' projects · ' + result.files.length + ' files')}
        </small>
        <button onClick={() => void window.cth.revealOutput().catch(() => setError(true))}>
          <LuFolderOpen />
          {ko ? '폴더 열기' : 'Open folder'}
        </button>
      </header>
      {error && <p role="alert">{ko ? '결과물 폴더를 열 수 없어요.' : 'Unable to access Outputs.'}</p>}
      {result?.limited && (
        <small>
          {ko
            ? '일부 파일만 표시 중입니다. 전체 목록은 폴더에서 확인하세요.'
            : 'Showing a partial list. Open the folder for all files.'}
        </small>
      )}
      {result && !error && !result.files.length && (
        <div className="studio-empty">
          <LuClapperboard />
          <strong>{ko ? '첫 결과물을 기다리고 있어요' : 'No outputs yet'}</strong>
          <p>
            {ko
              ? '팀에 업무를 지시하거나 폴더에 영상, 이미지, 오디오, 문서를 넣으세요.'
              : 'Assign work to the team or add video, images, audio or text files to the folder.'}
          </p>
          <button className="studio-action" onClick={onDispatch}>
            {ko ? '업무 지시' : 'Dispatch'}
          </button>
        </div>
      )}
      {project && (
        <>
          <div className="studio-project">
            {projects.length === 1 ? (
              <strong>{project.title}</strong>
            ) : (
              <select
                aria-label={ko ? '프로젝트' : 'Project'}
                value={project.key}
                onChange={(e) => {
                  const next = projects.find((p) => p.key === e.target.value);
                  if (next)
                    setSelected({ project: next.key, id: next.run ? undefined : next.primary.file.id });
                }}
              >
                {projects.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.title}
                    {p.run ? '' : ' · ' + p.entries.length}
                  </option>
                ))}
              </select>
            )}
            <small>{new Date(project.modified).toLocaleDateString()}</small>
          </div>
          {project.run && (
            <div className="studio-project studio-reference">
              <label htmlFor="research-pick">
                {ko ? '선정 레퍼런스' : 'Selected'} · {refIds?.length ?? 0}
              </label>
              <select
                id="research-pick"
                value={reference?.split('/')[1] ?? ''}
                onChange={(e) => openReference(e.target.value)}
              >
                <option value="">{ko ? '종합 보고서' : 'Channel report'}</option>
                {[...(refIds ?? [])]
                  .sort((a, b) => (names[a] ?? a).localeCompare(names[b] ?? b, 'en', { numeric: true }))
                  .map((id) => (
                    <option key={id} value={id}>
                      {names[id] ?? id}
                    </option>
                  ))}
              </select>
            </div>
          )}
          {project.run && !!refIds?.length && (
            <ReferenceRequest
              key={'request:' + (reference ?? project.key)}
              ko={ko}
              run={project.run}
              id={reference?.split('/')[1]}
              name={reference ? names[reference.split('/')[1]] : undefined}
            />
          )}
          {delivery && !selected && !requested && (
            <small role="alert">
              {ko
                ? '전달받은 파일을 찾지 못해 최근 프로젝트를 표시합니다.'
                : 'Delivery not found. Showing recent project.'}
            </small>
          )}
          <div className="studio-library" key={project.key}>
            <select
              className="studio-picker"
              aria-label={ko ? '파일' : 'File'}
              value={file?.id ?? ''}
              onChange={(e) => choose(e.target.value)}
            >
              {!file && (
                <option value="" disabled>
                  {ko ? '파일 선택' : 'Select file'}
                </option>
              )}
              {sections.map((key) => (
                <optgroup key={key} label={labels[key]}>
                  {project.sections[key].map((entry) => (
                    <option key={entry.file.id} value={entry.file.id}>
                      {outputName(entry.file)} · {meta(entry)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <nav aria-label={ko ? '프로젝트 파일' : 'Project files'}>
              {sections.map((key) => (
                <details
                  key={key}
                  open={
                    key === 'reports' ||
                    key === 'scenes' ||
                    key === 'videos' ||
                    key === 'captions' ||
                    key === 'review' ||
                    project.sections[key].some((e) => e.file.id === file?.id)
                  }
                >
                  <summary>
                    {labels[key]} <small>{project.sections[key].length}</small>
                  </summary>
                  {project.sections[key].map((entry) => {
                    const f = entry.file;
                    const Icon = icons[f.kind];
                    return (
                      <button
                        key={f.id}
                        title={f.relative}
                        aria-pressed={file?.id === f.id}
                        onClick={() => choose(f.id)}
                      >
                        <Icon />
                        <span>
                          {outputName(f)}
                          <small>{meta(entry)}</small>
                        </span>
                      </button>
                    );
                  })}
                </details>
              ))}
            </nav>
            {file ? (
              <div
                className="studio-inspector"
                onFocusCapture={() => {
                  if (!selected && !project.run) choose(file.id);
                }}
                onPointerDownCapture={() => {
                  if (!selected && !project.run) choose(file.id);
                }}
              >
                <Review
                  key={file.id}
                  file={file}
                  siblings={project.entries.map((e) => e.file)}
                  reference={reference}
                  onReference={openReference}
                  leader={leader}
                  agents={agents}
                  toggle={() => {
                    if (approved(file.id)) localStorage.removeItem(tag(file.id));
                    else localStorage.setItem(tag(file.id), '1');
                    refresh((i) => i + 1);
                  }}
                />
              </div>
            ) : reference && !selected?.id ? (
              <p>{ko ? '자료를 불러오는 중…' : 'Loading…'}</p>
            ) : (
              <p>
                {ko
                  ? '파일이 변경됐어요. 목록에서 다시 선택하세요.'
                  : 'File changed. Select a version from the list.'}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
