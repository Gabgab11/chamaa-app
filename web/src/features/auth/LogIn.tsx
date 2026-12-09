import { useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Field, FormError, PasswordField } from '../../components/Field';
import { TopBar } from '../../components/TopBar';
import { emailOk } from '../../lib/validate';
import { Captcha } from '../../lib/captcha';
import { CodeEntry } from './CodeEntry';

export function LogIn({ prefillEmail }: { prefillEmail: string }) {
  const { t, backend, setUser } = useApp();
  const nav = useNav();
  const [email, setEmail] = useState(prefillEmail);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // 'pw' = email and password; 'ask' = email only, to get a sign-in code; then a code screen for
  // either a sign-in code or (for a new account that isn't confirmed yet) the sign-up code.
  const [mode, setMode] = useState<'pw' | 'ask'>('pw');
  const [codeFor, setCodeFor] = useState<{ email: string; kind: 'email' | 'signup' } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!emailOk(email) || !pw) return setErr(t.eLogin);
    setBusy(true);
    const r = await backend.logIn(email, pw);
    setBusy(false);
    // Only reached with the right password, so this doesn't reveal which emails have accounts.
    if (!r.ok && r.error === 'email_not_verified') {
      const em = email.trim().toLowerCase();
      void backend.resendVerification(em);
      return setCodeFor({ email: em, kind: 'signup' });
    }
    if (!r.ok) return setErr(r.error === 'email_not_verified' ? t.eUnverified : r.error === 'captcha' ? t.eCaptcha : r.error === 'rate_limited' ? t.eRate : r.error === 'network' ? t.eNet : t.eCreds);
    setUser(r.value);
    nav.reset('home');
  }

  async function askCode(e: FormEvent) {
    e.preventDefault();
    if (!emailOk(email)) return setErr(t.eEmail);
    setBusy(true);
    const r = await backend.requestLoginCode(email);
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'captcha' ? t.eCaptcha : r.error === 'rate_limited' ? t.eRate : t.eNet);
    setCodeFor({ email: email.trim().toLowerCase(), kind: 'email' });
  }

  if (codeFor) {
    return (
      <main className="screen">
        <TopBar onBack={() => setCodeFor(null)} />
        <h1 className="disp h1">{t.cdT}</h1>
        {codeFor.kind === 'signup' ? <p className="muted lead">{t.cdUnconfirmed}</p> : null}
        <CodeEntry
          email={codeFor.email} kind={codeFor.kind}
          onResend={() => (codeFor.kind === 'signup' ? backend.resendVerification(codeFor.email) : backend.requestLoginCode(codeFor.email))}
          onVerified={(me) => { setUser(me); nav.reset('home'); }}
          submitLabel={t.cdBtnLogin}
        />
        <Captcha action="resend" />
      </main>
    );
  }

  if (mode === 'ask') {
    return (
      <main className="screen">
        <TopBar onBack={() => { setErr(''); setMode('pw'); }} />
        <h1 className="disp h1">{t.liT}</h1>
        <p className="muted lead">{t.liCodeS}</p>
        <form noValidate onSubmit={askCode}>
          <Field label={t.email} type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} value={email} onChange={(e) => { setErr(''); setEmail(e.target.value); }} autoFocus />
          <Captcha action="login" />
          <FormError msg={err} />
          <button type="submit" className="btn btn-pri" disabled={busy}>{t.liSend}</button>
        </form>
        <p className="center"><button type="button" className="link inline" onClick={() => { setErr(''); setMode('pw'); }}>{t.liPw}</button></p>
      </main>
    );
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
      <p className="center"><button type="button" className="link inline" onClick={() => { setErr(''); setMode('ask'); }}>{t.liCode}</button></p>
      <p className="center muted foot">{t.newTo} <button type="button" className="link inline" onClick={() => nav.go('signup')}>{t.create}</button></p>
    </main>
  );
}
