import type { Backend } from './backend';
import { createLocalBackend } from './localBackend';
import { createSupabaseBackend } from './supabaseBackend';
import { fill, strings } from '../lib/i18n';

/** Real accounts on Supabase. The device-only backend is kept for offline tests (?backend=local on localhost). */
export function makeBackend(): Backend {
  const local = location.hostname === 'localhost' && new URLSearchParams(location.search).get('backend') === 'local';
  return local ? createLocalBackend((n) => fill(strings('en').welcomeN, { n })) : createSupabaseBackend();
}
