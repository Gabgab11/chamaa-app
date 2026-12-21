import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Field } from '../../components/Field';
import { TopBar } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import { answer, parseAccounts, type PayoutAccount } from '../../data/money';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { useKyc } from '../kyc/useKyc';

/** Where payouts go: M-Pesa or a bank account in the member's own verified name. */
export function PayoutAccounts() {
  const { t, backend, user, toast } = useApp();
  const nav = useNav();
  const kyc = useKyc();
  const m = useMoney();
  const [list, setList] = useState<PayoutAccount[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<'mpesa' | 'bank'>(user?.country === 'KE' ? 'mpesa' : 'bank');
  const [holder, setHolder] = useState('');
  const [num, setNum] = useState('');
  const [bank, setBank] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const full = user ? `${user.firstName} ${user.lastName}`.trim() : '';

  const load = useCallback(async () => {
    const r = await backend.rpc('my_payout_accounts');
    if (r.ok) setList(parseAccounts(r.value));
    setFailed(!r.ok);
  }, [backend]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (adding) { setHolder(full); setNum(''); setBank(''); setErr(''); } }, [adding, full]);

  const when = (ms: number) => new Date(ms).toLocaleString(m.locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!num.trim()) return setErr(t.paErr.bad_number);
    if (kind === 'bank' && bank.trim().length < 2) return setErr(t.paErr.bad_bank);
    setBusy(true);
    const r = await answer(backend, 'add_payout_account', { p_kind: kind, p_country: user?.country ?? 'KE', p_holder: holder, p_number: num, p_bank: kind === 'bank' ? bank.trim() : null });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'added') {
      toast(fill(t.paAdded, { d: when(Date.now() + 48 * 3600e3) }));
      setAdding(false); void load(); return;
    }
    setErr((t.paErr as Record<string, string>)[r.value] ?? t.eSave);
  }

  async function use(a: PayoutAccount) {
    const r = await answer(backend, 'set_default_payout_account', { p_account: a.id });
    toast(r.ok && r.value === 'updated' ? fill(t.paUsed, { n: a.masked }) : t.eSave);
    void load();
  }

  const verified = kyc.status === 'verified';
  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{t.paT}</h1>} />
      <p className="muted small lead">{t.paS}</p>
      {kyc.status !== null && !verified ? (
        <section className="card">
          <p className="muted small">{t.paErr.verify_identity_first}</p>
          <button type="button" className="btn btn-pri sm" onClick={() => nav.go('verify')}>{t.kycStart}</button>
        </section>
      ) : null}
      {list === null && failed ? <LoadFailed onRetry={load} /> : null}
      {list && list.length > 0 ? (
        <section className="card list">
          {list.map((a) => (
            <div className="mrow" key={a.id}>
              <div className="grow"><b>{a.masked}</b><div className="muted small">{a.holder} · {a.availableAt > Date.now() ? fill(t.paHold, { d: when(a.availableAt) }) : t.paReady}</div></div>
              {a.isDefault ? <span className="pill ok">{t.paDefault}</span> : <button type="button" className="btn-sm sec" onClick={() => void use(a)}>{t.paUse}</button>}
            </div>
          ))}
        </section>
      ) : list ? <section className="card"><p className="muted small">{t.paNone}</p></section> : null}

      {verified && !adding ? <button type="button" className="btn btn-pri" onClick={() => setAdding(true)}>{t.paAdd}</button> : null}
      {verified && adding ? (
        <form className="card" onSubmit={add} noValidate>
          <h2 className="card-t">{t.paAdd}</h2>
          <div className="chips" role="group">
            {(['mpesa', 'bank'] as const).map((k) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => { setKind(k); setErr(''); }}>{t.paKind[k]}</button>)}
          </div>
          <Field label={t.paHolder} hint={fill(t.paHolderHint, { n: full })} value={holder} maxLength={80} onChange={(e) => { setHolder(e.target.value); setErr(''); }} />
          {kind === 'bank' ? <Field label={t.paBank} value={bank} maxLength={60} onChange={(e) => { setBank(e.target.value); setErr(''); }} /> : null}
          <Field label={kind === 'mpesa' ? t.paNumber : t.paAcct} value={num} maxLength={40} inputMode={kind === 'mpesa' ? 'tel' : 'text'} autoComplete="off"
            placeholder={kind === 'mpesa' ? '07XX XXX XXX' : ''} onChange={(e) => { setNum(e.target.value); setErr(''); }} />
          {err ? <p className="err" role="alert">{err}</p> : null}
          <div className="two">
            <button type="button" className="btn btn-sec" onClick={() => setAdding(false)}>{t.close}</button>
            <button type="submit" className="btn btn-pri" disabled={busy}>{t.paSave}</button>
          </div>
        </form>
      ) : null}
      <p className="muted small note">{t.paWhy}</p>
    </main>
  );
}
