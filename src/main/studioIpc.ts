import { app, ipcMain, shell, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveCommand, shellPathReady } from './shellEnv';
import { parseNpmCmdShim } from './pty';
import { Studio } from './studio';
import type { StudioDoc, StudioAction, StudioId, StudioProvider, StudioSetup } from '../shared/studio';

async function reply(provider: StudioProvider, cwd: string, prompt: string, signal: AbortSignal): Promise<string> {
  const PATH = await shellPathReady();
  let cli = resolveCommand(provider);
  const args = provider === 'codex'
    ? ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '--sandbox', 'read-only', '--disable', 'shell_tool', '-']
    : ['-p', '--output-format', 'text', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--setting-sources', 'user'];
  if (process.platform === 'win32' && /\.cmd$/i.test(cli)) {
    const shim = parseNpmCmdShim(cli, readFileSync(cli, 'utf8'));
    if (!shim) throw new Error('AI 실행 파일을 확인해 주세요.');
    cli = shim.scriptPath;
    if (shim.interpreter) { args.unshift(cli); cli = resolveCommand(shim.interpreter); }
  }
  const env: NodeJS.ProcessEnv = { ...process.env, PATH };
  // Never silently bill an API key inherited from a developer's shell.
  for (const key of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE']) delete env[key];
  return new Promise((resolve, reject) => {
    const child = execFile(cli, args, { cwd, env, signal, windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (!err) { resolve(stdout); return; }
        const label = provider === 'codex' ? 'Codex' : 'Claude Code';
        if (err.code === 'ENOENT') reject(new Error(label + '를 설치한 뒤 다시 시도해 주세요.'));
        else if (err.killed || signal.aborted) reject(new Error('응답 대기가 종료됐어요. 다시 시도해 주세요.'));
        else if (/401|unauthorized|not logged in|authentication|login required/i.test(stderr + stdout)) reject(new Error(label + '에 다시 로그인해 주세요.'));
        else reject(new Error(label + ' 호출에 실패했어요. 설치 버전과 로그인 상태, 사용 한도를 확인해 주세요.'));
      });
    // A CLI can exit before it reads stdin (e.g. unknown option). The callback handles the error.
    child.stdin?.on('error', () => {});
    child.stdin?.end(prompt);
  });
}

export function registerStudio(isStudioWindow: (sender: WebContents) => boolean) {
  const studio = new Studio(app.getPath('userData'),
    join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'studios'), reply);
  function check(event: IpcMainInvokeEvent) {
    if (event.senderFrame !== event.sender.mainFrame || !isStudioWindow(event.sender)) throw new Error('스튜디오 창에서만 열 수 있어요.');
  }
  ipcMain.handle('studio:load', event => { check(event); return studio.load(); });
  ipcMain.handle('studio:create', (event, setup: StudioSetup) => { check(event); return studio.create(setup); });
  ipcMain.handle('studio:update', (event, setup: StudioSetup) => { check(event); return studio.update(setup); });
  ipcMain.handle('studio:ask', (event, id: StudioId, message: string, action?: StudioAction) => {
    check(event);
    return studio.ask(id, message, action);
  });
  ipcMain.handle('studio:document', (event, id: StudioId, doc: StudioDoc, edit?: { previous: string; value: string }) => {
    check(event);
    return studio.document(id, doc, edit);
  });
  ipcMain.handle('studio:folder', (event, id: StudioId) => {
    check(event);
    return shell.openPath(studio.member(id).cwd);
  });
  app.on('will-quit', () => studio.cancelAll());
}
