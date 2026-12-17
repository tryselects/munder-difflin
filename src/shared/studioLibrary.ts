import {
  CHANNEL_REPORT,
  SCENE_REPORT,
  researchRun,
  type OfficeOutput,
  type OutputList,
} from './officeOutputs';
import type { StudioMail } from './studioChat';

// An already-running Classic window can load the new renderer while the
// previous main process still returns a flat list. Keep its projects distinct.
export function scopeReferences(list: OutputList, reference?: string): OutputList {
  if (list.references) return list;
  const references: Record<string, string[]> = Object.create(null);
  const files = list.files.filter((file) => {
    const match = file.relative.match(/^channel-research\/([^/]+)\/references\/([A-Za-z0-9_-]{11})\//);
    if (!match) return true;
    const [, run, id] = match;
    const ids = (references[run] ??= []);
    if (!ids.includes(id)) ids.push(id);
    return reference === run + '/' + id;
  });
  return { ...list, files, references };
}

export function outputName(file: OfficeOutput) {
  return file.relative.split('/').at(-1)!;
}
function version(path: string) {
  const matches = [...path.matchAll(/(?:^|[\/_. -])v(\d+)(?=[\/_. -]|$)/gi)];
  return Number(matches.at(-1)?.[1] ?? 0);
}

export function mentionsFile(message: StudioMail, file: OfficeOutput) {
  const path = 'outputs/' + file.relative;
  const i = message.body.indexOf(path);
  if (i < 0) return false;
  const suffix = message.body.slice(i + path.length);
  return !suffix || /^[\s),;'"‘’“”<>，\x60\]]|^\.(?:\s|$)/.test(suffix);
}

export function outputProjects(files: OfficeOutput[], mail: StudioMail[], owners: string[]) {
  const groups = new Map<string, OfficeOutput[]>();
  for (const file of files) {
    const folders = file.relative.split('/').slice(0, -1);
    if (owners.includes(folders[0])) folders.shift();
    const run = researchRun(file.relative);
    const key = run
      ? 'channel-research/' + run
      : (folders.find((s) => /^conv-[\w-]+$/i.test(s)) ?? folders.find((s) => !/^v\d+$/i.test(s)) ?? '');
    const bucket = groups.get(key) ?? [];
    bucket.push(file);
    groups.set(key, bucket);
  }
  const replies = mail
    .filter((m) => m.to === 'human' && m.act === 'done' && m.body.includes('outputs/'))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return [...groups]
    .map(([key, bucket]) => {
      const videos = bucket.filter((f) => f.kind === 'video');
      const candidates = videos.length ? videos : bucket;
      const delivery = replies.find((m) => candidates.some((f) => mentionsFile(m, f)));
      const entries = bucket
        .map((file) => ({
          file,
          version: version(file.relative),
          delivered: !!delivery && mentionsFile(delivery, file),
        }))
        .sort(
          (a, b) =>
            Number(b.file.kind === 'video') - Number(a.file.kind === 'video') ||
            Number(b.delivered) - Number(a.delivered) ||
            b.version - a.version ||
            b.file.modified - a.file.modified,
        );
      const run = researchRun(entries[0].file.relative);
      const report = run ? entries.find((e) => e.file.relative === key + '/' + CHANNEL_REPORT) : undefined;
      const primary = report ?? entries[0];
      const folder = key && !key.startsWith('conv-') ? key : '';
      const title =
        run?.replace(/-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}$/, ' · $1.$2.$3 $4:$5') ||
        delivery?.subject ||
        folder ||
        outputName(primary.file).replace(/(?:[-_. ]v\d+)?\.[^.]+$/i, '');
      const sections: Record<
        'reports' | 'scenes' | 'videos' | 'captions' | 'review' | 'assets' | 'previous',
        typeof entries
      > = {
        reports: [],
        scenes: [],
        videos: [],
        captions: [],
        review: [],
        assets: [],
        previous: [],
      };
      // Only demote earlier cuts of the same film, never a second deliverable.
      const series = (file: OfficeOutput) => file.relative.replace(/(^|[\/_. -])v\d+(?=[\/_. -]|$)/gi, '$1v');
      const older = entries.filter(
        (e) =>
          e.file.kind === 'video' &&
          !e.delivered &&
          e.version &&
          e.version < primary.version &&
          series(e.file) === series(primary.file),
      );
      const folders = older
        .map((e) => e.file.relative.slice(0, e.file.relative.lastIndexOf('/') + 1))
        .filter((folder) => /\/v\d+\/$/i.test(folder));
      for (const entry of entries) {
        const { file, delivered } = entry;
        const name = outputName(file);
        if (run && !file.relative.includes('/references/') && name.endsWith('.md'))
          sections.reports.push(entry);
        else if (run && name.endsWith('.md')) sections.scenes.push(entry);
        else if (
          !delivered &&
          (older.includes(entry) ||
            (file.kind !== 'video' && folders.some((folder) => file.relative.startsWith(folder))))
        )
          sections.previous.push(entry);
        else if (file.kind === 'video') sections.videos.push(entry);
        else if (/\.(ass|srt|vtt)$/i.test(name)) sections.captions.push(entry);
        else if (/review|check|검수/i.test(name) || file.relative.startsWith('reviewer/'))
          sections.review.push(entry);
        else sections.assets.push(entry);
      }
      sections.scenes.sort(
        (a, b) => Number(outputName(b.file) === SCENE_REPORT) - Number(outputName(a.file) === SCENE_REPORT),
      );
      sections.reports.sort((a, b) => Number(b === report) - Number(a === report));
      return {
        key,
        run,
        title,
        entries,
        primary,
        sections,
        modified: Math.max(...bucket.map((f) => f.modified)),
      };
    })
    .sort((a, b) => b.modified - a.modified);
}
