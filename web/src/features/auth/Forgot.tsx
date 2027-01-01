import { useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Field, FormError, PasswordField } from '../../components/Field';
import { CodeEntry } from './CodeEntry';
import { passwordOk } from '../../lib/validate';
import { TopBar } from '../../components/TopBar';
import { emailOk } from '../../lib/validate';
import { Captcha } from '../../lib/captcha';

export function Forgot({ prefillEmail = '' }: { prefillEmail?: string }) {
  const { t, backend, setUser, toast } = useApp();
  const [pw, setPw] = useState('');
  const nav = useNav();
  const [email, setEmail] = useState(prefillEmail);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!emailOk(email)) return setErr(t.eEmail);
    setBusy(true);
    const r = await backend.requestPasswordReset(email);
    setBusy(false);
    // Same answer whether or not the email has an account; only problems on our side are shown.
    if (!r.ok && (r.error === 'captcha' || r.error === 'rate_limited' || r.error === 'network')) {
      return setErr(r.error === 'captcha' ? t.eCaptcha : r.error === 'rate_limited' ? t.eRate : t.eNet);
    }
    setSent(true);
  }

  return (
    <main className="screen">
      <TopBar onBack={sent ? () => setSent(false) : undefined} />
      <h1 className="disp h1">{t.fgT}</h1>
      {sent ? (
        <>
          <p className="muted lead">{t.fgCodeS}</p>
          <CodeEntry
            email={email.trim().toLowerCase()} kind="recovery"
            onResend={() => backend.requestPasswordReset(email)}
            beforeVerify={() => (passwordOk(pw) ? '' : t.ePw)}
            extra={<PasswordField label={t.newpw} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} hint={t.pwHint} />}
            onVerified={async (me) => {
              setUser(me);
              const r = await backend.setNewPassword(pw);
              toast(r.ok ? t.npDone : t.npLater);
              nav.reset(r.ok ? 'home' : 'newpw');
            }}
            submitLabel={t.npBtn}
          />
          <Captcha action="resend" />
        </>
      ) : (
        <>
          <p className="muted lead">{t.fgS}</p>
          <form noValidate onSubmit={submit}>
            <Field label={t.email} type="email" inputMode="email" autoComplete="email" autoCapitalize="off" value={email} onChange={(e) => { setErr(''); setEmail(e.target.value); }} autoFocus />
            <Captcha action="reset" />
            <FormError msg={err} />
            <button type="submit" className="btn btn-pri" disabled={busy}>{t.fgBtn}</button>
          </form>
        </>
      )}
    </main>
  );
}
