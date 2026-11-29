import { useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { FormError, PasswordField } from '../../components/Field';
import { TopBar } from '../../components/TopBar';
import { passwordOk } from '../../lib/validate';

export function NewPassword() {
  const { t, backend, toast, user, setUser } = useApp();
  const nav = useNav();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!passwordOk(pw)) return setErr(t.ePw);
    setBusy(true);
    const r = await backend.setNewPassword(pw);
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'weak_password' ? t.ePw : r.error === 'network' ? t.eNet : t.linkBad);
    toast(t.npDone);
    nav.reset('home');
  }

  // A reset link signs in to whichever account it was made for. Show which one, and let a person
  // who didn't ask for it walk away without touching that account.
  async function notMe() {
    await backend.logOut();
    setUser(null);
    nav.reset('login');
  }

  return (
    <main className="screen">
      <TopBar />
      <h1 className="disp h1">{t.npT}</h1>
      <p className="muted lead">{t.npS}</p>
      {user?.email ? <p className="np-for">{t.npFor} <b>{user.email}</b></p> : null}
      <form noValidate onSubmit={submit}>
        <PasswordField label={t.newpw} autoComplete="new-password" value={pw} onChange={(e) => { setErr(''); setPw(e.target.value); }} hint={t.pwHint} autoFocus />
        <FormError msg={err} />
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.npBtn}</button>
      </form>
      <p className="center"><button type="button" className="link inline" onClick={() => void notMe()}>{t.npNotMe}</button></p>
    </main>
  );
}
