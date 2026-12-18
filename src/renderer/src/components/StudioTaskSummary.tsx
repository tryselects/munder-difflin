import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuChevronRight } from 'react-icons/lu';
import { useStore } from '@/store/store';
import type { OutputList } from '@shared/officeOutputs';
import { workOrders, outputName, latestOutputs, resultSummary, scopeReferences } from '@shared/studioLibrary';
import { cutLabel, reviewState } from '@shared/studioReview';
import type { HiveTask } from './TasksKanban';
import { useStudioGroups, useOutputTitles } from './useStudioGroups';
import { chatName } from './chatNames';

export type OpenTaskFile = (job: string, project: string, id: string) => void;

function FilmDuration({ id, ko }: { id: string; ko: boolean }) {
  const [seconds, setSeconds] = useState(0);
  return (
    <>
      <video
        hidden
        muted
        preload="metadata"
        src={'studio-output://preview/' + id}
        onLoadedMetadata={({ currentTarget }) => {
          if (Number.isFinite(currentTarget.duration)) setSeconds(Math.round(currentTarget.duration));
        }}
      />
      {seconds > 0 && ' · ' + seconds + (ko ? '초' : 's')}
    </>
  );
}

export function StudioTaskSummary({
  task,
  all,
  open,
}: {
  task: HiveTask;
  all: HiveTask[];
  open: OpenTaskFile;
}) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [list, setList] = useState<OutputList>();
  const [failed, setFailed] = useState(false);
  const { projects, artists } = useStudioGroups(list);
  const titles = useOutputTitles(projects);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void window.cth.officeOutputs().then(
        (result) => {
          if (alive) {
            setList(scopeReferences(result));
            setFailed(false);
          }
        },
        () => {
          if (alive) setFailed(true);
        },
      );
    load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  const job = workOrders(all, projects).find((j) => j.items.includes(task))!;
  const owner = artists.find((a) => a.id === task.assignee);
  const index = job.items.indexOf(task);
  const after = job.items.find((s) => s.dependsOn.includes(task.id)) ?? job.items[index + 1];
  const next = after && artists.find((a) => a.id === after.assignee);
  const transfer =
    next && task.result?.includes(next.name) && /인계|넘[겨겼]|hand(?:ed)? ?off/i.test(task.result);
  const states = ko
    ? { todo: '할 일', doing: '진행 중', done: '완료', blocked: '막힘' }
    : { todo: 'To do', doing: 'In progress', done: 'Done', blocked: 'Blocked' };
  const finals = reviewState(list?.reviews ?? []).finals;
  const links = job.related.flatMap((group) => {
    const latest = latestOutputs(group);
    const films = latest.filter(({ file }) => file.kind === 'video');
    return (films.length ? films : latest.slice(0, 1)).map((entry) => ({ entry, group }));
  });
  return (
    <section className="studio-step">
      <div className="step-counter">
        <span>
          {ko ? '세부 업무' : 'Step'} {index + 1} / {job.items.length}
        </span>
        <span>{task.id}</span>
      </div>
      <h2>{task.title.replace(/^[^|｜]+[|｜]\s*/, '')}</h2>
      <div className="step-person">
        {owner && <b>{owner.name[0]}</b>}
        <strong>{owner ? chatName(owner, ko) : task.assignee || (ko ? '미배정' : 'Unassigned')}</strong>
        <span className={'ob-state ' + task.status}>{states[task.status]}</span>
      </div>
      <p className="step-result">
        {task.result
          ? resultSummary(task.result)
          : task.status === 'done'
            ? ko
              ? '저장된 완료 요약이 없어요.'
              : 'No summary was recorded.'
            : task.description || (ko ? '아직 결과가 없어요.' : 'No results yet.')}
      </p>
      {failed && (
        <small role="alert">{ko ? '관련 파일을 다시 불러오고 있어요.' : 'Retrying related files.'}</small>
      )}
      {links.map(({ group, entry: { file, version } }) => {
        const video = file.kind === 'video';
        const final = [...finals.values()].some((e) => e.id === file.id);
        return (
          <div className="step-link" key={file.id}>
            <div>
              <strong>{(video && titles[group.key]) || outputName(file)}</strong>
              <small>
                {video ? (ko ? '영상' : 'Video') : ko ? '자료' : 'File'} · {cutLabel(version, ko)}
                {video && <FilmDuration id={file.id} ko={ko} />}
                {final && (ko ? ' · 납품본' : ' · Final')}
              </small>
            </div>
            <button className="studio-action" onClick={() => open(job.id, group.key, file.id)}>
              {video ? (ko ? '영상 보기' : 'View video') : ko ? '파일 열기' : 'Open file'}
            </button>
          </div>
        );
      })}
      {after && (
        <div className="step-link">
          {next && <b>{next.name[0]}</b>}
          <div>
            <strong>
              {transfer && next
                ? ko
                  ? next.name + '에게 인계'
                  : 'Handed off to ' + next.name
                : (ko ? '다음 업무' : 'Next step') + (next ? ' · ' + next.name : '')}
            </strong>
            <small>
              {after.title.replace(/^[^|｜]+[|｜]\s*/, '')} · {states[after.status]}
            </small>
          </div>
          <button onClick={() => useStore.getState().openTaskDetail(after.id)}>
            {ko ? '기록 보기' : 'Details'} <LuChevronRight />
          </button>
        </div>
      )}
    </section>
  );
}
