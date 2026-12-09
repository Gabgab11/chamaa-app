import { useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Sheet } from '../../components/Sheet';
import { fill } from '../../lib/i18n';
import type { MyChama } from '../../data/types';

type Check = { mode: 'delete' | 'close' | 'blocked'; reason?: string };

/** The creator or chair can delete a chama with no money history, or close one that has history (records are kept). */
export function CloseChamaCard({ chama, onClosed }: { chama: MyChama; onClosed: () => void }) {
  const { t, backend, toast } = useApp();
  const nav = useNav();
  const [check, setCheck] = useState<Check | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    const r = await backend.rpc('chama_close_check', { p_chama: chama.id });
    const v = (r.ok && r.value && typeof r.value === 'object' ? r.value : {}) as Record<string, unknown>;
    setCheck(r.ok ? { mode: (String(v.mode) as Check['mode']) || 'blocked', reason: v.reason ? String(v.reason) : undefined } : null);
  };
  useEffect(() => { void load(); }, [chama.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Only the people allowed to do it see this at all.
  if (!check || check.reason === 'not_allowed' || check.reason === 'not_found') return null;
  const del = check.mode === 'delete';
  const blocked = check.mode === 'blocked';
  const why = (t.ccWhy as Record<string, string>)[check.reason || ''] || '';
  const matches = name.trim().toLowerCase() === chama.name.trim().toLowerCase();

  async function go() {
    if (!matches) return setErr(t.ccMismatch);
    setBusy(true); setErr('');
    const r = await backend.rpc('close_chama', { p_chama: chama.id, p_confirm_name: name });
    setBusy(false);
    if (!r.ok) { await load(); return setErr(r.error === 'network' ? t.eNet : t.ccFailed); }
    setOpen(false);
    toast(String(r.value) === 'deleted' ? fill(t.ccDeleted, { n: chama.name }) : fill(t.ccClosed, { n: chama.name }));
    onClosed();
    nav.reset('chamas');
  }

  return (
    <section className="card cc-card">
      <h2 className="cc-h">{t.ccT}</h2>
      <p className="muted small">{blocked ? why : del ? t.ccDeleteS : t.ccCloseS}</p>
      <button type="button" className="btn btn-sec sm cc-btn" disabled={blocked} onClick={() => { setName(''); setErr(''); setOpen(true); }}>
        {del || blocked ? t.ccDelete : t.ccClose}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={del ? fill(t.ccSheetDel, { n: chama.name }) : fill(t.ccSheetClose, { n: chama.name })}>
        <p>{del ? t.ccDelBody : t.ccCloseBody}</p>
        <p className="muted small">{t.ccNotify}</p>
        <label className="code-lbl" htmlFor="cc-name">{fill(t.ccType, { n: chama.name })}</label>
        <input id="cc-name" className="cc-in" value={name} autoComplete="off" autoCapitalize="off" spellCheck={false}
          onChange={(e) => { setErr(''); setName(e.target.value); }} placeholder={chama.name} />
        {err ? <p className="err" role="alert">{err}</p> : null}
        <button type="button" className="btn btn-danger" disabled={!matches || busy} onClick={() => void go()}>
          {del ? t.ccDeleteNow : t.ccCloseNow}
        </button>
        <button type="button" className="btn btn-sec" onClick={() => setOpen(false)}>{t.ccCancel}</button>
      </Sheet>
    </section>
  );
}
