import { useRef, useState } from 'react';
import { draftKey, readDraft, type DispatchDraft, type FeedbackDraft } from '../store/studioDrafts';

export { feedbackScope, type DispatchDraft, type FeedbackDraft } from '../store/studioDrafts';

// The caller keys the composer by its task or immutable file id. Persist in
// the input event itself: navigation can unmount it before an effect runs.
export function useStudioDraft<T extends DispatchDraft | FeedbackDraft>(scope: string, initial: T) {
  const [key] = useState(() => draftKey(window.cth.harnessHomeSync(), scope));
  const [saved] = useState(() => readDraft<T>(key));
  // Keep the stored snapshot before merging defaults. The first-run wizard
  // may serialize the same fields in a different order than this composer.
  const [snapshot, setSnapshot] = useState(() => JSON.stringify(saved));
  const [draft, setDraft] = useState<T>(() => ({ ...initial, ...saved }));
  const current = useRef(draft);
  const [restored, setRestored] = useState(!!saved?.text);
  const [failed, setFailed] = useState(false);
  function write(next: T | null) {
    current.current = next ?? initial;
    setDraft(current.current);
    setRestored(false);
    try {
      if (!key) throw Error('Missing office');
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
      setSnapshot(JSON.stringify(next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  function update(patch: Partial<T>) {
    // A file picker or paste can resolve after more text was entered.
    write({ ...current.current, ...patch });
  }
  // A late reply to an earlier send must not delete a newer draft.
  function clearIfUnchanged() {
    const latest = readDraft<T>(key);
    if (!latest || JSON.stringify(latest) === snapshot) write(null);
  }
  return { draft, update, restored, failed, clear: () => write(null), clearIfUnchanged };
}
