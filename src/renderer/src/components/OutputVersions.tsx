import { useEffect, useRef, useState } from 'react';
import { LuCheck, LuChevronRight } from 'react-icons/lu';
import { cutLabel, type Decision, type ReviewChange, type ReviewState } from '@shared/studioReview';
import {
  latestOutputs,
  outputName,
  outputSeries,
  outputVersion,
  previousMaterials,
  type OutputEntry,
  type OutputGroup,
} from '@shared/studioLibrary';
import type { OfficeOutput } from '@shared/officeOutputs';
import type { Agent } from '@/store/store';
import { draftKey, feedbackScope, readDraft, type FeedbackDraft } from '../store/studioDrafts';

export function passed(review: ReviewState, id: string) {
  return review.passed.get(id) ?? localStorage.getItem('studio.approved.' + id) === '1';
}

export function ownerName(artists: Agent[], file: OfficeOutput, ko: boolean) {
  const id = file.relative.split('/')[0];
  const artist = artists.find((a) => a.id === (id === 'channel-research' ? 'researcher' : id));
  if (!artist) return '';
  return artist.name + (artist.archived ? (ko ? ' · 보관된 팀원' : ' · Archived') : '');
}

interface FileListProps {
  ko: boolean;
  file: OfficeOutput;
  group: OutputGroup;
  choose: (id: string) => void;
}

export function ProductionFiles({ ko, file, group, artists, choose }: FileListProps & { artists: Agent[] }) {
  const previous = previousMaterials(group);
  const current = latestOutputs(group);
  function row(entry: OutputEntry) {
    const name = outputName(entry.file);
    const kind =
      entry.file.kind === 'video'
        ? ko
          ? '영상'
          : 'Video'
        : /\.(srt|vtt|ass)$/i.test(name)
          ? ko
            ? '자막'
            : 'Captions'
          : /^title/i.test(name)
            ? ko
              ? '제목'
              : 'Title'
            : /^timing/i.test(name)
              ? ko
                ? '타이밍'
                : 'Timing'
              : ko
                ? '자료'
                : 'File';
    return (
      <button
        className="ob-material"
        key={entry.file.id}
        onClick={() => choose(entry.file.id)}
        aria-current={entry.file.id === file.id ? 'true' : undefined}
      >
        <span>{kind}</span>
        <div>
          <strong>{name}</strong>
          <small>{ownerName(artists, entry.file, ko)}</small>
        </div>
        <span>{cutLabel(entry.version, ko)}</span>
        <LuChevronRight />
      </button>
    );
  }
  return (
    <>
      <h3>{ko ? '최신 파일' : 'Latest files'}</h3>
      {current.map(row)}
      {!!previous.length && (
        <>
          <h3>
            {ko ? '이전 제작 자료' : 'Earlier materials'} · {previous.length}
          </h3>
          {previous.map(row)}
        </>
      )}
    </>
  );
}

export function OutputVersions({
  ko,
  file,
  group,
  artists,
  review,
  choose,
  change,
  disabled,
}: FileListProps & {
  artists: Agent[];
  review: ReviewState;
  change: (request: ReviewChange) => Promise<boolean>;
  disabled: boolean;
}) {
  const series = outputSeries(file);
  const [home] = useState(() => window.cth.harnessHomeSync());
  const versions = group.entries
    .filter((e) => outputSeries(e.file) === series)
    .sort((a, b) => b.version - a.version);
  const current = review.finals.get(series);
  const [candidate, confirm] = useState<ReviewChange>();
  const confirmation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (candidate) confirmation.current?.scrollIntoView({ block: 'nearest' });
  }, [candidate]);
  const target = versions.find((e) => e.file.id === candidate?.id);
  const title = (relative: string) =>
    outputVersion(relative) ? cutLabel(outputVersion(relative), ko) : relative.split('/').pop();
  const labels: Record<Decision, string> = ko
    ? { pass: '검수 통과', withdraw: '검수 통과 취소', select: '납품본 지정', unselect: '납품본 해제' }
    : {
        pass: 'Passed review',
        withdraw: 'Review withdrawn',
        select: 'Set as final',
        unselect: 'Final removed',
      };
  const history = review.history.filter((r) => outputSeries(r) === series);
  const missing = current && !versions.some(({ file }) => current.id === file.id);
  return (
    <>
      <h3>
        {ko ? '납품본' : 'Final cut'} · {current ? title(current.relative) : ko ? '미지정' : 'Not set'}
      </h3>
      {missing && (
        <p role="alert">
          {ko
            ? '지정한 파일이 변경되었거나 사라졌어요. 다시 검수하고 지정하세요.'
            : 'The final file changed or is missing. Review and select a new cut.'}
        </p>
      )}
      {versions.map(({ file: cut, version }) => {
        const final = current?.id === cut.id;
        const pass = passed(review, cut.id);
        const selected = file.id === cut.id;
        const draft = readDraft<FeedbackDraft>(draftKey(home, feedbackScope(cut.id)))?.text.trim();
        return (
          <div key={cut.id} className="ob-version" data-current={selected}>
            <button aria-current={selected ? 'true' : undefined} onClick={() => choose(cut.id)}>
              <span>{cutLabel(version, ko)}</span>
              <div>
                <strong>{outputName(cut)}</strong>
                <small>
                  {[
                    ownerName(artists, cut, ko),
                    pass ? labels.pass : ko ? '검수 전' : 'Awaiting review',
                    draft && (ko ? '초안 있음' : 'Draft'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            </button>
            {final ? (
              <button
                className="approved"
                title={labels.unselect}
                disabled={disabled}
                onClick={() => confirm({ id: cut.id, action: 'unselect', previous: current.id })}
              >
                <LuCheck />
                {ko ? '현재 납품본' : 'Final'}
              </button>
            ) : pass ? (
              <button
                className="ob-outline"
                disabled={disabled}
                onClick={() => confirm({ id: cut.id, action: 'select', previous: current?.id })}
              >
                {ko ? '이 버전 지정' : 'Use this cut'}
              </button>
            ) : (
              !selected && <button onClick={() => choose(cut.id)}>{ko ? '검수하기' : 'Review'}</button>
            )}
          </div>
        );
      })}
      {candidate && target && (
        <div className="ob-confirm" ref={confirmation} role="group" aria-label={labels[candidate.action]}>
          <strong>
            {candidate.action === 'unselect'
              ? ko
                ? '납품본 지정을 해제할까요?'
                : 'Remove final designation?'
              : ko
                ? title(target.file.relative) + (current ? '로 바꿀까요?' : '을 납품본으로 지정할까요?')
                : 'Set ' + title(target.file.relative) + ' as the final cut?'}
          </strong>
          <small>
            {current
              ? ko
                ? title(current.relative) + '의 검수 기록은 그대로 남아요.'
                : 'The review for ' + title(current.relative) + ' stays on record.'
              : ko
                ? '이 영상에서 한 버전만 납품본으로 표시해요.'
                : 'Only one version can be final.'}
          </small>
          <div>
            <button disabled={disabled} onClick={() => confirm(undefined)}>
              {ko ? '취소' : 'Cancel'}
            </button>
            <button
              disabled={disabled}
              className="studio-action"
              onClick={async () => {
                if (await change(candidate)) confirm(undefined);
              }}
            >
              {candidate.action === 'select' && current
                ? ko
                  ? '납품본 변경'
                  : 'Change final'
                : labels[candidate.action]}
            </button>
          </div>
        </div>
      )}
      {!!history.length && (
        <details className="ob-history">
          <summary>
            {ko ? '검수 · 납품 이력' : 'Review history'} · {history.length}
          </summary>
          {history
            .slice()
            .reverse()
            .map((e, i) => (
              <small key={i}>
                {title(e.relative)} · {labels[e.action]} · {new Date(e.at).toLocaleString()}
              </small>
            ))}
        </details>
      )}
    </>
  );
}
