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
  // Whether the server can email invitations: asked with an id that can't exist, so nothing is sent.
  const [mails, setMails] = useState(false);
  useEffect(() => {
    let on = true;
    void backend.resendInvite?.('00000000-0000-0000-0000-000000000000').then((r) => { if (on) setMails(r.ok); });
    return () => { on = false; };
  }, [backend]);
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
    if (!v.includes('@') || !mails || !backend.resendInvite) { toast(fill(t.invAdded, { who: v })); return void load(); }
    // Only say it was emailed if it was: 'recent' means a message to them is on its way.
    const list = await backend.invites(chama.id);
    if (list.ok) setRows(list.value);
    const row = list.ok ? list.value.find((x) => x.contact.toLowerCase() === v.toLowerCase()) : undefined;
    const sent = row ? await backend.resendInvite(row.id) : null;
    toast(fill(sent?.ok && (sent.value === 'recent' || sent.value === 'sent') ? t.invEmailed : t.invAdded, { who: v }));
  }

  async function again(r: InviteRow) {
    if (!backend.resendInvite || busy) return;
    setBusy(true);
    const x = await backend.resendInvite(r.id);
    setBusy(false);
    if (!x.ok) return toast(x.error === 'network' ? t.eNet : t.retry);
    toast(fill(x.value === 'sent' ? t.invAgainOk : x.value === 'recent' ? t.invAgainWait : x.value === 'answered' ? t.invAgainDone : t.invAgainNo, { who: r.contact }));
    void load();
  }

  if (!code) return null;
  const msg = fill(t.waText, { n: chama.name, l: link, c: code });
  const wa = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  // A phone number someone was invited by: open WhatsApp straight to them (Kenyan 07… numbers become 2547…).
  const waTo = (contact: string) => {
    let d = contact.replace(/\D/g, '');
    if (/^0[17]\d{8}$/.test(d)) d = '254' + d.slice(1);
    return d.length >= 9 && d.length <= 15 && !contact.includes('@') ? `https://wa.me/${d}?text=${encodeURIComponent(msg)}` : null;
  };
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  async function share() {
    try { await navigator.share({ title: 'MyChamaa', text: msg }); } catch { /* closed */ }
  }
  return (
    <>
      <section className="hero codebox">
        <div className="hero-muted">{t.crCode}</div>
        <div className="disp code" aria-label={code.split('').join(' ')}>{code}</div>
        <div className="code-actions">
          <button type="button" className="btn-sm lime" onClick={() => void copy()}>{t.copyLink}</button>
          <a className="btn-sm ghost" href={wa} target="_blank" rel="noopener noreferrer">{t.wa}</a>
          {canShare ? <button type="button" className="btn-sm ghost" onClick={() => void share()}>{t.share}</button> : null}
        </div>
      </section>
      <p className="muted small">{t.crInvS}</p>
      <form className="field" onSubmit={add} noValidate>
        <label htmlFor="inv-to">{t.invTo}</label>
        <div className="in pad-r">
          <input id="inv-to" value={who} onChange={(e) => { setWho(e.target.value); setErr(''); }} autoComplete="off" placeholder="friend@example.com" />
          <button type="submit" className="btn-sm pri" disabled={busy}>{t.addBtn}</button>
        </div>
        {err ? <p className="err" role="alert">{err}</p> : <p className="hint">{mails ? t.invMailNote : t.invNote}</p>}
      </form>
      <div className="sec"><span>{t.invited}</span><span className="muted small">{rows.length || ''}</span></div>
      <section className="card list">
        {rows.length ? rows.map((r) => (
          <div className="mrow" key={r.id}>
            <div className="av sm2" aria-hidden="true">{initialsOf(r.contact.replace(/@.*/, ''))}</div>
            <div className="grow wrap">{r.contact}<div className="inv-st"><span className={`pill ${r.accepted ? 'ok' : 'pend'}`}>{r.accepted ? t.invJoined : t.invPending}</span></div></div>
            {!r.accepted && waTo(r.contact) ? <a className="btn-sm ghost wa-to" href={waTo(r.contact)!} target="_blank" rel="noopener noreferrer" aria-label={`${t.waSend}: ${r.contact}`}>WhatsApp</a> : null}
            {!r.accepted && r.contact.includes('@') && mails ? <button type="button" className="btn-sm pri inv-again" disabled={busy} onClick={() => void again(r)} aria-label={`${t.invAgain}: ${r.contact}`}>{t.invAgain}</button> : null}
          </div>
        )) : <p className="muted small" style={{ margin: 0 }}>{t.invNone}</p>}
      </section>
    </>
  );
}
