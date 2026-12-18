import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from 'react-i18next';
import { LuChevronRight } from 'react-icons/lu';
import type { HistoryItem } from '@shared/history';
import { chatText } from '@shared/officeOutputs';
import { lastDirectMessage, pendingDispatches } from '@shared/studioChat';
import { useStore } from '@/store/store';
import { SpritePortrait } from './SpritePortrait';
import { requestComposerFocus } from './MessageQueueComposer';
import { chatSessionStart, useStudioMail } from './useStudioMail';
import { clockOf } from './historyModel';

export function ConversationList() {
  const agents = useStore((s) => s.agents);
  const { i18n } = useTranslation();
  const ko = i18n.language.startsWith('ko');
  const { mail, failed } = useStudioMail();
  const sent = useStore((s) => s.sentLog);
  const drafts = useStore((s) => s.drafts);
  const [history, setHistory] = useState<Map<string, HistoryItem[]>>(new Map());
  // Status ticks replace the roster frequently. Only refresh the tails on a
  // membership change, a human send, or the existing mailbox refresh.
  const members = useStore(useShallow((s) => s.agents.map((a) => a.id)));
  useEffect(() => {
    let active = true;
    const read = async (id: string): Promise<[string, HistoryItem[]]> => {
      try {
        const page = await window.cth.historyPage({ agentId: id, limit: 48 });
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
  const labels = ko
    ? { draft: '작성 중', queued: '전송 대기', failed: '전송 실패', mine: '나' }
    : { draft: 'Draft', queued: 'Queued', failed: 'Failed', mine: 'You' };
  const rows = useMemo(
    () =>
      members
        .map((id) => ({
          id,
          last: lastDirectMessage(id, sent[id] ?? [], mail, history.get(id) ?? [], chatSessionStart),
        }))
        .sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0)),
    [members, sent, mail, history],
  );
  const byId = new Map(agents.map((a) => [a.id, a]));
  const today = new Date().toDateString();
  return (
    <section className="studio-chat studio-conversations">
      <header>
        <strong>{ko ? '채팅' : 'Chat'}</strong>
        <span>{ko ? '팀원 ' + agents.length + '명' : agents.length + ' teammates'}</span>
      </header>
      <div className="conversation-list">
        {failed && <p role="alert">{ko ? '메시지를 다시 불러오는 중이에요.' : 'Retrying messages…'}</p>}
        {!rows.length && <p>{ko ? '아직 팀원이 없어요.' : 'No teammates yet.'}</p>}
        {rows.map(({ id, last }) => {
          const agent = byId.get(id)!;
          const draft = drafts[id]?.trim();
          const date = last?.ts ? new Date(last.ts) : null;
          const prefix = draft
            ? labels.draft
            : last?.status === 'queued' || last?.status === 'failed'
              ? labels[last.status]
              : last?.mine
                ? labels.mine
                : '';
          const preview = draft || (last && chatText(last.text).trim());
          return (
            <button
              key={id}
              data-conversation={id}
              onClick={() => {
                useStore.getState().select(id);
                requestAnimationFrame(() => requestComposerFocus(id));
              }}
            >
              <div className="conversation-avatar">
                <SpritePortrait character={agent.character} size={36} />
              </div>
              <div className="conversation-summary">
                <div>
                  <strong>{agent.name}</strong>
                  <small>{agent.isGod ? (ko ? '팀장' : 'Team lead') : agent.description}</small>
                  {date && (
                    <time dateTime={date.toISOString()}>
                      {date.toDateString() === today
                        ? clockOf(date.getTime()).slice(0, 5)
                        : date.toLocaleDateString(i18n.language, { month: 'short', day: 'numeric' })}
                    </time>
                  )}
                </div>
                <div className="conversation-preview" dir="auto">
                  {prefix && <b>{prefix} · </b>}
                  {preview || (ko ? '메시지 보내기' : 'Send a message')}
                </div>
              </div>
              <LuChevronRight />
            </button>
          );
        })}
      </div>
    </section>
  );
}
