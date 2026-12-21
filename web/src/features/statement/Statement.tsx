import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import { parseStatement, type StatementLine } from '../../data/money';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { useMyChamas } from '../chamas/useMyChamas';

const PERIODS = ['month', 'm3', 'year', 'all'] as const;
type Period = (typeof PERIODS)[number];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function range(p: Period): [string, string] {
  const to = new Date();
  const from = new Date(to);
  if (p === 'month') from.setDate(1);
  else if (p === 'm3') from.setMonth(from.getMonth() - 3);
  else if (p === 'year') { from.setMonth(0); from.setDate(1); }
  else from.setFullYear(from.getFullYear() - 10);
  return [iso(from), iso(to)];
}

/**
 * Statement from the records. No param: my statement across my chamas. Param = a chama id: the whole
 * chama's statement (officials only). Each line opens its receipt. Save as PDF or print.
 */
export function StatementScreen() {
  const { t, backend } = useApp();
  const nav = useNav();
  const m = useMoney();
  const chamaId = nav.param;
  const { list } = useMyChamas();
  const chama = chamaId ? (list ?? []).find((c) => c.id === chamaId) : null;
  const [period, setPeriod] = useState<Period>('m3');
  const [lines, setLines] = useState<StatementLine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [from, to] = range(period);

  useEffect(() => {
    let old = false;
    setLines(null);
    const call = chamaId
      ? backend.rpc('chama_statement', { p_chama: chamaId, p_from: from, p_to: to })
      : backend.rpc('my_statement', { p_from: from, p_to: to });
    void call.then((r) => { if (old) return; if (r.ok) setLines(parseStatement(r.value)); setFailed(!r.ok); });
    return () => { old = true; };
  }, [backend, chamaId, from, to, again]);

  // totals per currency: in = paid in, out = paid out / received
  const totals = useMemo(() => {
    const out: Record<string, { in: number; out: number }> = {};
    for (const l of lines ?? []) {
      if (l.status === 'reversed') continue;
      const x = (out[l.currency] ??= { in: 0, out: 0 });
      x[l.direction] += l.amount;
    }
    return Object.entries(out);
  }, [lines]);

  const day = (ms: number) => new Date(ms).toLocaleDateString(m.locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const kindLabel = (l: StatementLine) => (chamaId && l.kind === 'payout' ? fill(t.smPayoutTo, { n: l.who }) : t.smKinds[l.kind]);
  const open = (l: StatementLine) => (l.kind === 'payment' || l.kind === 'payout' ? () => nav.go('receipt', `${l.kind}:${l.itemId}`) : undefined);

  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{chama ? fill(t.smChamaT, { n: chama.name }) : t.qa[3]}</h1>} />
      <p className="muted small hint-top">{chamaId ? t.smChamaS : t.smS}</p>
      <div className="chips no-print" role="group" aria-label={t.smPeriod}>
        {PERIODS.map((p) => <button type="button" key={p} className="chip" aria-pressed={period === p} onClick={() => setPeriod(p)}>{t.smPer[p]}</button>)}
      </div>
      <p className="print-only small">{fill(t.smRange, { a: day(Date.parse(from)), b: day(Date.parse(to)) })}</p>

      {totals.length ? (
        <section className="card tiles2">
          {totals.map(([cur, v]) => [
            <div key={`${cur}-in`}><span className="muted small">{chamaId ? t.smInChama : t.smPaid}</span><b className="disp">{m.own(v.in, cur)}</b></div>,
            <div key={`${cur}-out`}><span className="muted small">{chamaId ? t.smOutChama : t.mmGot}</span><b className="disp">{m.own(v.out, cur)}</b></div>,
          ])}
        </section>
      ) : null}

      {lines === null && failed ? <LoadFailed onRetry={() => setAgain((n) => n + 1)} /> : <section className="card list stmt-list">
        {lines === null ? <p className="muted small">…</p> : lines.length === 0 ? <p className="muted small">{list && !list.length && !chamaId ? t.smNone : t.smEmpty}</p> : lines.map((l) => {
          const go = open(l);
          return (
            <div key={`${l.kind}-${l.itemId}`} className={`mrow ${go ? 'tap' : ''}`} role={go ? 'button' : undefined} tabIndex={go ? 0 : undefined}
              onClick={go} onKeyDown={go ? (e) => { if (e.key === 'Enter') go(); } : undefined}>
              <div className="grow">
                <b>{kindLabel(l)}</b>{l.status === 'reversed' ? <span className="pill due-late"> {t.rpSt.reversed}</span> : null}
                <div className="muted small">
                  {day(l.at)} · {chamaId ? `${l.who} · ` : `${l.chamaName} · `}{l.turn ? `${fill(t.pnTurn, { n: l.turn })} · ` : ''}{l.kind === 'goal' ? l.status : l.reference}
                </div>
              </div>
              <b className={`amt ${l.direction === 'out' ? 'out' : ''} ${l.status === 'reversed' ? 'struck' : ''}`}>{l.direction === 'out' ? '−' : '+'}{m.own(l.amount, l.currency)}</b>
              {go ? <span className="muted no-print">›</span> : null}
            </div>
          );
        })}
      </section>}
      {lines && lines.length ? <button type="button" className="btn btn-sec no-print" onClick={() => window.print()}>{t.rpPrint}</button> : null}
      <p className="muted small rp-foot">{t.rpFooter}</p>
    </main>
  );
}
