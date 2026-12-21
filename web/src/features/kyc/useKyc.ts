import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import type { KycStatus } from '../../data/types';

/** The member's identity state, refreshed on focus and (while a check is open) every few seconds. */
export function useKyc(poll = false): { status: KycStatus | null; failed: boolean; refresh: () => Promise<void> } {
  const { backend, user } = useApp();
  const [status, setStatus] = useState<KycStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    if (!user) return;
    const s = await backend.kycStatus();
    if (s) setStatus(s);   // keep what we knew when the connection drops
    setFailed(!s);
  }, [backend, user]);

  useEffect(() => {
    void refresh();
    const onFocus = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [refresh]);

  useEffect(() => {
    if (!poll || (status !== 'pending' && status !== 'in_review')) return;
    const id = setInterval(() => void refresh(), status === 'pending' ? 5000 : 30000);
    return () => clearInterval(id);
  }, [poll, status, refresh]);

  return { status, failed, refresh };
}
