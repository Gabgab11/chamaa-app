import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { CountrySheet } from '../../components/CountrySheet';
import { Icon } from '../../components/Icon';
import { ThemeButton } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import { country } from '../../lib/countries';
import { fill } from '../../lib/i18n';
import { BalanceCard } from './BalanceCard';
import { StreaksCard } from '../standing/Standing';
import { useMoney } from './money';
import { useSaved } from './useSaved';
import { Notifications } from './Notifications';
import { useKyc } from '../kyc/useKyc';
import { ChamaItem } from '../chamas/Chamas';
import { JoinSheet } from '../chamas/JoinSheet';
import { takePendingJoin, useMyChamas } from '../chamas/useMyChamas';
import type { MyChama } from '../../data/types';
import { useGoals } from '../goals/Goals';
import { PhoneNudge } from '../phone/Phone';

const WEEK = 7 * 24 * 3600 * 1000;

export function Home() {
  const app = useApp();
  const { t, user, dashboard, displayCountry, pickedCountry, toast } = app;
  const nav = useNav();
  const m = useMoney();
  const [curOpen, setCurOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const d = dashboard;
  const kyc = useKyc();
  const { list: myChamas, failed: chamasFailed, reload: reloadChamas } = useMyChamas();
  const { list: goalsList, failed: goalsFailed, reload: reloadGoals } = useGoals();
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState<string | undefined>();
  // Signed in after opening an invite link: offer to join straight away.
  useEffect(() => { const c = takePendingJoin(); if (c) { setJoinCode(c); setJoinOpen(true); } }, []);
  // Opened from a phone notification: show the bell straight away.
  useEffect(() => {
    const open = () => {
      try { if (sessionStorage.getItem('mc-open-bell') !== '1') return; sessionStorage.removeItem('mc-open-bell'); } catch { /* ignore */ }
      app.reloadDashboard(); setNotesOpen(true);
    };
    open();
    window.addEventListener('mc-open-bell', open);
    return () => window.removeEventListener('mc-open-bell', open);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Total saved = paid in minus received, in the member's display currency.
  const { lines: savedLines, reload: reloadSaved } = useSaved();
  const { saved, weekIn } = useMemo(() => {
    if (!savedLines) return { saved: null, weekIn: 0 };
    const now = Date.now();
    const sum = (ls: typeof savedLines) => ls.reduce((a, l) => a + m.toDisplay(l.amount, l.currency), 0);
    const paid = savedLines.filter((l) => l.direction === 'in');
    return { saved: Math.max(0, sum(paid) - sum(savedLines.filter((l) => l.direction === 'out'))), weekIn: sum(paid.filter((l) => now - l.at < WEEK)) };
  }, [savedLines, m]);

  if (!user) return null;
  const unread = d ? d.notices.filter((n) => !n.read).length : 0;
  const c = country(displayCountry);
  const next = d?.chamas.find((ch) => ch.myStatus !== 'paid' && !!ch.dueAt);
  const openChama = (c: MyChama) => (c.state === 'invited' ? toast(t.waitingS) : nav.go('chama', c.id));
  const goal = goalsList?.find((g) => g.kind === 'personal') ?? goalsList?.[0] ?? d?.goals[0];
  const initials = ((user.firstName[0] || '') + (user.lastName[0] || '')).toUpperCase() || '#';
  const due = (iso: string) => new Date(iso).toLocaleDateString(m.locale, { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <main className="screen has-nav">
      <header className="hd">
        <div className="av me" aria-hidden="true">{initials}</div>
        <div className="grow"><div className="muted small">{t.hi}</div><div className="hd-name">{user.firstName}</div></div>
        <ThemeButton />
        <button type="button" className="icon-btn" aria-label={unread ? `${t.notifT} (${unread})` : t.notifT} onClick={() => setNotesOpen(true)}>
          <Icon name="bell" />{unread ? <b className="badge">{unread > 9 ? '9+' : unread}</b> : null}
        </button>
      </header>

      <BalanceCard balance={saved} weekIn={weekIn} chamaCount={myChamas === null && !d?.chamas.length ? null : Math.max(d?.chamas.length ?? 0, (myChamas ?? []).filter((c) => c.state !== 'invited').length)} onCurrency={() => setCurOpen(true)} />
      <p className="locnote">{fill(pickedCountry ? t.locPick : t.loc, { cur: c[3], country: c[1] })}</p>

      {kyc.status && kyc.status !== 'verified' ? (
        <button type="button" className="card kyc-banner" onClick={() => nav.go('verify')}>
          <span className="kyc-ic sm"><Icon name={kyc.status === 'in_review' ? 'shield' : 'id'} size={20} /></span>
          <span className="grow"><b>{kyc.status === 'in_review' ? t.kycReview : kyc.status === 'rejected' ? t.kycNo : t.kycT}</b><span className="muted small">{kyc.status === 'in_review' ? t.kycReviewS : t.kycBanner}</span></span>
          <Icon name="chev" size={16} className="rot" />
        </button>
      ) : null}

      {next ? (
        <>
          <div className="sec"><span>{t.next}</span><button type="button" className="link inline" onClick={() => nav.go('chamas')}>{t.all}</button></div>
          <section className="card row">
            <div className="av ch" aria-hidden="true">{next.initials}</div>
            <div className="grow"><b>{next.name}</b><div className="muted small">{fill(t.dueIn, { d: due(next.dueAt) })} · {m.show(next.contribution, next.currency)}</div></div>
            <button type="button" className="btn-sm pri" onClick={() => nav.go('pay')}>{t.pay}</button>
          </section>
        </>
      ) : myChamas && myChamas.length > 0 ? (
        <>
          <div className="sec"><span>{t.chT}</span><button type="button" className="link inline" onClick={() => nav.go('chamas')}>{t.all}</button></div>
          {myChamas.slice(0, 3).map((c) => <ChamaItem key={c.id} c={c} onOpen={openChama} />)}
          <PhoneNudge hasChama />
        </>
      ) : myChamas === null && chamasFailed ? (
        <LoadFailed onRetry={() => { void reloadChamas(); void reloadGoals(); void reloadSaved(); void kyc.refresh(); app.reloadDashboard(); }} />
      ) : myChamas === null && (!d || d.chamas.length === 0) ? null : (!d || d.chamas.length === 0) ? (
        <section className="card">
          <h2 className="card-t">{t.noChT}</h2>
          <p className="muted small">{t.noChS}</p>
          <div className="two">
            <button type="button" className="btn btn-pri sm" onClick={() => nav.go('create')}>{t.chNew}</button>
            <button type="button" className="btn btn-sec sm" onClick={() => { setJoinCode(undefined); setJoinOpen(true); }}>{t.chJoin}</button>
          </div>
        </section>
      ) : (
        <section className="card"><b>✓ {t.allPaid}</b><p className="muted small">{t.allPaidS}</p></section>
      )}

      <StreaksCard />

      {goal ? (
        <button type="button" className="goal" onClick={() => nav.go('goals')}>
          <div className="goal-h"><b>{goal.name}</b><span className="disp pct">{Math.min(100, Math.round((goal.saved / goal.target) * 100))}%</span></div>
          <div className="bar"><i style={{ width: `${Math.min(100, (goal.saved / goal.target) * 100)}%` }} /></div>
          <div className="small">{m.own(goal.saved, goal.currency)} {t.of} {m.own(goal.target, goal.currency)} · {t.by} {due(goal.date)}</div>
        </button>
      ) : goalsList === null && goalsFailed ? null : (
        <button type="button" className="goal empty" onClick={() => nav.go('goals')}>
          <b>{t.noGoalT}</b><span className="small">{t.noGoalS}</span>
        </button>
      )}


      <JoinSheet open={joinOpen} onClose={() => setJoinOpen(false)} initialCode={joinCode} onDone={() => void reloadChamas()} />
      <CountrySheet open={curOpen} title={t.curT} showCurrency onClose={() => setCurOpen(false)} onPick={(cc) => { app.setDisplayCountry(cc); setCurOpen(false); }} />
      <Notifications
        open={notesOpen}
        onClose={() => { setNotesOpen(false); if (user && unread) void app.backend.markNoticesRead(user.id).then(app.reloadDashboard); }}
        notices={d?.notices ?? []}
        onMarkAll={() => { void app.backend.markNoticesRead(user.id).then(app.reloadDashboard); }}
      />
    </main>
  );
}
