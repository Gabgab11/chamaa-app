import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../app/app-state';
import { TopBar } from '../../components/TopBar';
import { Field } from '../../components/Field';
import { parseSupport, type SupportItem } from '../../data/money';
import { fill } from '../../lib/i18n';
import { useMyChamas } from '../chamas/useMyChamas';

const CATS = ['payment', 'payout', 'account', 'app', 'complaint'] as const;
export const SUPPORT_EMAIL = 'support@mychamaa.com';

/** Help and support: common questions, how to get help (the escalation levels), and a support request. */
export function HelpScreen() {
  const { t, backend, user } = useApp();
  const { list: chamas } = useMyChamas();
  const [cat, setCat] = useState<(typeof CATS)[number]>('payment');
  const [msg, setMsg] = useState('');
  const [ref, setRef] = useState('');
  const [chama, setChama] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [mine, setMine] = useState<SupportItem[]>([]);
  const active = (chamas ?? []).filter((c) => c.state === 'active');

  const loadMine = () => { if (user) void backend.rpc('my_support_requests').then((r) => r.ok && setMine(parseSupport(r.value))); };
  useEffect(loadMine, [backend, user]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(e: FormEvent) {
    e.preventDefault();
    if (msg.trim().length < 10) return setErr(t.hpErr.too_short);
    setBusy(true);
    const r = await backend.rpc('submit_support_request', { p_category: cat, p_message: msg.trim(), p_chama: chama || null, p_reference: ref.trim() || null });
    setBusy(false);
    if (!r.ok) return setErr(r.error === 'network' ? t.eNet : t.eSave);
    const v = (r.value ?? {}) as { ok?: boolean; ref?: string; reason?: string };
    if (!v.ok || !v.ref) return setErr(t.hpErr[v.reason ?? ''] ?? t.eSave);
    setSent(v.ref); setMsg(''); setRef(''); loadMine();
  }
  const mail = (r: string) => `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[${r}] ${t.cats[cat]}`)}&body=${encodeURIComponent(`${t.hpRef}: ${r}\n\n`)}`;

  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{t.hpT}</h1>} />
      <p className="muted small hint-top">{t.hpS}</p>

      <div className="sec"><span>{t.hpFaq}</span></div>
      <section className="card list faq">
        {t.faq.map(([q, a]) => (
          <details key={q}><summary><b>{q}</b></summary><p className="muted small">{a}</p></details>
        ))}
      </section>

      <div className="sec"><span>{t.hpLevels}</span></div>
      <section className="card levels">
        {t.hpLevelsRows.map(([n, who, what, when]) => (
          <div className="lv" key={n}>
            <span className="lv-n" aria-hidden="true">{n}</span>
            <div className="grow"><b>{who}</b><div className="muted small">{what}</div></div>
            <span className="pill">{when}</span>
          </div>
        ))}
      </section>

      <div className="sec"><span>{t.hpContact}</span></div>
      <section className="card">
        {sent ? (
          <div className="sent-box" role="status">
            <b>{fill(t.hpSent, { r: sent })}</b>
            <a className="btn btn-sec sm" href={mail(sent)}>{t.hpEmail}</a>
            <button type="button" className="link inline" onClick={() => setSent(null)}>+ {t.hpContact}</button>
          </div>
        ) : (
          <form onSubmit={send} noValidate>
            <div className="lbl2">{t.hpCat}</div>
            <div className="chips" role="group" aria-label={t.hpCat}>
              {CATS.map((c) => <button type="button" key={c} className="chip" aria-pressed={cat === c} onClick={() => setCat(c)}>{t.cats[c]}</button>)}
            </div>
            {active.length ? (
              <>
                <div className="lbl2">{t.hpChama}</div>
                <div className="chips" role="group" aria-label={t.hpChama}>
                  <button type="button" className="chip" aria-pressed={chama === ''} onClick={() => setChama('')}>{t.hpNoChama}</button>
                  {active.map((c) => <button type="button" key={c.id} className="chip" aria-pressed={chama === c.id} onClick={() => setChama(c.id)}>{c.name}</button>)}
                </div>
              </>
            ) : null}
            <div className="field">
              <label htmlFor="hp-msg">{t.hpMsg}</label>
              <div className="in ta"><textarea id="hp-msg" rows={4} maxLength={1000} value={msg} onChange={(e) => { setMsg(e.target.value); setErr(''); }} /></div>
            </div>
            {cat === 'payment' || cat === 'payout' ? <Field label={t.hpRef} value={ref} maxLength={60} onChange={(e) => setRef(e.target.value)} /> : null}
            {err ? <p className="err" role="alert">{err}</p> : null}
            <button type="submit" className="btn btn-pri" disabled={busy}>{t.hpSend}</button>
            <p className="muted small">{SUPPORT_EMAIL}</p>
          </form>
        )}
      </section>

      {mine.length ? (
        <>
          <div className="sec"><span>{t.hpMine}</span></div>
          <section className="card list">
            {mine.map((s) => (
              <div className="mrow" key={s.ref}>
                <div className="grow"><b>{s.ref}</b> · {t.cats[s.category] ?? s.category}<div className="muted small">{s.message}</div></div>
                {s.priority === 'high' ? <span className="pill due-late">{t.hpPrio.high}</span> : null}
                <span className="pill">{t.hpSt[s.status] ?? s.status}</span>
              </div>
            ))}
          </section>
        </>
      ) : null}
    </main>
  );
}
