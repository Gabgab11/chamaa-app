import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { answer, parseDisputes, type Dispute } from '../../data/money';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { NoteSheet } from '../money/MoneySheets';

export function useDisputes(chamaId: string | null, enabled = true) {
  const { backend } = useApp();
  const [list, setList] = useState<Dispute[]>([]);
  const reload = useCallback(async () => {
    if (!chamaId || !enabled) return;
    const r = await backend.rpc('chama_disputes', { p_chama: chamaId });
    if (r.ok) setList(parseDisputes(r.value));
  }, [backend, chamaId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { list, reload };
}

/** Report a problem with a payment or a payout. A payout waits while a report about it is open. */
export function ReportSheet({ target, onClose, chamaId, onDone }: {
  target: { contribution?: string; payout?: string } | null; onClose: () => void; chamaId: string; onDone: () => void;
}) {
  const { t, backend, toast } = useApp();
  return (
    <NoteSheet open={!!target} onClose={onClose} title={t.dpT} label={t.dpReason} yes={t.dpSend} text={t.dpS} min={5}
      onSave={async (note) => {
        if (!target) return false;
        const r = await backend.rpc('raise_dispute', { p_chama: chamaId, p_contribution: target.contribution ?? null, p_payout: target.payout ?? null, p_reason: note });
        if (!r.ok) return false;
        toast(t.dpSent); onDone(); return true;
      }} />
  );
}

/** Problem reports for a chama; officials resolve them with a note everyone can see. */
export function DisputesCard({ currency, official, list, reload, showEmpty }: {
  currency: string; official: boolean; list: Dispute[]; reload: () => void; showEmpty?: boolean;
}) {
  const { t, backend, toast, user } = useApp();
  const m = useMoney();
  const [res, setRes] = useState<Dispute | null>(null);
  if (!list.length && !showEmpty) return null;
  return (
    <>
      <div className="sec"><span>{t.dpList}</span>{list.some((d) => d.status === 'open') ? <span className="pill due-late">{list.filter((d) => d.status === 'open').length}</span> : null}</div>
      <section className="card list">
        {list.length === 0 ? <p className="muted small">{t.dpNone}</p> : list.map((d) => (
          <div className="mrow" key={d.id}>
            <div className="grow">
              <b>{d.what === 'payout' ? t.dpPayout : t.dpPayment}</b>{d.amount ? ` · ${m.own(d.amount, currency)}` : ''} <span className="muted small">{fill(t.dpBy, { n: d.raisedFirst })}</span>
              <div className="small">{d.reason}</div>
              {d.status === 'resolved' && d.resolution ? <div className="muted small">✓ {d.resolution}</div> : null}
            </div>
            {d.status === 'open' && official && d.raisedBy !== user?.id
              ? <button type="button" className="btn-sm pri" onClick={() => setRes(d)}>{t.dpResolve}</button>
              : <span className={`pill ${d.status === 'open' ? 'pend' : 'ok'}`}>{d.status === 'open' ? t.dpOpen : t.dpResolved}</span>}
          </div>
        ))}
      </section>
      <NoteSheet open={!!res} onClose={() => setRes(null)} title={t.dpResolve} label={t.dpResolveL} yes={t.dpResolve}
        onSave={async (note) => {
          if (!res) return false;
          const r = await answer(backend, 'resolve_dispute', { p_dispute: res.id, p_note: note });
          if (!r.ok) return false;
          toast(r.value === 'resolved' ? t.dpDone : r.value === 'other_official' ? t.dpOther : t.eSave); reload(); return true;
        }} />
    </>
  );
}
