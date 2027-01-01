import { TERMS_AGREED_AT_SIGNUP, TERMS_VERSION } from '../legal/Legal';
import { writeString } from '../../lib/storage';
import { useState, type FormEvent } from 'react';
import { hasPendingJoin, savePendingJoin } from '../chamas/useMyChamas';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { CountrySheet } from '../../components/CountrySheet';
import { Field, FormError, PasswordField } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { TopBar } from '../../components/TopBar';
import { fill } from '../../lib/i18n';
import { country } from '../../lib/countries';
import { emailOk, nameOk, passwordOk, phoneDigits, phoneOk } from '../../lib/validate';
import { CodeEntry } from './CodeEntry';
import { Captcha } from '../../lib/captcha';

export function SignUp({ withInvite, onDone, onExists }: { withInvite: boolean; onDone: (email: string) => void; /** They already have an account: go to log in (or reset the password) with this email. */ onExists: (email: string, to: 'login' | 'forgot') => void }) {
  const { t, backend, displayCountry, setUser } = useApp();
  const nav = useNav();
  const [f, setF] = useState({ first: '', last: '', email: '', phone: '', city: '', pw: '', invite: '', terms: false });
  const [cc, setCc] = useState(displayCountry);
  const [picking, setPicking] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [exists, setExists] = useState('');
  const [invited] = useState(hasPendingJoin);
  const set = (k: keyof typeof f) => (e: { target: { value: string; checked?: boolean; type?: string } }) => {
    setErr('');
    setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? !!e.target.checked : e.target.value }));
  };
  const c = country(cc);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fail = (m: string, name: string) => { setErr(m); (form.elements.namedItem(name) as HTMLElement | null)?.focus(); };
    if (!nameOk(f.first)) return fail(t.eFirst, 'first');
    if (!nameOk(f.last)) return fail(t.eLast, 'last');
    if (!emailOk(f.email)) return fail(t.eEmail, 'email');
    if (!phoneOk(f.phone)) return fail(t.ePhone, 'phone');
    if (!f.city.trim()) return fail(t.eCity, 'city');
    if (!passwordOk(f.pw)) return fail(t.ePw, 'pw');
    if (!f.terms) return fail(t.eTerms, 'terms');
    setBusy(true);
    const r = await backend.signUp({
      firstName: f.first, lastName: f.last, email: f.email, phone: `+${c[2]}${phoneDigits(f.phone)}`,
      city: f.city, country: cc, password: f.pw, inviteCode: f.invite.trim() || undefined,
    });
    setBusy(false);
    if (!r.ok && r.error === 'email_exists') {
      if (f.invite.trim()) savePendingJoin(f.invite.trim()); // the invite waits while they log in
      window.scrollTo(0, 0);
      return setExists(f.email.trim().toLowerCase());
    }
    if (!r.ok) return setErr( r.error === 'captcha' ? t.eCaptcha : r.error === 'rate_limited' ? t.eRate : r.error === 'weak_password' ? t.ePw : r.error === 'network' ? t.eNet : t.eCreds);
    // A chama code typed at sign-up is offered as a join request once they log in.
    if (f.invite.trim()) savePendingJoin(f.invite.trim());
    writeString(TERMS_AGREED_AT_SIGNUP, TERMS_VERSION);
    // Device-only mode has no email to confirm; the real app asks for the emailed code.
    if (backend.mode === 'local') return onDone(r.value.email);
    setSentTo(r.value.email);
  }

  if (sentTo) {
    return (
      <main className="screen">
        <TopBar onBack={() => setSentTo(null)} />
        <h1 className="disp h1">{t.cdT}</h1>
        <CodeEntry
          email={sentTo} kind="signup"
          onResend={() => backend.resendVerification(sentTo)}
          onVerified={(me) => { setUser(me); nav.reset('home'); }}
          submitLabel={t.cdBtnSignup}
        />
        <Captcha action="resend" />
      </main>
    );
  }

  if (exists) {
    return (
      <main className="screen">
        <TopBar onBack={() => setExists('')} />
        <h1 className="disp h1">{t.exT}</h1>
        <p className="muted lead" role="alert">{fill(t.exS, { e: exists })}</p>
        {invited || f.invite.trim() ? <section className="card"><p className="small" style={{ margin: 0 }}>{t.exInv}</p></section> : null}
        <button type="button" className="btn btn-pri" onClick={() => onExists(exists, 'login')}>{t.login}</button>
        <button type="button" className="btn btn-sec" onClick={() => onExists(exists, 'forgot')}>{t.forgot}</button>
        <p className="center"><button type="button" className="link inline" onClick={() => setExists('')}>{t.exOther}</button></p>
      </main>
    );
  }

  return (
    <main className="screen">
      <TopBar />
      <h1 className="disp h1">{t.suT}</h1>
      <p className="muted lead">{t.suS}</p>
      {invited ? (
        <section className="card">
          <b>{t.exHereT}</b>
          <p className="muted small">{t.exHereS}</p>
          <button type="button" className="btn btn-sec sm" onClick={() => nav.go('login')}>{t.login}</button>
        </section>
      ) : null}
      <form noValidate onSubmit={submit}>
        <div className="two">
          <Field label={t.first} name="first" autoComplete="given-name" value={f.first} onChange={set('first')} maxLength={60} />
          <Field label={t.last} name="last" autoComplete="family-name" value={f.last} onChange={set('last')} maxLength={60} />
        </div>
        <Field label={t.email} name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} value={f.email} onChange={set('email')} />
        <Field
          label={t.phone} name="phone" type="tel" inputMode="tel" autoComplete="tel-national" value={f.phone} onChange={set('phone')} maxLength={18}
          adornment={<button type="button" className="dial" onClick={() => setPicking(true)} aria-label={`${t.pickCountry}: ${c[1]} +${c[2]}`}><span className="cc">{c[0]}</span>+{c[2]}<Icon name="chev" size={14} /></button>}
        />
        <Field label={t.city} name="city" autoComplete="address-level2" value={f.city} onChange={set('city')} maxLength={60} />
        <PasswordField label={t.newpw} name="pw" autoComplete="new-password" value={f.pw} onChange={set('pw')} hint={t.pwHint} />
        {withInvite ? <Field label={<>{t.invCode} <span className="opt">{t.optional}</span></>} name="invite" autoCapitalize="characters" value={f.invite} onChange={set('invite')} maxLength={20} /> : null}
        <label className="chk">
          <input type="checkbox" name="terms" checked={f.terms} onChange={set('terms')} />
          <span>{t.terms} · <a className="link inline" href="/?doc=terms" target="_blank" rel="noopener">{t.tmT}</a> · <a className="link inline" href="/?doc=privacy" target="_blank" rel="noopener">{t.pvT}</a></span>
        </label>
        <Captcha action="signup" />
        <FormError msg={err} />
        <button type="submit" className="btn btn-pri" disabled={busy}>{t.create}</button>
      </form>
      <p className="center muted foot">{t.have} <button type="button" className="link inline" onClick={() => nav.go('login')}>{t.login}</button></p>
      <CountrySheet open={picking} title={t.pickCountry} onClose={() => setPicking(false)} onPick={(x) => { setCc(x); setPicking(false); }} />
    </main>
  );
}
