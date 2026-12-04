import { useEffect, useState } from 'react';
import { Forgot } from '../features/auth/Forgot';
import { NewPassword } from '../features/auth/NewPassword';
import { Verify } from '../features/kyc/Verify';
import { useKyc } from '../features/kyc/useKyc';
import { LogIn } from '../features/auth/LogIn';
import { SignUp } from '../features/auth/SignUp';
import { Welcome } from '../features/auth/Welcome';
import { Home } from '../features/dashboard/Home';
import { ChamaPage } from '../features/chamas/ChamaPage';
import { Chamas } from '../features/chamas/Chamas';
import { CreateChama } from '../features/chamas/CreateChama';
import { InviteScreen } from '../features/chamas/InviteScreen';
import { GoalsScreen } from '../features/goals/Goals';
import { PayoutAccounts } from '../features/payacct/PayoutAccounts';
import { Treasurer } from '../features/treasurer/Treasurer';
import { PayScreen } from '../features/pay/PayScreen';
import { BottomNav } from '../features/shell/BottomNav';
import { MeScreen } from '../features/shell/Placeholder';
import { StatementScreen } from '../features/statement/Statement';
import { ReceiptScreen } from '../features/statement/Receipt';
import { Toast } from '../components/Toast';
import { TopBar } from '../components/TopBar';
import { Splash } from '../features/shell/Splash';
import { HelpScreen } from '../features/help/Help';
import { TermsGate, TermsScreen } from '../features/legal/Legal';
import { leaveGuest } from '../data';
import { useApp } from './app-state';
import { useNav } from './nav';

const WITH_NAV = new Set(['home', 'chamas', 'goals', 'me']);
// Guests can look around; these need an account.
const GUEST_BLOCKED = new Set(['create', 'pay', 'invite', 'verify', 'payacct', 'stmt', 'treasurer', 'chama', 'receipt']);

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
    case 'signup': screen = <SignUp withInvite={invite} onDone={(e) => { setLoginEmail(e); setInvite(false); nav.go('login'); }} />; break;
    case 'login': screen = <LogIn prefillEmail={loginEmail} />; break;
    case 'forgot': screen = <Forgot />; break;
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

  return (
    <div className="app">
      {backend.mode === 'guest' ? (
        <div className="guest-bar" role="note"><span className="grow">{t.guestBar}</span><button type="button" onClick={() => leaveGuest('#signup')}>{t.create}</button></div>
      ) : null}
      {backend.mode === 'guest' && GUEST_BLOCKED.has(r) ? <GuestPrompt /> : user ? <TermsGate>{screen}</TermsGate> : screen}
      {user && WITH_NAV.has(r) ? <BottomNav /> : null}
      <Toast />
      {intro ? <Splash onDone={() => { try { sessionStorage.setItem('chamaa-intro', '1'); } catch { /* ignore */ } setIntro(false); }} /> : null}
    </div>
  );
}

/** Paying in needs a verified identity; until then the member is sent to the identity check. */
function MoneyGate() {
  const { status } = useKyc();
  if (status === null) return <main className="screen" aria-busy="true" />;
  return status === 'verified' ? <PayScreen /> : <Verify />;
}
