import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { Field } from '../../components/Field';
import { Sheet } from '../../components/Sheet';
import { answer, newKey, parseDestination, type CycleStatus, type Destination, type Due } from '../../data/money';
import type { Approval, Frequency, MemberRole, MyChama, RosterMember } from '../../data/types';
import { cleanAmount, fromMinor, groupAmount, toMinorExact } from '../../lib/amount';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';

const METHODS = ['mpesa', 'bank', 'cash', 'card', 'other'] as const;
const FREQS: Frequency[] = ['weekly', 'fortnightly', 'monthly'];
const APPROVALS: Approval[] = ['auto', 'one', 'two'];
const left = (d: Due) => Math.max(0, d.owed - d.paid);

/** A date n working days (Monday to Friday) after the given yyyy-mm-dd date. */
export function workingDaysAfter(day: string, n: number): Date {
  const d = new Date(`${day}T12:00:00`);
  let left = n;
  while (left > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) left--; }
  return d;
}

/** Treasurer or chair records a payment they saw arrive. Never more than what's left to pay. */
export function RecordSheet({ open, onClose, cycle, currency, onDone, initial }: {
  open: boolean; onClose: () => void; cycle: CycleStatus; currency: string; onDone: () => void; initial?: string;
}) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const owing = cycle.dues.filter((d) => left(d) > 0);
  const [who, setWho] = useState('');
  const [amt, setAmt] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]>('mpesa');
  const [ref, setRef] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newKey);

  useEffect(() => {
    if (!open) return;
    const first = owing.find((d) => d.userId === initial) ?? owing[0];
    setWho(first?.userId ?? ''); setAmt(first ? fromMinor(left(first)) : ''); setRef(''); setErr(''); setKey(newKey());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sel = cycle.dues.find((d) => d.userId === who);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!sel) return;
    const minor = toMinorExact(amt);
    if (!minor || minor <= 0) return setErr(t.rcErr.bad_amount);
    if (minor > left(sel)) return setErr(fill(t.rcErr.over_amount, { a: m.own(left(sel), currency) }));
    if (ref.trim().length < 4) return setErr(t.rcErr.bad_reference);
    setBusy(true);
    const r = await answer(backend, 'record_contribution', { p_cycle: cycle.id, p_member: who, p_amount_minor: minor, p_method: method, p_reference: ref, p_idempotency_key: key });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'recorded' || r.value === 'duplicate') { toast(t.rcDone); onDone(); onClose(); return; }
    const msg = (t.rcErr as Record<string, string>)[r.value];
    setErr(msg ? fill(msg, { a: m.own(left(sel), currency) }) : t.eSave);
  }

  return (
    <Sheet open={open} onClose={onClose} title={t.rcT}>
      {owing.length === 0 ? <p className="muted">{t.rcAllPaid}</p> : (
        <form onSubmit={save} noValidate>
          <div className="lbl2">{t.rcWho}</div>
          <div className="chips" role="group" aria-label={t.rcWho}>
            {owing.map((d) => (
              <button type="button" key={d.userId} aria-pressed={who === d.userId}
                onClick={() => { setWho(d.userId); setAmt(fromMinor(left(d))); setErr(''); }}>{d.firstName}</button>
            ))}
          </div>
          {sel ? <p className="muted small chip-note">{fill(t.rcLeft, { a: m.own(left(sel), currency) })}</p> : null}
          <Field label={t.rcAmt} value={groupAmount(amt)} inputMode="decimal" autoComplete="off" adornment={<b className="cursym">{currency}</b>}
            onChange={(e) => { setAmt(cleanAmount(e.target.value)); setErr(''); }} />
          <div className="lbl2">{t.rcMethod}</div>
          <div className="chips" role="group" aria-label={t.rcMethod}>
            {METHODS.map((x) => <button type="button" key={x} aria-pressed={method === x} onClick={() => setMethod(x)}>{t.methods[x]}</button>)}
          </div>
          <Field label={t.rcRef} hint={t.rcRefHint} value={ref} maxLength={40} autoComplete="off" autoCapitalize="characters"
            onChange={(e) => { setRef(e.target.value.toUpperCase()); setErr(''); }} />
          <p className="muted small">{t.rcNote}</p>
          {err ? <p className="err" role="alert">{err}</p> : null}
          <button type="submit" className="btn btn-pri" disabled={busy}>{t.rcSave}</button>
        </form>
      )}
    </Sheet>
  );
}

/** Open the next turn: pick the date everyone pays by. */
export function StartSheet({ open, onClose, chama, firstOfRound, recipient, pot, count, each, onDone }: {
  open: boolean; onClose: () => void; chama: MyChama; firstOfRound: boolean; recipient: string; pot: number; count: number; each: number; onDone: () => void;
}) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const step = chama.frequency === 'weekly' ? 7 : chama.frequency === 'fortnightly' ? 14 : 30;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const plus = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const [due, setDue] = useState(plus(step));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setDue(plus(step)); setErr(''); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);

  async function go(e: FormEvent) {
    e.preventDefault();
    if (!due || due < plus(1)) return setErr(t.stErr.due_in_past);
    setBusy(true);
    const r = await answer(backend, 'start_cycle', { p_chama: chama.id, p_due: new Date(`${due}T18:00:00`).toISOString() });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'opened') { toast(t.stDone); onDone(); onClose(); return; }
    setErr((t.stErr as Record<string, string>)[r.value] ?? t.eSave);
  }
  return (
    <Sheet open={open} onClose={onClose} title={t.stT}>
      <form onSubmit={go} noValidate>
        <p className="muted small">{firstOfRound
          ? fill(t.stFirstS, { n: count, a: m.own(each, chama.currency), b: m.own(pot, chama.currency) })
          : fill(t.stS, { a: m.own(each, chama.currency), n: recipient, b: m.own(pot, chama.currency) })}</p>
        <Field label={t.stDue} type="date" value={due} min={plus(1)} onChange={(e) => { setDue(e.target.value); setErr(''); }} />
        {due ? <p className="muted small">{fill(t.stPayoutHint, { d: workingDaysAfter(due, 3).toLocaleDateString(m.locale, { weekday: 'short', day: 'numeric', month: 'short' }) })}</p> : null}
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.stBtn}</button>
      </form>
    </Sheet>
  );
}

/** Official sends an approved payout: shows exactly where, then records the transfer reference. */
export function SendSheet({ open, onClose, payoutId, amount, currency, recipient, onDone }: {
  open: boolean; onClose: () => void; payoutId: string; amount: number; currency: string; recipient: string; onDone: () => void;
}) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const [dest, setDest] = useState<Destination | null | undefined>(undefined);
  const [ref, setRef] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setRef(''); setErr(''); setDest(undefined);
    void backend.rpc('payout_destination', { p_payout: payoutId }).then((r) => setDest(r.ok ? parseDestination(r.value) : null));
  }, [open, backend, payoutId]);

  async function sent(e: FormEvent) {
    e.preventDefault();
    if (ref.trim().length < 4) return setErr(t.eRef);
    setBusy(true);
    const r = await backend.rpc('mark_payout_sent', { p_payout: payoutId, p_reference: ref.trim().toUpperCase() });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    toast(fill(t.poSent, { n: recipient })); onDone(); onClose();
  }
  const num = dest?.kind === 'mpesa' ? `+${dest.number.replace(/^(\d{3})(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4')}` : dest?.number;
  return (
    <Sheet open={open} onClose={onClose} title={fill(t.poSendT, { a: m.own(amount, currency), n: recipient })}>
      <form onSubmit={sent} noValidate>
        <div className="lbl2">{t.poTo}</div>
        {dest === undefined ? <p className="muted small">…</p> : dest === null ? <p className="err">{fill(t.poNoDest, { n: recipient })}</p> : (
          <div className="card dest">
            <b>{dest.holder}</b>
            <div className="disp dest-n">{num}</div>
            <div className="muted small">{dest.kind === 'mpesa' ? 'M-Pesa' : dest.bank}</div>
          </div>
        )}
        <Field label={t.poRef} value={ref} maxLength={40} autoComplete="off" autoCapitalize="characters" onChange={(e) => { setRef(e.target.value.toUpperCase()); setErr(''); }} />
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy || !dest}>{t.poSend}</button>
      </form>
    </Sheet>
  );
}

/** A yes/no question in a sheet. */
export function ConfirmSheet({ open, onClose, title, text, yes, onYes, danger }: {
  open: boolean; onClose: () => void; title: string; text: string; yes: string; onYes: () => Promise<void> | void; danger?: boolean;
}) {
  const { t } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <p className="muted">{text}</p>
      <div className="two">
        <button type="button" className="btn btn-sec" onClick={onClose}>{t.close}</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-pri'}`} disabled={busy}
          onClick={async () => { setBusy(true); await onYes(); setBusy(false); }}>{yes}</button>
      </div>
    </Sheet>
  );
}

/** Edit the rules (treasurer or chair). The contribution change applies from the next rotation. */
export function RulesSheet({ open, onClose, chama, penalty, onDone, roundRunning }: {
  open: boolean; onClose: () => void; chama: MyChama; penalty: number; onDone: () => void; roundRunning: boolean;
}) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const [name, setName] = useState(chama.name);
  const [amt, setAmt] = useState(fromMinor(chama.contribution));
  const [freq, setFreq] = useState<Frequency>(chama.frequency);
  const [pen, setPen] = useState(penalty ? fromMinor(penalty) : '');
  const [appr, setAppr] = useState<Approval>(chama.approval);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(chama.name); setAmt(fromMinor(chama.contribution)); setFreq(chama.frequency); setPen(penalty ? fromMinor(penalty) : ''); setAppr(chama.approval); setErr('');
  }, [open, chama, penalty]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setErr(t.eRlName);
    const c = toMinorExact(amt);
    if (!c || c <= 0) return setErr(t.eRlAmt);
    const p = pen ? toMinorExact(pen) : 0;
    if (p === null) return setErr(t.eRlAmt);
    setBusy(true);
    const r = await answer(backend, 'update_rules', { p_chama: chama.id, p_name: name.trim(), p_contribution_minor: c, p_frequency: freq, p_penalty_minor: p, p_approval: appr });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'updated') { toast(t.rlSaved); onDone(); onClose(); return; }
    if (r.value === 'no_change') { toast(t.rlNoChange); onClose(); return; }
    setErr(r.value === 'needs_two_officials' ? t.eRlTwo : r.value === 'bad_name' ? t.eRlName : r.value === 'bad_amount' ? t.eRlAmt : t.eSave);
  }
  const amtChanged = toMinorExact(amt) !== chama.contribution;
  return (
    <Sheet open={open} onClose={onClose} title={t.rlEdit}>
      <form onSubmit={save} noValidate>
        <Field label={t.rlName} value={name} maxLength={40} onChange={(e) => { setName(e.target.value); setErr(''); }} />
        <Field label={t.rlContrib} value={groupAmount(amt)} inputMode="decimal" autoComplete="off" adornment={<b className="cursym">{chama.currency}</b>}
          onChange={(e) => { setAmt(cleanAmount(e.target.value)); setErr(''); }} />
        {roundRunning && amtChanged ? <p className="muted small chip-note">{fill(t.rlNextRound, { a: m.own(chama.contribution, chama.currency) })}</p> : null}
        <div className="lbl2">{t.rlFreq}</div>
        <div className="chips" role="group" aria-label={t.rlFreq}>
          {FREQS.map((f, i) => <button type="button" key={f} aria-pressed={freq === f} onClick={() => setFreq(f)}>{t.freqs[i]}</button>)}
        </div>
        <Field label={<>{t.rlPen} <span className="opt">{t.optional}</span></>} value={groupAmount(pen)} inputMode="decimal" autoComplete="off"
          adornment={<b className="cursym">{chama.currency}</b>} onChange={(e) => setPen(cleanAmount(e.target.value))} />
        <div className="lbl2">{t.rlAppr}</div>
        <div className="chips" role="group" aria-label={t.rlAppr}>
          {APPROVALS.map((a, i) => <button type="button" key={a} aria-pressed={appr === a} onClick={() => { setAppr(a); setErr(''); }}>{t.apprs[i]}</button>)}
        </div>
        <p className="muted small chip-note">{t.crApprS}</p>
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.rlSave}</button>
      </form>
    </Sheet>
  );
}

/** Give a member a role. */
export function RoleSheet({ open, onClose, chamaId, member, onDone }: {
  open: boolean; onClose: () => void; chamaId: string; member: RosterMember | null; onDone: () => void;
}) {
  const { t, backend, toast } = useApp();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setErr(''); }, [open]);
  if (!member) return null;
  async function set(role: MemberRole) {
    if (!member) return;
    setBusy(true);
    const r = await answer(backend, 'set_role', { p_chama: chamaId, p_user: member.userId, p_role: role });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'updated') { toast(fill(t.rsDone, { n: member.firstName })); onDone(); onClose(); return; }
    if (r.value === 'no_change') { onClose(); return; }
    setErr(r.value === 'needs_treasurer' ? t.rsNeedsT : r.value === 'policy_needs_two' ? t.rsPolicy : r.value === 'not_active' ? t.rsNotActive : t.eSave);
  }
  const opts: MemberRole[] = ['treasurer', 'chair', 'member'];
  return (
    <Sheet open={open} onClose={onClose} title={fill(t.rsT, { n: `${member.firstName} ${member.lastName}`.trim() })}>
      <div className="stack-btns">
        {opts.filter((r) => r !== member.role).map((r) => (
          <button type="button" key={r} className="btn btn-sec" disabled={busy} onClick={() => void set(r)}>{t.rsMake[r]}</button>
        ))}
      </div>
      <p className="muted small">{fill(t.rsTreasS, { n: member.firstName })}</p>
      <p className="muted small">{t.rsChairS}</p>
      {err ? <p className="err" role="alert">{err}</p> : null}
    </Sheet>
  );
}

/** Short note, e.g. how a money alert was resolved. */
export function NoteSheet({ open, onClose, title, label, onSave, yes, text, min = 3 }: {
  open: boolean; onClose: () => void; title: string; label: string; onSave: (note: string) => Promise<boolean>; yes?: string; text?: string; min?: number;
}) {
  const { t } = useApp();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setNote(''); setErr(''); } }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <form noValidate onSubmit={async (e) => {
        e.preventDefault();
        if (note.trim().length < min) return setErr(t.eNote);
        setBusy(true); const ok = await onSave(note.trim()); setBusy(false);
        if (ok) onClose(); else setErr(t.eSave);
      }}>
        {text ? <p className="muted small">{text}</p> : null}
        <Field label={label} value={note} maxLength={200} onChange={(e) => { setNote(e.target.value); setErr(''); }} />
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy}>{yes ?? t.trResolve}</button>
      </form>
    </Sheet>
  );
}
