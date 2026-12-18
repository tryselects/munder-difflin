import { useOutputTitles } from './useStudioGroups';
import { ownerName, passed } from './OutputVersions';
import type { ReviewState } from '@shared/studioReview';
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
  LuListTodo,
  LuMusic,
  LuPlay,
  LuImage,
} from 'react-icons/lu';
import { useStore, type Agent } from '@/store/store';
import {
  latestOutputs,
  outputName,
  outputSeries,
  workOrders,
  type OutputEntry,
  type OutputGroup,
} from '@shared/studioLibrary';
import type { HiveTask } from './TasksKanban';

type Jobs = ReturnType<typeof workOrders<HiveTask>>;
const types = ['all', 'final', 'video', 'image', 'text', 'other'] as const;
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
  review: ReviewState;
  focused?: string;
  open: (group: OutputGroup, id: string) => void;
  reveal: () => void;
  showGallery: () => void;
};
export function OutputBrowser({
  ko,
  tasks,
  orders,
  groups,
  agents,
  review,
  focused,
  open,
  reveal,
  showGallery,
}: Props) {
  const titles = useOutputTitles(groups);
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [filter, setFilter] = useState<(typeof types)[number]>('all');
  const [expanded, setExpanded] = useState<string>();
  const current = expanded ?? focused ?? orders[0]?.id;
  // Jump to the linked order once, including when the ledger arrives after
  // navigation. A later poll must not drag the user back to this row.
  const linked = useRef<HTMLButtonElement>(null);
  const hasLinkedOrder = !!focused && orders.some((order) => order.id === focused);
  useEffect(() => {
    if (hasLinkedOrder) linked.current?.scrollIntoView({ block: 'start' });
  }, [focused, hasLinkedOrder]);
  const filters = ko
    ? ['전체', '납품본', '영상', '이미지', '문서', '기타']
    : ['All', 'Finals', 'Videos', 'Images', 'Docs', 'Other'];
  const states = ko
    ? { todo: '할 일', doing: '진행 중', blocked: '막힘', done: '완료' }
    : { todo: 'To do', doing: 'In progress', blocked: 'Blocked', done: 'Done' };
  const all = groups
    .flatMap((group) =>
      (filter === 'final'
        ? group.entries.filter(({ file }) => review.finals.get(outputSeries(file))?.id === file.id)
        : latestOutputs(group)
      ).map((entry) => ({ entry, group })),
    )
    .sort((a, b) => b.entry.file.modified - a.entry.file.modified);
  const items = all.filter(
    ({ entry }) => filter === 'all' || filter === 'final' || category(entry) === filter,
  );
  function tile({ group, entry }: (typeof all)[number]) {
    const { file, version } = entry;
    const final = review.finals.get(outputSeries(file));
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
      ownerName(agents, file, ko),
      version ? 'v' + String(version).padStart(2, '0') : outputName(file).split('.').pop()?.toUpperCase(),
      final?.id === file.id
        ? ko
          ? '납품본'
          : 'Final'
        : passed(review, file.id) && (ko ? '검수 통과' : 'Passed'),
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
          <button onClick={showGallery}>
            {ko ? '전체 결과물' : 'Outputs'}
            <LuArrowUpRight />
          </button>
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
          {filter !== 'final' && <small>{ko ? '최신 버전만' : 'Latest only'}</small>}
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
                  ref={job.id === focused ? linked : undefined}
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
            {tasks ? <LuListTodo /> : <LuClapperboard />}
            {tasks
              ? ko
                ? '채팅에서 맡긴 일이 등록되면 여기에 표시돼요.'
                : 'Work assigned in chat will appear here once registered.'
              : filter === 'final'
                ? ko
                  ? '영상 검수 후 버전 탭에서 납품본을 지정하세요.'
                  : 'After review, choose a final in Versions.'
                : ko
                  ? '표시할 결과물이 없어요.'
                  : 'No matching files.'}
            {!tasks && (
              <button
                className="studio-action"
                onClick={
                  filter === 'final' ? () => setFilter('video') : () => useStore.getState().openLeadChat()
                }
              >
                {filter === 'final' ? (ko ? '영상 보기' : 'Videos') : ko ? '채팅 열기' : 'Open chat'}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
