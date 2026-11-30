import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { useKyc } from '../kyc/useKyc';
import { PhoneRows } from '../phone/Phone';
import { turnOff } from '../../lib/pushClient';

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
  const { t, user, backend, setUser, toggleTheme, theme } = useApp();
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
        <PhoneRows />
        <button type="button" className="lrow" onClick={toggleTheme}>{theme === 'dark' ? t.light : t.dark}</button>
        <button type="button" className="lrow danger" onClick={async () => { await turnOff(backend); await backend.logOut(); setUser(null); nav.reset('welcome'); }}>{t.logout}</button>
      </section>
    </main>
  );
}
