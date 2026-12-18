import { openQuestion } from './humanAsk';
import { isInboxNudge, wakeIds } from './hiveNudge';
import type { HistoryItem } from './history';
import type { SentEntry } from './inboxThread';

// Provider user records include internal work orders and session startup. Only
// display replies to a matching human send. A later automatic prompt ends that turn.
export function conversationRows(
  items: HistoryItem[],
  log: SentEntry[],
  sessionStart: number,
  archive: boolean,
  pendingDispatches: Set<string> = new Set(),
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
      if (!send && pendingDispatches.size && isInboxNudge(text)) {
        // Only associate a whole, unambiguous human dispatch with a provider
        // turn. The signed-off mailbox reply replaces this live progress.
        const { filed, yours } = wakeIds(text);
        const ids = [...filed, ...yours];
        person = ids.length === 1 && pendingDispatches.has(ids[0]);
      }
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

export interface StudioMail {
  id: string;
  conversation: string;
  from: string;
  to: string;
  act: string;
  subject: string;
  body: string;
  created_at: string;
}

export function pendingDispatches(mail: StudioMail[], agent: string) {
  const answered = new Set(
    mail.filter((m) => m.to === 'human' && m.from === agent && m.act === 'done').map((m) => m.conversation),
  );
  return new Set(
    mail
      .filter((m) => m.from === 'human' && m.to === agent && !answered.has(m.conversation))
      .map((m) => m.id),
  );
}

type Row = ReturnType<typeof conversationRows>[number] & {
  handoffs?: StudioMail[];
  delivery?: StudioMail;
};

// Dispatch and team replies go through the office mailbox, independently of
// the provider transcript. Never surface the provider's internal inbox prompt.
export function studioTimeline(
  direct: ReturnType<typeof conversationRows>,
  mail: StudioMail[],
  agent: string,
) {
  const rows: Row[] = [...direct];
  const seen = new Set<string>();
  for (const m of mail) {
    if ((m.from !== agent && m.to !== agent) || seen.has(m.id)) continue;
    seen.add(m.id);
    const human = m.from === 'human' || m.to === 'human';
    rows.push({
      id: 'mail-' + m.id,
      ts: Date.parse(m.created_at) || 0,
      mine: m.from === 'human',
      text: m.body || m.subject,
      status: null,
      handoffs: human ? undefined : [m],
      delivery: m.to === 'human' && m.act === 'done' && m.body.includes('outputs/') ? m : undefined,
    });
  }
  const timeline: Row[] = [];
  for (const row of rows.sort((a, b) => a.ts - b.ts)) {
    const previous = timeline.at(-1)?.handoffs;
    if (previous && row.handoffs && previous[0].conversation === row.handoffs[0].conversation) {
      previous.push(...row.handoffs);
    } else timeline.push(row);
  }
  return timeline;
}

export type TeamChatRow = {
  id: string;
  ts: number;
  from: string;
  to: string;
  text: string;
  subject?: string;
  status?: SentEntry['status'] | null;
  delivery?: StudioMail;
};

// A handoff belongs to both agents but only appears once in the room.
// Provider transcripts still require a matching human turn.
export function teamTimeline(
  members: string[],
  mail: StudioMail[],
  sent: Record<string, SentEntry[]>,
  history: Map<string, HistoryItem[]>,
  sessionStart: number,
): TeamChatRow[] {
  const rows: TeamChatRow[] = [];
  const seen = new Set<string>();
  for (const m of mail) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    rows.push({
      id: 'mail-' + m.id,
      from: m.from,
      to: m.to,
      ts: Date.parse(m.created_at) || 0,
      subject: m.subject,
      text: m.body || m.subject || m.act,
      delivery: m.to === 'human' && m.act === 'done' && m.body.includes('outputs/') ? m : undefined,
    });
  }
  for (const id of members) {
    const log = sent[id] ?? [];
    const direct = conversationRows(
      history.get(id) ?? [],
      log,
      sessionStart,
      false,
      pendingDispatches(mail, id),
    );
    const queued = log.filter((e) => e.status === 'queued').map((e) => ({ ...e, mine: true }));
    for (const row of [...direct, ...queued]) {
      if (row.status === 'dropped') continue;
      rows.push({
        id: JSON.stringify([id, row.id]),
        ts: row.ts,
        text: row.text,
        status: row.status,
        from: row.mine ? 'human' : id,
        to: row.mine ? id : 'human',
      });
    }
  }
  return rows.sort((a, b) => a.ts - b.ts);
}

type RequestTask = {
  id: string;
  title: string;
  createdAt: string;
  assignee?: string;
  status: string;
  humanQA?: {
    q: string;
    from?: string;
    a?: string;
    askedAt?: string;
    answeredAt?: string;
    dismissedAt?: string;
  }[];
};

export type ChatEvent = TeamChatRow & {
  request?: { taskId: string; state: 'pending' | 'answered' | 'dismissed' | 'closed'; answer?: string };
};

// Keep the ledger as the source of truth, including after the mail window rolls
// over. The automatic answer notice is a transport copy, not a second reply.
export function withChatRequests(messages: TeamChatRow[], tasks: RequestTask[]): ChatEvent[] {
  const events: ChatEvent[] = [];
  const notices = new Set<string>();
  for (const task of tasks) {
    const current = openQuestion<NonNullable<RequestTask['humanQA']>[number]>(task);
    task.humanQA?.forEach((entry, index) => {
      const state = entry.a
        ? 'answered'
        : entry.dismissedAt
          ? 'dismissed'
          : entry === current
            ? 'pending'
            : 'closed';
      if (state === 'closed' && task.status !== 'done') return;
      if (entry.a)
        notices.add('The human answered the open question on task ' + task.id + ' ("' + task.title + '"):');
      events.push({
        id: JSON.stringify(['ask', task.id, index]),
        ts: Date.parse(entry.answeredAt || entry.dismissedAt || entry.askedAt || task.createdAt) || 0,
        from: entry.from?.trim() || task.assignee || 'god',
        to: 'human',
        subject: task.title,
        text: entry.q,
        request: { taskId: task.id, state, answer: entry.a },
      });
    });
  }
  for (const message of messages) {
    if (
      message.from === 'human' &&
      message.subject?.startsWith('HUMAN ANSWER on task "') &&
      notices.has(message.text.split('\n', 1)[0])
    )
      continue;
    events.push(message);
  }
  return events.sort((a, b) => a.ts - b.ts);
}
