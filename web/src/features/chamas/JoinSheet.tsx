import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { Field } from '../../components/Field';
import { Sheet } from '../../components/Sheet';
import type { ChamaPreview } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { cleanCode, initialsOf } from './useMyChamas';

/** Join with a code: look the chama up first, then ask to join. Officials accept the request. */
export function JoinSheet({ open, onClose, initialCode, onDone }: { open: boolean; onClose: () => void; initialCode?: string; onDone: () => void }) {
  const { t, backend, toast } = useApp();
  const m = useMoney();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<ChamaPreview | null>(null);

  useEffect(() => {
    if (!open) return;
    setCode(initialCode || ''); setErr(''); setFound(null); setBusy(false);
    if (initialCode) void find(initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialCode]);

  async function find(raw: string) {
    const c = cleanCode(raw);
    if (!c) return setErr(t.eJn);
    setBusy(true); setErr('');
    const r = await backend.previewChama(c);
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.jnErr);
    if (!r.value) return setErr(t.jnNotFound);
    setFound(r.value);
  }

  async function ask() {
    if (!found) return;
    setBusy(true);
    const r = await backend.requestJoin(cleanCode(code));
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.jnErr);
    const msg = { requested: t.jnSent, already_requested: t.jnAlready, already_member: t.jnMember, not_found: t.jnNotFound, full: t.jnFull }[r.value];
    if (r.value === 'not_found' || r.value === 'full') return setErr(msg);
    toast(msg);
    onDone();
    onClose();
  }

  const submit = (e: FormEvent) => { e.preventDefault(); if (found) void ask(); else void find(code); };
  const info = found
    ? `${found.members === 1 ? t.memberN : fill(t.membersN, { n: found.members })} · ${m.own(found.contribution, found.currency)} ${t.perFreq[found.frequency]}`
    : '';

  return (
    <Sheet open={open} onClose={onClose} title={t.jnT}>
      <form onSubmit={submit} noValidate>
        {!found ? (
          <>
            <p className="muted small" style={{ marginTop: 0 }}>{t.jnS}</p>
            <Field label={t.jnCode} value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(''); }}
              autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={16} placeholder="CH-XXXXXXXX" inputMode="text" />
          </>
        ) : (
          <div className="card row join-found">
            <div className="av ch" aria-hidden="true">{initialsOf(found.name)}</div>
            <div className="grow"><b>{found.name}</b><div className="muted small">{info}</div></div>
          </div>
        )}
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="submit" className="btn btn-pri" disabled={busy}>{found ? t.jnBtn : t.jnFind}</button>
        {found ? <button type="button" className="link center-link" onClick={() => { setFound(null); setCode(''); }}>{t.jnOther}</button> : null}
      </form>
    </Sheet>
  );
}
