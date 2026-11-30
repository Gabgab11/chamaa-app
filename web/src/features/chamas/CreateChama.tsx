import { useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { CountrySheet } from '../../components/CountrySheet';
import { Field } from '../../components/Field';
import type { Approval, Frequency, MyChama } from '../../data/types';
import { country, isKnownCountry } from '../../lib/countries';
import { fill } from '../../lib/i18n';
import { toMinor } from '../../lib/money';
import { InviteCard } from './InviteCard';

const FREQS: Frequency[] = ['weekly', 'fortnightly', 'monthly'];
const APPROVALS: Approval[] = ['auto', 'one', 'two'];

const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 9);
const grouped = (v: string) => (v ? Number(v).toLocaleString('en-US') : '');

/** Create a chama in three steps: name, rules, invite. The chama is created at the end of step 2. */
export function CreateChama() {
  const { t, user, displayCountry, toast, backend } = useApp();
  const nav = useNav();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [cc, setCc] = useState(isKnownCountry(user?.country) ? user!.country : displayCountry);
  const [amt, setAmt] = useState('');
  const [freq, setFreq] = useState<Frequency>('weekly');
  const [start, setStart] = useState('');
  const [pen, setPen] = useState('');
  const [appr, setAppr] = useState<Approval>('auto');
  const [ccOpen, setCcOpen] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<MyChama | null>(null);

  const c = country(cc);
  const cur = c[3];
  const steps = t.crSteps;

  async function next(e: FormEvent) {
    e.preventDefault();
    if (step === 0) {
      if (!name.trim()) return setErr(t.eCr0);
      setErr(''); setStep(1); window.scrollTo(0, 0); return;
    }
    if (step === 1) {
      if (!amt || Number(amt) <= 0 || !start) return setErr(t.eCr1);
      if (start < tomorrow()) return setErr(t.eCrDate);
      setBusy(true);
      const r = await backend.createChama({
        name: name.trim(), country: cc, currency: cur, contribution: toMinor(Number(amt)), frequency: freq,
        firstDue: new Date(`${start}T09:00:00`).toISOString(), approval: appr, penalty: pen ? toMinor(Number(pen)) : 0,
      });
      if (!r.ok) { setBusy(false); return setErr(r.error === 'network' ? t.eNet : t.eCrFail); }
      const list = await backend.myChamas();
      setBusy(false);
      const mine = list.ok ? list.value.find((x) => x.id === r.value.id) : undefined;
      toast(fill(t.crDone, { n: name.trim() }));
      if (!mine) { nav.replace('chama', r.value.id); return; }
      setMade(mine); setErr(''); setStep(2); window.scrollTo(0, 0); return;
    }
    if (made) nav.replace('chama', made.id);
  }

  const back = () => {
    if (step === 1) { setStep(0); setErr(''); return; }
    if (step === 2 && made) { nav.replace('chama', made.id); return; }
    nav.back();
  };

  return (
    <main className="screen">
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label={t.back} onClick={back}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
        </button>
        <div className="topbar-t"><h1 className="topbar-h">{t.crT}</h1></div>
        <span />
      </header>
      <div className="kbar" aria-hidden="true"><i style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
      <p className="muted small step-of">{fill(t.stepOf, { a: step + 1, b: steps.length, t: steps[step] })}</p>

      <form onSubmit={next} noValidate hidden={step === 2}>
        {step === 0 ? (
          <>
            <h2 className="kh">{steps[0]}</h2>
            <Field label={t.crName} hint={t.crNameHint} value={name} maxLength={40} autoComplete="off" onChange={(e) => { setName(e.target.value); setErr(''); }} />
          </>
        ) : step === 1 ? (
          <>
            <h2 className="kh">{steps[1]}</h2>
            <div className="two">
              <div className="field">
                <label>{t.crCountry}</label>
                <div className="in"><button type="button" className="pick2" onClick={() => setCcOpen(true)}><span className="cc">{c[0]}</span><span className="pick2-n">{c[1]}</span></button></div>
              </div>
              <div className="field"><label>{t.crCur}</label><div className="in"><b className="cur-v">{cur}</b></div></div>
            </div>
            <Field label={t.crAmt} value={grouped(amt)} inputMode="numeric" autoComplete="off" adornment={<b className="cursym">{cur}</b>}
              onChange={(e) => { setAmt(digits(e.target.value)); setErr(''); }} />
            <div className="lbl2">{t.crFreq}</div>
            <div className="chips" role="group" aria-label={t.crFreq}>
              {FREQS.map((f, i) => <button type="button" key={f} aria-pressed={freq === f} onClick={() => setFreq(f)}>{t.freqs[i]}</button>)}
            </div>
            <Field label={t.crStart} type="date" value={start} min={tomorrow()} onChange={(e) => { setStart(e.target.value); setErr(''); }} />
            <Field label={<>{t.crPen} <span className="opt">{t.optional}</span></>} value={grouped(pen)} inputMode="numeric" autoComplete="off"
              adornment={<b className="cursym">{cur}</b>} onChange={(e) => setPen(digits(e.target.value))} />
            <div className="lbl2">{t.crMode}</div>
            <div className="chips"><button type="button" aria-pressed="true">{t.crModeV}</button></div>
            <p className="muted small chip-note">{t.crModeS}</p>
            <div className="lbl2">{t.crAppr}</div>
            <div className="chips" role="group" aria-label={t.crAppr}>
              {APPROVALS.map((a, i) => <button type="button" key={a} aria-pressed={appr === a} onClick={() => setAppr(a)}>{t.apprs[i]}</button>)}
            </div>
            <p className="muted small chip-note">{t.crApprS}</p>
          </>
        ) : null}
        {err ? <p className="err" role="alert">{err}</p> : null}
        {step < 2 ? (
          <button type="submit" className="btn btn-pri" disabled={busy}>{step === 1 ? t.crCreate : t.nextK}</button>
        ) : null}
      </form>
      {step === 2 && made ? (
        <>
          <h2 className="kh">{steps[2]}</h2>
          <InviteCard chama={made} />
          <button type="button" className="btn btn-pri done-btn" onClick={() => nav.replace('chama', made.id)}>{t.crFinish}</button>
        </>
      ) : null}
      <CountrySheet open={ccOpen} onClose={() => setCcOpen(false)} onPick={(x) => { setCc(x); setCcOpen(false); }} title={t.crCountry} showCurrency />
    </main>
  );
}
