import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { standingPrompt } from '../shared/teamDocuments';
import { isSkillName } from '../shared/agentSkills';
import type { TeamDocument, TeamEdit, TeamFile, TeamSkill } from '../shared/teamDocuments';

const LIMIT = 1024 * 1024;
const ROLE_FILE = 'studio-role.md';
const CHANNEL = 'channel-research';
const REFERENCE = 'reference-short-editor-v0';
const PERSONAL = 'studio-skills';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const stat = (p: string) => lstatSync(p, { throwIfNoEntry: false });
const dir = (p: string) => stat(p)?.isDirectory();
const file = (p: string) => stat(p)?.isFile();
const names = (p: string) => (dir(p) ? readdirSync(p).filter(isSkillName).sort() : []);
const markdown = (p: string) => names(p).filter((n) => n.endsWith('.md') && file(join(p, n)));

function read(path: string) {
  const info = stat(path);
  if (!info?.isFile() || info.size > LIMIT) throw Error('Unavailable or oversized document');
  return readFileSync(path, 'utf8');
}

function atomicWrite(path: string, text: string) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

// Preserve relative links and helper scripts. Never follow a skill's symlinks or
// copy its hidden files, caches or environments into another agent's workspace.
function copySkill(src: string, dst: string) {
  let bytes = 0;
  let count = 0;
  const copy = (from: string, to: string) => {
    for (const item of readdirSync(from, { withFileTypes: true })) {
      if (item.name.startsWith('.') || ['__pycache__', 'node_modules'].includes(item.name)) continue;
      if (++count > 1500) throw Error('Skill contains too many files');
      const source = join(from, item.name);
      const target = join(to, item.name);
      if (item.isDirectory()) {
        mkdirSync(target);
        copy(source, target);
      } else if (item.isFile()) {
        bytes += lstatSync(source).size;
        if (bytes > 32 * 1024 * 1024) throw Error('Skill is too large to copy');
        copyFileSync(source, target);
      }
    }
  };
  copy(src, dst);
}

type SkillEntry = TeamSkill & { path: string };

export class TeamDocuments {
  readonly agent: string;
  private office: string;
  readonly personal: string;

  constructor(
    root: string,
    id: string,
    private bundled: string,
    private provider = 'codex',
    private disabled: string[] = [],
    private home = homedir(),
    private defaultPrompt = '',
  ) {
    if (!/^[\w-][\w.-]{0,79}$/.test(id) || !dir(root) || !dir(join(root, 'agents')))
      throw Error('Invalid office');
    this.office = dirname(root);
    this.agent = join(root, 'agents', id);
    this.personal = join(this.agent, PERSONAL);
    if (!dir(this.agent) || (stat(this.personal) && !dir(this.personal)))
      throw Error('Invalid agent directory');
  }

  identity() {
    const path = join(this.agent, 'identity.md');
    return file(path) ? read(path) : '';
  }

  private catalog() {
    const entries = new Map<string, SkillEntry>();
    const add = (folder: string, source: TeamSkill['source'], only?: string) => {
      for (const name of only ? [only] : names(folder)) {
        const path = join(folder, name);
        if (!dir(path) || !file(join(path, 'SKILL.md'))) continue;
        const refs = markdown(join(path, 'references')).map((n) => 'references/' + n);
        const files = ['SKILL.md', ...markdown(path).filter((n) => n !== 'SKILL.md'), ...refs];
        entries.set(name, { name, source, path, files, disabled: this.disabled.includes(name) });
      }
    };
    // This production workflow explicitly uses the installed v0 even for a Claude PD.
    add(join(this.home, '.codex', 'skills'), 'installed', REFERENCE);
    const local = this.provider === 'claude' ? ['.claude'] : ['.codex', '.agents'];
    for (const folder of local) add(join(this.home, folder, 'skills'), 'installed');
    for (const folder of local) add(join(this.office, folder, 'skills'), 'project');
    add(this.bundled, 'bundled');
    add(this.personal, 'personal');
    return entries;
  }

  list(): TeamSkill[] {
    const rank = (name: string) => (name === CHANNEL ? 0 : name === REFERENCE ? 1 : 2);
    return [...this.catalog().values()]
      .map(({ path: _, ...s }) => s)
      .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  }

  private resolve(key: TeamFile) {
    if (key === 'prompt') return { path: join(this.agent, ROLE_FILE), skill: undefined };
    if (key === 'memory') return { path: join(this.agent, 'memory.md'), skill: undefined };
    const skill = this.catalog().get(key?.skill);
    if (!skill || !skill.files.includes(key.file)) throw Error('Unknown skill document');
    return { path: join(skill.path, key.file), skill };
  }

  read(key: TeamFile): TeamDocument {
    const { path, skill } = this.resolve(key);
    const text = key === 'prompt' && !stat(path) ? this.defaultPrompt : read(path);
    return {
      path,
      text,
      revision: hash(path + '\0' + text),
      personal: key === 'prompt' ? !!stat(path) : skill?.source === 'personal',
    };
  }

  save(key: TeamFile, edit: TeamEdit): TeamDocument {
    if (typeof edit?.text !== 'string' || Buffer.byteLength(edit.text) > LIMIT || edit.text.includes('\0'))
      throw Error('Invalid document');
    // A startup prompt is a CLI argument, not an arbitrarily large markdown file.
    if (key === 'prompt' && Buffer.byteLength(edit.text) > 16 * 1024) throw Error('PROMPT_TOO_LONG');
    if (this.read(key).revision !== edit.revision) throw Error('STALE_DOCUMENT');
    const { path, skill } = this.resolve(key);
    if (skill?.disabled) throw Error('Disabled skill');
    if (key !== 'memory' && !edit.text.trim()) throw Error('Empty instructions');
    if (key === 'prompt' && edit.text === this.defaultPrompt) {
      rmSync(path, { force: true });
      return this.read(key);
    }
    if (skill && typeof key !== 'string' && skill.source !== 'personal') {
      mkdirSync(this.personal, { recursive: true });
      const tmp = mkdtempSync(join(this.personal, '.edit-'));
      try {
        copySkill(skill.path, tmp);
        atomicWrite(join(tmp, key.file), edit.text);
        renameSync(tmp, join(this.personal, skill.name));
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    } else {
      atomicWrite(path, edit.text);
    }
    return this.read(key);
  }

  // Read at hook time. A change in a private document must invalidate the
  // HookServer's per-session standing-goal dedup even when its path is unchanged.
  overrides() {
    return names(this.personal).flatMap((name) => {
      const path = join(this.personal, name);
      if (this.disabled.includes(name) || !dir(path) || !file(join(path, 'SKILL.md'))) return [];
      const docs = [path, join(path, 'references')].flatMap((folder) =>
        markdown(folder).map((n) => [n, stat(join(folder, n))?.mtimeMs]),
      );
      return [{ name, path, revision: hash(JSON.stringify(docs)).slice(0, 12) }];
    });
  }

  roleOverride() {
    const path = join(this.agent, ROLE_FILE);
    return file(path) && lstatSync(path).size <= 16 * 1024 ? read(path) : '';
  }

  context(description?: string, goal?: string, launch?: string) {
    const override = this.roleOverride();
    // Explicitly reinstate the default if a live CLI started on a custom role.
    const role = override || (launch && !launch.includes(this.defaultPrompt) ? this.defaultPrompt : '');
    const extra = [role && 'Updated role instructions:\n' + role, this.instructions()]
      .filter(Boolean)
      .join('\n\n');
    return standingPrompt(description, goal, extra);
  }

  instructions() {
    const skills = this.overrides();
    return skills.length
      ? 'For matching tasks, read SKILL.md and related documents in your own skill folders below. Use these paths instead of same-named shared skills or hardcoded defaults, including $V0 and --skill. Re-read on revision change.\n' +
          JSON.stringify(skills)
      : '';
  }
}

export function productionRoutes(bundled: string, members: Array<{ id: string; documents: TeamDocuments }>) {
  const custom = members.flatMap(({ id, documents }) =>
    documents
      .overrides()
      .filter((s) => s.name === CHANNEL || s.name === REFERENCE)
      .map((s) => ({ id, ...s })),
  );
  const channel = custom.find((s) => s.id === 'god' && s.name === CHANNEL)?.path ?? join(bundled, CHANNEL);
  const instructions = custom.length
    ? '\nPrivate skill paths override shared paths only for their named agent. Give each worker their own paths in the assignment. For others use the original shared channel-research folder ' +
      JSON.stringify(join(bundled, CHANNEL)) +
      ' and installed reference-short-editor-v0.\n' +
      JSON.stringify(custom)
    : '';
  return { channel, instructions };
}
