import { useStore, type Agent } from '@/store/store';

export function chatName(agent: Agent, ko: boolean) {
  const role = agent.isGod ? (ko ? '팀장' : 'Team lead') : agent.description?.split(' · ')[0].trim();
  return role ? agent.name + ' · ' + role : agent.name;
}

// Keep old messages attributable without making archived members recipients.
export function useChatNames(ko: boolean) {
  const agents = useStore((s) => s.agents);
  const archived = useStore((s) => s.archivedAgents);
  const labels = new Map<string, string>();
  for (const agent of [...archived, ...agents]) labels.set(agent.id, chatName(agent, ko));
  labels.set('human', ko ? '나' : 'You');
  return (id: string) => labels.get(id) ?? id;
}
