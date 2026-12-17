import type { HistoryItem } from './history';
import type { SentEntry } from './inboxThread';

// Provider user records include internal work orders and session startup. Only
// display replies to a matching human send. A later automatic prompt ends that turn.
export function conversationRows(
  items: HistoryItem[],
  log: SentEntry[],
  sessionStart: number,
  archive: boolean,
) {
  const sent = log.filter((e) => e.status === 'sent' || e.status === 'delivered');
  const matched = new Set<string>();
  let person = false;
  const replies = items.filter((i) => {
    if (i.kind === 'user') {
      const text = (i.truncated ? i.text.replace(/ …$/, '') : i.text).trim().replaceAll('\r\n', '\n');
      const send = sent.find((e) => {
        if (matched.has(e.id)) return false;
        if (
          i.at !== null &&
          (i.at < e.ts - 2000 || (e.leftAt !== undefined && Math.abs(i.at - e.leftAt) > 120000))
        )
          return false;
        const body = e.text.trim().replaceAll('\r\n', '\n');
        return body === text || (i.truncated && !!text && body.startsWith(text));
      });
      person = !!send;
      if (send) matched.add(send.id);
    }
    return i.kind === 'assistant' && (archive || person);
  });
  return [
    ...log
      .filter((e) => (archive || e.status !== 'queued') && (e.ts >= sessionStart || matched.has(e.id)))
      .map((e) => ({ ...e, mine: true })),
    ...replies.map((i) => ({ id: 'reply-' + i.id, text: i.text, ts: i.at ?? 0, mine: false, status: null })),
  ].sort((a, b) => a.ts - b.ts);
}
