import { useEffect, useRef, useState } from 'react';
import {
  LuArrowUpRight,
  LuCheck,
  LuChevronRight,
  LuCircle,
  LuCircleAlert,
  LuCircleCheck,
  LuCircleDot,
  LuClapperboard,
  LuFileText,
  LuCaptions,
  LuFolderOpen,
  LuLayoutGrid,
  LuList,
  LuMusic,
  LuPlay,
  LuImage,
} from 'react-icons/lu';
import { useStore, type Agent } from '@/store/store';
import {
  latestOutputs,
  outputName,
  workOrders,
  type OutputEntry,
  type OutputGroup,
} from '@shared/studioLibrary';
import type { HiveTask } from './TasksKanban';

type Jobs = ReturnType<typeof workOrders<HiveTask>>;
const types = ['all', 'video', 'image', 'text', 'other'] as const;
const statusIcon = { todo: LuCircle, doing: LuCircleDot, blocked: LuCircleAlert, done: LuCircleCheck };
const kindIcon = {
  video: LuClapperboard,
  image: LuImage,
  audio: LuMusic,
  text: LuFileText,
  other: LuCaptions,
};
export const stamp = (seconds: number) =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)].map((n) => String(n).padStart(2, '0')).join(':');
export const approvalKey = (id: string) => 'studio.approved.' + id;
export const approved = (id: string) => localStorage.getItem(approvalKey(id)) === '1';
function category(entry: OutputEntry) {
  if (entry.file.kind === 'audio' || /\.(srt|vtt|ass|json|csv)$/i.test(entry.file.relative)) return 'other';
  return entry.file.kind;
}
function Thumb({ entry }: { entry: OutputEntry }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState(false);
  const [length, setLength] = useState(0);
  const [bad, setBad] = useState(false);
  const { file } = entry;
  const url = 'studio-output://preview/' + file.id;
  const Icon = kindIcon[file.kind === 'audio' ? 'audio' : category(entry)];
  useEffect(() => {
    if (file.kind !== 'video' || !ref.current) return;
    const observer = new IntersectionObserver(([e]) => setActive(e.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [file.kind]);
  return (
    <span className={'ob-cover ' + file.kind} ref={ref}>
      {bad ? (
        <Icon />
      ) : file.kind === 'image' ? (
        <img alt="" src={url} loading="lazy" onError={() => setBad(true)} />
      ) : file.kind === 'video' && active ? (
        <video
          aria-hidden
          muted
          playsInline
          preload="metadata"
          src={url + '#t=0.15'}
          onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
          onError={() => setBad(true)}
        />
      ) : (
        <Icon />
      )}
      {Number.isFinite(length) && length > 0 && (
        <span className="ob-length">
          <LuPlay />
          {stamp(length)}
        </span>
      )}
    </span>
  );
}
function fileTitle(entry: OutputEntry, group: OutputGroup) {
  const name = outputName(entry.file).replace(/(?:[-_. ]v\d+)?\.[^.]+$/i, '');
  if (group.run && entry === group.primary) return group.run.replace(/-\d{8}-\d{6}$/, '') + ' · ' + name;
  if (entry.file.kind === 'video' && group.sections.videos.length === 1 && entry.delivered)
    return (
      group.title
        .split(' · ')
        .filter((part) => !/^\d+[.\d]*초$/.test(part))
        .at(-1) || name
    );
  return name;
}
type Props = {
  ko: boolean;
  tasks: boolean;
  orders: Jobs;
  groups: OutputGroup[];
  agents: Agent[];
  focused?: string;
  open: (group: OutputGroup, id: string) => void;
  reveal: () => void;
  showGallery: () => void;
  onDispatch: () => void;
};
export function OutputBrowser({
  ko,
  tasks,
  orders,
  groups,
  agents,
  focused,
  open,
  reveal,
  showGallery,
  onDispatch,
}: Props) {
  const [titles, setTitles] = useState<Record<string, string>>({});
  // Only the title manifests change the labels. Do not reload them on each directory poll.
  const manifests = JSON.stringify(
    groups.flatMap((g) => {
      const title = g.entries.find((e) => /^title(?:-v\d+)?\.md$/i.test(outputName(e.file)));
      return title && g.sections.videos.length === 1 ? [[g.key, title.file.id]] : [];
    }),
  );
  useEffect(() => {
    let active = true;
    const entries: [string, string][] = JSON.parse(manifests);
    void Promise.all(
      entries.map(async ([key, id]) => {
        const text = await window.cth.outputText(id).catch(() => '');
        return [
          key,
          text
            .match(/^#\s+([^\n]+)/)?.[1]
            ?.trim()
            .slice(0, 120) ?? '',
        ];
      }),
    ).then((labels) => {
      if (active) setTitles(Object.fromEntries(labels));
    });
    return () => {
      active = false;
    };
  }, [manifests]);
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [filter, setFilter] = useState<(typeof types)[number]>('all');
  const [expanded, setExpanded] = useState<string>();
  const current = expanded ?? focused ?? orders[0]?.id;
  const filters = ko
    ? ['전체', '영상', '이미지', '문서', '기타']
    : ['All', 'Videos', 'Images', 'Docs', 'Other'];
  const states = ko
    ? { todo: '할 일', doing: '진행 중', blocked: '막힘', done: '완료' }
    : { todo: 'To do', doing: 'In progress', blocked: 'Blocked', done: 'Done' };
  const all = groups
    .flatMap((group) => latestOutputs(group).map((entry) => ({ entry, group })))
    .sort((a, b) => b.entry.file.modified - a.entry.file.modified);
  const items = all.filter(({ entry }) => filter === 'all' || category(entry) === filter);
  function tile({ group, entry }: (typeof all)[number]) {
    const { file, version } = entry;
    const owner = agents.find((a) => a.id === (group.run ? 'researcher' : file.relative.split('/')[0]));
    const title = titles[group.key];
    const label =
      title && file.kind === 'video'
        ? title
        : title && /\.srt$/i.test(file.relative)
          ? title + (ko ? ' · 자막' : ' · Captions')
          : title && /\/screens\/key\./.test(file.relative)
            ? title + (ko ? ' · 주요 장면' : ' · Key frames')
            : fileTitle(entry, group);
    const detail = [
      owner?.name,
      version ? 'v' + String(version).padStart(2, '0') : outputName(file).split('.').pop()?.toUpperCase(),
      approved(file.id) && (ko ? '승인됨' : 'Approved'),
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <button
        className="ob-file"
        key={file.id}
        data-file={file.relative}
        title={file.relative}
        onClick={() => open(group, file.id)}
      >
        <Thumb entry={entry} />
        <span className="ob-title">
          <strong>{label}</strong>
          <small>{detail}</small>
        </span>
        {tasks && (
          <span className="ob-view">
            {file.kind === 'video' ? (ko ? '영상 보기' : 'Review') : ko ? '열기' : 'Open'}
          </span>
        )}
        <LuChevronRight />
      </button>
    );
  }
  const iconToggle = (mode: typeof layout, label: string) => (
    <button aria-label={label} title={label} aria-pressed={mode === layout} onClick={() => setLayout(mode)}>
      {mode === 'grid' ? <LuLayoutGrid /> : <LuList />}
    </button>
  );
  const grid =
    layout === 'grid'
      ? items.filter(
          ({ entry }) => entry.file.kind === 'video' || (entry.file.kind === 'image' && filter === 'image'),
        )
      : [];
  const rest = items.filter((i) => !grid.includes(i));
  return (
    <>
      <header className="ob-header">
        <strong>{tasks ? (ko ? '작업' : 'Tasks') : ko ? '결과물' : 'Outputs'}</strong>
        <small>{tasks ? orders.length + (ko ? '건' : '') : items.length + (ko ? '개' : '')}</small>
        <span className="ob-space" />
        {tasks ? (
          <>
            <button onClick={onDispatch}>{ko ? '업무 지시' : 'Dispatch'}</button>
            <button onClick={showGallery}>
              {ko ? '전체 결과물' : 'Outputs'}
              <LuArrowUpRight />
            </button>
          </>
        ) : (
          <>
            {iconToggle('grid', ko ? '갤러리' : 'Gallery')}
            {iconToggle('list', ko ? '목록' : 'List')}
            <button
              aria-label={ko ? '폴더 열기' : 'Open folder'}
              title={ko ? '폴더 열기' : 'Open folder'}
              onClick={reveal}
            >
              <LuFolderOpen />
            </button>
          </>
        )}
      </header>
      {!tasks && (
        <div className="ob-filters">
          {types.map((t, i) => (
            <button key={t} aria-pressed={filter === t} onClick={() => setFilter(t)}>
              {filters[i]}
            </button>
          ))}
          <small>{ko ? '최신 버전만' : 'Latest only'}</small>
        </div>
      )}
      <div className="ob-scroll">
        {tasks ? (
          orders.map((job) => {
            const shown = job.id === current;
            const outputs = job.related.flatMap((group) =>
              latestOutputs(group).map((entry) => ({ entry, group })),
            );
            const subtitle = titles[job.related[0]?.key];
            const title = job.related[0]?.run
              ? job.title + (ko ? ' 쇼츠 채널 분석' : ' channel research')
              : subtitle
                ? job.title + ' · ' + subtitle
                : job.title;
            const Status = statusIcon[job.status];
            return (
              <section key={job.id} className="ob-order">
                <button
                  className="ob-order-head"
                  aria-expanded={shown}
                  onClick={() => setExpanded(shown ? '' : job.id)}
                >
                  <LuChevronRight />
                  <span className="ob-title">
                    <strong>{title}</strong>
                    <small>
                      {ko
                        ? '세부 업무 ' + job.items.length + '개 · 결과물 ' + outputs.length + '개'
                        : job.items.length + ' steps · ' + outputs.length + ' outputs'}
                    </small>
                  </span>
                  <span className={'ob-state ' + job.status}>
                    <Status />
                    {states[job.status]}
                  </span>
                </button>
                {shown && (
                  <>
                    <div className="ob-steps">
                      {job.items.map((step) => {
                        const Icon = step.status === 'done' ? LuCheck : statusIcon[step.status];
                        const name = agents.find((a) => a.id === step.assignee)?.name ?? step.assignee;
                        return (
                          <button
                            key={step.id}
                            title={step.id + ' · ' + states[step.status]}
                            onClick={() => useStore.getState().openTaskDetail(step.id)}
                          >
                            <Icon className={'ob-state ' + step.status} />
                            <span>{step.title.replace(/^[^|｜]+[|｜]\s*/, '')}</span>
                            {name && (
                              <small>
                                <b>{name[0].toUpperCase()}</b>
                                {name}
                              </small>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {!!outputs.length && <div className="ob-files nested">{outputs.map(tile)}</div>}
                  </>
                )}
              </section>
            );
          })
        ) : (
          <>
            {!!grid.length && <div className="ob-grid">{grid.map(tile)}</div>}
            <div className="ob-files">{rest.map(tile)}</div>
          </>
        )}
        {!(tasks ? orders.length : items.length) && (
          <div className="studio-empty">
            <LuClapperboard />
            {tasks
              ? ko
                ? '아직 작업이 없어요.'
                : 'No tasks yet.'
              : ko
                ? '표시할 결과물이 없어요.'
                : 'No matching files.'}
            <button className="studio-action" onClick={onDispatch}>
              {ko ? '업무 지시' : 'Dispatch'}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
