import type { Backend } from './backend';
import { createLocalBackend } from './localBackend';
import { createSupabaseBackend } from './supabaseBackend';
import { createGuestBackend } from './guestBackend';

export const GUEST_FLAG = 'mc-guest';
export const inGuest = () => { try { return sessionStorage.getItem(GUEST_FLAG) === '1'; } catch { return false; } };
export function enterGuest() {
  try { sessionStorage.setItem(GUEST_FLAG, '1'); } catch { /* ignore */ }
  try { history.replaceState(null, '', '/'); } catch { /* ignore */ }
  location.reload();
}
export function leaveGuest(to = '') {
  try { sessionStorage.removeItem(GUEST_FLAG); } catch { /* ignore */ }
  try { history.replaceState(null, '', '/' + to); } catch { /* ignore */ }
  location.reload();
}
import { fill, strings } from '../lib/i18n';

/** Real accounts on Supabase. The device-only backend is kept for offline tests (?backend=local on localhost). */
export function makeBackend(): Backend {
  const local = location.hostname === 'localhost' && new URLSearchParams(location.search).get('backend') === 'local';
  if (inGuest()) return createGuestBackend();
  return local ? createLocalBackend((n) => fill(strings('en').welcomeN, { n })) : createSupabaseBackend();
}
