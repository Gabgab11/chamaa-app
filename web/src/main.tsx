import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { AppProvider } from './app/app-state';
import { NavProvider, type Route } from './app/nav';
import { makeBackend } from './data';
import { takeAuthRedirect } from './data/supabaseBackend';
import { readString } from './lib/storage';
import { isLang, loadLang, strings } from './lib/i18n';
import { savePendingJoin } from './features/chamas/useMyChamas';
import { relink } from './lib/pushClient';
import { takePayReturn } from './features/pay/PayScreen';
import './lib/install';
import './styles/tokens.css';
import './styles/app.css';

async function start() {
  const backend = makeBackend();
  // Email links (confirm, reset) arrive with a session in the address; take it before anything else.
  const link = backend.mode === 'supabase' ? await takeAuthRedirect() : null;
  // Resolve the session before first paint so signed-in people land straight on Home.
  const lv = readString('chamaa-lang');
  const [user] = await Promise.all([backend.currentUser(), loadLang(isLang(lv) ? lv : 'en')]);
  const q = new URLSearchParams(location.search);
  const fromKyc = q.get('kyc') === 'done';
  // Opened from a phone notification.
  if (q.get('open') === 'bell') {
    try { sessionStorage.setItem('mc-open-bell', '1'); history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
  }
  if (user && backend.mode === 'supabase') void relink(backend);
  // Back from Paystack's payment page.
  const fromPay = takePayReturn(q);
  if (fromPay) { try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ } }
  if (fromKyc) { try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ } }
  // Invite links look like app.mychamaa.com/join/CH-XXXXXXXX: keep the code until the person is signed in.
  const joinMatch = location.pathname.match(/^\/join\/([A-Za-z0-9-]{4,16})\/?$/);
  if (joinMatch) {
    savePendingJoin(joinMatch[1]);
    try { history.replaceState(null, '', '/'); } catch { /* ignore */ }
  }
  const doc = q.get('doc');
  if (doc === 'terms' || doc === 'privacy') { try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ } }
  const hash = location.hash.slice(1);
  const initial: Route = doc === 'terms' || doc === 'privacy' ? doc : user
    ? link === 'recovery' ? 'newpw' : fromKyc ? 'verify' : fromPay || hash === 'pay' ? 'pay' : joinMatch ? 'chamas' : 'home'
    : hash === 'signup' || hash === 'login' ? hash : link ? 'login' : joinMatch ? (q.get('in') === '1' ? 'login' : 'signup') : 'welcome';
  const t = strings(isLang(lv) ? lv : 'en');
  const toast = link === 'error' ? t.linkBad : link === 'confirmed' ? (user ? t.emailOk : t.emailOkLogin) : '';
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppProvider backend={backend} initialUser={user} initialToast={toast}>
        <NavProvider initial={initial}>
          <App />
        </NavProvider>
      </AppProvider>
    </StrictMode>,
  );
}

void start();
// The app started fine: a later update may reload once again if needed.
setTimeout(() => { try { sessionStorage.removeItem('mc-reloaded'); } catch { /* ignore */ } }, 15000);

if ('serviceWorker' in navigator) {
  // A notification tapped while the app is already open.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if ((e.data as { type?: string } | null)?.type === 'open-bell') {
      try { sessionStorage.setItem('mc-open-bell', '1'); } catch { /* ignore */ }
      window.dispatchEvent(new Event('mc-open-bell'));
    }
  });
}
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}
