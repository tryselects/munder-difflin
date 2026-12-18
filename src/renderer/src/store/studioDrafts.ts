import type { Pin } from '@shared/studioReview';
import type { SentEntry } from '@shared/inboxThread';

export interface DispatchDraft {
  text: string;
  to: string;
  deliver: boolean;
  attachments?: { name: string; path: string }[];
}
export interface FeedbackDraft {
  text: string;
  to: string;
  timed: boolean;
  pin: Pin | null;
  pending?: string;
}

export function draftKey(home: string | null, scope: string) {
  return home ? 'studio.draft.' + JSON.stringify([home, scope]) : null;
}
export function feedbackScope(id: string) {
  return 'feedback:' + id;
}

export function readDraft<T>(key: string | null): T | null {
  if (!key) return null;
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    if (!value || typeof value.text !== 'string' || typeof value.to !== 'string') return null;
    if (
      value.attachments &&
      (!Array.isArray(value.attachments) ||
        value.attachments.some(
          (file: { path?: string; name?: string }) =>
            typeof file?.path !== 'string' || typeof file.name !== 'string',
        ))
    )
      return null;
    if (
      value.pin &&
      (!Number.isFinite(value.pin.at) ||
        value.pin.at < 0 ||
        (value.pin.cue && (!Number.isInteger(value.pin.cue.index) || typeof value.pin.cue.text !== 'string')))
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

export function saveDispatch(home: string, draft: DispatchDraft) {
  const key = draftKey(home, 'dispatch');
  if (!key) throw Error('No active office');
  localStorage.setItem(key, JSON.stringify(draft));
}

// Queue delivery may happen while a different film, or no panel, is open.
// A later edit is a new draft even if the original message just succeeded.
export function settleFeedback(home: string | null, entry: SentEntry) {
  if (!entry.outputId || (entry.status !== 'sent' && entry.status !== 'delivered')) return;
  const key = draftKey(home, feedbackScope(entry.outputId));
  if (key && readDraft<FeedbackDraft>(key)?.pending === entry.id) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* Retry from the composer. */
    }
  }
}
