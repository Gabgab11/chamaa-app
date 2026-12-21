import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import { Field } from '../../components/Field';
import { Sheet } from '../../components/Sheet';
import { answer, parseGoalLines, parseGoals, type GoalItem, type GoalLine } from '../../data/money';
import { cleanAmount, groupAmount, toMinorExact } from '../../lib/amount';
import { country, isKnownCountry } from '../../lib/countries';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';

/** My personal goals and the group goals of my chamas. */
export function useGoals() {
  const { backend, user } = useApp();
  const [list, setList] = useState<GoalItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    if (!user) return;
    const r = await backend.rpc('my_goals');
    if (r.ok) { setList(parseGoals(r.value)); setFailed(false); } else { setFailed(true); }
  }, [backend, user]);
  useEffect(() => { void reload(); }, [reload]);
  return { list, failed, reload };
}

export function GoalRow({ g, onOpen }: { g: GoalItem; onOpen: (g: GoalItem) => void }) {
  const { t } = useApp();
  const m = useMoney();
  const pct = g.target ? Math.min(100, (g.saved / g.target) * 100) : 0;
  const date = new Date(`${g.date}T00:00:00`).toLocaleDateString(m.locale, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <button type="button" className={`goal gl ${g.kind}`} onClick={() => onOpen(g)}>
      <div className="goal-h"><b>{g.name}</b><span className="disp pct">{pct >= 100 ? t.glReached : `${Math.floor(pct)}%`}</span></div>
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
      <div className="small">{fill(t.glSaved, { a: m.own(g.saved, g.currency), b: m.own(g.target, g.currency) })} · {fill(t.glBy, { d: date })}</div>
      {g.kind === 'group' ? (
        <div className="small gl-sub">{g.chamaName}{g.mine ? ` · ${fill(t.glMineShare, { a: m.own(g.mine, g.currency) })}` : ''}{g.pending ? ` · ${fill(t.glPending, { a: m.own(g.pending, g.currency) })}` : ''}</div>
      ) : null}
    </button>
  );
}

/** New personal goal, or (with chamaId) a new group goal for that chama. */
export function NewGoalSheet({ open, onClose, currency, chamaId, onDone }: { open: boolean; onClose: () => void; currency: string; chamaId?: string; onDone: () => void }) {
  const { t, backend, toast } = useApp();
  const [name, setName] = useState('');
  const [amt, setAmt] = useState('');
  const [date, setDate] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => { if (open) { setName(''); setAmt(''); setDate(''); setErr(''); } }, [open]);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setErr(t.glErr.bad_name);
    const v = toMinorExact(amt);
    if (!v || v <= 0) return setErr(t.glErr.bad_amount);
    if (!date || date < today) return setErr(t.glErr.bad_date);
    setBusy(true);
    const r = chamaId
      ? await answer(backend, 'create_chama_goal', { p_chama: chamaId, p_name: name.trim(), p_target_minor: v, p_date: date })
      : await answer(backend, 'create_goal', { p_name: name.trim(), p_currency: currency, p_target_minor: v, p_date: date });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'created') { toast(t.glCreated); onDone(); onClose(); return; }
    setErr((t.glErr as Record<string, string>)[r.value] ?? t.eSave);
  }
  return (
    <Sheet open={open} onClose={onClose} title={chamaId ? t.glGroupNew : t.glNew}>
      <form onSubmit={save} noValidate>
        {chamaId ? <p className="muted small">{t.glGroupS}</p> : null}
        <Field label={t.glName} value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setErr(''); }} />
        <Field label={t.glTarget} value={groupAmount(amt)} inputMode="decimal" autoComplete="off" adornment={<b className="cursym">{currency}</b>}
          onChange={(e) => { setAmt(cleanAmount(e.target.value)); setErr(''); }} />
        <Field label={t.glDate} type="date" value={date} min={today} onChange={(e) => { setDate(e.target.value); setErr(''); }} />
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.glCreate}</button>
      </form>
    </Sheet>
  );
}

/** One goal: add or take out money (personal), or add a payment / confirm payments (group). */
export function GoalSheet({ goal, onClose, official, onDone }: { goal: GoalItem | null; onClose: () => void; official: boolean; onDone: () => void }) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const [amt, setAmt] = useState('');
  const [ref, setRef] = useState('');
  const [mode, setMode] = useState<'add' | 'take'>('add');
  const [lines, setLines] = useState<GoalLine[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!goal) return;
    const r = await backend.rpc('goal_lines', { p_goal: goal.id });
    setLines(r.ok ? parseGoalLines(r.value) : []);
  }, [backend, goal]);
  useEffect(() => { setAmt(''); setRef(''); setErr(''); setMode('add'); void load(); }, [load]);
  if (!goal) return null;
  const g = goal;
  const personal = g.kind === 'personal';

  async function save(e: FormEvent) {
    e.preventDefault();
    const v = toMinorExact(amt);
    if (!v || v <= 0) return setErr(t.glErr.bad_amount);
    if (!personal && ref.trim().length < 4) return setErr(t.glErr.bad_reference);
    setBusy(true);
    const r = personal
      ? await answer(backend, 'add_to_goal', { p_goal: g.id, p_amount_minor: mode === 'take' ? -v : v, p_note: ref.trim() || null })
      : await answer(backend, 'add_chama_goal_payment', { p_goal: g.id, p_member: null, p_amount_minor: v, p_reference: ref.trim() });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'added' || r.value === 'confirmed') { toast(t.glAdded); setAmt(''); setRef(''); onDone(); void load(); return; }
    if (r.value === 'pending') { toast(t.glPendingDone); setAmt(''); setRef(''); onDone(); void load(); return; }
    setErr((t.glErr as Record<string, string>)[r.value] ?? t.eSave);
  }
  async function decide(l: GoalLine, yes: boolean) {
    const r = await answer(backend, 'decide_chama_goal_payment', { p_entry: l.id, p_confirm: yes });
    toast(r.ok ? (r.value === 'confirmed' ? t.glConfirm + ' ✓' : r.value === 'rejected' ? t.glReject : t.eSave) : t.eSave);
    onDone(); void load();
  }
  async function finish() {
    const r = personal ? await answer(backend, 'archive_goal', { p_goal: g.id }) : await answer(backend, 'close_chama_goal', { p_goal: g.id });
    if (r.ok && (r.value === 'archived' || r.value === 'closed')) { toast(personal ? t.glArchived : t.glClosed); onDone(); onClose(); return; }
    toast(r.ok ? (t.glErr as Record<string, string>)[r.value] ?? t.eSave : t.eSave);
  }
  const when = (ms: number) => new Date(ms).toLocaleDateString(m.locale, { day: 'numeric', month: 'short' });
  return (
    <Sheet open onClose={onClose} title={g.name}>
      <p className="disp gl-big">{fill(t.glSaved, { a: m.own(g.saved, g.currency), b: m.own(g.target, g.currency) })}</p>
      {!personal && g.pending ? <p className="muted small">{fill(t.glPending, { a: m.own(g.pending, g.currency) })}</p> : null}
      {!g.closed ? (
        <form onSubmit={save} noValidate>
          {personal ? (
            <div className="chips" role="group">
              <button type="button" aria-pressed={mode === 'add'} onClick={() => setMode('add')}>{t.glAdd}</button>
              <button type="button" aria-pressed={mode === 'take'} onClick={() => setMode('take')}>{t.glTake}</button>
            </div>
          ) : <p className="muted small">{t.glPayS}</p>}
          <Field label={t.glAmt} value={groupAmount(amt)} inputMode="decimal" autoComplete="off" adornment={<b className="cursym">{g.currency}</b>}
            onChange={(e) => { setAmt(cleanAmount(e.target.value)); setErr(''); }} />
          <Field label={personal ? <>{t.glNote} <span className="opt">{t.optional}</span></> : t.rcRef} value={ref} maxLength={personal ? 80 : 40}
            onChange={(e) => { setRef(personal ? e.target.value : e.target.value.toUpperCase()); setErr(''); }} />
          {err ? <p className="err" role="alert">{err}</p> : null}
          <button type="submit" className="btn btn-pri" disabled={busy}>{personal ? (mode === 'take' ? t.glTake : t.glAdd) : t.glPay}</button>
        </form>
      ) : null}
      {lines.length ? (
        <>
          <div className="lbl2">{t.glLines}</div>
          <div className="list">
            {lines.map((l) => (
              <div className={`mrow ${l.status === 'rejected' ? 'gone' : ''}`} key={l.id}>
                <div className="grow"><b>{l.amount < 0 ? '−' : ''}{m.own(Math.abs(l.amount), g.currency)}</b>{l.firstName ? ` · ${l.firstName}` : ''}
                  <div className="muted small">{[l.reference, when(l.at)].filter(Boolean).join(' · ')}</div></div>
                {l.canDecide ? (
                  <div className="req-btns">
                    <button type="button" className="btn-sm pri" onClick={() => void decide(l, true)}>{t.glConfirm}</button>
                    <button type="button" className="btn-sm sec" onClick={() => void decide(l, false)}>{t.glReject}</button>
                  </div>
                ) : l.status === 'pending' ? <span className="pill pend">{t.waiting}</span> : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
      {(personal || official) && !g.closed ? <button type="button" className="link center-link" onClick={() => void finish()}>{personal ? t.glArchive : t.glClose}</button> : null}
    </Sheet>
  );
}

/** The Goals tab. */
export function GoalsScreen() {
  const { t, displayCurrency, user } = useApp();
  const { list, failed, reload } = useGoals();
  // a personal goal is kept in the member's home currency (the country they signed up in)
  const homeCur = isKnownCountry(user?.country) ? country(user!.country)[3] : displayCurrency;
  const [open, setOpen] = useState<GoalItem | null>(null);
  const nav = useNav();
  const [creating, setCreating] = useState(nav.param === 'new');
  const mine = (list ?? []).filter((g) => g.kind === 'personal');
  const group = (list ?? []).filter((g) => g.kind === 'group');
  return (
    <main className="screen has-nav">
      <TopBar back={false} title={<h1 className="topbar-h">{t.nav[2]}</h1>} />
      <div className="sec"><span>{t.glMine}</span><button type="button" className="link inline" onClick={() => setCreating(true)}>+ {t.glNew}</button></div>
      {list === null && failed ? <LoadFailed onRetry={reload} /> : list === null ? <section className="card" aria-busy="true"><p className="muted small">…</p></section>
        : mine.length === 0 ? (
          <button type="button" className="goal empty" onClick={() => setCreating(true)}><b>{t.noGoalT}</b><span className="small">{t.glNone}</span></button>
        ) : mine.map((g) => <GoalRow key={g.id} g={g} onOpen={setOpen} />)}
      <p className="muted small note">{t.glPrivate}</p>
      {group.length ? (
        <>
          <div className="sec"><span>{t.glGroup}</span></div>
          {group.map((g) => <GoalRow key={g.id} g={g} onOpen={setOpen} />)}
        </>
      ) : null}
      {failed && list ? <p className="muted small">{t.eNet}</p> : null}
      <NewGoalSheet open={creating} onClose={() => setCreating(false)} currency={homeCur} onDone={() => void reload()} />
      <GoalSheet goal={open ? list?.find((g) => g.id === open.id) ?? open : null} onClose={() => setOpen(null)} official={false} onDone={() => void reload()} />
    </main>
  );
}
