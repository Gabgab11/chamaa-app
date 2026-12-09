import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { FormError } from '../../components/Field';
import { fill } from '../../lib/i18n';
import type { Profile } from '../../data/types';

/** One-time code from an email: type or paste it, with a resend timer. Signs the person in when it's right. */
export function CodeEntry({ email, kind, onVerified, onResend, submitLabel, extra, beforeVerify }: {
  email: string;
  kind: 'signup' | 'recovery' | 'email';
  onVerified: (me: Profile) => void | Promise<void>;
  onResend: () => Promise<{ ok: boolean; error?: string }>;
  submitLabel?: string;
  /** Extra fields shown above the button (e.g. the new password). */
  extra?: React.ReactNode;
  /** Return an error message to stop before checking the code. */
  beforeVerify?: () => string;
}) {
  const { t, backend } = useApp();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(45);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, []);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const digits = code.replace(/\D/g, '');
    if (digits.length < 6) { setErr(t.cdShort); return box.current?.focus(); }
    const stop = beforeVerify?.();
    if (stop) return setErr(stop);
    setBusy(true);
    const r = await backend.verifyCode(email, digits, kind);
    if (!r.ok) {
      setBusy(false);
      setErr(r.error === 'rate_limited' ? t.eRate : r.error === 'network' ? t.eNet : t.cdBad);
      return box.current?.select();
    }
    await onVerified(r.value);
    setBusy(false);
  }

  async function resend() {
    setLeft(45); setErr('');
    const r = await onResend();
    if (!r.ok) setErr(r.error === 'rate_limited' ? t.eRate : r.error === 'captcha' ? t.eCaptcha : t.eNet);
    else { setCode(''); box.current?.focus(); }
  }

  return (
    <form noValidate onSubmit={submit} className="code-form">
      <p className="muted">{t.cdS} <b className="mail-to">{email}</b></p>
      <label className="code-lbl" htmlFor="cd-in">{t.cdLabel}</label>
      <input
        id="cd-in" ref={box} className="code-in" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
        maxLength={10} value={code} autoFocus aria-invalid={!!err}
        onChange={(e) => { setErr(''); setCode(e.target.value.replace(/\D/g, '').slice(0, 10)); }}
      />
      <p className="muted small">{t.cdHint}</p>
      {extra}
      <FormError msg={err} />
      <button type="submit" className="btn btn-pri" disabled={busy}>{submitLabel || t.cdBtn}</button>
      <button type="button" className="link" disabled={left > 0 || busy} onClick={() => void resend()}>
        {left > 0 ? fill(t.cdResend, { s: left }) : t.cdResendNow}
      </button>
    </form>
  );
}
