import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { counts, parseStatement, type StatementLine } from '../../data/money';

const DAY = 864e5;
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);

/**
 * Everything I've paid into my chamas and received from them, from the same records as the statement.
 * null = not loaded yet, or no connection. Late penalties are a cost, not savings, so they are left out.
 */
export function useSaved(): { lines: StatementLine[] | null; reload: () => Promise<void> } {
  const { backend, user } = useApp();
  const [lines, setLines] = useState<StatementLine[] | null>(null);
  const reload = useCallback(async () => {
    if (!user) return;
    const now = Date.now();
    const r = await backend.rpc('my_statement', { p_from: iso(now - 3650 * DAY), p_to: iso(now + DAY) });
    if (r.ok) setLines(parseStatement(r.value).filter((l) => counts(l) && l.kind !== 'penalty'));
  }, [backend, user]);
  useEffect(() => { void reload(); }, [reload]);
  return { lines, reload };
}
