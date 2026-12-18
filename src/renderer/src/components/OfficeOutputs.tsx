import Markdown from 'react-markdown';
import { ReferenceRequest } from './ResearchRequest';
import remarkGfm from 'remark-gfm';
import { useStudioGroups } from './useStudioGroups';
import type { StudioMail } from '@shared/studioChat';
import { outputName, mentionsFile, scopeReferences } from '@shared/studioLibrary';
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
import { OutputBrowser } from './OutputBrowser';
import { OutputVersions, ProductionFiles, ownerName, passed } from './OutputVersions';
import {
  cutLabel,
  readRevision,
  reviewTime,
  revisionHeader,
  reviewState,
  type ReviewChange,
  type ReviewState,
  type Pin,
} from '@shared/studioReview';
import { useStudioDraft, feedbackScope, type FeedbackDraft } from './useStudioDraft';
import { chatName } from './chatNames';
import { subtitleCues, workOrders, outputSeries, type OutputGroup } from '@shared/studioLibrary';
type Props = {
  delivery?: StudioMail;
  agents: Agent[];
  leader: Agent;
  taskMode: boolean;
  focusedJob?: string;
  initialFile?: { project: string; id: string };
  onRelated?: (id: string) => void;
  onGallery: () => void;
  onReview: (open: boolean) => void;
};
function Review({
  file,
  agents,
  leader,
  review,
  change,
  disabled,
  artists,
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
  review: ReviewState;
  change: (request: ReviewChange) => Promise<boolean>;
  disabled: boolean;
  artists: Agent[];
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
  const research = researchRun(file.relative);
  const draft = useStudioDraft<FeedbackDraft>(feedbackScope(file.id), {
    text: '',
    timed: true,
    pin: null,
    to:
      agents.find((a) => (research ? a.id === 'researcher' : file.relative.startsWith(a.id + '/')))?.id ??
      leader.id,
  });
  const { text: comment, to: who, timed, pin, pending } = draft.draft;
  const recipient = agents.find((a) => a.id === who);
  const url = 'studio-output://preview/' + file.id;
  const media = file.kind === 'video' || file.kind === 'audio';
  const player = useRef<HTMLMediaElement | null>(null);
  const [tab, setTab] = useState<'captions' | 'feedback' | 'versions' | 'files'>(
    pending || comment ? 'feedback' : 'captions',
  );
  const [cues, setCues] = useState<ReturnType<typeof subtitleCues>>([]);
  const log = useStore((s) => s.sentLog);
  const comments = useMemo(
    () =>
      Object.entries(log)
        .flatMap(([agent, rows]) =>
          rows.flatMap((r) => {
            if (r.outputId && r.outputId !== file.id) return [];
            const revision = readRevision(r.text, file.relative);
            return revision ? [{ ...r, ...revision, agent }] : [];
          }),
        )
        .sort((a, b) => b.ts - a.ts),
    [log, file.id, file.relative],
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
  const status = pending ? comments.find((c) => c.id === pending)?.status : undefined;
  const waiting = status === 'queued';
  const frozen = waiting || sending;
  useEffect(() => {
    if (status === 'sent' || status === 'delivered') draft.clearIfUnchanged();
  }, [pending, status]);
  const version = group.entries.find((e) => e.file.id === file.id)?.version ?? 0;
  const final = review.finals.get(outputSeries(file))?.id === file.id;
  const [duration, setDuration] = useState(0);
  function seek(target: Pin, pinForRequest = true) {
    if (player.current) {
      player.current.pause();
      player.current.currentTime = target.at;
    }
    if (!frozen && pinForRequest) draft.update({ pin: target, timed: true });
  }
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
  const current = cues.reduce(
    (idx, c, i) => (Math.round(c.at * 1000) <= Math.round(time * 1000) ? i : idx),
    -1,
  );
  const cueList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = cueList.current;
    if (!list || tab !== 'captions') return;
    const row = list.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row) return;
    // Scrolling the entire dock here can hide the draft or video.
    const dy = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (dy < 0 || dy + row.offsetHeight > list.clientHeight) {
      list.scrollTop += dy - (list.clientHeight - row.offsetHeight) / 2;
    }
  }, [tab, current, !!comment, !!pin]);
  const Media = file.kind === 'video' ? 'video' : 'audio';
  useEffect(() => {
    if (file.kind === 'text') void window.cth.outputText(file.id).then(setText, () => setBad(true));
  }, [file.id, file.kind]);
  async function request() {
    if (!comment.trim() || frozen || !recipient) return;
    setError(false);
    setSending(true);
    player.current?.pause();
    const target = media && timed && !bad ? (pin ?? { at: player.current?.currentTime ?? time }) : null;
    try {
      const folder = await window.cth.outputFolder();
      const list = await window.cth.officeOutputs(reference);
      if (!list.files.some((f) => f.id === file.id) || !useStore.getState().agents.some((a) => a.id === who))
        throw Error();
      const message =
        revisionHeader(file.relative, target, ko) +
        '\n' +
        comment.trim() +
        (research
          ? ko
            ? '\n이 채널의 분석 폴더 안에서 자료를 보완하고 기존 근거를 보존해 줘.'
            : '\nUpdate this research folder and preserve the original evidence.'
          : deliveryBrief(folder));
      const state = useStore.getState();
      state.enqueueMessage(who, message, { person: true, outputId: file.id });
      const queued = useStore.getState().sentLog[who]?.at(-1);
      if (!queued || queued.text !== message.trim()) throw Error();
      draft.update({ pending: queued.id, pin: target });
      setSending(false);
      setTab('feedback');
    } catch {
      setError(true);
      setSending(false);
    }
  }
  const done = passed(review, file.id);
  return (
    <div className={'studio-review' + (file.kind === 'video' ? ' ob-video' : '')}>
      <header>
        <strong title={file.relative}>
          {outputName(file)}
          <small>
            {[
              ownerName(artists, file, ko),
              version ? cutLabel(version, ko) : '',
              duration ? Math.round(duration) + (ko ? '초' : 's') : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </strong>
        <button
          className="ob-reveal"
          title={ko ? '폴더에서 보기' : 'Reveal in folder'}
          aria-label={ko ? '폴더에서 보기' : 'Reveal in folder'}
          onClick={() => void window.cth.revealOutput(file.id).catch(() => setError(true))}
        >
          <LuFolderOpen aria-hidden />
          <span>{ko ? '폴더에서 보기' : 'Reveal'}</span>
        </button>
        <button
          className={done ? 'approved' : 'studio-action'}
          aria-pressed={done}
          disabled={disabled}
          title={
            final
              ? ko
                ? '버전에서 납품본 관리'
                : 'Manage final in Versions'
              : done
                ? ko
                  ? '검수 통과 취소'
                  : 'Withdraw review'
                : undefined
          }
          onClick={async () => {
            if (final) {
              setTab('versions');
              return;
            }
            if (
              (await change({ id: file.id, action: done ? 'withdraw' : 'pass' })) &&
              !done &&
              file.kind === 'video'
            )
              setTab('versions');
          }}
        >
          <LuCheck />
          {final
            ? ko
              ? '현재 납품본'
              : 'Current final'
            : done
              ? ko
                ? '검수 통과됨'
                : 'Passed'
              : ko
                ? '검수 통과'
                : 'Pass review'}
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
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
                if (timed && pin) e.currentTarget.currentTime = pin.at;
              }}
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
                <button aria-pressed={tab === 'files'} onClick={() => setTab('files')}>
                  {ko ? '관련 자료' : 'Files'}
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
                        onClick={() => seek({ at: cue.at, cue: { index: i + 1, text: cue.text } })}
                      >
                        <time>{reviewTime(cue.at)}</time>
                        {cue.text}
                      </button>
                    ))
                  ) : (
                    <p>
                      {ko ? '이 영상에 연결된 SRT·VTT 자막이 없어요.' : 'No matching SRT or VTT captions.'}
                    </p>
                  ))}
                {tab === 'files' && <ProductionFiles {...{ ko, file, group, artists, choose }} />}
                {tab === 'versions' && (
                  <OutputVersions {...{ ko, file, group, artists, review, choose, change, disabled }} />
                )}
                {tab === 'feedback' && (
                  <>
                    {comments.map((c) => (
                      <div key={c.id} className="ob-comment">
                        <small>
                          {agents.find((a) => a.id === c.agent)?.name ?? c.agent} ·{' '}
                          {feedbackStatus?.[c.status] ?? c.status}
                        </small>
                        {c.pin && (
                          <button className="ob-jump" onClick={() => seek(c.pin!, false)}>
                            {reviewTime(c.pin.at)} {c.pin.cue?.text} <LuArrowUpRight />
                          </button>
                        )}
                        <p>{c.body}</p>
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
          {media && !bad && timed && pin && (
            <div className="ob-pin">
              <button className="ob-jump" onClick={() => seek(pin, false)}>
                <time>{reviewTime(pin.at)}</time> {pin.cue?.text || (ko ? '고정한 위치' : 'Pinned time')}{' '}
                <LuArrowUpRight />
              </button>
              <div>
                <small>
                  {cutLabel(version, ko)}
                  {pin.cue &&
                    (ko ? ' · 자막 ' : ' · Caption ') +
                      pin.cue.index +
                      (cues.length ? ' / ' + cues.length : '')}
                </small>
                <button disabled={frozen} onClick={() => seek({ at: player.current?.currentTime ?? time })}>
                  {ko ? '현재 재생 위치로 바꾸기' : 'Use current position'}
                </button>
              </div>
            </div>
          )}
          {(comment || draft.failed) && (
            <div className="studio-draft-bar">
              <strong>
                {waiting ? (ko ? '전송 대기 중' : 'Queued') : ko ? '작성 중인 의견' : 'Feedback draft'}
              </strong>
              {draft.restored && !waiting && <span>{ko ? '초안 복원됨' : 'Restored'}</span>}
              {draft.failed && <span role="alert">{ko ? '초안 저장 실패' : 'Draft not saved'}</span>}
              {!frozen && <button onClick={draft.clear}>{ko ? '초안 지우기' : 'Clear draft'}</button>}
            </div>
          )}
          <textarea
            rows={2}
            disabled={frozen}
            value={comment}
            onFocus={() => {
              if (timed && media) {
                player.current?.pause();
                if (!pin) draft.update({ pin: { at: player.current?.currentTime ?? time } });
              }
            }}
            onChange={(e) => draft.update({ text: e.target.value, pending: undefined })}
            placeholder={ko ? '어떤 부분을 수정할까요?' : 'What should change?'}
          />
          <footer>
            <select
              aria-label={ko ? '받는 사람' : 'Send to'}
              value={who}
              disabled={frozen}
              onChange={(e) => draft.update({ to: e.target.value })}
            >
              {!recipient && (
                <option value={who} disabled>
                  {ko ? '다시 선택' : 'Choose recipient'}
                </option>
              )}
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {chatName(a, ko)}
                </option>
              ))}
            </select>
            {media && !bad && (
              <label>
                <input
                  type="checkbox"
                  checked={timed}
                  disabled={frozen}
                  onChange={(e) =>
                    draft.update({
                      timed: e.target.checked,
                      pin: e.target.checked ? { at: player.current?.currentTime ?? time } : null,
                    })
                  }
                />
                {timed && pin ? (ko ? '시각 고정됨' : 'Pinned') : reviewTime(time)}
              </label>
            )}
            <button
              className="studio-action"
              disabled={frozen || !recipient || !comment.trim()}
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
  delivery,
  taskMode,
  focusedJob,
  initialFile,
  onRelated,
  onGallery,
  onReview,
}: Props) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [result, setResult] = useState<OutputList>();
  const [error, setError] = useState(false);
  const { tasks } = useTaskLedger(5000);
  const [fromMessage, setFromMessage] = useState(delivery);
  const dispatch = useStore((s) => s.ccTabRequest?.dispatch);
  const [folderError, setFolderError] = useState(false);
  const [selected, setSelected] = useState<{ project: string; id?: string; reference?: string } | undefined>(
    dispatch ? undefined : initialFile,
  );
  // A task can be reassigned from the office while a file preview is open.
  useEffect(() => {
    if (dispatch) setSelected(undefined);
  }, [dispatch]);
  const reference = selected?.reference;
  const [names, setNames] = useState<Record<string, string>>({});
  const { projects, artists } = useStudioGroups(result);
  const review = useMemo(() => reviewState(result?.reviews ?? []), [result?.reviews]);
  const [saving, setSaving] = useState(false);
  const [reviewError, setReviewError] = useState(false);
  const epoch = useRef(0);
  async function change(request: ReviewChange) {
    if (saving || result?.reviews === null) return false;
    setSaving(true);
    setReviewError(false);
    try {
      // Previous releases kept individual passes in the device profile.
      // Only import a legacy approval on explicit selection, never as a final.
      if (request.action === 'select' && !review.passed.has(request.id) && passed(review, request.id)) {
        await window.cth.reviewOutput({ id: request.id, action: 'pass' });
      }
      const reviews = await window.cth.reviewOutput(request);
      epoch.current++;
      setResult((prior) => prior && { ...prior, reviews });
      return true;
    } catch {
      setReviewError(true);
      return false;
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const version = epoch.current;
        const next = await window.cth.officeOutputs(reference);
        if (!active) return;
        if (version === epoch.current) setResult(scopeReferences(next, reference));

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
    const { file, version } = entry;
    const size =
      file.size > 1024 * 1024
        ? (file.size / 1024 / 1024).toFixed(1) + ' MB'
        : Math.ceil(file.size / 1024) + ' KB';
    return [
      review.finals.get(outputSeries(file))?.id === file.id
        ? ko
          ? '납품본'
          : 'Final'
        : passed(review, file.id) && (ko ? '검수 통과' : 'Passed'),
      ownerName(artists, file, ko),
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
      {(reviewError || result?.reviews === null) && (
        <p role="alert">
          {ko
            ? '검수 기록을 확인하지 못했어요. 파일과 버전을 확인한 후 다시 시도하세요.'
            : 'Could not update reviews. Check the file and version and try again.'}
        </p>
      )}
      {folderError && <p role="alert">{ko ? '폴더를 열 수 없어요.' : 'Cannot open folder.'}</p>}
      {result?.limited && <small>{ko ? '일부 파일만 표시 중입니다.' : 'Partial list.'}</small>}
      <div hidden={inspecting} className="ob-browser">
        <OutputBrowser
          ko={ko}
          tasks={taskMode}
          groups={projects}
          orders={orders}
          agents={artists}
          review={review}
          focused={focusedJob}
          open={(g, id) => setSelected({ project: g.key, id })}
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
              artists={artists}
              change={change}
              review={review}
              disabled={saving || result?.reviews === null}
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
