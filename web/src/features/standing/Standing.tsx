import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { Field } from '../../components/Field';
import { Sheet } from '../../components/Sheet';
import {
  answer, badgeFor, parsePenalties, parseStanding, parseStreaks,
  type Penalty, type Standing, type Streak,
} from '../../data/money';
import type { MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { initialsOf } from '../chamas/useMyChamas';
import { ConfirmSheet, NoteSheet } from '../money/MoneySheets';

const METHODS = ['mpesa', 'bank', 'cash', 'card', 'other'] as const;

/** Streaks, standing and penalties for one chama, reloaded together. */
export function useStanding(chamaId: string | null, enabled: boolean) {
  const { backend } = useApp();
  const [rows, setRows] = useState<Standing[]>([]);
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const reload = useCallback(async () => {
    if (!chamaId || !enabled) return;
    const [s, p] = await Promise.all([backend.rpc('chama_standing', { p_chama: chamaId }), backend.rpc('chama_penalties', { p_chama: chamaId })]);
    if (s.ok) setRows(parseStanding(s.value));
    if (p.ok) setPenalties(parsePenalties(p.value));
  }, [backend, chamaId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { rows, penalties, reload };
}

/** A small badge with the streak count, e.g. "Steady · 4". */
export function StreakBadge({ streak, best }: { streak: number; best: number }) {
  const { t } = useApp();
  const b = badgeFor(best);
  if (!b.key && streak === 0) return null;
  return (
    <span className={`pill streak ${streak ? 'on' : ''}`} title={fill(t.stkBest, { n: best })}>
      <span aria-hidden="true">{streak >= 3 ? '★' : '●'}</span> {b.key ? t.badges[b.key] : ''}{b.key && streak ? ' · ' : ''}{streak || ''}
    </span>
  );
}

/** Home: my streak in each chama, with the next badge to earn. */
export function StreaksCard() {
  const { t, backend, user } = useApp();
  const [list, setList] = useState<Streak[] | null>(null);
  useEffect(() => {
    if (!user) return;
    void backend.rpc('my_streaks').then((r) => setList(r.ok ? parseStreaks(r.value) : []));
  }, [backend, user]);
  if (!list || list.length === 0) return null;
  return (
    <>
      <div className="sec"><span>{t.stkHome}</span></div>
      <section className="card list streaks">
        {list.map((s) => {
          const b = badgeFor(s.best);
          return (
            <div className="mrow" key={s.chamaId}>
              <div className={`stk-num ${s.streak ? 'on' : ''}`} aria-hidden="true">{s.streak}</div>
              <div className="grow"><b>{s.chamaName}</b>
                <div className="muted small">{s.streak === 0 ? t.stkNone : s.streak === 1 ? t.stkOne : fill(t.stkTurns, { n: s.streak })}
                  {b.next ? ` · ${fill(t.badgeNext, { n: b.next[0] - s.streak, b: t.badges[b.next[1]] })}` : ''}</div></div>
              {b.key ? <span className="pill streak on">{t.badges[b.key]}</span> : null}
              {s.onNotice ? <span className="pill due-late">{t.sdNotice}</span> : null}
            </div>
          );
        })}
      </section>
    </>
  );
}

/** Chama page: everyone's streak and standing. Officials tap a member for reminders, turn changes and removal. */
export function StandingCard({ chama, rows, official, openCycle, owing, onChanged }: {
  chama: MyChama; rows: Standing[]; official: boolean; openCycle: string | null; owing: Set<string>; onChanged: () => void;
}) {
  const { t, user } = useApp();
  const m = useMoney();
  const [who, setWho] = useState<Standing | null>(null);
  if (!rows.length) return null;
  return (
    <>
      <div className="sec"><span>{t.sdT}</span></div>
      {official ? <p className="muted small hint-top">{t.sdHint}</p> : null}
      <section className="card list">
        {rows.map((r) => {
          const tap = official && r.userId !== user?.id;
          return (
            <div className={`mrow ${tap ? 'tap' : ''}`} key={r.userId} role={tap ? 'button' : undefined} tabIndex={tap ? 0 : undefined}
              onClick={tap ? () => setWho(r) : undefined} onKeyDown={tap ? (e) => { if (e.key === 'Enter') setWho(r); } : undefined}>
              <div className="av sm2" aria-hidden="true">{initialsOf(r.firstName)}</div>
              <div className="grow"><b>{r.firstName}</b>{r.userId === user?.id ? <span className="muted small"> ({t.you})</span> : null}
                <div className="muted small">{r.streak === 0 ? t.stkNone : r.streak === 1 ? t.stkOne : fill(t.stkTurns, { n: r.streak })}
                  {r.lates ? ` · ${fill(t.sdLates, { n: r.lates })}` : ''}
                  {r.unpaid ? ` · ${fill(t.sdOwes, { a: m.own(r.unpaid, chama.currency) })}` : ''}
                  {r.leaving ? ` · ${t.sdLeaving}` : ''}</div></div>
              <StreakBadge streak={r.streak} best={r.best} />
              {r.onNotice ? <span className="pill due-late">{t.sdNotice}</span> : null}
            </div>
          );
        })}
      </section>
      <MemberSheet chama={chama} member={who} onClose={() => setWho(null)} openCycle={openCycle} owes={!!who && owing.has(who.userId)} onChanged={onChanged} />
    </>
  );
}

function MemberSheet({ chama, member, onClose, openCycle, owes, onChanged }: {
  chama: MyChama; member: Standing | null; onClose: () => void; openCycle: string | null; owes: boolean; onChanged: () => void;
}) {
  const { t, backend, toast } = useApp();
  const [confirm, setConfirm] = useState<'move' | 'remove' | null>(null);
  const [busy, setBusy] = useState(false);
  if (!member) return null;
  const n = member.firstName;
  const err = (v: string) => t.sdErr[v] ?? t.eSave;

  async function remind() {
    if (!openCycle || !member) return;
    setBusy(true);
    const r = await answer(backend, 'remind_member', { p_cycle: openCycle, p_member: member.userId });
    setBusy(false);
    if (!r.ok) return toast(r.error === 'network' ? t.eNet : t.eSave);
    toast(r.value === 'sent' ? t.sdReminded : r.value === 'already_today' ? t.sdRemindedAlready : t.sdNothingDue);
  }
  return (
    <>
      <Sheet open={!confirm} onClose={onClose} title={n}>
        <div className="stack">
          {openCycle && owes ? <button type="button" className="btn btn-sec" disabled={busy} onClick={() => void remind()}>{t.sdRemind}</button> : null}
          <button type="button" className="btn btn-sec" onClick={() => setConfirm('move')}>{t.sdMove}</button>
          {member.leaving
            ? <button type="button" className="btn btn-sec" disabled={busy} onClick={async () => {
                setBusy(true); const r = await answer(backend, 'remove_after_round', { p_chama: chama.id, p_member: member.userId, p_remove: false }); setBusy(false);
                toast(r.ok ? t.sdKept : t.eSave); onChanged(); onClose();
              }}>{t.sdKeep}</button>
            : <button type="button" className="btn btn-danger" onClick={() => setConfirm('remove')}>{t.sdRemove}</button>}
        </div>
      </Sheet>
      <ConfirmSheet open={confirm === 'move'} onClose={() => setConfirm(null)} title={t.sdMove} yes={t.sdMove} text={fill(t.sdMoveQ, { n })}
        onYes={async () => {
          const r = await answer(backend, 'move_turn_to_end', { p_chama: chama.id, p_member: member.userId });
          if (!r.ok) { toast(r.error === 'network' ? t.eNet : t.eSave); return; }
          toast(r.value === 'moved' ? t.sdMoved : err(r.value)); setConfirm(null); onChanged(); onClose();
        }} />
      <ConfirmSheet open={confirm === 'remove'} onClose={() => setConfirm(null)} title={t.sdRemove} yes={t.sdRemove} danger text={fill(t.sdRemoveQ, { n })}
        onYes={async () => {
          const r = await answer(backend, 'remove_after_round', { p_chama: chama.id, p_member: member.userId, p_remove: true });
          if (!r.ok) { toast(r.error === 'network' ? t.eNet : t.eSave); return; }
          toast(r.value === 'removed' ? t.sdRemoved : r.value === 'after_round' ? t.sdAfter : err(r.value)); setConfirm(null); onChanged(); onClose();
        }} />
    </>
  );
}

/** The chama's late-payment rules, shown under the group rules. Officials can change them. */
export function LateRulesCard({ chama, rows, official, onChanged }: { chama: MyChama; rows: Standing[]; official: boolean; onChanged: () => void }) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const grace = rows[0]?.graceDays ?? 2;
  const limit = rows[0]?.lateLimit ?? 2;
  if (!rows.length) return null;
  return (
    <>
      <div className="sec"><span>{t.lrT}</span>{official ? <button type="button" className="link inline" onClick={() => setOpen(true)}>{t.lrEdit}</button> : null}</div>
      <section className="card rules">
        <div className="rl"><span className="muted small">{t.lrGrace}</span><b>{grace === 0 ? t.lrGrace0 : grace === 1 ? t.lrGraceV1 : fill(t.lrGraceV, { n: grace })}</b></div>
        <div className="rl"><span className="muted small">{t.lrLimit}</span><b>{limit === 0 ? t.lrLimit0 : fill(t.lrLimitV, { n: limit })}</b></div>
        <p className="muted small">{t.lrS}</p>
      </section>
      <LateRulesSheet open={open} onClose={() => setOpen(false)} chamaId={chama.id} grace={grace} limit={limit} onDone={onChanged} />
    </>
  );
}

function LateRulesSheet({ open, onClose, chamaId, grace, limit, onDone }: { open: boolean; onClose: () => void; chamaId: string; grace: number; limit: number; onDone: () => void }) {
  const { t, backend, toast } = useApp();
  const [g, setG] = useState(grace);
  const [l, setL] = useState(limit);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setG(grace); setL(limit); } }, [open, grace, limit]);
  return (
    <Sheet open={open} onClose={onClose} title={t.lrT}>
      <div className="lbl2">{t.lrGrace}</div>
      <div className="chips" role="group" aria-label={t.lrGrace}>
        {[0, 1, 2, 3, 5, 7].map((n) => <button type="button" key={n} className="chip" aria-pressed={g === n} onClick={() => setG(n)}>{n === 0 ? t.lrGrace0 : `${n}`}</button>)}
      </div>
      <div className="lbl2">{t.lrLimit}</div>
      <div className="chips" role="group" aria-label={t.lrLimit}>
        {[0, 2, 3, 4].map((n) => <button type="button" key={n} className="chip" aria-pressed={l === n} onClick={() => setL(n)}>{n === 0 ? t.lrLimit0 : `${n}`}</button>)}
      </div>
      <p className="muted small">{t.lrS}</p>
      <button type="button" className="btn btn-pri" disabled={busy} onClick={async () => {
        setBusy(true);
        const r = await answer(backend, 'set_late_rules', { p_chama: chamaId, p_grace: g, p_limit: l });
        setBusy(false);
        if (!r.ok) return toast(r.error === 'network' ? t.eNet : t.eSave);
        toast(t.lrSaved); onDone(); onClose();
      }}>{t.lrSave}</button>
    </Sheet>
  );
}

/** Late penalties: officials record payment or waive with a reason; members see their own. */
export function PenaltiesCard({ penalties, official, onChanged }: { penalties: Penalty[]; official: boolean; onChanged: () => void }) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const [pay, setPay] = useState<Penalty | null>(null);
  const [waive, setWaive] = useState<Penalty | null>(null);
  if (!penalties.length) return null;
  return (
    <>
      <div className="sec"><span>{t.pnT}</span></div>
      <section className="card list">
        {penalties.map((p) => (
          <div className="mrow" key={p.id}>
            <div className="grow"><b>{p.firstName}</b> · {m.own(p.amount, p.currency)}<div className="muted small">{fill(t.pnTurn, { n: p.turn })}</div></div>
            {official && p.status === 'unpaid' ? (
              <>
                <button type="button" className="btn-sm pri" onClick={() => setPay(p)}>{t.pnPaid}</button>
                <button type="button" className="btn-sm sec" onClick={() => setWaive(p)}>{t.pnWaive}</button>
              </>
            ) : <span className={`pill ${p.status === 'unpaid' ? 'due-late' : 'ok'}`}>{p.status === 'unpaid' ? t.pnUnpaid : p.status === 'paid' ? t.pnPaid : t.pnWaived}</span>}
          </div>
        ))}
      </section>
      <PenaltyPaySheet penalty={pay} onClose={() => setPay(null)} onDone={onChanged} />
      <NoteSheet open={!!waive} onClose={() => setWaive(null)} title={t.pnWaiveT} label={t.pnWaiveL} yes={t.pnWaive}
        onSave={async (note) => {
          if (!waive) return false;
          const r = await answer(backend, 'settle_penalty', { p_penalty: waive.id, p_action: 'waive', p_method: null, p_reference: null, p_note: note });
          if (!r.ok) return false;
          toast(r.value === 'waived' ? t.pnWaiveDone : t.pnErr[r.value] ?? t.eSave); onChanged(); return true;
        }} />
    </>
  );
}

function PenaltyPaySheet({ penalty, onClose, onDone }: { penalty: Penalty | null; onClose: () => void; onDone: () => void }) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const [method, setMethod] = useState<(typeof METHODS)[number]>('mpesa');
  const [ref, setRef] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (penalty) { setMethod('mpesa'); setRef(''); setErr(''); } }, [penalty]);
  if (!penalty) return null;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!penalty) return;
    if (method !== 'cash' && ref.trim().length < 4) return setErr(t.pnErr.reference_required);
    setBusy(true);
    const r = await answer(backend, 'settle_penalty', { p_penalty: penalty.id, p_action: 'paid', p_method: method, p_reference: ref.trim() || null, p_note: null });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    if (r.value === 'paid') { toast(t.pnPayDone); onDone(); onClose(); return; }
    setErr(t.pnErr[r.value] ?? t.eSave);
  }
  return (
    <Sheet open onClose={onClose} title={t.pnPayT}>
      <form onSubmit={save} noValidate>
        <p className="muted">{penalty.firstName} · <b>{m.own(penalty.amount, penalty.currency)}</b></p>
        <div className="lbl2">{t.rcMethod}</div>
        <div className="chips" role="group" aria-label={t.rcMethod}>
          {METHODS.map((x) => <button type="button" key={x} className="chip" aria-pressed={method === x} onClick={() => setMethod(x)}>{t.methods[x]}</button>)}
        </div>
        <Field label={t.rcRef} value={ref} maxLength={40} onChange={(e) => { setRef(e.target.value); setErr(''); }} />
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.pnPaid}</button>
      </form>
    </Sheet>
  );
}
