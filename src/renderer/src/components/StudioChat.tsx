import { conversationRows } from '@shared/studioChat';
import { chatText } from '@shared/officeOutputs';
import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPencil } from 'react-icons/lu';
import { useStore, type Agent } from '@/store/store';
import { tasksOf, useTaskLedger } from '@/store/taskLedger';
import { applyTail, applyNewer, EMPTY_WINDOW, clockOf } from './historyModel';
import { MessageQueueComposer, useTerminalAsking } from './MessageQueueComposer';
import { ThreadsPanel } from './ThreadsPanel';
import { EditAgentModal } from './EditAgentModal';

const sessionStart = Date.now();

function useTranscript(agentId: string) {
  const [history, setHistory] = useState(EMPTY_WINDOW);
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    let current = EMPTY_WINDOW;
    async function poll() {
      try {
        const page = await window.cth.historyPage({
          agentId,
          after: current.fileId ? current.end : undefined,
        });
        if (!active) return;
        const next = current.fileId ? applyNewer(current, page) : applyTail(page);
        current = next === 'reload' ? EMPTY_WINDOW : next;
        setHistory(current);
      } catch {
        if (active) setHistory({ ...EMPTY_WINDOW, unavailable: 'unreadable' });
      }
      if (active) timer = setTimeout(poll, 1200);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [agentId]);
  return history;
}

function Conversation({ agent, archive }: { agent: Agent; archive: boolean }) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const history = useTranscript(agent.id);
  const log = useStore((s) => s.sentLog[agent.id]);
  const asking = useTerminalAsking(agent.ptyId, !archive);
  const scroll = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const rows = conversationRows(history.items, log ?? [], sessionStart, archive);
  const last = rows.at(-1);
  useLayoutEffect(() => {
    if (stick.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [last?.id, last?.status]);
  const statuses = ko
    ? { sent: '전송됨', queued: '대기 중', delivered: '전달됨', failed: '전송 실패', dropped: '취소됨' }
    : { sent: 'Sent', queued: 'Queued', delivered: 'Delivered', failed: 'Failed', dropped: 'Withdrawn' };
  const busy = ['working', 'thinking', 'compacting'].includes(agent.status);
  return (
    <>
      <div
        className="studio-thread"
        ref={scroll}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.clientHeight - el.scrollTop < 50;
        }}
      >
        {rows.length === 0 && !log?.some((e) => e.status === 'queued') && (
          <p>
            {archive
              ? ko
                ? '아직 기록이 없어요.'
                : 'No history yet.'
              : ko
                ? agent.name + '에게 메시지를 보내거나 영상을 첨부하세요.'
                : 'Message ' + agent.name + ' or attach a video.'}
          </p>
        )}
        {rows.map((row) => (
          <article key={row.id} data-mine={row.mine}>
            <small>
              {row.mine ? (ko ? '나' : 'You') : agent.name} · {clockOf(row.ts)}{' '}
              {row.status && statuses[row.status]}
            </small>
            <div dir="auto">{row.mine ? chatText(row.text) : row.text}</div>
          </article>
        ))}
        {history.unavailable === 'unsupported-provider' && (
          <p>
            {ko
              ? '이 모델의 답변은 개발자 모드에서 확인하세요.'
              : 'See replies for this provider in developer mode.'}
          </p>
        )}
        {history.unavailable === 'unreadable' && (
          <p>{ko ? '대화를 불러올 수 없어요.' : 'Could not read this conversation.'}</p>
        )}
      </div>
      {!archive && (
        <>
          {asking || agent.exit ? (
            <button className="studio-action" onClick={() => useStore.getState().setDeveloperMode(true)}>
              {ko ? '세션 확인 필요 · 개발자 모드 열기' : 'Check session in developer mode'}
            </button>
          ) : (
            (agent.waking || busy) && (
              <small className="studio-working">
                {agent.name} · {ko ? '작업 중…' : 'Working…'}
              </small>
            )
          )}
          <MessageQueueComposer agent={agent} chat />
        </>
      )}
    </>
  );
}

export function StudioChat({ agent }: { agent: Agent }) {
  const ko = useTranslation().i18n.language.startsWith('ko');
  const [tab, setTab] = useState(0);
  const [edit, setEdit] = useState(false);
  const { tasks } = useTaskLedger();
  const assigned = tasksOf(tasks, agent.id);
  const statuses = ko
    ? { todo: '예정', doing: '진행 중', blocked: '대기', done: '완료' }
    : { todo: 'To do', doing: 'In progress', blocked: 'Waiting', done: 'Done' };
  return (
    <div className="studio-chat">
      <header>
        <strong>{agent.name}</strong>
        <span>{agent.isGod ? (ko ? '팀장' : 'Team lead') : agent.description}</span>
        {!agent.isGod && (
          <button title={ko ? '팀원 편집' : 'Edit teammate'} onClick={() => setEdit(true)}>
            <LuPencil />
          </button>
        )}
      </header>
      <nav>
        {(ko ? ['채팅', '업무', '팀 메시지', '기록'] : ['Chat', 'Tasks', 'Messages', 'History']).map(
          (title, i) => (
            <button key={i} aria-pressed={tab === i} onClick={() => setTab(i)}>
              {title}
            </button>
          ),
        )}
      </nav>
      <div className="studio-chat-body" hidden={tab !== 0}>
        <Conversation agent={agent} archive={false} />
      </div>
      {tab === 1 && (
        <div className="studio-thread">
          {!assigned.length && <p>{ko ? '배정된 업무가 없어요.' : 'No assigned tasks.'}</p>}
          {assigned.map((task) => (
            <button key={task.id} onClick={() => useStore.getState().openTaskDetail(task.id)}>
              <small>{statuses[task.status]}</small>
              {task.title}
            </button>
          ))}
        </div>
      )}
      {tab === 2 && <ThreadsPanel agentId={agent.id} />}
      {tab === 3 && <Conversation agent={agent} archive />}
      {edit && <EditAgentModal agent={agent} onClose={() => setEdit(false)} />}
    </div>
  );
}
