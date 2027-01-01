import { useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Icon } from '../../components/Icon';
import { TopBar } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import { fill } from '../../lib/i18n';
import { useKyc } from './useKyc';

export function Verify() {
  const { t, backend, toast } = useApp();
  const { status, failed, refresh } = useKyc(true);
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  // Whether a new check may start (checks cost money): needs a chama, and 3 declined tries at most.
  const [rule, setRule] = useState<{ gate: string; left: number } | null>(null);
  useEffect(() => {
    if (status !== 'none' && status !== 'rejected') return;
    void backend.rpc('my_kyc').then((r) => {
      const v = r.ok ? (r.value as { gate?: unknown; left?: unknown } | null) : null;
      if (v) setRule({ gate: String(v.gate), left: Number(v.left) });
    });
  }, [backend, status]);

  async function start() {
    setBusy(true);
    const r = await backend.startKyc();
    if (!r.ok) {
      setBusy(false);
      if (r.error === 'join_first' || r.error === 'no_tries') { setRule({ gate: r.error, left: r.error === 'no_tries' ? 0 : 3 }); return; }
      toast(r.error === 'paused' ? t.kycPaused : r.error === 'not_ready' ? t.kycNotReady : r.error === 'rate_limited' ? t.eRate : r.error === 'network' ? t.eNet : t.kycErr);
      return;
    }
    if (r.value.url) { location.assign(r.value.url); return; } // Didit's secure camera flow; it sends people back here
    setBusy(false);
    await refresh();
  }

  const view = {
    none: { cls: 'kyc-none', icon: 'id' as const, title: t.kycNone, body: t.kycWhy, btn: t.kycStart },
    pending: { cls: 'kyc-pending', icon: 'id' as const, title: t.kycPending, body: t.kycPendingS, btn: t.kycContinue },
    in_review: { cls: 'kyc-review', icon: 'shield' as const, title: t.kycReview, body: t.kycReviewS, btn: '' },
    verified: { cls: 'kyc-ok', icon: 'shield' as const, title: t.kycOk, body: t.kycOkS, btn: '' },
    rejected: { cls: 'kyc-no', icon: 'id' as const, title: t.kycNo, body: t.kycNoS, btn: t.kycTryAgain },
  }[status ?? 'none'];
  const open = status === 'none' || status === 'rejected';
  const stop = open && rule && rule.gate !== 'ok' ? rule.gate : '';

  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{t.kycT}</h1>} />
      {status === null && failed ? <LoadFailed onRetry={refresh} /> : status === null ? (
        <section className="card" aria-busy="true"><p className="muted small">…</p></section>
      ) : (
        <>
          <section className={`card kyc ${view.cls}`} aria-live="polite">
            <div className="kyc-ic"><Icon name={view.icon} size={28} /></div>
            <h2 className="card-t">{view.title}</h2>
            <p className="muted small">{stop === 'no_tries' ? t.kycNoTries : stop ? t.kycJoinFirst : view.body}</p>
            {status === 'rejected' && !stop && rule && rule.left < 3 ? <p className="small">{rule.left === 1 ? t.kycLeft1 : fill(t.kycLeft, { n: rule.left })}</p> : null}
            {open && !stop ? (
              <ul className="kyc-steps">{t.kycSteps.map((s) => <li key={s}><Icon name="check" size={16} />{s}</li>)}</ul>
            ) : null}
            {stop ? <button type="button" className="btn btn-pri" onClick={() => (stop === 'no_tries' ? nav.go('help') : nav.go('chamas'))}>{stop === 'no_tries' ? t.kycHelp : t.kycGoChamas}</button> : null}
            {view.btn && !stop ? <button type="button" className="btn btn-pri" disabled={busy} onClick={start}>{view.btn}</button> : null}
            {status === 'pending' || status === 'in_review' ? (
              <button type="button" className="link" onClick={() => void refresh()}>{t.kycRefresh}</button>
            ) : null}
          </section>
          <p className="muted small note">{t.kycPrivacy}</p>
          {backend.kycIsTest?.() ? <p className="muted small note">{t.kycTest}</p> : null}
        </>
      )}
    </main>
  );
}
