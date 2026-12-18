import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from 'react-i18next';
import { MarkdownPreview } from '@/markdown/MarkdownPreview';
import { useAskCards } from './AskMeTab';
import { LuArrowRight, LuCircleCheck, LuListTodo } from 'react-icons/lu';
import type { HistoryItem } from '@shared/history';
import { chatText } from '@shared/officeOutputs';
import {
  chatWorkLinks,
  teamTimeline,
  withChatRequests,
  pendingDispatches,
  type StudioMail,
} from '@shared/studioChat';
import { useStore } from '@/store/store';
import { SpritePortrait } from './SpritePortrait';
import { useChatNames } from './chatNames';
import { Bubble } from './StudioChat';
import { MessageQueueComposer, requestComposerFocus } from './MessageQueueComposer';
import { chatSessionStart, useStudioMail } from './useStudioMail';
import { clockOf } from './historyModel';

export function TeamChat({
  onOutput,
  onWork,
  onRequests,
  requestsOnly,
}: {
  onOutput: (m: StudioMail) => void;
  onWork: (id: string) => void;
  onRequests: () => void;
  requestsOnly: boolean;
}) {
  const { cards, waiting, tasks, loading } = useAskCards(true);
  const navigate = useStore((s) => s.requestCommandCenterTab);
  const openTask = useStore((s) => s.openTaskDetail);
  const agents = useStore((s) => s.agents);
  const { i18n } = useTranslation();
  const ko = i18n.language.startsWith('ko');
  const { mail, failed } = useStudioMail();
  const sent = useStore((s) => s.sentLog);
  // Only store a manual choice for this visit. The leader can load after chat opens.
  const [recipient, setRecipient] = useState<string>();
  const prefill = useStore((s) => s.ccTabRequest?.chatDraft);
  useEffect(() => {
    if (prefill) setRecipient(undefined);
  }, [prefill]);
  const target = agents.find((a) => a.id === recipient) ?? agents.find((a) => a.isGod);
  const thread = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const offset = useRef(0);
  const select = (id: string) => {
    setRecipient(id);
    requestAnimationFrame(() => requestComposerFocus(id));
  };
  const [history, setHistory] = useState<Map<string, HistoryItem[]>>(new Map());
  // Status ticks replace the roster frequently. Only refresh the tails on a
  // membership change, a human send, or the existing mailbox refresh.
  const members = useStore(useShallow((s) => s.agents.map((a) => a.id)));
  useEffect(() => {
    let active = true;
    const read = async (id: string): Promise<[string, HistoryItem[]]> => {
      try {
        const page = await window.cth.historyPage({ agentId: id });
        return [id, page.ok ? page.items : []];
      } catch {
        return [id, []];
      }
    };
    const conversations = members.filter((id) => sent[id]?.length || pendingDispatches(mail, id).size);
    void Promise.all(conversations.map(read)).then((rows) => {
      if (active) setHistory(new Map(rows));
    });
    return () => {
      active = false;
    };
  }, [members, mail, sent]);
  const messages = useMemo(
    () => teamTimeline(members, mail, sent, history, chatSessionStart),
    [members, mail, sent, history],
  );
  const rows = useMemo(() => withChatRequests(messages, tasks), [messages, tasks]);
  const links = useMemo(() => chatWorkLinks(messages, tasks), [messages, tasks]);
  const byTask = new Map(cards.map((card) => [card.task.id, card]));
  const byId = new Map(agents.map((a) => [a.id, a]));
  const name = useChatNames(ko);
  const statuses = ko
    ? { sent: '전송됨', queued: '대기 중', delivered: '전달됨', failed: '전송 실패', dropped: '취소됨' }
    : { sent: 'Sent', queued: 'Queued', delivered: 'Delivered', failed: 'Failed', dropped: 'Withdrawn' };
  const last = rows.at(-1);
  useLayoutEffect(() => {
    const el = thread.current;
    if (!el || requestsOnly) return;
    if (!follow.current) el.scrollTop = offset.current;
    const pin = () => {
      if (follow.current) el.scrollTop = el.scrollHeight;
    };
    pin();
    const observer = new ResizeObserver(pin);
    observer.observe(el);
    return () => observer.disconnect();
  }, [last?.id, last?.status, rows.length, links.size, requestsOnly]);
  const requestsLabel = ko ? '받은 요청' : 'Requests';
  const today = new Date().toDateString();
  return (
    <section className="studio-chat team-chat">
      <header>
        <strong>{ko ? '채팅' : 'Team chat'}</strong>
        <span>{ko ? '팀원 ' + agents.length + '명' : agents.length + ' teammates'}</span>
      </header>
      <nav aria-label={ko ? '채팅 보기' : 'Chat views'}>
        <button aria-pressed={!requestsOnly} onClick={() => navigate('chat')}>
          {ko ? '전체' : 'All'}
        </button>
        <button aria-pressed={requestsOnly} onClick={onRequests}>
          {requestsLabel}
          {waiting.length > 0 && <b>{waiting.length}</b>}
        </button>
      </nav>
      {requestsOnly && (
        <div className="team-inbox" aria-label={requestsLabel}>
          {cards.map((card) => card.node)}
          {!cards.length && !loading && (
            <div className="team-empty" role="status">
              <LuCircleCheck aria-hidden size={22} />
              {ko ? '답변을 기다리는 요청이 없어요.' : 'No requests waiting for your reply.'}
            </div>
          )}
        </div>
      )}
      {!requestsOnly && (
        <div
          className="team-stream"
          ref={thread}
          role="log"
          aria-label={ko ? '전체 채팅' : 'Team chat'}
          onScroll={(e) => {
            const el = e.currentTarget;
            offset.current = el.scrollTop;
            follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
          }}
        >
          {failed && (
            <p role="alert">{ko ? '팀 메시지를 다시 불러오고 있어요.' : 'Retrying team messages…'}</p>
          )}
          {!failed && !rows.length && (
            <p>
              {ko
                ? '팀장에게 작업을 맡기거나 대화할 팀원을 선택하세요.'
                : 'Ask the lead to start work or choose a teammate to message.'}
            </p>
          )}
          {rows.map((row) => {
            const request = row.request;
            const work = links.get(row.id);
            if (request?.state === 'pending') return byTask.get(request.taskId)?.node;
            const sender = byId.get(row.from);
            const mine = row.from === 'human';
            const text = chatText(row.text).trim();
            const subject = chatText(row.subject ?? '').trim();
            const date = new Date(row.ts);
            return (
              <article key={row.id} data-from={row.from} data-to={row.to} data-mine={mine}>
                <aside className="team-avatar">
                  {sender ? (
                    <SpritePortrait character={sender.character} size={30} />
                  ) : (
                    name(row.from).slice(0, 1)
                  )}
                </aside>
                <section>
                  <div className="team-byline">
                    {sender ? (
                      <button
                        type="button"
                        title={ko ? sender.name + '에게 보내기' : 'Message ' + sender.name}
                        onClick={() => select(sender.id)}
                      >
                        <span>{name(sender.id)}</span>
                      </button>
                    ) : (
                      <strong>{name(row.from)}</strong>
                    )}
                    <LuArrowRight aria-hidden />
                    <span title={name(row.to)}>{name(row.to)}</span>
                    {row.ts > 0 && (
                      <time title={date.toLocaleString()}>
                        {date.toDateString() !== today &&
                          date.toLocaleDateString(i18n.language, { month: 'short', day: 'numeric' }) + ' '}
                        {clockOf(row.ts).slice(0, 5)}
                      </time>
                    )}
                  </div>
                  {request ? (
                    <div className="team-history">
                      <button onClick={() => openTask(request.taskId)}>
                        {request.state === 'answered'
                          ? ko
                            ? '답변 완료'
                            : 'Answered'
                          : request.state === 'dismissed'
                            ? ko
                              ? '요청 닫음'
                              : 'Dismissed'
                            : ko
                              ? '작업 완료'
                              : 'Task closed'}{' '}
                        · {subject}
                      </button>
                      <Bubble text={text} ko={ko} />
                      {request.answer && (
                        <div className="team-answer">
                          <strong>{name('human')}</strong>
                          <Bubble
                            text={
                              ko ? request.answer.replace('\n\nNote: ', '\n\n추가 의견 · ') : request.answer
                            }
                            ko={ko}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {subject && !text.startsWith(subject) && (
                        <div className="team-subject">
                          <MarkdownPreview source={subject} variant="card" />
                        </div>
                      )}
                      <Bubble text={text || subject} ko={ko} />
                    </>
                  )}
                  {row.status && <small>{statuses[row.status]}</small>}
                  {(work || row.delivery) && (
                    <div className="team-links">
                      {work && (
                        <button className="team-work" onClick={() => onWork(work)}>
                          <LuListTodo /> {ko ? '작업 현황 보기' : 'View task status'} <LuArrowRight />
                        </button>
                      )}
                      {row.delivery && (
                        <button
                          className="studio-action"
                          onClick={() => row.delivery && onOutput(row.delivery)}
                        >
                          {ko ? '결과물 열기' : 'Open outputs'} <LuArrowRight />
                        </button>
                      )}
                    </div>
                  )}
                </section>
              </article>
            );
          })}
          {cards.filter((card) => card.closed).map((card) => card.node)}
        </div>
      )}
      <footer hidden={requestsOnly}>
        <div className="team-recipients" role="group" aria-label={ko ? '받는 사람' : 'Recipient'}>
          <small>{ko ? '받는 사람' : 'To'}</small>
          {agents.map((a) => (
            <button
              key={a.id}
              type="button"
              data-recipient={a.id}
              title={[a.name, a.description].filter(Boolean).join(' · ')}
              aria-pressed={target?.id === a.id}
              onClick={() => select(a.id)}
            >
              <span>{name(a.id)}</span>
            </button>
          ))}
        </div>
        {target ? (
          <MessageQueueComposer
            key={target.id}
            agent={target}
            chat
            prefill={target.isGod ? prefill : undefined}
            onSubmitted={() => {
              // Reading an old conversation stops auto-follow. Sending a new
              // request should bring its delivery status back into view.
              follow.current = true;
              if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
            }}
          />
        ) : (
          <p>
            {!agents.length
              ? ko
                ? '아직 팀원이 없어요.'
                : 'No teammates yet.'
              : ko
                ? '메시지를 보낼 팀원을 선택하세요.'
                : 'Select a teammate to message.'}
          </p>
        )}
      </footer>
    </section>
  );
}
