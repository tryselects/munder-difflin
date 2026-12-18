import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@/store/store';
import type { OutputList } from '@shared/officeOutputs';
import { outputName, outputProjects, type OutputGroup } from '@shared/studioLibrary';
import { useStudioMail } from './useStudioMail';

export function useStudioGroups(list?: OutputList) {
  const { mail } = useStudioMail();
  const active = useStore((s) => s.agents);
  const archived = useStore((s) => s.archivedAgents);
  const restorable = useStore((s) => s.restorableAgents);
  const artists = useMemo(() => [...active, ...archived, ...restorable], [active, archived, restorable]);
  const projects = useMemo(
    () =>
      outputProjects(
        list?.files ?? [],
        mail,
        artists.map((a) => a.id),
      ),
    [list, mail, artists],
  );
  return { projects, artists };
}

export function useOutputTitles(groups: OutputGroup[]) {
  const [titles, setTitles] = useState<Record<string, string>>({});
  // Only the title manifests change the labels. Do not reload them on each directory poll.
  const manifests = JSON.stringify(
    groups.flatMap((g) => {
      const title = g.entries.find((e) => /^title(?:-v\d+)?\.md$/i.test(outputName(e.file)));
      return title && g.sections.videos.length === 1 ? [[g.key, title.file.id]] : [];
    }),
  );
  useEffect(() => {
    let active = true;
    const entries: [string, string][] = JSON.parse(manifests);
    void Promise.all(
      entries.map(async ([key, id]) => {
        const text = await window.cth.outputText(id).catch(() => '');
        return [
          key,
          text
            .match(/^#\s+([^\n]+)/)?.[1]
            ?.trim()
            .slice(0, 120) ?? '',
        ];
      }),
    ).then((labels) => {
      if (active) setTitles(Object.fromEntries(labels));
    });
    return () => {
      active = false;
    };
  }, [manifests]);
  return titles;
}
