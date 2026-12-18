import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { HiveManager } from './hive';
import { TeamDocuments } from './teamDocuments';
import { RosterStore } from './roster';
import {
  isStudioProvider,
  productionRoles,
  shortsTeam,
  sourceKind,
  type ShortsSetup,
} from '../shared/shortsOffice';

export function nextShortsHome(parent: string) {
  if (!isAbsolute(parent) || !statSync(parent).isDirectory()) throw Error('Invalid destination');
  const root = realpathSync(parent);
  for (let i = 1; i <= 1000; i++) {
    const path = join(root, i === 1 ? 'Shorts Studio' : 'Shorts Studio ' + i);
    if (!existsSync(path)) return path;
  }
  throw Error('Choose another parent folder');
}

// Never set the active office until its native registry, editable instructions
// and roster are complete. mkdir without recursive is the final collision gate.
export async function provisionShortsOffice(setup: ShortsSetup, skillsDir: string) {
  const { home, provider, ko, source } = setup;
  if (
    setup.consent !== true ||
    !isStudioProvider(provider) ||
    !isAbsolute(home) ||
    !/^Shorts Studio( \d+)?$/.test(basename(home)) ||
    typeof source !== 'string' ||
    !sourceKind(source) ||
    (sourceKind(source) === 'file' && (!isAbsolute(source) || !statSync(source).isFile()))
  ) {
    throw Error('Invalid office or source');
  }
  mkdirSync(home, { mode: 0o700 });
  mkdirSync(join(home, 'outputs'));
  const hive = new HiveManager(() => home);
  const agents = [];
  for (const member of shortsTeam(ko)) {
    const { id, name, character, accent } = member;
    const isGod = id === 'god';
    const role = member.title + ' · ' + member.job;
    const meta = { id, name, isGod, provider, cwd: home, role };
    await hive.ensureAgent(meta, { skillsDir, standby: true });
    const docs = new TeamDocuments(hive.root()!, id, skillsDir, provider);
    docs.save('prompt', {
      revision: docs.read('prompt').revision,
      text: hive.defaultRolePrompt(meta) + '\n\n' + productionRoles[id],
    });
    agents.push({
      id,
      name,
      isGod,
      description: role,
      character,
      accent,
      project: basename(home),
      cwd: home,
      tmuxTarget: '',
      provider,
      ptyId: 'pty-' + id,
      status: 'sleeping',
      sleeping: true,
      progress: 0,
      currentStation: 'desk',
      action: 'Sleeping',
    });
  }
  const roster = new RosterStore(() => home);
  if (!roster.write({ agents, archived: [], restorable: [], selectedId: 'god', queues: {} }).ok)
    throw Error('Could not save the new team');
}
