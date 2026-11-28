import { useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { FormError, PasswordField } from '../../components/Field';
import { TopBar } from '../../components/TopBar';
import { passwordOk } from '../../lib/validate';

export function NewPassword() {
  const { t, backend, toast } = useApp();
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

  return (
    <main className="screen">
      <TopBar />
      <h1 className="disp h1">{t.npT}</h1>
      <p className="muted lead">{t.npS}</p>
      <form noValidate onSubmit={submit}>
        <PasswordField label={t.newpw} autoComplete="new-password" value={pw} onChange={(e) => { setErr(''); setPw(e.target.value); }} hint={t.pwHint} autoFocus />
        <FormError msg={err} />
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.npBtn}</button>
      </form>
    </main>
  );
}
