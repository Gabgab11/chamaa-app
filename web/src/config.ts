// Public settings only. These are safe to ship to browsers: the publishable key can only do
// what row-level security allows for the signed-in member. Secret keys live in Cloudflare.
export const SUPABASE_URL = 'https://yrbeylwuppcybklsrftx.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_6GdaqwC65OXkiqxTu8qqSQ_0eyQFsFb';

/** Where email links (verify, reset) send people back to. */
export function appOrigin(): string {
  const o = typeof location !== 'undefined' ? location.origin : '';
  return /^https:\/\/(app\.mychamaa\.com|chamaa-web\.pages\.dev)$/.test(o) ? o : 'https://app.mychamaa.com';
}

/** Cloudflare Turnstile site key (public by design). Empty = bot check off. */
export const TURNSTILE_SITE_KEY = '0x4AAAAAAGX3tbhwtpY0wEJJ';
