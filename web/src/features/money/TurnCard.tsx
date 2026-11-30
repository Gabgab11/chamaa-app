import { useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Icon } from '../../components/Icon';
import { answer, parseAccounts, type Check, type PayoutState } from '../../data/money';
import type { MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { initialsOf } from '../chamas/useMyChamas';
import { ConfirmSheet, RecordSheet, SendSheet, StartSheet } from './MoneySheets';
import type { ChamaMoney } from './useChamaMoney';

const BEFORE_APPROVAL: PayoutState[] = ['scheduled', 'eligibility_check', 'awaiting_contributions', 'awaiting_settlement', 'reconciliation'];

/** The open turn: who pays what, who has paid, and where the payout stands. Or how to open the next one. */
export function TurnCard({ chama, money, official, reload }: { chama: MyChama; money: ChamaMoney; official: boolean; reload: () => void }) {
  const { t, backend, user, toast } = useApp();
  const nav = useNav();
  const m = useMoney();
  const [sheet, setSheet] = useState<'record' | 'start' | 'send' | 'received' | 'reverse' | null>(null);
  const [recFor, setRecFor] = useState<string | undefined>(undefined);
  const [rev, setRev] = useState<{ id: string; amount: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hasAccount, setHasAccount] = useState<boolean | null>(null);
  const c = money.cycle && !money.cycle.closed ? money.cycle : null;
  const me = user?.id ?? '';
  const cur = chama.currency;
  const day = (ms: number) => new Date(ms).toLocaleDateString(m.locale, { weekday: 'short', day: 'numeric', month: 'short' });

  useEffect(() => {
    if (!c || c.recipientId !== me) { setHasAccount(null); return; }
    void backend.rpc('my_payout_accounts').then((r) => setHasAccount(r.ok ? parseAccounts(r.value).length > 0 : null));
  }, [backend, c?.id, c?.recipientId, me]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn: 'advance_payout' | 'approve_payout' | 'confirm_payout_received' | 'confirm_cycle_settled', id: string, okMsg?: (v: string) => string) {
    setBusy(true);
    const arg = fn === 'confirm_cycle_settled' ? { p_cycle: id } : { p_payout: id };
    const r = await answer(backend, fn, arg);
    setBusy(false);
    if (!r.ok) { toast(r.error === 'network' ? t.eNet : t.eSave); return false; }
    if (okMsg) toast(okMsg(r.value));
    reload();
    return true;
  }

  // ---------- no turn open ----------
  if (!c) {
    const upcoming = money.schedule.filter((x) => x.status === 'upcoming');
    const planned = money.schedule.filter((x) => x.status === 'planned');
    const firstOfRound = upcoming.length === 0;
    const next = firstOfRound ? planned[0] : upcoming[0];
    const each = firstOfRound ? chama.contribution : money.mine?.round?.contribution ?? chama.contribution;
    const count = firstOfRound ? planned.length : (money.mine?.round?.size ?? 0);
    const pot = next?.amount ?? each * count;
    return (
      <section className="card turn">
        <h2 className="card-t">{t.rdNone}</h2>
        <p className="muted small">{count < 2 ? t.rdSolo : fill(t.rdNoneS, { a: m.own(each, cur), b: m.own(pot, cur) })}</p>
        {official && count >= 2 ? (
          <button type="button" className="btn btn-pri sm" onClick={() => setSheet('start')}>{firstOfRound ? t.rdStartFirst : t.rdStart}</button>
        ) : count >= 2 ? <p className="muted small">{t.rdWait}</p> : null}
        <StartSheet open={sheet === 'start'} onClose={() => setSheet(null)} chama={chama} firstOfRound={firstOfRound}
          recipient={next?.firstName ?? ''} pot={pot} count={count} each={each} onDone={reload} />
      </section>
    );
  }

  // ---------- an open turn ----------
  const p = c.payout;
  const total = c.dues.reduce((a, d) => a + d.owed, 0);
  const collected = c.dues.reduce((a, d) => a + Math.min(d.paid, d.owed), 0);
  const confirmed = c.dues.reduce((a, d) => a + Math.min(d.settled, d.owed), 0);
  const mine = c.dues.find((d) => d.userId === me);
  const isRecipient = c.recipientId === me;
  const anyOwing = c.dues.some((d) => d.paid < d.owed);
  const anyUnsettled = c.dues.some((d) => d.paid > d.settled);
  const stateText = p ? fill((t.ps as Record<string, string>)[p.state] ?? p.state, { n: c.recipientFirst }) : '';
  const pct = total ? Math.round((collected / total) * 100) : 0;
  const checkText = (k: Check) => {
    const base = fill((t.ck as Record<string, string>)[k.key] ?? k.key, { n: c.recipientFirst });
    const from = k.detail?.startsWith('available_from:') ? Date.parse(k.detail.slice(15)) : 0;
    return from ? `${base} · ${fill(t.ckFrom, { d: new Date(from).toLocaleString(m.locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) })}` : base;
  };
  const showChecks = p && BEFORE_APPROVAL.includes(p.state) && p.checks.length > 0;
  const live = money.payments.filter((x) => x.status !== 'reversed');

  return (
    <section className="card turn">
      <div className="turn-top">
        <span className="muted small">{fill(t.rdOf, { a: c.turn, b: c.size, r: c.round })}</span>
        {p ? <span className={`pill ${p.state === 'successful' ? 'ok' : p.state === 'authorised' || p.state === 'awaiting_recipient' ? 'lime' : 'pend'}`}>{stateText}</span> : null}
      </div>
      <div className="turn-who">
        <div className="av ch" aria-hidden="true">{initialsOf(c.recipientFirst)}</div>
        <div className="grow">
          <div className="muted small">{isRecipient ? t.rdToMe : fill(t.rdTo, { n: c.recipientFirst })}</div>
          <div className="disp turn-amt">{m.own(p?.gross ?? total, cur)}</div>
        </div>
      </div>
      <div className="muted small">{fill(t.rdDue, { d: day(c.dueAt) })} · {fill(t.rdCollected, { a: m.own(collected, cur), b: m.own(total, cur) })}</div>
      <div className="bar2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /><b style={{ width: `${total ? (confirmed / total) * 100 : 0}%` }} /></div>
      <div className="muted small">{fill(t.rdConfirmed, { a: m.own(confirmed, cur) })}</div>
      {mine ? <p className="mine-line"><b>{fill(t.rdMine, { a: m.own(mine.paid, cur), b: m.own(mine.owed, cur) })}</b></p> : null}

      {isRecipient && hasAccount === false ? (
        <button type="button" className="card kyc-banner inset" onClick={() => nav.go('payacct')}>
          <span className="kyc-ic sm"><Icon name="id" size={20} /></span>
          <span className="grow"><b>{t.poAddAcct}</b><span className="muted small">{t.poNeedAcct}</span></span>
        </button>
      ) : null}

      <div className="dues">
        {c.dues.map((d) => (
          <div className="mrow" key={d.userId}>
            <div className="av sm2" aria-hidden="true">{initialsOf(`${d.firstName} ${d.lastName}`)}</div>
            <div className="grow"><b>{d.firstName}</b>{d.userId === me ? <span className="muted small"> ({t.you})</span> : null}
              <div className="muted small">{m.own(d.paid, cur)} / {m.own(d.owed, cur)}</div></div>
            {official && d.paid < d.owed ? <button type="button" className="btn-sm sec" onClick={() => { setRecFor(d.userId); setSheet('record'); }}>{t.rdRecord}</button> : null}
            <span className={`pill due-${d.status}`}>{t.dueSt[d.status]}</span>
          </div>
        ))}
      </div>

      {showChecks ? (
        <div className="checks">
          <div className="lbl2">{t.ckT}</div>
          {p!.checks.filter((k) => !['chama_active', 'schedule_valid', 'not_already_paid'].includes(k.key)).map((k) => (
            <div key={k.key} className={`ck ${k.ok ? 'yes' : 'no'}`}><span aria-hidden="true">{k.ok ? '✓' : '•'}</span>{checkText(k)}</div>
          ))}
        </div>
      ) : null}

      <div className="turn-acts">
        {official && anyOwing ? <button type="button" className="btn btn-pri sm" onClick={() => { setRecFor(undefined); setSheet('record'); }}>{t.rdRecord}</button> : null}
        {official && anyUnsettled ? (
          <button type="button" className="btn btn-sec sm" disabled={busy}
            onClick={() => void run('confirm_cycle_settled', c.id, (v) => (Number(v) ? fill(t.rdConfirmedN, { n: v }) : t.rdNothing))}>{t.rdConfirmAll}</button>
        ) : null}
        {p && BEFORE_APPROVAL.includes(p.state) && (official || isRecipient) ? (
          <button type="button" className="btn btn-sec sm" disabled={busy} onClick={() => void run('advance_payout', p.id)}>{t.poCheck}</button>
        ) : null}
        {p && p.state === 'awaiting_authorisation' ? (
          official && !isRecipient && !p.approvedByMe
            ? <button type="button" className="btn btn-pri sm" disabled={busy} onClick={() => void run('approve_payout', p.id, () => fill(t.poApproved, { a: p.approvals + 1, b: Math.max(p.needed, 1) }))}>{t.poApprove}</button>
            : <p className="muted small">{isRecipient ? t.poSelf : fill(t.poApprovals, { a: p.approvals, b: Math.max(p.needed, 1) })}</p>
        ) : null}
        {p && p.state === 'authorised' && official ? <button type="button" className="btn btn-pri sm" onClick={() => setSheet('send')}>{t.poSend}</button> : null}
        {p && p.state === 'awaiting_recipient' ? (
          isRecipient ? <button type="button" className="btn btn-pri sm" onClick={() => setSheet('received')}>{t.poReceived}</button>
            : <p className="muted small">{fill(t.poWait, { n: c.recipientFirst })}</p>
        ) : null}
      </div>

      <details className="pays">
        <summary>{t.rdPays} <span className="muted small">({live.length})</span></summary>
        {money.payments.length === 0 ? <p className="muted small">{t.rdNoPays}</p> : money.payments.map((x) => (
          <div className={`mrow pay ${x.status === 'reversed' ? 'gone' : ''}`} key={x.id}>
            <div className="grow"><b>{x.firstName}</b> · {m.own(x.amount, cur)}
              <div className="muted small">{t.methods[x.method as keyof typeof t.methods] ?? x.method} · {x.reference} · {fill(t.rdBy, { n: x.recordedBy })}</div></div>
            {official && x.status !== 'reversed' && p && BEFORE_APPROVAL.concat('awaiting_authorisation').includes(p.state)
              ? <button type="button" className="btn-sm sec" onClick={() => { setRev({ id: x.id, amount: x.amount }); setSheet('reverse'); }}>{t.rdReverse}</button> : null}
          </div>
        ))}
      </details>

      <RecordSheet open={sheet === 'record'} onClose={() => setSheet(null)} cycle={c} currency={cur} onDone={reload} initial={recFor} />
      {p ? <SendSheet open={sheet === 'send'} onClose={() => setSheet(null)} payoutId={p.id} amount={p.net} currency={cur} recipient={c.recipientFirst} onDone={reload} /> : null}
      {p ? (
        <ConfirmSheet open={sheet === 'received'} onClose={() => setSheet(null)} title={fill(t.poReceivedT, { a: m.own(p.net, cur) })} text={t.poReceivedS} yes={t.poReceived}
          onYes={async () => { if (await run('confirm_payout_received', p.id, () => t.poDone)) setSheet(null); }} />
      ) : null}
      <ConfirmSheet open={sheet === 'reverse'} onClose={() => setSheet(null)} title={t.rdReverse} danger yes={t.rdReverse}
        text={fill(t.rdReverseQ, { a: rev ? m.own(rev.amount, cur) : '' })}
        onYes={async () => {
          if (!rev) return;
          const r = await backend.rpc('reverse_contribution', { p_contribution: rev.id, p_reason: 'undone in app' });
          toast(r.ok ? t.rdReversed : t.eSave); setSheet(null); reload();
        }} />
    </section>
  );
}
