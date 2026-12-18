import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from 'react-i18next';
import { LuArrowRight } from 'react-icons/lu';
import type { HistoryItem } from '@shared/history';
import { chatText } from '@shared/officeOutputs';
import { teamTimeline, pendingDispatches, type StudioMail } from '@shared/studioChat';
import { useStore } from '@/store/store';
import { SpritePortrait } from './SpritePortrait';
import { Bubble } from './StudioChat';
import { MessageQueueComposer, requestComposerFocus } from './MessageQueueComposer';
import { chatSessionStart, useStudioMail } from './useStudioMail';
import { clockOf } from './historyModel';

export function TeamChat({ onOutput }: { onOutput: (m: StudioMail) => void }) {
  const agents = useStore((s) => s.agents);
  const { i18n } = useTranslation();
  const ko = i18n.language.startsWith('ko');
  const { mail, failed } = useStudioMail();
  const sent = useStore((s) => s.sentLog);
  const [recipient, setRecipient] = useState('');
  const target = agents.find((a) => a.id === recipient);
  const thread = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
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
  const rows = useMemo(
    () => teamTimeline(members, mail, sent, history, chatSessionStart),
    [members, mail, sent, history],
  );
  const byId = new Map(agents.map((a) => [a.id, a]));
  const name = (id: string) => (id === 'human' ? (ko ? '나' : 'You') : (byId.get(id)?.name ?? id));
  const statuses = ko
    ? { sent: '전송됨', queued: '대기 중', delivered: '전달됨', failed: '전송 실패', dropped: '취소됨' }
    : { sent: 'Sent', queued: 'Queued', delivered: 'Delivered', failed: 'Failed', dropped: 'Withdrawn' };
  const last = rows.at(-1);
  useLayoutEffect(() => {
    const el = thread.current;
    if (!el) return;
    const pin = () => {
      if (follow.current) el.scrollTop = el.scrollHeight;
    };
    pin();
    const observer = new ResizeObserver(pin);
    observer.observe(el);
    return () => observer.disconnect();
  }, [last?.id, last?.status, rows.length]);
  const today = new Date().toDateString();
  return (
    <section className="studio-chat team-chat">
      <header>
        <strong>{ko ? '전체 채팅' : 'Team chat'}</strong>
        <span>{ko ? '팀원 ' + agents.length + '명' : agents.length + ' teammates'}</span>
      </header>
      <div
        className="team-stream"
        ref={thread}
        role="log"
        aria-label={ko ? '전체 채팅' : 'Team chat'}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
        }}
      >
        {failed && <p role="alert">{ko ? '팀 메시지를 다시 불러오고 있어요.' : 'Retrying team messages…'}</p>}
        {!failed && !rows.length && (
          <p>
            {ko
              ? '아직 대화가 없어요. 아래에서 메시지를 보낼 팀원을 선택하세요.'
              : 'Choose a teammate below to start the conversation.'}
          </p>
        )}
        {rows.map((row) => {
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
                      {sender.name}
                    </button>
                  ) : (
                    <strong>{name(row.from)}</strong>
                  )}
                  <LuArrowRight aria-hidden />
                  <span>{name(row.to)}</span>
                  {row.ts > 0 && (
                    <time title={date.toLocaleString()}>
                      {date.toDateString() !== today &&
                        date.toLocaleDateString(i18n.language, { month: 'short', day: 'numeric' }) + ' '}
                      {clockOf(row.ts).slice(0, 5)}
                    </time>
                  )}
                </div>
                {subject && !text.startsWith(subject) && <strong className="team-subject">{subject}</strong>}
                <Bubble text={text || subject} ko={ko} />
                {row.status && <small>{statuses[row.status]}</small>}
                {row.delivery && (
                  <button className="studio-action" onClick={() => row.delivery && onOutput(row.delivery)}>
                    {ko ? '결과물 열기' : 'Open outputs'} →
                  </button>
                )}
              </section>
            </article>
          );
        })}
      </div>
      <footer>
        <div className="team-recipients" role="group" aria-label={ko ? '받는 사람' : 'Recipient'}>
          <small>{ko ? '받는 사람' : 'To'}</small>
          {agents.map((a) => (
            <button
              key={a.id}
              type="button"
              data-recipient={a.id}
              title={a.name + ' · ' + a.description}
              aria-pressed={target?.id === a.id}
              onClick={() => select(a.id)}
            >
              {a.name}
            </button>
          ))}
        </div>
        {target ? (
          <MessageQueueComposer key={target.id} agent={target} chat />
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
