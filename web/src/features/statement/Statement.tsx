import { useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { parseMyMoney, type MyMoney } from '../../data/money';
import type { MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { initialsOf, useMyChamas } from '../chamas/useMyChamas';

/** My statement: what I have paid in and received in each chama, straight from the records. */
export function StatementScreen() {
  const { t, backend } = useApp();
  const nav = useNav();
  const m = useMoney();
  const { list } = useMyChamas();
  const [money, setMoney] = useState<Record<string, MyMoney>>({});
  const active = (list ?? []).filter((c) => c.state === 'active');

  useEffect(() => {
    if (!active.length) return;
    void Promise.all(active.map(async (c) => [c.id, await backend.rpc('my_money', { p_chama: c.id })] as const)).then((rs) => {
      const out: Record<string, MyMoney> = {};
      for (const [id, r] of rs) if (r.ok) out[id] = parseMyMoney(r.value);
      setMoney(out);
    });
  }, [backend, active.map((c) => c.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const row = (c: MyChama) => {
    const x = money[c.id];
    return (
      <button type="button" className="card stmt-row" key={c.id} onClick={() => nav.go('chama', c.id)}>
        <div className="mrow">
          <div className="av ch" aria-hidden="true">{initialsOf(c.name)}</div>
          <div className="grow"><b>{c.name}</b><div className="muted small">{m.own(c.contribution, c.currency)} {t.perFreq[c.frequency]}</div></div>
          <span className="muted">›</span>
        </div>
        {x ? (
          <div className="tiles2">
            <div><span className="muted small">{t.smPaid}</span><b className="disp">{m.own(x.paidAll, c.currency)}</b></div>
            <div><span className="muted small">{t.mmGot}</span><b className="disp">{m.own(x.receivedAll, c.currency)}</b></div>
          </div>
        ) : null}
        {x?.round?.inRound ? <p className="muted small">{fill(t.smRound, { r: x.round.number, a: m.own(x.round.paidSoFar, c.currency), b: m.own(x.round.totalToPay, c.currency) })}</p> : null}
      </button>
    );
  };

  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{t.qa[3]}</h1>} />
      <p className="muted small hint-top">{t.smS}</p>
      {list === null ? null : active.length === 0 ? <section className="card"><p className="muted small">{t.smNone}</p></section> : active.map(row)}
    </main>
  );
}
