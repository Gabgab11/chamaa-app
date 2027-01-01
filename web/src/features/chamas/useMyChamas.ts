import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import type { MyChama } from '../../data/types';

/** The signed-in member's chamas (including ones waiting for approval), with a reload. */
export function useMyChamas() {
  const { backend, user } = useApp();
  const [list, setList] = useState<MyChama[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    if (!user) return;
    const r = await backend.myChamas();
    if (r.ok) { setList(r.value); setFailed(false); } else setFailed(true);
  }, [backend, user]);

  useEffect(() => { void reload(); }, [reload]);
  return { list, failed, reload };
}

export const initialsOf = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '#';

export const isOfficial = (c: MyChama) => c.state === 'active' && (c.role === 'treasurer' || c.role === 'chair');

export const joinLink = (code: string) => `https://app.mychamaa.com/join/${code}`;

// A join code from an invite link or the sign-up form, kept until the person is signed in.
const PENDING_JOIN = 'mc-join';
export function savePendingJoin(code: string) {
  try { localStorage.setItem(PENDING_JOIN, JSON.stringify({ code, at: Date.now() })); } catch { /* ignore */ }
}
/** True while an invite is waiting for the person to sign in (doesn't use it up). */
export function hasPendingJoin(): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_JOIN) || 'null') as { code?: string; at?: number } | null;
    return !!v?.code && !!v.at && Date.now() - v.at < 7 * 864e5;
  } catch {
    return false;
  }
}
export function takePendingJoin(): string | null {
  try {
    const raw = localStorage.getItem(PENDING_JOIN);
    localStorage.removeItem(PENDING_JOIN);
    if (!raw) return null;
    const v = JSON.parse(raw) as { code?: string; at?: number };
    return v.code && v.at && Date.now() - v.at < 7 * 864e5 ? v.code : null;
  } catch {
    return null;
  }
}
export function cleanCode(raw: string): string {
  let v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.startsWith('CH')) v = v.slice(2);
  return v.length >= 4 && v.length <= 8 ? `CH-${v}` : '';
}
