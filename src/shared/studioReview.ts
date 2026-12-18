import type { OfficeOutput } from './officeOutputs';
import { outputSeries } from './studioLibrary';

export type Decision = 'pass' | 'withdraw' | 'select' | 'unselect';
export interface ReviewChange {
  id: string;
  action: Decision;
  /** Compare-and-swap. Confirming a replacement must never replace a different cut. */
  previous?: string;
}
export interface ReviewEvent extends ReviewChange {
  relative: string;
  at: number;
}
export interface ReviewState {
  history: ReviewEvent[];
  passed: Map<string, boolean>;
  finals: Map<string, ReviewEvent>;
}

export function reviewState(history: ReviewEvent[] = []): ReviewState {
  const passed = new Map<string, boolean>();
  const finals = new Map<string, ReviewEvent>();
  for (const item of history) {
    const series = outputSeries(item);
    switch (item.action) {
      case 'pass':
        passed.set(item.id, true);
        break;
      case 'withdraw':
        passed.set(item.id, false);
        break;
      case 'select':
        finals.set(series, item);
        break;
      case 'unselect':
        finals.delete(series);
        break;
    }
  }
  return { history, passed, finals };
}

export function nextReview(history: ReviewEvent[], file: OfficeOutput, change: ReviewChange): ReviewEvent[] {
  if (file.id !== change.id) throw Error('Output changed');
  const { finals, passed } = reviewState(history);
  const prior = finals.get(outputSeries(file))?.id;
  switch (change.action) {
    case 'pass':
      if (passed.get(file.id)) return history;
      break;
    case 'withdraw':
      if (prior === file.id) throw Error('Remove the delivery designation first');
      break;
    case 'select':
    case 'unselect':
      if (file.kind !== 'video' || prior !== change.previous || !passed.get(file.id))
        throw Error('Review changed');
      if (change.action === 'unselect' && prior !== file.id) throw Error('Not the final cut');
      if (change.action === 'select' && prior === file.id) return history;
      break;
    default:
      throw Error('Invalid action');
  }
  return [...history, { id: file.id, relative: file.relative, action: change.action, at: Date.now() }];
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
export const cutLabel = (version: number, ko: boolean) =>
  version ? 'v' + pad(version) : ko ? '원본' : 'Original';

export function reviewTime(seconds: number) {
  const ms = Math.round(seconds * 1000);
  return pad(Math.floor(ms / 60000)) + ':' + pad(Math.floor(ms / 1000) % 60) + '.' + pad(ms % 1000, 3);
}
export interface Pin {
  at: number;
  cue?: { index: number; text: string };
}
export function revisionHeader(relative: string, pin: Pin | null, ko: boolean) {
  const title = (ko ? '수정 요청' : 'Revision request') + ' · ' + JSON.stringify(relative);
  if (!pin) return title;
  const cue = pin.cue
    ? (ko ? ' · 자막 ' : ' · Caption ') + pin.cue.index + ' · ' + JSON.stringify(pin.cue.text)
    : '';
  return title + ' @ ' + reviewTime(pin.at) + cue;
}

// Also read requests made before the millisecond/caption fields existed.
// Parse the exact quoted path: '@', quotes and line breaks can be part of a name.
export function readRevision(text: string, relative: string) {
  const [header, ...body] = text.split('\n');
  const prefix = revisionHeader(relative, null, header.startsWith('수정 요청'));
  if (header !== prefix && !header.startsWith(prefix + ' @ ')) return null;
  const match = header
    .slice(prefix.length)
    .match(/^ @ (\d+):([0-5]\d)(?:\.(\d{3}))?(?: · (?:자막|Caption) (\d+) · (".*"))?$/);
  let pin: Pin | null = null;
  if (match) {
    pin = { at: Number(match[1]) * 60 + Number(match[2]) + Number(match[3] || 0) / 1000 };
    if (match[4]) {
      try {
        pin.cue = { index: Number(match[4]), text: JSON.parse(match[5]) };
      } catch {
        /* time alone */
      }
    }
  }
  return { pin, body: body.join('\n').split('\n\n[Studio delivery]')[0] };
}
