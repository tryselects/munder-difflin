import { createHash } from 'node:crypto';
import { join, extname, relative, sep } from 'node:path';
import { mkdir, lstat, opendir, realpath } from 'node:fs/promises';
import type { OfficeOutput, OutputKind, OutputList } from '../shared/officeOutputs';

const kinds = new Map<string, OutputKind>();
function support(kind: OutputKind, extensions: string) {
  for (const ext of extensions.split(' ')) kinds.set('.' + ext, kind);
}
support('video', 'mp4 mov webm m4v');
support('image', 'png jpg jpeg gif webp avif');
support('audio', 'mp3 m4a ogg wav flac aac');
support('text', 'md txt srt vtt csv ass json');

export async function outputFolder(home: string) {
  const root = join(await realpath(home), 'outputs');
  await mkdir(root, { recursive: true });
  if (!(await lstat(root)).isDirectory() || (await realpath(root)) !== root)
    throw new Error('Invalid output directory');
  return root;
}
export async function inspectOutput(root: string, path: string): Promise<OfficeOutput | null> {
  const kind = kinds.get(extname(path).toLowerCase());
  if (!kind || !path.startsWith(root + sep)) return null;
  const stat = await lstat(path);
  if (!stat.isFile() || stat.nlink !== 1 || (await realpath(path)) !== path) return null;
  const id = createHash('sha256')
    .update(JSON.stringify([path, stat.ino, stat.size, stat.mtimeMs]))
    .digest('hex');
  return {
    id,
    relative: relative(root, path).split(sep).join('/'),
    kind,
    size: stat.size,
    modified: stat.mtimeMs,
  };
}
export async function listOutputs(root: string, reference?: string): Promise<OutputList> {
  const files: OfficeOutput[] = [];
  const references: Record<string, string[]> = Object.create(null);

  let budget = 3000,
    limited = false;
  async function visit(folder: string, depth: number) {
    if (depth > 6) {
      limited = true;
      return;
    }
    if ((await realpath(folder)) !== folder) return;
    // Index IDs, not every frame/audio file of every Short. Only descend
    // into a selected reference found during this bounded, symlink-free walk.
    const group = relative(root, folder)
      .split(sep)
      .join('/')
      .match(/^channel-research\/([^/]+)\/references$/);
    for await (const entry of await opendir(folder)) {
      if (--budget < 0 || files.length >= 500) {
        limited = true;
        break;
      }
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const path = join(folder, entry.name);
      if (group && entry.isDirectory() && /^[a-zA-Z0-9_-]{11}$/.test(entry.name)) {
        (references[group[1]] ??= []).push(entry.name);
        if (reference !== group[1] + '/' + entry.name) continue;
      }
      if (entry.isDirectory())
        await visit(path, depth + 1).catch(() => {
          limited = true;
        });
      if (!entry.isFile()) continue;
      const file = await inspectOutput(root, path).catch(() => null);
      if (file) files.push(file);
    }
  }
  await visit(root, 0);
  return {
    files: files.sort((a, b) => b.modified - a.modified),
    limited,
    ...(Object.keys(references).length ? { references } : {}),
  };
}

// Chromium seeks with single byte ranges. File URLs do not always preserve these via net.fetch.
export function mediaRange(range: string | null, size: number) {
  if (!size) return null;
  if (!range) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start > end ? null : { start, end };
}
