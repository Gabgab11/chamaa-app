import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import { parseDues, parseStatement, type DueItem } from '../../data/money';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';

const PENDING_KEY = 'mc-pay-ref';
const REF_RE = /^MC-[A-Z0-9-]{10,40}$/;
type CheckState = 'pending' | 'still' | 'paid' | 'failed' | 'refund_needed' | 'unknown';

// The payment being checked is kept on the phone (not just for this tab), so closing the app halfway through
// an M-Pesa payment doesn't lose it. It's forgotten after a day.
function savePending(ref: string) {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ ref, at: Date.now() })); } catch { /* ignore */ }
}
function readPending(): string {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (raw) {
      const v = JSON.parse(raw) as { ref?: string; at?: number };
      if (v.ref && REF_RE.test(v.ref) && Date.now() - Number(v.at || 0) < 864e5) return v.ref;
      localStorage.removeItem(PENDING_KEY);
    }
    const old = sessionStorage.getItem(PENDING_KEY) || '';   // left by an older version of the app
    if (REF_RE.test(old)) { sessionStorage.removeItem(PENDING_KEY); savePending(old); return old; }
  } catch { /* ignore */ }
  return '';
}
function clearPending() {
  try { localStorage.removeItem(PENDING_KEY); sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}

/** Pay this turn's contribution with M-Pesa or card. The amount and fee come from the database. */
export function PayScreen() {
  const { t, backend, toast, reloadDashboard } = useApp();
  const nav = useNav();
  const m = useMoney();
  const [dues, setDues] = useState<DueItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState<{ ref: string; state: CheckState; amount?: number; currency?: string; why?: string } | null>(null);
  const run = useRef(0);

  const load = useCallback(async () => {
    const r = await backend.rpc('my_dues');
    if (r.ok) setDues(parseDues(r.value));
    setFailed(!r.ok);
  }, [backend]);
  useEffect(() => { void load(); }, [load]);

  // Check a payment until Paystack settles it one way or the other. Re-checks when the phone comes back online
  // or the member returns to the app (for example from the M-Pesa prompt).
  const check = useCallback((ref: string) => {
    const id = ++run.current;
    let tries = 0;
    setChecking((c) => (c && c.ref === ref && c.state !== 'still' ? c : { ref, state: 'pending' }));
    const tick = async () => {
      if (id !== run.current) return;
      tries++;
      const r = await backend.api('/api/pay/status', { reference: ref });
      if (id !== run.current) return;
      const st = r.ok ? String(r.value.body.status || 'pending') : 'pending';
      if (st === 'paid' || st === 'failed' || st === 'refund_needed' || st === 'unknown') {
        clearPending();
        setChecking({ ref, state: st, amount: r.ok ? Number(r.value.body.amount) : undefined, currency: r.ok ? String(r.value.body.currency || '') : undefined, why: r.ok ? String(r.value.body.why || '') : undefined });
        if (st === 'paid') { toast(t.pyPaid); reloadDashboard(); void load(); }
        return;
      }
      if (tries < 40 && navigator.onLine !== false) setTimeout(tick, 3000);
      else setChecking({ ref, state: 'still' });
    };
    void tick();
  }, [backend, load, reloadDashboard, t.pyPaid, toast]);

  useEffect(() => {
    const ref = readPending();
    if (ref) check(ref);
    const again = () => { if (document.visibilityState !== 'hidden') { const r = readPending(); if (r) check(r); } };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => { run.current++; window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again); };
  }, [check]);

  async function pay(d: DueItem, channel: 'mpesa' | 'card') {
    setErr(''); setBusy(`${d.cycleId}:${channel}`);
    const r = await backend.api('/api/pay/start', { cycle: d.cycleId, channel });
    if (!r.ok) { setBusy(null); return setErr(r.error === 'network' ? t.eNet : r.error === 'not_ready' ? t.pyNotReady : t.eSave); }
    const url = String(r.value.body.url || '');
    const ref = String(r.value.body.reference || '');
    if (r.value.status !== 200 || !/^https:\/\/checkout\.paystack\.com\//.test(url)) {
      setBusy(null);
      const code = String(r.value.body.error || '');
      // A payment for this turn is already under way or done: show that one instead of starting another.
      if (REF_RE.test(ref) && (code === 'in_progress' || code === 'already_paid' || code === 'refund_needed')) {
        if (code === 'in_progress') { savePending(ref); check(ref); }
        else { void load(); reloadDashboard(); }
      }
      return setErr((t.pyWhy as Record<string, string>)[code] ?? t.eSave);
    }
    savePending(ref);
    location.assign(url);   // Paystack's own secure page; it sends the member back to the app afterwards
  }

  const day = (ms: number) => new Date(ms).toLocaleDateString(m.locale, { weekday: 'short', day: 'numeric', month: 'short' });
  async function openReceipt(ref: string) {
    const d = new Date(); const from = new Date(d.getTime() - 7 * 864e5);
    const iso = (x: Date) => x.toISOString().slice(0, 10);
    const r = await backend.rpc('my_statement', { p_from: iso(from), p_to: iso(d) });
    const line = r.ok ? parseStatement(r.value).find((l) => l.kind === 'payment' && l.reference === ref) : undefined;
    if (line) nav.go('receipt', `payment:${line.itemId}`); else nav.go('stmt');
  }

  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{t.qa[0]}</h1>} />

      {checking ? (
        <section className={`card pay-result ${checking.state}`} role="status">
          {checking.state === 'pending' ? <><b>{t.pyChecking}</b><p className="muted small">{t.pyCheckingS}</p></>
            : checking.state === 'still' ? <><b>{t.pyStillT}</b><p className="muted small">{t.pyStillS}</p>
                <button type="button" className="link inline" onClick={() => check(checking.ref)}>{t.pyCheckAgain} ›</button></>
            : checking.state === 'paid' ? <><b>✓ {t.pyPaid}</b><p className="muted small">{checking.amount && checking.currency ? fill(t.pyPaidS, { a: m.own(checking.amount, checking.currency) }) : ''}</p>
                <button type="button" className="link inline" onClick={() => void openReceipt(checking.ref)}>{t.rpView} ›</button></>
            : checking.state === 'refund_needed' ? <><b>{t.pyRefundT}</b><p className="muted small">{t.pyRefundS}</p></>
            : <><b>{t.pyFailedT}</b>
                <p className="muted small">{[(t.pyFailWhy as Record<string, string>)[checking.why || ''] || '', t.pyFailedS].filter(Boolean).join(' ')}</p>
                <button type="button" className="link inline" onClick={() => { setChecking(null); setErr(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t.pyTryAgain} ›</button></>}
        </section>
      ) : null}

      {err ? <p className="err" role="alert">{err}</p> : null}
      {dues === null && failed ? <LoadFailed onRetry={load} /> : dues === null ? <section className="card" aria-busy="true"><p className="muted small">…</p></section>
        : dues.length === 0 ? <section className="card"><b>{t.pyNone}</b><p className="muted small">{t.pyNoneS}</p></section>
        : dues.map((d) => (
          <section className="card pay-card" key={d.cycleId}>
            <div className="turn-top"><b>{d.chamaName}</b><span className="muted small">{fill(t.rdDue, { d: day(d.dueAt) })}</span></div>
            <div className="disp turn-amt">{m.own(d.left, d.currency)}</div>
            <p className="muted small">{fill(t.pyFor, { n: d.recipientFirst, x: d.turn })}</p>
            {d.canPay ? (
              <>
                <div className="pay-opts">
                  <button type="button" className="btn btn-pri" disabled={!!busy} onClick={() => void pay(d, 'mpesa')}>
                    {busy === `${d.cycleId}:mpesa` ? '…' : fill(t.pyMpesa, { a: m.own(d.left + d.feeMpesa, d.currency) })}
                  </button>
                  <button type="button" className="btn btn-sec" disabled={!!busy} onClick={() => void pay(d, 'card')}>
                    {busy === `${d.cycleId}:card` ? '…' : fill(t.pyCard, { a: m.own(d.left + d.feeCard, d.currency) })}
                  </button>
                </div>
                <p className="muted small">{fill(t.pyFees, { a: m.own(d.left, d.currency), m: m.own(d.feeMpesa, d.currency), c: m.own(d.feeCard, d.currency) })}</p>
              </>
            ) : (
              <p className="muted small">{fill((t.pyWhy as Record<string, string>)[d.reason] ?? t.pyCant, { d: d.holdUntil ? day(d.holdUntil) : '' })}</p>
            )}
          </section>
        ))}
      <p className="muted small note">{t.pySafe}</p>
      <button type="button" className="link center-link" onClick={() => nav.go('chamas')}>{t.chT}</button>
    </main>
  );
}

/** On return from Paystack (?pay=REF), remember the reference so the Pay screen can check it. */
export function takePayReturn(q: URLSearchParams): boolean {
  const ref = q.get('pay') || '';
  if (!REF_RE.test(ref)) return false;
  savePending(ref);
  return true;
}
