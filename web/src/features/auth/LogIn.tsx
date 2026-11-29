import { useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Field, FormError, PasswordField } from '../../components/Field';
import { TopBar } from '../../components/TopBar';
import { emailOk } from '../../lib/validate';
import { Captcha } from '../../lib/captcha';
import { VerifyModal } from './VerifyModal';

export function LogIn({ prefillEmail }: { prefillEmail: string }) {
  const { t, backend, setUser } = useApp();
  const nav = useNav();
  const [email, setEmail] = useState(prefillEmail);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendTo, setResendTo] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!emailOk(email) || !pw) return setErr(t.eLogin);
    setBusy(true);
    const r = await backend.logIn(email, pw);
    setBusy(false);
    // Only reached with the right password, so this doesn't reveal which emails have accounts.
    if (!r.ok && r.error === 'email_not_verified') { setErr(t.eUnverified); return setResendTo(email.trim().toLowerCase()); }
    if (!r.ok) return setErr(r.error === 'email_not_verified' ? t.eUnverified : r.error === 'captcha' ? t.eCaptcha : r.error === 'rate_limited' ? t.eRate : r.error === 'network' ? t.eNet : t.eCreds);
    setUser(r.value);
    nav.reset('home');
  }

  return (
    <main className="screen">
      <TopBar />
      <h1 className="disp h1">{t.liT}</h1>
      <p className="muted lead">{t.liS}</p>
      <form noValidate onSubmit={submit}>
        <Field label={t.email} type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} value={email} onChange={(e) => { setErr(''); setEmail(e.target.value); }} autoFocus={!prefillEmail} />
        <PasswordField label={t.pw} autoComplete="current-password" value={pw} onChange={(e) => { setErr(''); setPw(e.target.value); }} autoFocus={!!prefillEmail} />
        <div className="right"><button type="button" className="link inline" onClick={() => nav.go('forgot')}>{t.forgot}</button></div>
        <Captcha action="login" />
        <FormError msg={err} />
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.login}</button>
      </form>
      <VerifyModal email={resendTo} onOk={() => setResendTo(null)} />
      <p className="center muted foot">{t.newTo} <button type="button" className="link inline" onClick={() => nav.go('signup')}>{t.create}</button></p>
    </main>
  );
}
