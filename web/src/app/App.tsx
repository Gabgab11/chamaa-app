import { lazy as reactLazy, Suspense, useEffect, useState, type ComponentType } from 'react';

/** Screens loaded on first use. If the app was updated while open and the old file is gone, reload once. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazy<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return reactLazy(() => load().catch((e: unknown) => {
    try {
      if (!sessionStorage.getItem('mc-reloaded')) { sessionStorage.setItem('mc-reloaded', '1'); location.reload(); }
    } catch { /* ignore */ }
    throw e;
  }));
}
import { Forgot } from '../features/auth/Forgot';
import { NewPassword } from '../features/auth/NewPassword';
const Verify = lazy(() => import('../features/kyc/Verify').then((m) => ({ default: m.Verify })));
import { useKyc } from '../features/kyc/useKyc';
import { LogIn } from '../features/auth/LogIn';
import { SignUp } from '../features/auth/SignUp';
import { Welcome } from '../features/auth/Welcome';
import { Home } from '../features/dashboard/Home';
import { ChamaPage } from '../features/chamas/ChamaPage';
import { Chamas } from '../features/chamas/Chamas';
const CreateChama = lazy(() => import('../features/chamas/CreateChama').then((m) => ({ default: m.CreateChama })));
const InviteScreen = lazy(() => import('../features/chamas/InviteScreen').then((m) => ({ default: m.InviteScreen })));
const GoalsScreen = lazy(() => import('../features/goals/Goals').then((m) => ({ default: m.GoalsScreen })));
const PayoutAccounts = lazy(() => import('../features/payacct/PayoutAccounts').then((m) => ({ default: m.PayoutAccounts })));
const Treasurer = lazy(() => import('../features/treasurer/Treasurer').then((m) => ({ default: m.Treasurer })));
import { PayScreen } from '../features/pay/PayScreen';
import { BottomNav } from '../features/shell/BottomNav';
import { MeScreen } from '../features/shell/Placeholder';
const StatementScreen = lazy(() => import('../features/statement/Statement').then((m) => ({ default: m.StatementScreen })));
const ReceiptScreen = lazy(() => import('../features/statement/Receipt').then((m) => ({ default: m.ReceiptScreen })));
import { Toast } from '../components/Toast';
import { TopBar } from '../components/TopBar';
import { LoadFailed } from '../components/LoadFailed';
import { Splash } from '../features/shell/Splash';
const HelpScreen = lazy(() => import('../features/help/Help').then((m) => ({ default: m.HelpScreen })));
import { TermsGate, TermsScreen } from '../features/legal/Legal';
import { leaveGuest } from '../data';
import { useApp } from './app-state';
import { useNav } from './nav';

const WITH_NAV = new Set(['home', 'chamas', 'goals', 'me']);
// Guests can look around; these need an account.
const GUEST_BLOCKED = new Set(['create', 'pay', 'invite', 'verify', 'payacct', 'stmt', 'treasurer', 'chama', 'receipt']);

/** After the first screen is up, quietly fetch the other screens so opening them is instant. */
let prefetched = false;
function prefetchScreens() {
  if (prefetched) return;
  prefetched = true;
  const go = () => {
    void import('../features/statement/Statement'); void import('../features/statement/Receipt'); void import('../features/goals/Goals');
    void import('../features/treasurer/Treasurer'); void import('../features/help/Help'); void import('../features/chamas/CreateChama');
    void import('../features/chamas/InviteScreen'); void import('../features/kyc/Verify'); void import('../features/payacct/PayoutAccounts');
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 2500);
}

function GuestPrompt() {
  const { t } = useApp();
  return (
    <main className="screen gate">
      <TopBar />
      <h1 className="disp h1">{t.guestT}</h1>
      <p className="muted lead">{t.guestS}</p>
      <button type="button" className="btn btn-pri" onClick={() => leaveGuest('#signup')}>{t.create}</button>
      <button type="button" className="btn btn-sec" onClick={() => leaveGuest('#login')}>{t.login}</button>
    </main>
  );
}

export function App() {
  const { t, user, backend } = useApp();
  const nav = useNav();
  const [invite, setInvite] = useState(false);
  useEffect(() => { if (user) prefetchScreens(); }, [user]);
  // A notification tapped while the app is open: go to Home, which opens the bell.
  useEffect(() => {
    const go = () => { if (user && nav.route !== 'home') nav.reset('home'); };
    window.addEventListener('mc-open-bell', go);
    return () => window.removeEventListener('mc-open-bell', go);
  }, [user, nav]);
  const [loginEmail, setLoginEmail] = useState('');
  // The intro plays once each time the app is opened (not on every screen change).
  const [intro, setIntro] = useState(() => {
    try { return sessionStorage.getItem('chamaa-intro') !== '1'; } catch { return true; }
  });

  // Signed-out people can only see the sign-in screens, and signed-in people skip them.
  const authRoutes = ['welcome', 'signup', 'login', 'forgot'];
  let r = nav.route;
  const openRoutes = ['terms', 'privacy'];
  if (!user && !authRoutes.includes(r) && !openRoutes.includes(r)) r = 'welcome';
  if (user && authRoutes.includes(r)) r = 'home';

  let screen;
  switch (r) {
    case 'welcome': screen = <Welcome onInvite={() => { setInvite(true); nav.go('signup'); }} />; break;
    case 'signup': screen = <SignUp withInvite={invite} onDone={(e) => { setLoginEmail(e); setInvite(false); nav.go('login'); }} onExists={(e, to) => { setLoginEmail(e); setInvite(false); nav.replace(to); }} />; break;
    case 'login': screen = <LogIn prefillEmail={loginEmail} />; break;
    case 'forgot': screen = <Forgot prefillEmail={loginEmail} />; break;
    case 'home': screen = <Home />; break;
    case 'me': screen = <MeScreen />; break;
    case 'chamas': screen = <Chamas />; break;
    case 'create': screen = <CreateChama />; break;
    case 'chama': screen = <ChamaPage />; break;
    case 'goals': screen = <GoalsScreen />; break;
    case 'treasurer': screen = <Treasurer />; break;
    case 'payacct': screen = <PayoutAccounts />; break;
    case 'pay': screen = <MoneyGate />; break;
    case 'verify': screen = <Verify />; break;
    case 'newpw': screen = <NewPassword />; break;
    case 'invite': screen = <InviteScreen />; break;
    case 'stmt': screen = <StatementScreen />; break;
    case 'help': screen = <HelpScreen />; break;
    case 'receipt': screen = <ReceiptScreen />; break;
    case 'terms': screen = <TermsScreen which="terms" />; break;
    case 'privacy': screen = <TermsScreen which="privacy" />; break;
  }

  const offline = useOffline();
  return (
    <div className="app">
      {backend.mode === 'guest' ? (
        <div className="guest-bar" role="note"><span className="grow">{t.guestBar}</span><button type="button" onClick={() => leaveGuest('#signup')}>{t.create}</button></div>
      ) : null}
      {offline ? <div className="off-bar" role="status">{t.offT}</div> : null}
      {backend.mode === 'guest' && GUEST_BLOCKED.has(r) ? <GuestPrompt /> : user ? <TermsGate><Suspense fallback={<main className="screen" aria-busy="true"><TopBar /></main>}>{screen}</Suspense></TermsGate> : <Suspense fallback={<main className="screen" aria-busy="true" />}>{screen}</Suspense>}
      {user && WITH_NAV.has(r) ? <BottomNav /> : null}
      <Toast />
      {intro ? <Splash onDone={() => { try { sessionStorage.setItem('chamaa-intro', '1'); } catch { /* ignore */ } setIntro(false); }} /> : null}
    </div>
  );
}

/** Paying in needs a verified identity; until then the member is sent to the identity check. */
function MoneyGate() {
  const { t } = useApp();
  const { status, failed, refresh } = useKyc();
  if (status === null) {
    return <main className="screen" aria-busy={!failed}><TopBar title={<h1 className="topbar-h">{t.qa[0]}</h1>} />{failed ? <LoadFailed onRetry={refresh} /> : <section className="card"><p className="muted small">…</p></section>}</main>;
  }
  return status === 'verified' ? <PayScreen /> : <Verify />;
}

/** True while the phone has no connection, so the app can say so instead of looking stuck. */
function useOffline(): boolean {
  const [off, setOff] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOff(false), offf = () => setOff(true);
    window.addEventListener('online', on); window.addEventListener('offline', offf);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', offf); };
  }, []);
  return off;
}
