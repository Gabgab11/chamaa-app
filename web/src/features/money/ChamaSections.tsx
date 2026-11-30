import { useState } from 'react';
import { useApp } from '../../app/app-state';
import { answer, type Change, type Swap, type Turn } from '../../data/money';
import type { MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { initialsOf } from '../chamas/useMyChamas';
import { ConfirmSheet } from './MoneySheets';
import type { ChamaMoney } from './useChamaMoney';

/** Payout order with exact amounts; members can ask to swap a turn that hasn't opened yet. */
export function ScheduleCard({ chama, money, reload }: { chama: MyChama; money: ChamaMoney; reload: () => void }) {
  const { t, user, backend, toast } = useApp();
  const m = useMoney();
  const [ask, setAsk] = useState<Turn | null>(null);
  const me = user?.id ?? '';
  const rows = money.schedule;
  if (rows.length === 0) return null;
  const planned = rows[0].status === 'planned';
  const mineRow = rows.find((r) => r.userId === me);
  const canSwap = !planned && mineRow?.status === 'upcoming' && !money.swaps.some((s) => (s.status === 'asked' || s.status === 'accepted') && (s.requester === me || s.partner === me));
  const day = (ms: number) => new Date(ms).toLocaleDateString(m.locale, { day: 'numeric', month: 'short' });

  return (
    <>
      <div className="sec"><span>{planned ? t.scNext : t.scT}</span><span className="muted small">{fill(t.scRound, { r: rows[0].round, a: m.own(rows[0].amount, chama.currency) })}</span></div>
      <section className="card list sched">
        {rows.map((r) => (
          <div className={`mrow turnrow ${r.status}`} key={`${r.round}-${r.turn}`}>
            <span className="pos" aria-hidden="true">{r.turn}</span>
            <div className="av sm2" aria-hidden="true">{initialsOf(`${r.firstName} ${r.lastName}`)}</div>
            <div className="grow">
              <b>{r.firstName}</b>{r.userId === me ? <span className="muted small"> ({t.you})</span> : null}
              <div className="muted small">{m.own(r.amount, chama.currency)}{r.dueAt ? ` · ${r.estimated ? fill(t.scAbout, { d: day(r.dueAt) }) : day(r.dueAt)}` : ''}</div>
            </div>
            {canSwap && r.status === 'upcoming' && r.userId !== me
              ? <button type="button" className="btn-sm sec" onClick={() => setAsk(r)}>{t.scSwap}</button>
              : <span className={`pill tst-${r.status}`}>{t.tst[r.status]}</span>}
          </div>
        ))}
      </section>
      <p className="muted small fair">{money.mine?.round && !money.mine.round.inRound && !planned ? t.scNotIn : t.scFair}</p>
      <ConfirmSheet open={!!ask} onClose={() => setAsk(null)} title={fill(t.scSwapT, { n: ask?.firstName ?? '' })}
        text={fill(t.scSwapS, { n: ask?.firstName ?? '', a: mineRow?.turn ?? '', b: ask?.turn ?? '' })} yes={t.scSwapBtn}
        onYes={async () => {
          if (!ask) return;
          const r = await answer(backend, 'request_swap', { p_chama: chama.id, p_partner: ask.userId });
          if (r.ok && r.value === 'asked') toast(fill(t.scAsked, { n: ask.firstName }));
          else toast(r.ok ? (t.swErr as Record<string, string>)[r.value] ?? t.eSave : t.eSave);
          setAsk(null); reload();
        }} />
    </>
  );
}

/** Open and recent swaps, with the buttons each person may use. */
export function SwapsCard({ swaps, official, reload }: { swaps: Swap[]; official: boolean; reload: () => void }) {
  const { t, user, backend, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const me = user?.id ?? '';
  const show = swaps.filter((s) => s.status === 'asked' || s.status === 'accepted' || s.requester === me || s.partner === me).slice(0, 6);
  if (show.length === 0) return null;
  async function act(fn: 'answer_swap' | 'decide_swap' | 'cancel_swap', s: Swap, yes?: boolean) {
    setBusy(true);
    const args: Record<string, unknown> = fn === 'cancel_swap' ? { p_swap: s.id } : fn === 'answer_swap' ? { p_swap: s.id, p_accept: yes } : { p_swap: s.id, p_approve: yes };
    const r = await answer(backend, fn, args);
    setBusy(false);
    toast(r.ok ? (t.swDone as Record<string, string>)[r.value] ?? t.eSave : r.error === 'network' ? t.eNet : t.eSave);
    reload();
  }
  return (
    <>
      <div className="sec"><span>{t.swT}</span></div>
      <section className="card list">
        {show.map((s) => (
          <div className="mrow" key={s.id}>
            <div className="grow">
              <b>{fill(t.swAsked, { a: s.requesterFirst, b: s.partnerFirst, x: s.requesterTurn, y: s.partnerTurn })}</b>
              <div className="muted small">{fill(t.swState[s.status], { n: s.partnerFirst })}</div>
            </div>
            <div className="req-btns">
              {s.status === 'asked' && s.partner === me ? (
                <>
                  <button type="button" className="btn-sm pri" disabled={busy} onClick={() => void act('answer_swap', s, true)}>{t.accept}</button>
                  <button type="button" className="btn-sm sec" disabled={busy} onClick={() => void act('answer_swap', s, false)}>{t.decline}</button>
                </>
              ) : null}
              {s.status === 'accepted' && official ? (
                <>
                  <button type="button" className="btn-sm pri" disabled={busy} onClick={() => void act('decide_swap', s, true)}>{t.swApprove}</button>
                  <button type="button" className="btn-sm sec" disabled={busy} onClick={() => void act('decide_swap', s, false)}>{t.swReject}</button>
                </>
              ) : null}
              {(s.status === 'asked' || s.status === 'accepted') && s.requester === me && !(s.status === 'accepted' && official) ? (
                <button type="button" className="btn-sm sec" disabled={busy} onClick={() => void act('cancel_swap', s)}>{t.swCancel}</button>
              ) : null}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

/** The signed-in member's own numbers in this chama. */
export function MyMoneyCard({ chama, money }: { chama: MyChama; money: ChamaMoney }) {
  const { t } = useApp();
  const m = useMoney();
  const mm = money.mine;
  if (!mm) return null;
  const r = mm.round;
  const cur = chama.currency;
  const pct = r && r.totalToPay ? Math.min(100, Math.round((r.paidSoFar / r.totalToPay) * 100)) : 0;
  return (
    <section className="card mymoney">
      <h2 className="card-t">{t.mmT}</h2>
      {r && r.inRound ? (
        <>
          <div className="tiles">
            <div><span className="muted small">{t.mmPaid}</span><b className="disp">{m.own(r.paidSoFar, cur)}</b><span className="muted small">/ {m.own(r.totalToPay, cur)}</span></div>
            <div><span className="muted small">{t.mmGot}</span><b className="disp">{m.own(r.received, cur)}</b><span className="muted small">/ {m.own(r.pot, cur)}</span></div>
          </div>
          <div className="bar2 thin"><i style={{ width: `${pct}%` }} /></div>
          <p className="muted small">{fill(t.mmTotal, { a: m.own(r.totalToPay, cur), b: m.own(r.pot, cur), n: r.myTurn ?? '' })}</p>
        </>
      ) : null}
      <p className="muted small">{fill(t.mmAll, { a: m.own(mm.paidAll, cur), b: m.own(mm.receivedAll, cur) })}</p>
    </section>
  );
}

/** The rules as they stand, with Edit for officials. */
export function RulesCard({ chama, penalty, official, onEdit }: { chama: MyChama; penalty: number; official: boolean; onEdit: () => void }) {
  const { t } = useApp();
  const m = useMoney();
  const appr = { auto: t.apprs[0], one: t.apprs[1], two: t.apprs[2] }[chama.approval];
  return (
    <>
      <div className="sec"><span>{t.rlT}</span>{official ? <button type="button" className="link inline" onClick={onEdit}>{t.rlEdit}</button> : null}</div>
      <section className="card rules">
        <div className="rl"><span className="muted small">{t.rlContrib}</span><b>{m.own(chama.contribution, chama.currency)} {t.perFreq[chama.frequency]}</b></div>
        <div className="rl"><span className="muted small">{t.rlPen}</span><b>{penalty ? m.own(penalty, chama.currency) : t.rlNone}</b></div>
        <div className="rl"><span className="muted small">{t.rlAppr}</span><b>{appr}</b></div>
        <div className="rl"><span className="muted small">{t.crMode}</span><b>{t.crModeV}</b></div>
      </section>
    </>
  );
}

/** Recent rule, role and swap changes. */
export function HistoryCard({ items }: { items: Change[] }) {
  const { t } = useApp();
  const m = useMoney();
  if (items.length === 0) return null;
  const when = (ms: number) => new Date(ms).toLocaleDateString(m.locale, { day: 'numeric', month: 'short' });
  const line = (c: Change) => {
    if (c.kind === 'rules') {
      const what = Object.keys(c.detail).map((k) => (t.hf as Record<string, string>)[k] ?? k).join(', ');
      return fill(t.hsRules, { a: c.actor, what });
    }
    if (c.kind === 'swap') return fill(t.hsSwap, { a: c.actor });
    const to = String(c.detail.to ?? 'member') as keyof typeof t.role;
    return fill(t.hsRole, { a: c.actor, b: c.target, r: (t.role[to] ?? to).toLowerCase() });
  };
  return (
    <>
      <div className="sec"><span>{t.hsT}</span></div>
      <section className="card list">
        {items.slice(0, 8).map((c, i) => (
          <div className="mrow" key={i}><div className="grow">{line(c)}</div><span className="muted small">{when(c.at)}</span></div>
        ))}
      </section>
    </>
  );
}
