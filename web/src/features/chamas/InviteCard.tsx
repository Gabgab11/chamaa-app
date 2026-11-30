import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import type { InviteRow, MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { initialsOf, joinLink } from './useMyChamas';

/** The chama's join code and link, share buttons, and the list of people invited. */
export function InviteCard({ chama }: { chama: MyChama }) {
  const { t, backend, toast } = useApp();
  const [rows, setRows] = useState<InviteRow[]>([]);
  const [who, setWho] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const code = chama.code || '';
  const link = joinLink(code);

  const load = useCallback(async () => {
    const r = await backend.invites(chama.id);
    if (r.ok) setRows(r.value);
  }, [backend, chama.id]);
  useEffect(() => { void load(); }, [load]);

  async function copy() {
    try { await navigator.clipboard.writeText(link); toast(t.copied); } catch { toast(link); }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const v = who.trim();
    const digits = v.replace(/\D/g, '');
    if (!(/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v) || (digits.length >= 7 && digits.length <= 15 && /^[+\d\s()-]+$/.test(v)))) return setErr(t.eInv);
    setBusy(true);
    const r = await backend.inviteContact(chama.id, v);
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.retry);
    if (r.value === 'bad_contact') return setErr(t.eInv);
    if (r.value === 'already_invited') return setErr(t.invDup);
    if (r.value === 'too_many') return setErr(t.invMany);
    setWho(''); setErr('');
    toast(fill(t.invAdded, { who: v }));
    void load();
  }

  if (!code) return null;
  const wa = `https://wa.me/?text=${encodeURIComponent(fill(t.waText, { n: chama.name, l: link }))}`;
  return (
    <>
      <section className="hero codebox">
        <div className="hero-muted">{t.crCode}</div>
        <div className="disp code" aria-label={code.split('').join(' ')}>{code}</div>
        <div className="code-actions">
          <button type="button" className="btn-sm lime" onClick={() => void copy()}>{t.copyLink}</button>
          <a className="btn-sm ghost" href={wa} target="_blank" rel="noopener noreferrer">{t.wa}</a>
        </div>
      </section>
      <p className="muted small">{t.crInvS}</p>
      <form className="field" onSubmit={add} noValidate>
        <label htmlFor="inv-to">{t.invTo}</label>
        <div className="in pad-r">
          <input id="inv-to" value={who} onChange={(e) => { setWho(e.target.value); setErr(''); }} autoComplete="off" placeholder="friend@example.com" />
          <button type="submit" className="btn-sm pri" disabled={busy}>{t.addBtn}</button>
        </div>
        {err ? <p className="err" role="alert">{err}</p> : <p className="hint">{t.invNote}</p>}
      </form>
      <div className="sec"><span>{t.invited}</span><span className="muted small">{rows.length || ''}</span></div>
      <section className="card list">
        {rows.length ? rows.map((r) => (
          <div className="mrow" key={r.id}>
            <div className="av sm2" aria-hidden="true">{initialsOf(r.contact.replace(/@.*/, ''))}</div>
            <div className="grow wrap">{r.contact}</div>
            <span className={`pill ${r.accepted ? 'ok' : 'pend'}`}>{r.accepted ? t.invJoined : t.invPending}</span>
          </div>
        )) : <p className="muted small" style={{ margin: 0 }}>{t.invNone}</p>}
      </section>
    </>
  );
}
