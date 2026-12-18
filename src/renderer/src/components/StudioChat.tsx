import { useStudioMail } from './useStudioMail';
import { conversationRows, pendingDispatches, studioTimeline, type StudioMail } from '@shared/studioChat';
import { chatText } from '@shared/officeOutputs';
import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { TeammateSettings } from './TeammateSettings';
import { LuEllipsis } from 'react-icons/lu';
import { useStore, type Agent } from '@/store/store';
import { tasksOf, useTaskLedger } from '@/store/taskLedger';
import { applyTail, applyNewer, EMPTY_WINDOW, clockOf } from './historyModel';
import { MessageQueueComposer, useTerminalAsking } from './MessageQueueComposer';
import { ThreadsPanel } from './ThreadsPanel';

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

type ChatProps = { agent: Agent; onOutput: (delivery: StudioMail) => void };

function Bubble({ text, ko }: { text: string; ko: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const preview = text.replace(/\/Users\/[^/\n]+\/[^\n]*?\/outputs\/(?:[^/\s]+\/)+([^/\s]+)/g, '$1');
  const long = text !== preview || text.length > 180 || text.split('\n').length > 5;
  return (
    <div dir="auto">
      <span className={long && !expanded ? 'studio-excerpt' : undefined}>{expanded ? text : preview}</span>
      {long && (
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? (ko ? '접기' : 'Less') : ko ? '더 보기' : 'Read more'}
        </button>
      )}
    </div>
  );
}

function Conversation({
  agent,
  archive,
  mail,
  failed,
  onOutput,
}: ChatProps & { archive: boolean; mail: StudioMail[]; failed: boolean }) {
  const agents = useStore((s) => s.agents);
  const name = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const ko = useTranslation().i18n.language.startsWith('ko');
  const history = useTranscript(agent.id);
  const log = useStore((s) => s.sentLog[agent.id]);
  const asking = useTerminalAsking(agent.ptyId, !archive);
  const scroll = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const direct = conversationRows(
    history.items,
    log ?? [],
    sessionStart,
    archive,
    pendingDispatches(mail, agent.id),
  );
  const rows = studioTimeline(direct, archive ? [] : mail, agent.id);
  const last = rows.at(-1);
  useLayoutEffect(() => {
    if (stick.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [last?.id, last?.status, last?.handoffs?.length]);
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
        {failed && !archive && (
          <p role="alert">
            {ko ? '팀 메시지를 불러오지 못했어요. 다시 시도 중입니다.' : 'Retrying team messages…'}
          </p>
        )}
        {rows.map((row) =>
          row.handoffs ? (
            <details key={row.id} className="studio-handoffs" open={rows.length === 1}>
              <summary>
                {ko ? '팀 진행 내역' : 'Team updates'} · {row.handoffs.length}
                <small>{row.handoffs.at(-1)?.subject}</small>
              </summary>
              {row.handoffs.map((m) => (
                <section key={m.id}>
                  <small>
                    {name(m.from)} → {name(m.to)} · {clockOf(Date.parse(m.created_at))}
                  </small>
                  {m.subject || m.act}
                </section>
              ))}
            </details>
          ) : (
            <article key={row.id} data-mine={row.mine}>
              <small>
                {row.mine ? (ko ? '나' : 'You') : agent.name} ·{' '}
                {row.ts > 0 &&
                  new Date(row.ts).toDateString() !== new Date().toDateString() &&
                  new Date(row.ts).toLocaleDateString() + ' '}
                {clockOf(row.ts)} {row.status && statuses[row.status]}
              </small>
              <Bubble text={chatText(row.text)} ko={ko} />
              {row.delivery && (
                <button className="studio-action" onClick={() => row.delivery && onOutput(row.delivery)}>
                  {ko ? '결과물 열기' : 'Open outputs'} →
                </button>
              )}
            </article>
          ),
        )}
        {history.unavailable === 'unsupported-provider' && (archive || !rows.length) && (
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

export function StudioChat({ agent, onOutput }: ChatProps) {
  const mailbox = useStudioMail();
  const ko = useTranslation().i18n.language.startsWith('ko');
  const tabs = [
    ['chat', ko ? '채팅' : 'Chat'],
    ['tasks', ko ? '업무' : 'Tasks'],
    ['prompt', ko ? '역할 및 프롬프트' : 'Role & prompt'],
    ['skills', ko ? '스킬' : 'Skills'],
    ['memory', ko ? '메모리' : 'Memory'],
  ] as const;
  const [tab, setTab] = useState<(typeof tabs)[number][0] | 'messages' | 'history'>('chat');
  const { tasks } = useTaskLedger();
  const assigned = tasksOf(tasks, agent.id);
  const statuses = ko
    ? { todo: '예정', doing: '진행 중', blocked: '대기', done: '완료' }
    : { todo: 'To do', doing: 'In progress', blocked: 'Waiting', done: 'Done' };
  return (
    <div className="studio-chat">
      <header>
        <strong>{agent.name}</strong>
        <span title={agent.description}>{agent.isGod ? (ko ? '팀장' : 'Team lead') : agent.description}</span>
      </header>
      <nav aria-label={agent.name}>
        {tabs.map(([key, title]) => (
          <button key={key} data-member-tab={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
            {title}
          </button>
        ))}
        <label
          className="member-more"
          data-active={tab === 'messages' || tab === 'history'}
          title={ko ? '팀 메시지 및 기록' : 'Messages and history'}
        >
          <LuEllipsis />
          <select
            aria-label={ko ? '팀 메시지 및 기록' : 'Messages and history'}
            value={tab === 'messages' || tab === 'history' ? tab : ''}
            onChange={(e) => setTab(e.target.value === 'messages' ? 'messages' : 'history')}
          >
            <option value="" disabled>
              {ko ? '더 보기' : 'More'}
            </option>
            <option value="messages">{ko ? '팀 메시지' : 'Messages'}</option>
            <option value="history">{ko ? '기록' : 'History'}</option>
          </select>
        </label>
      </nav>
      <div className="studio-chat-body" hidden={tab !== 'chat'}>
        <Conversation {...mailbox} onOutput={onOutput} agent={agent} archive={false} />
      </div>
      {tab === 'tasks' && (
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
      {(['prompt', 'skills', 'memory'] as const).map(
        (pane) => tab === pane && <TeammateSettings key={agent.id + pane} pane={pane} agent={agent} />,
      )}
      {tab === 'messages' && <ThreadsPanel agentId={agent.id} />}
      {tab === 'history' && <Conversation {...mailbox} onOutput={onOutput} agent={agent} archive />}
    </div>
  );
}
