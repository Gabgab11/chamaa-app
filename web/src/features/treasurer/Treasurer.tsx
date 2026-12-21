import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import { parseOverview, type Alert, type Overview } from '../../data/money';
import type { MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { isOfficial } from '../chamas/useMyChamas';
import { NoteSheet } from '../money/MoneySheets';
import { TurnCard } from '../money/TurnCard';
import { useChamaMoney } from '../money/useChamaMoney';
import { DisputesCard, useDisputes } from '../disputes/Disputes';
import { PenaltiesCard, useStanding } from '../standing/Standing';

/** Step 21: everything the treasurer or chair needs for one chama, on one screen. */
export function Treasurer() {
  const { t, backend, toast } = useApp();
  const nav = useNav();
  const m = useMoney();
  const id = nav.param;
  const [chama, setChama] = useState<MyChama | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [ov, setOv] = useState<Overview | null>(null);
  const [resolving, setResolving] = useState<Alert | null>(null);
  const official = !!chama && isOfficial(chama);
  const { data, reload } = useChamaMoney(id, official);
  const disputes = useDisputes(id, official);
  const standing = useStanding(id, official);

  const load = useCallback(async () => {
    if (!id) { setChama(null); return; }
    const list = await backend.myChamas();
    if (list.ok) setChama(list.value.find((x) => x.id === id) ?? null);
    setFailed(!list.ok);
    const o = await backend.rpc('treasurer_overview', { p_chama: id });
    if (o.ok) setOv(parseOverview(o.value));
  }, [backend, id]);
  useEffect(() => { void load(); }, [load]);
  const refresh = () => { void load(); void reload(); void disputes.reload(); void standing.reload(); };

  if (chama === undefined) return <main className="screen" aria-busy={!failed}><TopBar />{failed ? <LoadFailed onRetry={refresh} /> : null}</main>;
  if (!chama || !official) {
    return <main className="screen"><TopBar /><section className="card"><p className="muted small">{t.loadErr}</p></section></main>;
  }
  const cur = chama.currency;
  const todo = ov ? [
    ov.joinRequests && fill(t.trJoin, { n: ov.joinRequests }),
    ov.swapsToApprove && fill(t.trSwaps, { n: ov.swapsToApprove }),
    ov.goalPayments && fill(t.trGoals, { n: ov.goalPayments }),
    ov.unsettled && fill(t.trUnsettled, { n: ov.unsettled }),
    ov.openDisputes && fill(t.trDisputes, { n: ov.openDisputes }),
  ].filter(Boolean) as string[] : [];
  const notPaid = data?.cycle && !data.cycle.closed ? data.cycle.dues.filter((d) => d.paid < d.owed) : [];

  return (
    <main className="screen">
      <TopBar title={<div className="topbar-t2"><h1 className="topbar-h">{t.trT}</h1><div className="muted small">{chama.name}</div></div>} />

      {ov ? (
        <section className="card tiles3">
          <div className="held"><span className="muted small">{t.trHeld}</span><b className="disp">{m.own(ov.heldNow, cur)}</b><span className="muted small">{t.trHeldS}</span></div>
          <div><span className="muted small">{t.trIn}</span><b className="disp">{m.own(ov.collectedAll, cur)}</b></div>
          <div><span className="muted small">{t.trOut}</span><b className="disp">{m.own(ov.paidOutAll, cur)}</b></div>
        </section>
      ) : null}

      <div className="sec"><span>{t.trTodo}</span></div>
      <section className="card list">
        {!ov ? <p className="muted small pad">…</p> : todo.length === 0 ? <p className="muted small pad">{t.trNothing}</p> : todo.map((x) => (
          <button type="button" className="lrow" key={x} onClick={() => nav.go('chama', chama.id)}>{x}<span className="muted">›</span></button>
        ))}
      </section>

      {data?.cycle && !data.cycle.closed ? (
        <>
          <div className="sec"><span>{t.trNotPaid}</span><span className="muted small">{notPaid.length}</span></div>
          {notPaid.length === 0 ? <section className="card"><p className="muted small">✓ {t.trEveryone}</p></section> : null}
        </>
      ) : null}
      {data ? <><div className="sec"><span>{t.rdT}</span></div><TurnCard chama={chama} money={data} official reload={refresh} /></> : null}

      {ov && ov.alerts.length ? (
        <>
          <div className="sec"><span>{t.trAlerts}</span><span className="pill pend">{ov.alerts.length}</span></div>
          <section className="card list">
            {ov.alerts.map((a) => (
              <div className="mrow" key={a.id}>
                <div className="grow"><b className={`sev-${a.severity}`}>{a.detail}</b><div className="muted small">{new Date(a.at).toLocaleString(m.locale)}</div></div>
                <button type="button" className="btn-sm sec" onClick={() => setResolving(a)}>{t.trResolve}</button>
              </div>
            ))}
          </section>
        </>
      ) : null}
      <DisputesCard currency={cur} official list={disputes.list} reload={refresh} />
      <PenaltiesCard penalties={standing.penalties} official onChanged={refresh} />
      <button type="button" className="btn btn-sec" onClick={() => nav.go('stmt', id)}>{t.smOpen}</button>
      <p className="muted small note">{t.trLive}</p>
      <NoteSheet open={!!resolving} onClose={() => setResolving(null)} title={t.trResolve} label={t.trResolveNote}
        onSave={async (note) => {
          if (!resolving) return false;
          const r = await backend.rpc('resolve_alert', { p_alert: resolving.id, p_note: note });
          if (r.ok) { toast(t.trResolved); refresh(); }
          return r.ok;
        }} />
    </main>
  );
}
