export type TeamSkill = {
  name: string;
  source: 'bundled' | 'installed' | 'project' | 'personal';
  files: string[];
  disabled: boolean;
};

export type TeamProfile = {
  identity: string;
  launch: string;
  defaultPrompt: string;
  session: string;
  style: string;
  instructions: string;
  skills: TeamSkill[];
};

export type TeamFile = { skill: string; file: string } | 'memory' | 'prompt';
export type TeamDocument = { text: string; path: string; revision: string; personal: boolean };
export type TeamEdit = { revision: string; text: string };
export type TeamRoutes = { channel: string; instructions: string };

export function standingPrompt(role?: string, goal?: string, instructions?: string) {
  return [role?.trim() && 'Role: ' + role.trim(), goal?.trim(), instructions].filter(Boolean).join('\n\n');
}
