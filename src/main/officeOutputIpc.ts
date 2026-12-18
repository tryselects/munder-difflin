import { app, ipcMain, protocol, shell, type WebContents } from 'electron';
import { join, extname } from 'node:path';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { readFile, stat } from 'node:fs/promises';
import { mediaRange, inspectOutput, outputFolder, listOutputs } from './officeOutputs';
import { readReviews, recordReview } from './studioReviews';
import type { ReviewChange } from '../shared/studioReview';

const mediaTypes: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
};

const scheme = 'studio-output';
protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, stream: true } },
]);

export function registerOfficeOutputs(
  getHome: () => string | null | undefined,
  allowed: (s: WebContents) => boolean,
) {
  let paths = new Map<string, string>();
  async function folder(sender?: WebContents) {
    if (sender && !allowed(sender)) throw new Error('Invalid window');
    const home = getHome();
    if (!home) throw new Error('No active office');
    return outputFolder(home);
  }
  async function resolveFile(id: string, sender?: WebContents) {
    const root = await folder(sender);
    const path = paths.get(id);
    if (!path || (await inspectOutput(root, path))?.id !== id) throw new Error('Output changed');
    return path;
  }
  ipcMain.handle('outputs:list', async ({ sender }, reference?: string) => {
    const root = await folder(sender);
    const result = await listOutputs(root, reference);
    paths = new Map(result.files.map((f) => [f.id, join(root, f.relative)]));
    return { ...result, reviews: await readReviews(root).catch(() => null) };
  });
  ipcMain.handle('outputs:review', async ({ sender }, change: ReviewChange) => {
    const root = await folder(sender);
    const path = paths.get(change.id);
    if (!path) throw Error('File not listed');
    return recordReview(root, path, change);
  });
  ipcMain.handle('outputs:folder', ({ sender }) => folder(sender));
  ipcMain.handle('outputs:reveal', async ({ sender }, id?: string) => {
    if (id) shell.showItemInFolder(await resolveFile(id, sender));
    else if (await shell.openPath(await folder(sender))) throw new Error('Cannot open folder');
  });
  ipcMain.handle('outputs:text', async ({ sender }, id: string) => {
    const path = await resolveFile(id, sender);
    const file = await inspectOutput(await folder(sender), path);
    if (file?.kind !== 'text' || file.size > 1024 * 1024) throw new Error('Cannot preview text');
    return readFile(path, 'utf8');
  });
  // Only the opaque ID of a listed, unchanged file is accepted. Never interpret a URL as a path.
  void app.whenReady().then(() =>
    protocol.handle(scheme, async (request) => {
      try {
        const url = new URL(request.url);
        if (url.hostname !== 'preview') return new Response(null, { status: 404 });
        const path = await resolveFile(url.pathname.slice(1));
        const range = request.headers.get('range');
        const type = mediaTypes[extname(path).toLowerCase()];
        if (!type) return new Response(null, { status: 415 });
        const { size } = await stat(path);
        const bounds = mediaRange(range, size);
        if (!bounds)
          return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
        const { start, end } = bounds;
        const headers = new Headers({
          'Content-Type': type,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Cache-Control': 'no-store',
        });
        if (range) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
        const body =
          request.method === 'HEAD'
            ? null
            : (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>);
        return new Response(body, { status: range ? 206 : 200, headers });
      } catch {
        return new Response(null, { status: 404 });
      }
    }),
  );
}
