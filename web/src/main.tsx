import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { AppProvider } from './app/app-state';
import { NavProvider, type Route } from './app/nav';
import { makeBackend } from './data';
import { takeAuthRedirect } from './data/supabaseBackend';
import { readString } from './lib/storage';
import { strings } from './lib/i18n';
import './styles/tokens.css';
import './styles/app.css';

async function start() {
  const backend = makeBackend();
  // Email links (confirm, reset) arrive with a session in the address; take it before anything else.
  const link = backend.mode === 'supabase' ? await takeAuthRedirect() : null;
  // Resolve the session before first paint so signed-in people land straight on Home.
  const user = await backend.currentUser();
  const q = new URLSearchParams(location.search);
  const fromKyc = q.get('kyc') === 'done';
  if (fromKyc) { try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ } }
  const hash = location.hash.slice(1);
  const initial: Route = user
    ? link === 'recovery' ? 'newpw' : fromKyc ? 'verify' : 'home'
    : hash === 'signup' || hash === 'login' ? hash : link ? 'login' : 'welcome';
  const t = strings(readString('chamaa-lang') === 'sw' ? 'sw' : 'en');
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

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}
