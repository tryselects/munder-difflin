import { randomUUID } from 'node:crypto';
import { lstat, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectOutput } from './officeOutputs';
import { nextReview, type ReviewChange, type ReviewEvent } from '../shared/studioReview';

// Lives with the office, outside the public gallery. A corrupt or replaced
// ledger must never be treated as an empty one on the next write.
const ledger = '.studio-reviews.json';
const maxBytes = 8 * 1024 * 1024;
export async function readReviews(root: string): Promise<ReviewEvent[]> {
  const path = join(root, ledger);
  const stat = await lstat(path).catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  if (!stat) return [];
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxBytes || (await realpath(path)) !== path)
    throw Error('Invalid review file');
  const events = JSON.parse(await readFile(path, 'utf8'));
  if (
    !Array.isArray(events) ||
    !events.every(
      (e) =>
        e &&
        typeof e.relative === 'string' &&
        typeof e.id === 'string' &&
        Number.isFinite(e.at) &&
        ['pass', 'withdraw', 'select', 'unselect'].includes(e.action),
    )
  )
    throw Error('Invalid review history');
  return events;
}

let pending: Promise<unknown> = Promise.resolve();
export function recordReview(root: string, path: string, change: ReviewChange): Promise<ReviewEvent[]> {
  const save = pending.then(async () => {
    const file = await inspectOutput(root, path);
    if (!file || file.id !== change.id) throw Error('Output changed');
    const events = nextReview(await readReviews(root), file, change);
    const data = JSON.stringify(events);
    if (Buffer.byteLength(data) > maxBytes) throw Error('Review file full');
    const temp = join(root, '.studio-' + randomUUID() + '.tmp');
    await writeFile(temp, data, { flag: 'wx', mode: 0o600 });
    try {
      await rename(temp, join(root, ledger));
    } finally {
      await unlink(temp).catch(() => {});
    }
    return events;
  });
  pending = save.catch(() => {});
  return save;
}
