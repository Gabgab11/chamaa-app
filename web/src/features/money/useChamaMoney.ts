import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import {
  parseCycleStatus, parseHistory, parseMyMoney, parsePayments, parseSchedule, parseSwaps,
  type Change, type CyclePayment, type CycleStatus, type MyMoney, type Swap, type Turn,
} from '../../data/money';

export interface ChamaMoney {
  cycle: CycleStatus | null;
  payments: CyclePayment[];
  schedule: Turn[];
  mine: MyMoney | null;
  swaps: Swap[];
  history: Change[];
}

/** Everything the chama page shows about money, loaded together and reloaded after each action. */
export function useChamaMoney(chamaId: string | null, enabled: boolean) {
  const { backend } = useApp();
  const [data, setData] = useState<ChamaMoney | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    if (!chamaId || !enabled) return;
    const a = { p_chama: chamaId };
    const [cs, sc, mm, sw, hs] = await Promise.all([
      backend.rpc('cycle_status', a), backend.rpc('payout_schedule', a), backend.rpc('my_money', a),
      backend.rpc('chama_swaps', a), backend.rpc('chama_history', { p_chama: chamaId, p_limit: 15 }),
    ]);
    if (!cs.ok || !sc.ok) { setFailed(true); return; }
    const cycle = parseCycleStatus(cs.value);
    let payments: CyclePayment[] = [];
    if (cycle) {
      const pr = await backend.rpc('cycle_payments', { p_cycle: cycle.id });
      if (pr.ok) payments = parsePayments(pr.value);
    }
    setFailed(false);
    setData({
      cycle, payments, schedule: parseSchedule(sc.value),
      mine: mm.ok ? parseMyMoney(mm.value) : null,
      swaps: sw.ok ? parseSwaps(sw.value) : [],
      history: hs.ok ? parseHistory(hs.value) : [],
    });
  }, [backend, chamaId, enabled]);

  useEffect(() => { void reload(); }, [reload]);
  return { data, failed, reload };
}
