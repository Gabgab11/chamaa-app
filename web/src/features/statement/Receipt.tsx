import { useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { LogoBeside } from '../../components/Logo';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';

type R = Record<string, unknown>;
const s = (v: unknown) => (v == null ? '' : String(v));
const n = (v: unknown) => Number(v) || 0;

/** A receipt for one payment or payout, ready to save as a PDF or print. Route param: "payment:<id>" or "payout:<id>". */
export function ReceiptScreen() {
  const { t, backend } = useApp();
  const nav = useNav();
  const m = useMoney();
  const [kind, id] = (nav.param ?? '').split(':');
  const [r, setR] = useState<R | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    if (!kind || !id) { setErr(true); return; }
    void backend.rpc('receipt', { p_kind: kind, p_id: id }).then((x) => (x.ok ? setR((x.value ?? {}) as R) : setErr(true)));
  }, [backend, kind, id]);

  const cur = s(r?.currency);
  const when = (v: unknown) => (v ? new Date(s(v)).toLocaleString(m.locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const row = (label: string, value: string | null | undefined) => (value ? <div className="rp-row" key={label}><span className="muted">{label}</span><b>{value}</b></div> : null);
  const isPay = r?.kind === 'payment';
  const status = isPay ? (t.rpSt[s(r?.status)] ?? s(r?.status)) : fill(t.ps[s(r?.status) as keyof typeof t.ps] ?? s(r?.status), { n: s(r?.member) });

  async function share() {
    const text = `${isPay ? t.rpPayment : t.rpPayout} ${s(r?.number)} · ${s(r?.chama)} · ${m.own(n(r?.amount), cur)} · ${s(isPay ? r?.reference : r?.sent_ref)}`;
    try { if (navigator.share) await navigator.share({ title: 'MyChamaa', text }); else await navigator.clipboard.writeText(text); } catch { /* cancelled */ }
  }

  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{t.rpT}</h1>} />
      {err ? <section className="card"><p className="muted">{t.rpErr}</p></section> : !r ? null : (
        <>
          <section className="card receipt" aria-label={isPay ? t.rpPayment : t.rpPayout}>
            <div className="rp-head"><LogoBeside width={120} /><span className="muted small">{s(r.number)}</span></div>
            <h2 className="rp-title">{isPay ? t.rpPayment : t.rpPayout}</h2>
            <div className="rp-amount disp">{m.own(n(r.amount), cur)}</div>
            <span className={`pill ${['settled', 'available', 'successful'].includes(s(r.status)) ? 'ok' : s(r.status) === 'reversed' || s(r.status) === 'failed' ? 'due-late' : 'pend'}`}>{status}</span>
            <div className="rp-rows">
              {row(t.rpChama, `${s(r.chama)} (${s(r.chama_code)})`)}
              {row(isPay ? t.rpPaidBy : t.rpPaidTo, s(r.member))}
              {row(t.rpTurn, fill(t.rpTurnV, { a: n(r.turn), r: n(r.round) }))}
              {isPay ? (
                <>
                  {row(t.rpFor, s(r.turn_receiver))}
                  {row(t.rpMethod, `${t.methods[s(r.method) as keyof typeof t.methods] ?? s(r.method)}${r.in_app ? ` · ${t.rpInApp}` : ''}`)}
                  {row(t.rpRef, s(r.reference))}
                  {r.fee != null ? row(t.rpFee, m.own(n(r.fee), cur)) : null}
                  {r.total != null ? row(t.rpTotal, m.own(n(r.total), cur)) : null}
                  {row(t.rpDate, when(r.at))}
                  {row(t.rpRecorded, s(r.recorded_by))}
                </>
              ) : (
                <>
                  {row(t.rpMath, fill(t.rpMathV, { n: n(r.size), a: m.own(n(r.contribution), cur) }))}
                  {row(t.rpTo, s(r.destination))}
                  {row(t.rpApproved, (r.approved_by as string[] | undefined)?.length ? (r.approved_by as string[]).join(', ') : t.rpAuto)}
                  {row(t.rpSent, [when(r.sent_at), s(r.sent_ref)].filter(Boolean).join(' · '))}
                  {row(t.rpSentBy, s(r.sent_by))}
                  {row(t.rpReceived, when(r.received_at))}
                  {row(t.rpRef, s(r.payout_ref))}
                </>
              )}
            </div>
            <p className="muted small rp-foot">{t.rpFooter}</p>
          </section>
          <div className="stack no-print">
            <button type="button" className="btn btn-pri" onClick={() => window.print()}>{t.rpPrint}</button>
            <button type="button" className="btn btn-sec" onClick={() => void share()}>{t.rpShare}</button>
          </div>
        </>
      )}
    </main>
  );
}
