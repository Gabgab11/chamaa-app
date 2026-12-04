// Shared helpers for the progress-portal push notifications.
export interface Env { VAPID_PRIVATE_JWK?: string; VAPID_SUBJECT?: string; PUSH_SUBS?: KV; ASSETS?: { fetch(req: Request): Promise<Response> } }
export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts?: { prefix?: string; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}

export const ALLOWED_PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export const b64u = (bytes: ArrayBuffer | Uint8Array): string => {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromB64u = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export function okEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && ALLOWED_PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

function jwk(env: Env) {
  return JSON.parse(env.VAPID_PRIVATE_JWK!) as JsonWebKey & { x: string; y: string };
}

export async function vapidHeader(endpoint: string, env: Env): Promise<string> {
  const k = jwk(env);
  const key = await crypto.subtle.importKey('jwk', { ...k, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = new TextEncoder();
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: env.VAPID_SUBJECT || 'mailto:info@luminarydigitalgroup.com',
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  const pub = new Uint8Array(65);
  pub[0] = 4;
  pub.set(fromB64u(k.x), 1);
  pub.set(fromB64u(k.y), 33);
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${b64u(pub)}`;
}

/** Payload-free push: the service worker fetches the latest update text itself. */
export async function sendPush(endpoint: string, env: Env): Promise<number> {
  return (await sendPushDetailed(endpoint, env)).status;
}

/** Same as sendPush, but keeps the push service's reason (e.g. Apple's "BadJwtToken") for checks. */
export async function sendPushDetailed(endpoint: string, env: Env): Promise<{ status: number; reason: string }> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(endpoint, env), TTL: '86400', Urgency: 'high', 'Content-Length': '0' },
  });
  let reason = '';
  try { reason = (await res.text()).slice(0, 200); } catch { /* none */ }
  return { status: res.status, reason };
}

/**
 * Only the team can broadcast: the request carries a short-lived token signed with the same
 * private key, checked here against the public half. No extra password to store.
 */
export async function verifyTeamToken(token: string, env: Env): Promise<boolean> {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  let claims: { act?: string; exp?: number };
  try { claims = JSON.parse(new TextDecoder().decode(fromB64u(payload))); } catch { return false; }
  if (claims.act !== 'broadcast' || !claims.exp || claims.exp < Date.now() / 1000 || claims.exp > Date.now() / 1000 + 600) return false;
  const k = jwk(env);
  const pubKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: k.x, y: k.y, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, fromB64u(sig), new TextEncoder().encode(payload));
}

export async function subKey(endpoint: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return 'sub:' + b64u(h);
}

export interface Broadcast { sent: number; removed: number; failed: number; results: { host: string; status: number; reason: string }[] }

// Notifies every phone that turned on updates. Forgets phones that unsubscribed.
export async function broadcast(env: Env & { PUSH_SUBS: KV }): Promise<Broadcast> {
  const out: Broadcast = { sent: 0, removed: 0, failed: 0, results: [] };
  let cursor: string | undefined;
  do {
    const page = await env.PUSH_SUBS.list({ prefix: 'sub:', cursor });
    for (const k of page.keys) {
      const raw = await env.PUSH_SUBS.get(k.name);
      if (!raw) continue;
      const rec = JSON.parse(raw) as { endpoint: string; at?: number; fails?: number };
      const { endpoint } = rec;
      let st = 0, reason = '';
      try { ({ status: st, reason } = await sendPushDetailed(endpoint, env)); } catch (e) { reason = String(e).slice(0, 120); }
      out.results.push({ host: new URL(endpoint).hostname, status: st, reason });
      if (isGone(st, reason)) { await env.PUSH_SUBS.delete(k.name); out.removed++; }
      else if (st >= 200 && st < 300) {
        out.sent++;
        if (rec.fails) await env.PUSH_SUBS.put(k.name, JSON.stringify({ ...rec, fails: 0 }));
      } else {
        // A phone that keeps failing (for example one signed up with the old key) is dropped after
        // MAX_FAILS pings in a row; it signs up again by itself the next time the portal is opened.
        const fails = (rec.fails || 0) + 1;
        if (fails >= MAX_FAILS) { await env.PUSH_SUBS.delete(k.name); out.removed++; }
        else { await env.PUSH_SUBS.put(k.name, JSON.stringify({ ...rec, fails })); out.failed++; }
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

export const MAX_FAILS = 3;

// The push service says this sign-up is gone for good: expired, unsubscribed, or made with an older key.
export function isGone(status: number, reason: string): boolean {
  if (status === 404 || status === 410) return true;
  if (status === 400 && /BadWebPushToken|BadDeviceToken/.test(reason)) return true;
  if ((status === 400 || status === 403) && /does not correspond|VapidPkHashMismatch|sender id/i.test(reason)) return true;
  return false;
}

export const LAST_PINGED_KEY = 'meta:last-pinged-news';

// Decides whether the newest portal update still needs a ping.
// First ever run only remembers the current update (no surprise ping for old news).
export function autoDecision(newestId: string | null, lastPinged: string | null): 'none' | 'seed' | 'already' | 'send' {
  if (!newestId) return 'none';
  if (lastPinged === null) return 'seed';
  return newestId === lastPinged ? 'already' : 'send';
}
