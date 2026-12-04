import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { useKyc } from '../kyc/useKyc';
import { EmailRow, PhoneRows } from '../phone/Phone';
import { turnOff } from '../../lib/pushClient';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { LANGS } from '../../lib/i18n';
import { leaveGuest } from '../../data';
import type { Theme } from '../../app/app-state';

const LOOKS: Theme[] = ['light', 'dark', 'gradient'];

export function Placeholder({ title }: { title: string }) {
  const { t } = useApp();
  return (
    <main className="screen has-nav">
      <TopBar title={<h1 className="topbar-h">{title}</h1>} />
      <section className="card"><h2 className="card-t">{t.soonT}</h2><p className="muted small">{t.soon}</p></section>
    </main>
  );
}

export function MeScreen() {
  const { t, user, backend, setUser, theme, setTheme, lang, setLang } = useApp();
  const [pick, setPick] = useState<'lang' | 'look' | null>(null);
  const nav = useNav();
  const kyc = useKyc();
  if (!user) return null;
  const kycLabel = { none: t.kycNone, pending: t.kycPending, in_review: t.kycReview, verified: t.kycOk, rejected: t.kycNo };
  return (
    <main className="screen has-nav">
      <TopBar back={false} title={<h1 className="topbar-h">{t.nav[3]}</h1>} />
      <section className="card">
        <b>{user.firstName} {user.lastName}</b>
        <div className="muted small">{user.email}</div>
        <div className="muted small">{user.phone} · {user.city}</div>
      </section>
      <section className="card list">
        <button type="button" className="lrow" onClick={() => nav.go('verify')}>{t.kycNav}<span className={`muted small kyc-tag ${kyc.status ?? ''}`}>{kyc.status ? kycLabel[kyc.status] : '…'}</span></button>
        <button type="button" className="lrow" onClick={() => nav.go('payacct')}>{t.paT}<span className="muted">›</span></button>
        {backend.mode === 'guest' ? null : <><PhoneRows /><EmailRow /></>}
        <button type="button" className="lrow" onClick={() => setPick('lang')}>{t.langT}<span className="val">{LANGS.find(([k]) => k === lang)?.[1]} ›</span></button>
        <button type="button" className="lrow" onClick={() => setPick('look')}>{t.lookT}<span className="val">{t.looks[theme]} ›</span></button>
      </section>
      <section className="card list">
        <button type="button" className="lrow" onClick={() => nav.go('help')}>{t.helpNav}<span className="muted">›</span></button>
        <button type="button" className="lrow" onClick={() => nav.go('terms')}>{t.tmT}<span className="muted">›</span></button>
        <button type="button" className="lrow" onClick={() => nav.go('privacy')}>{t.pvT}<span className="muted">›</span></button>
        <button type="button" className="lrow danger" onClick={async () => {
          if (backend.mode === 'guest') return leaveGuest();
          await turnOff(backend); await backend.logOut(); setUser(null); nav.reset('welcome');
        }}>{t.logout}</button>
      </section>
      <Sheet open={pick === 'lang'} onClose={() => setPick(null)} title={t.langT}>
        <div className="langs">
          {LANGS.map(([k, name]) => <button type="button" key={k} aria-pressed={lang === k} onClick={() => { setLang(k); setPick(null); }}>{name}</button>)}
        </div>
      </Sheet>
      <Sheet open={pick === 'look'} onClose={() => setPick(null)} title={t.lookT}>
        <div className="langs">
          {LOOKS.map((k) => <button type="button" key={k} aria-pressed={theme === k} onClick={() => { setTheme(k); setPick(null); }}>{t.looks[k]}</button>)}
        </div>
      </Sheet>
    </main>
  );
}
