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
export function outputVersion(path: string) {
  const parts = path.split('/');
  const name = parts.pop()!;
  const matches = [...name.matchAll(/(?:^|[_. -])v(\d+)(?=[_. -]|$)/gi)];
  return Number(
    matches.at(-1)?.[1] ??
      parts
        .reverse()
        .find((s) => /^v\d+$/i.test(s))
        ?.slice(1) ??
      0,
  );
}

export function mentionsFile(message: Pick<StudioMail, 'body'>, file: OfficeOutput) {
  const path = 'outputs/' + file.relative;
  const i = message.body.indexOf(path);
  if (i < 0) return false;
  const suffix = message.body.slice(i + path.length);
  return !suffix || /^[\s),;'"‘’“”<>，\x60\]]|^\.(?:\s|$)/.test(suffix);
}

export function outputProjects(files: OfficeOutput[], mail: StudioMail[], owners: string[]) {
  const groups = new Map<string, OfficeOutput[]>();
  const artists = new Set(owners);
  for (const file of files) {
    const folders = file.relative.split('/').slice(0, -1);
    // Historical <owner>/<job>/vNN/... remains a job even after a seat
    // is archived or forgotten. Do not guess at arbitrary loose folders.
    if (artists.has(folders[0]) || /^v\d+$/i.test(folders[2] ?? '')) folders.shift();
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
          version: outputVersion(file.relative),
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
      const older = entries.filter(
        (e) =>
          e.file.kind === 'video' &&
          !e.delivered &&
          e.version &&
          e.version < primary.version &&
          outputSeries(e.file) === outputSeries(primary.file),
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

export type OutputGroup = ReturnType<typeof outputProjects>[number];
export type OutputEntry = OutputGroup['entries'][number];

export function outputSeries(file: Pick<OfficeOutput, 'relative'>) {
  // Never elide the job, variant name or format. An editor reassignment
  // between two numbered cuts of the same job should not fork the history.
  const parts = file.relative.split('/');
  const name = parts.pop()!;
  if (/^v\d+$/i.test(parts[2] ?? '')) parts.shift();
  const folders = parts.map((s) => (/^v\d+$/i.test(s) ? 'v' : s));
  return [...folders, name.replace(/(^|[_. -])v\d+(?=[_. -]|$)/gi, '$1v')].join('/');
}

// Version numbers are local to a deliverable, not to the entire conversation.
export function latestOutputs(group: OutputGroup) {
  const newest = new Map<string, OutputEntry>();
  for (const entry of group.entries) {
    const key = outputSeries(entry.file);
    const prev = newest.get(key);
    if (
      !prev ||
      entry.version > prev.version ||
      (entry.version === prev.version && entry.file.modified > prev.file.modified)
    )
      newest.set(key, entry);
  }
  const current = [...newest.values()].filter((e) => !e.file.relative.includes('/references/'));
  if (group.run)
    return group.sections.reports.length ? group.sections.reports.slice(0, 1) : current.slice(0, 1);
  if (!group.key || !current.some((e) => e.file.kind === 'video')) return current;
  // Verification artifacts and working files remain available from the inspector.
  const review = new Set(group.sections.review);
  const movies = current.filter((entry) => entry.file.kind === 'video');
  const companion = (entry: OutputEntry) =>
    movies.some(
      ({ file }) =>
        file.relative.slice(0, file.relative.lastIndexOf('/') + 1) ===
        entry.file.relative.slice(0, entry.file.relative.lastIndexOf('/') + 1),
    );
  const subtitles = current.filter((e) => companion(e) && /\.(srt|vtt)$/i.test(e.file.relative));
  return current.filter((entry) => {
    const { file, delivered } = entry;
    if (file.kind === 'video' || file.kind === 'audio') return true;
    if (review.has(entry)) return false;
    if (file.kind === 'image') return !/(frames|대조|layout)/i.test(outputName(file));
    if (/\.(srt|vtt)$/i.test(file.relative))
      return companion(entry) || delivered || !subtitles.some((s) => s.version > entry.version);
    if (!delivered && /^(title|selection)(?:[-_. ]v\d+)?\.md$/i.test(outputName(file))) return false;
    return delivered || !/\/v\d+\//i.test(file.relative);
  });
}

/** Companion drafts stay accessible without inflating the latest-output list. */
export function previousMaterials(group: OutputGroup) {
  const latest = new Set(latestOutputs(group));
  return group.entries.filter(
    (e) =>
      !latest.has(e) &&
      /(?:^|[-_. ])(?:title|timing|captions|dialogue)(?:[-_. ]v\d+)?\.(?:md|json|srt|vtt|ass)$/i.test(
        outputName(e.file),
      ) &&
      !group.run &&
      group.entries.some((v) => v.file.kind === 'video' && v.version > e.version),
  );
}

export function resultSummary(result: string) {
  // The full written result stays in the original-record disclosure.
  return (
    result
      .replace(/(?:\b(?:outputs|hive|P)\/|(?:JOB=)?\/(?:Users|home)\/)[^\s,·]+/g, (path, offset) => {
        // Retain an inline filename when the surrounding sentence needs it.
        const leaf = path.split('/').pop() ?? '';
        const trailing = !result.slice(offset + path.length).trim();
        return !trailing && /\.(?:mp4|mov|webm|srt|vtt|wav|mp3)\b/i.test(leaf) ? leaf : '';
      })
      .replace(/(?:\s*·){2,}/g, ' ·')
      .replace(/(?:\s*,){2,}/g, ',')
      .replace(/[ \t]+([.,])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\.\s+\./g, '.')
      .replace(/[,·]\s*$/, '')
      .trim() || result
  );
}

interface WorkStep {
  id: string;
  title: string;
  description?: string;
  result?: string;
  status: 'todo' | 'doing' | 'done' | 'blocked';
  createdAt: string;
  updatedAt?: string;
  conversation?: string;
}
export function workOrders<T extends WorkStep>(steps: T[], groups: OutputGroup[]) {
  const byId = new Map<string, T[]>();
  const known = new Map(groups.filter((g) => g.key).map((g) => [g.key, g]));
  for (const step of steps) {
    const info = step.description ?? '';
    const prefix = info.split(/\s+·\s+/)[0].trim();
    const conv = step.conversation || info.match(/\bconv-[\w-]+/)?.[0];
    const slug =
      /^[\w-]+$/.test(prefix) && (known.has(prefix) || (prefix.includes('-') && info.includes(' · ')))
        ? prefix
        : undefined;
    const key = conv || slug || 'task:' + step.id;
    const items = byId.get(key) ?? [];
    items.push(step);
    byId.set(key, items);
  }
  return [...byId]
    .map(([id, items]) => {
      const direct = known.get(id);
      const paths = items.map((t) => [t.description, t.result].join(' ')).join('\n');
      const related = direct
        ? [direct]
        : groups.filter(
            (g) =>
              g.key &&
              (g.run
                ? paths.includes('outputs/' + g.key + '/')
                : g.entries.some((e) => mentionsFile({ body: paths }, e.file))),
          );
      const statuses = items.map((t) => t.status);
      const status: WorkStep['status'] = statuses.includes('blocked')
        ? 'blocked'
        : statuses.every((s) => s === 'done')
          ? 'done'
          : statuses.some((s) => s !== 'todo')
            ? 'doing'
            : 'todo';
      const prefix = items[0].title.split(/\s*[|｜]\s*/)[0];
      const label = items.every((t) => t.title.split(/\s*[|｜]\s*/)[0] === prefix) ? prefix : items[0].title;
      const title = related.find((g) => g.run)?.title.split(' · ')[0] || label;
      const modified = Math.max(...items.map((t) => Date.parse(t.updatedAt || t.createdAt) || 0));
      return { id, items, related, status, title, modified };
    })
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || b.modified - a.modified);
}

export function subtitleCues(text: string) {
  const rows: { at: number; text: string }[] = [];
  const timestamp = /(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})\s+-->/;
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const index = lines.findIndex((l) => timestamp.test(l));
    if (index < 0) continue;
    const [, h, m, s, ms] = lines[index].match(timestamp)!;
    const body = lines
      .slice(index + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (body)
      rows.push({ at: Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000, text: body });
  }
  return rows;
}
