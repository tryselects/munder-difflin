import Markdown from 'react-markdown';
import { ReferenceRequest } from './ResearchRequest';
import remarkGfm from 'remark-gfm';
import { useStudioMail } from './useStudioMail';
import type { StudioMail } from '@shared/studioChat';
import { outputName, outputProjects, mentionsFile, scopeReferences } from '@shared/studioLibrary';
import { useEffect, useState, useMemo, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuFolderOpen, LuCheck, LuArrowLeft, LuArrowUpRight } from 'react-icons/lu';
import { useStore, type Agent } from '@/store/store';
import {
  SCENE_REPORT,
  researchRun,
  deliveryBrief,
  type OfficeOutput,
  type OutputList,
} from '@shared/officeOutputs';

import { useTaskLedger } from '@/store/taskLedger';
import { OutputBrowser, stamp, approved, approvalKey } from './OutputBrowser';
import { subtitleCues, workOrders, outputSeries, type OutputGroup } from '@shared/studioLibrary';
type Props = {
  delivery?: StudioMail;
  agents: Agent[];
  leader: Agent;
  onDispatch: () => void;
  taskMode: boolean;
  focusedJob?: string;
  onRelated?: (id: string) => void;
  onGallery: () => void;
  onReview: (open: boolean) => void;
};
function Review({
  file,
  agents,
  leader,
  toggle,
  group,
  choose,
  files,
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
  group: OutputGroup;
  choose: (id: string) => void;
  files: ReactNode;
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
  const player = useRef<HTMLMediaElement | null>(null);
  const [tab, setTab] = useState<'captions' | 'feedback' | 'versions'>('captions');
  const [cues, setCues] = useState<ReturnType<typeof subtitleCues>>([]);
  const log = useStore((s) => s.sentLog);
  const comments = useMemo(
    () =>
      Object.entries(log)
        .flatMap(([agent, rows]) =>
          rows
            .filter(
              (r) =>
                r.text.startsWith('수정 요청 · ' + JSON.stringify(file.relative)) ||
                r.text.startsWith('Revision request · ' + JSON.stringify(file.relative)),
            )
            .map((r) => ({ ...r, agent })),
        )
        .sort((a, b) => b.ts - a.ts),
    [log, file.relative],
  );
  const folder = file.relative.slice(0, file.relative.lastIndexOf('/') + 1);
  const subtitles = group.entries.filter(
    (e) => e.file.relative.startsWith(folder) && /\.(srt|vtt)$/i.test(e.file.relative),
  );
  const matching = subtitles.find(
    (e) => outputName(e.file).replace(/\.[^.]+$/, '') === outputName(file).replace(/\.[^.]+$/, ''),
  );
  const captionId = (matching ?? (subtitles.length === 1 ? subtitles[0] : undefined))?.file.id;
  const feedbackStatus = ko
    ? { sent: '전송됨', queued: '대기 중', delivered: '전달됨', failed: '전송 실패', dropped: '취소됨' }
    : null;
  const versions = group.entries
    .filter((e) => outputSeries(e.file) === outputSeries(file))
    .sort((a, b) => b.version - a.version);
  useEffect(() => {
    setCues([]);
    if (!captionId || file.kind !== 'video') return;
    let live = true;
    window.cth.outputText(captionId).then(
      (raw) => {
        if (live) setCues(subtitleCues(raw));
      },
      () => {
        if (live) setCues([]);
      },
    );
    return () => {
      live = false;
    };
  }, [captionId, file.kind]);
  const current = cues.reduce((idx, c, i) => (c.at <= time + 0.01 ? i : idx), -1);
  const cueList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab !== 'captions' || player.current?.paused) return;
    cueList.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [tab, current]);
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
      setComment('');
      setSending(false);
      setTab('feedback');
    } catch {
      setError(true);
      setSending(false);
    }
  }
  const done = approved(file.id);
  return (
    <div className={'studio-review' + (file.kind === 'video' ? ' ob-video' : '')}>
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
      <div className="ob-body">
        <div className="studio-preview">
          {bad ? (
            <p>
              {ko
                ? '미리보기를 지원하지 않아요. 폴더에서 열어 주세요.'
                : 'Preview unavailable. Open the file from its folder.'}
            </p>
          ) : media ? (
            <Media
              ref={(el) => {
                player.current = el;
              }}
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
        <div className="ob-controls">
          {file.kind === 'video' && (
            <>
              <div className="ob-tabs">
                <button aria-pressed={tab === 'captions'} onClick={() => setTab('captions')}>
                  {ko ? '자막' : 'Captions'}
                </button>
                <button aria-pressed={tab === 'feedback'} onClick={() => setTab('feedback')}>
                  {ko ? '피드백' : 'Feedback'}
                </button>
                <button aria-pressed={tab === 'versions'} onClick={() => setTab('versions')}>
                  {ko ? '버전' : 'Versions'}
                </button>
              </div>
              <div className="ob-notes" key={tab} ref={cueList}>
                {tab === 'captions' &&
                  (cues.length ? (
                    cues.map((cue, i) => (
                      <button
                        className="ob-cue"
                        key={i}
                        aria-current={i === current ? 'true' : undefined}
                        onClick={() => {
                          if (player.current) {
                            player.current.pause();
                            player.current.currentTime = cue.at;
                          }
                        }}
                      >
                        <time>{stamp(cue.at)}</time>
                        {cue.text}
                      </button>
                    ))
                  ) : (
                    <p>
                      {ko ? '이 영상에 연결된 SRT·VTT 자막이 없어요.' : 'No matching SRT or VTT captions.'}
                    </p>
                  ))}
                {tab === 'versions' &&
                  versions.map((e) => (
                    <button
                      className="ob-cue"
                      key={e.file.id}
                      aria-current={e.file.id === file.id ? 'true' : undefined}
                      onClick={() => choose(e.file.id)}
                    >
                      <time>
                        {e.version ? 'v' + String(e.version).padStart(2, '0') : ko ? '원본' : 'Original'}
                      </time>
                      {outputName(e.file)} · {new Date(e.file.modified).toLocaleDateString()}
                    </button>
                  ))}
                {tab === 'feedback' && (
                  <>
                    {comments.map((c) => (
                      <div key={c.id} className="ob-comment">
                        <small>
                          → {agents.find((a) => a.id === c.agent)?.name ?? c.agent} ·{' '}
                          {c.text.split('\n')[0].split(' @ ')[1]} {feedbackStatus?.[c.status] ?? c.status}
                        </small>
                        <p>{c.text.split('\n\n[Studio delivery]')[0].split('\n').slice(1).join('\n')}</p>
                      </div>
                    ))}
                    {!comments.length && <p>{ko ? '아직 수정 요청이 없어요.' : 'No change requests yet.'}</p>}
                    {group.sections.review
                      .filter((e) => e.file.kind === 'text' && /\.md$/i.test(e.file.relative))
                      .map((e) => (
                        <button className="ob-cue" key={e.file.id} onClick={() => choose(e.file.id)}>
                          {ko ? '검수 기록' : 'Review'} · {outputName(e.file)}
                        </button>
                      ))}
                  </>
                )}
              </div>
            </>
          )}
          {files}
          <textarea
            rows={2}
            value={comment}
            onFocus={(e) => {
              if (timed) player.current?.pause();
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
        </div>
      </div>
      {error && (
        <small role="alert">
          {ko ? '파일이나 팀원을 다시 확인하세요.' : 'Check the file and recipient.'}
        </small>
      )}
    </div>
  );
}

export function OfficeOutputs({
  agents,
  leader,
  onDispatch,
  delivery,
  taskMode,
  focusedJob,
  onRelated,
  onGallery,
  onReview,
}: Props) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [result, setResult] = useState<OutputList>();
  const [error, setError] = useState(false);
  const { mail } = useStudioMail();
  const { tasks } = useTaskLedger(5000);
  const [fromMessage, setFromMessage] = useState(delivery);
  const [folderError, setFolderError] = useState(false);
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
  const orders = useMemo(() => workOrders(tasks ?? [], projects), [tasks, projects]);
  const target =
    fromMessage && !selected
      ? projects.find((p) => p.entries.some((e) => mentionsFile(fromMessage, e.file)))
      : undefined;
  const project = selected ? projects.find((p) => p.key === selected.project) : target;
  const requested = target?.entries.find((e) => fromMessage && mentionsFile(fromMessage, e.file));
  const inspecting = !!(selected || fromMessage);
  useEffect(() => {
    onReview(inspecting);
    return () => onReview(false);
  }, [inspecting, onReview]);
  function back() {
    setSelected(undefined);
    setFromMessage(undefined);
  }
  const related = orders.find((job) => project && job.related.includes(project));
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
    if (!project || (id && !refIds?.includes(id))) return;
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
    project &&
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
  function meta(entry: OutputGroup['primary']) {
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

  const picker = project && (
    <select
      className="ob-picker"
      aria-label={ko ? '관련 파일' : 'Related files'}
      value=""
      onChange={(e) => choose(e.target.value)}
    >
      <option value="" disabled>
        {ko ? '관련 파일' : 'Related files'} · {project.entries.length}
      </option>
      {sections.map((key) => (
        <optgroup key={key} label={labels[key]}>
          {project.sections[key].map((e) => (
            <option key={e.file.id} value={e.file.id}>
              {outputName(e.file)} · {meta(e)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
  return (
    <div className="studio-outputs">
      {error && <p role="alert">{ko ? '결과물을 불러오지 못했어요.' : 'Unable to load outputs.'}</p>}
      {folderError && <p role="alert">{ko ? '폴더를 열 수 없어요.' : 'Cannot open folder.'}</p>}
      {result?.limited && <small>{ko ? '일부 파일만 표시 중입니다.' : 'Partial list.'}</small>}
      <div hidden={inspecting} className="ob-browser">
        <OutputBrowser
          ko={ko}
          tasks={taskMode}
          groups={projects}
          orders={orders}
          agents={agents}
          focused={focusedJob}
          open={(g, id) => setSelected({ project: g.key, id })}
          onDispatch={onDispatch}
          showGallery={onGallery}
          reveal={() =>
            void window.cth.revealOutput().then(
              () => setFolderError(false),
              () => setFolderError(true),
            )
          }
        />
      </div>
      {inspecting && (
        <>
          <header className="ob-header">
            <button onClick={back}>
              <LuArrowLeft />
              {taskMode ? (ko ? '작업으로' : 'Tasks') : ko ? '결과물 목록' : 'Outputs'}
            </button>
            <span className="ob-space" />
            {taskMode ? (
              <button onClick={onGallery}>
                {ko ? '전체 결과물' : 'Outputs'}
                <LuArrowUpRight />
              </button>
            ) : (
              related &&
              onRelated && (
                <button onClick={() => onRelated(related.id)}>
                  {ko ? '관련 작업' : 'Related task'}
                  <LuArrowUpRight />
                </button>
              )
            )}
          </header>
          {project && (
            <>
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
            </>
          )}
          {file && project ? (
            <Review
              key={file.id}
              file={file}
              group={project}
              choose={choose}
              files={picker}
              siblings={project.entries.map((e) => e.file)}
              reference={reference}
              onReference={openReference}
              leader={leader}
              agents={agents}
              toggle={() => {
                if (approved(file.id)) localStorage.removeItem(approvalKey(file.id));
                else localStorage.setItem(approvalKey(file.id), '1');
                refresh((i) => i + 1);
              }}
            />
          ) : (
            <p>
              {!result || (reference && !selected?.id)
                ? ko
                  ? '자료를 불러오는 중…'
                  : 'Loading…'
                : ko
                  ? '이 파일을 찾을 수 없어요. 목록에서 다시 선택하세요.'
                  : 'File not found. Return to the list.'}
            </p>
          )}
        </>
      )}
    </div>
  );
}
