// Server-only helpers for phone notifications from the app. Runs on Cloudflare; never shipped to browsers.
// Secrets come from Cloudflare settings: VAPID_PRIVATE_JWK (same key as the portal), SUPABASE_SECRET_KEY.
import { DEFAULT_SUPABASE_URL } from './kyc';

export interface PushEnv { VAPID_PRIVATE_JWK?: string; VAPID_SUBJECT?: string; SUPABASE_URL?: string; SUPABASE_SECRET_KEY?: string }

export const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function okEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length < 20 || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

const b64u = (bytes: ArrayBuffer | Uint8Array): string => {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64u = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function vapidHeader(endpoint: string, env: PushEnv): Promise<string> {
  const k = JSON.parse(env.VAPID_PRIVATE_JWK!) as JsonWebKey & { x: string; y: string };
  const key = await crypto.subtle.importKey('jwk', { ...k, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = new TextEncoder();
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: env.VAPID_SUBJECT || 'mailto:support@mychamaa.com',
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  const pub = new Uint8Array(65);
  pub[0] = 4;
  pub.set(fromB64u(k.x), 1);
  pub.set(fromB64u(k.y), 33);
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${b64u(pub)}`;
}

/** Payload-free push: the phone asks /api/push/latest what to show. Returns the push service's status. */
export async function sendPush(endpoint: string, env: PushEnv): Promise<{ status: number; reason: string }> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(endpoint, env), TTL: '86400', Urgency: 'high', 'Content-Length': '0' },
  });
  let reason = '';
  try { reason = (await res.text()).slice(0, 200); } catch { /* none */ }
  return { status: res.status, reason };
}

export const isGone = (status: number, reason: string) =>
  status === 404 || status === 410 || (status === 400 && /BadWebPushToken|BadDeviceToken/.test(reason));

/** Server-key call to one of the push functions in the database. */
export async function serverRpc(env: PushEnv, fn: 'push_claim' | 'push_latest' | 'push_forget', args: Record<string, unknown>): Promise<unknown> {
  const r = await fetch(`${env.SUPABASE_URL || DEFAULT_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SECRET_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return r.status === 204 ? null : r.json();
}

/** What the notification says, by message kind. No amounts or names: those stay inside the app. */
export const TITLES: Record<string, string> = {
  pay: 'Payment update', remind: 'Payment reminder', late: 'Payment reminder', payout: 'Payout update',
  join: 'Chama update', swap: 'Turn swap', goal: 'Goal update', alert: 'Chama update',
};
