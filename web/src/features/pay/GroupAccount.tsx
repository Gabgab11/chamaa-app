import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { Field } from '../../components/Field';
import { Sheet } from '../../components/Sheet';
import { parseSettlement, type Settlement } from '../../data/money';
import type { MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';

/** Where the chama's M-Pesa and card payments go: the group's own account. Treasurer or chair sets it. */
export function GroupAccount({ chama, official }: { chama: MyChama; official: boolean }) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const [acc, setAcc] = useState<Settlement | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    const r = await backend.rpc('chama_settlement', { p_chama: chama.id });
    if (r.ok) setAcc(parseSettlement(r.value));   // on a bad connection say nothing rather than "no account set"
  }, [backend, chama.id]);
  useEffect(() => { void load(); }, [load]);
  if (acc === undefined || chama.currency !== 'KES') return null;
  const onHold = acc && acc.activeFrom > Date.now();
  const when = (ms: number) => new Date(ms).toLocaleString(m.locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <>
      <div className="sec"><span>{t.gaT}</span>{official && acc ? <button type="button" className="link inline" onClick={() => setOpen(true)}>{t.gaChange}</button> : null}</div>
      <section className="card">
        {acc ? (
          <div className="mrow">
            <div className="grow"><b>{acc.bank} {acc.masked}</b><div className="muted small">{acc.name || chama.name}{onHold ? ` · ${fill(t.gaHold, { d: when(acc.activeFrom) })}` : ` · ${t.gaReady}`}</div></div>
            <span className={`pill ${onHold ? 'pend' : 'ok'}`}>{onHold ? t.waiting : '✓'}</span>
          </div>
        ) : (
          <>
            <p className="muted small">{official ? t.gaNoneOfficial : t.gaNone}</p>
            {official ? <button type="button" className="btn btn-pri sm" onClick={() => setOpen(true)}>{t.gaAdd}</button> : null}
          </>
        )}
        <p className="muted small">{t.gaWhy}</p>
      </section>
      {official ? <GroupAccountSheet open={open} onClose={() => setOpen(false)} chama={chama} onDone={(msg) => { toast(msg); void load(); }} /> : null}
    </>
  );
}

function GroupAccountSheet({ open, onClose, chama, onDone }: { open: boolean; onClose: () => void; chama: MyChama; onDone: (msg: string) => void }) {
  const { t, backend } = useApp();
  const [banks, setBanks] = useState<{ code: string; name: string; type: string }[] | null>(null);
  const [q, setQ] = useState('');
  const [code, setCode] = useState('');
  const [num, setNum] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr(''); setNum(''); setCode(''); setQ('');
    if (banks) return;
    void backend.api('/api/pay/banks').then((r) => {
      const list = r.ok && Array.isArray(r.value.body.banks) ? (r.value.body.banks as { code: string; name: string; type: string }[]) : [];
      setBanks(list);
      if (!list.length) setErr(r.ok ? t.eSave : r.error === 'not_ready' ? t.pyNotReady : t.eNet);
    });
  }, [open, backend, banks, t.eNet, t.eSave, t.pyNotReady]);
  const shown = useMemo(() => (banks ?? []).filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40), [banks, q]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!code) return setErr(t.gaPick);
    if (num.replace(/[\s-]/g, '').length < 5) return setErr(t.paErr.bad_number);
    setBusy(true);
    const r = await backend.api('/api/pay/account', { chama: chama.id, bank_code: code, account_number: num });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    const b = r.value.body;
    if (r.value.status === 200) { onDone(b.result === 'saved_on_hold' ? t.gaSavedHold : t.gaSaved); onClose(); return; }
    const code2 = String(b.error || '');
    setErr(code2 === 'account_rejected' ? fill(t.gaRejected, { m: String(b.message || '') }) : (t.gaErr as Record<string, string>)[code2] ?? t.eSave);
  }
  return (
    <Sheet open={open} onClose={onClose} title={t.gaAdd}>
      <form onSubmit={save} noValidate>
        <p className="muted small">{t.gaSheetS}</p>
        <Field label={t.gaBank} value={q} onChange={(e) => { setQ(e.target.value); setCode(''); }} placeholder={t.gaSearch} autoComplete="off" />
        <div className="bank-list" role="listbox" aria-label={t.gaBank}>
          {banks === null ? <p className="muted small">…</p> : shown.map((b) => (
            <button type="button" role="option" aria-selected={code === b.code} key={b.code} className={code === b.code ? 'on' : ''}
              onClick={() => { setCode(b.code); setQ(b.name); setErr(''); }}>{b.name}</button>
          ))}
        </div>
        <Field label={t.paAcct} value={num} maxLength={34} inputMode="numeric" autoComplete="off" onChange={(e) => { setNum(e.target.value); setErr(''); }} />
        <p className="muted small">{t.gaNameNote}</p>
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy}>{busy ? '…' : t.gaSave}</button>
      </form>
    </Sheet>
  );
}
