import { useEffect, useState } from 'react';
import type { StudioMail } from '@shared/studioChat';

// Persisted sends can belong to a previous office with the same agent ids.
// Only include older sends when the current agent's transcript confirms them.
export const chatSessionStart = Date.now();

export function useStudioMail() {
  const [mail, setMail] = useState<StudioMail[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true,
      generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      const request = ++generation;
      try {
        const rows = await window.cth.hiveMessages({ limit: 200, includeArchived: true });
        if (!active || request !== generation) return;
        setMail(rows);
        setFailed(false);
      } catch {
        if (active && request === generation) setFailed(true);
      }
    }
    void load();
    const off = window.cth.onHiveMessage(() => {
      clearTimeout(timer);
      timer = setTimeout(load, 250);
    });
    // A reply addressed to the user can be archived without a route event.
    const poll = setInterval(load, 12000);
    return () => {
      active = false;
      off();
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, []);
  return { mail, failed };
}
