// Server-only helpers for identity checks. Runs on Cloudflare; never shipped to browsers.
// Secrets come from Cloudflare settings: SUPABASE_SECRET_KEY, DIDIT_API_KEY, DIDIT_WEBHOOK_SECRET.

export interface Env {
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  DIDIT_API_KEY?: string;
  DIDIT_WEBHOOK_SECRET?: string;
  DIDIT_WORKFLOW_ID?: string;
  DIDIT_APP_ID?: string;
}

export const DEFAULT_SUPABASE_URL = 'https://yrbeylwuppcybklsrftx.supabase.co';
export const DEFAULT_WORKFLOW_ID = '169a1a19-b42f-4baa-8680-ac97640339a4'; // "Basic KYC" (sandbox)
export const LIVE_WORKFLOW_ID = 'd1fdd193-9afe-4753-b9d3-47438ca8a255';    // "Basic KYC" (live, $0.33 a check)
/** Didit's live keys start with sk_live_. The key alone decides whether checks are real or test ones. */
export const isLive = (env: Env): boolean => (env.DIDIT_API_KEY || '').trim().startsWith('sk_live_');
export const workflowFor = (env: Env): string => env.DIDIT_WORKFLOW_ID || (isLive(env) ? LIVE_WORKFLOW_ID : DEFAULT_WORKFLOW_ID);
export const DIDIT_API = 'https://verification.didit.me';

/** Only these places may receive members back after a check. */
const CALLBACKS: Record<string, string> = {
  'https://app.mychamaa.com': 'https://app.mychamaa.com/?kyc=done',
  'https://chamaa-web.pages.dev': 'https://chamaa-web.pages.dev/?kyc=done',
};
export function callbackFor(request: Request): string {
  const origin = new URL(request.url).origin;
  return CALLBACKS[origin] ?? CALLBACKS['https://app.mychamaa.com'];
}

export const STATUSES = ['none', 'pending', 'in_review', 'verified', 'rejected'] as const;
export type Status = (typeof STATUSES)[number];

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

const sbUrl = (env: Env) => env.SUPABASE_URL || DEFAULT_SUPABASE_URL;

/** Server key headers. The secret key never leaves this file's requests. */
function serverHeaders(env: Env): Record<string, string> {
  return { apikey: env.SUPABASE_SECRET_KEY!, 'content-type': 'application/json' };
}

/** The signed-in member, from their own access token (never from the request body). */
export async function memberFrom(request: Request, env: Env): Promise<{ id: string } | null> {
  const auth = request.headers.get('authorization') || '';
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(auth);
  if (!m) return null;
  const r = await fetch(`${sbUrl(env)}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SECRET_KEY!, authorization: `Bearer ${m[1]}` } });
  if (r.status !== 200) return null;
  const u = (await r.json().catch(() => null)) as { id?: string } | null;
  return u && typeof u.id === 'string' && /^[0-9a-f-]{36}$/i.test(u.id) ? { id: u.id } : null;
}

export async function kycRow(env: Env, userId: string): Promise<{ status: Status; session_id: string | null } | null> {
  const r = await fetch(`${sbUrl(env)}/rest/v1/kyc_records?user_id=eq.${encodeURIComponent(userId)}&select=status,session_id`, { headers: serverHeaders(env) });
  if (!r.ok) throw new Error(`kyc_records ${r.status}`);
  const rows = (await r.json()) as Array<{ status: Status; session_id: string | null }>;
  return rows[0] ?? null;
}

export async function rpc(env: Env, fn: 'kyc_record_session' | 'kyc_apply_event' | 'kyc_can_start', args: Record<string, unknown>): Promise<string> {
  const r = await fetch(`${sbUrl(env)}/rest/v1/rpc/${fn}`, { method: 'POST', headers: serverHeaders(env), body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return String(await r.json());
}

export function configured(env: Env, needWebhook = false): boolean {
  return !!(env.SUPABASE_SECRET_KEY && env.DIDIT_API_KEY && (!needWebhook || env.DIDIT_WEBHOOK_SECRET));
}

// ---------- webhook signatures ----------

/** Didit's canonical JSON: sorted keys, compact, Unicode kept, whole floats as integers (JSON.parse already does that). */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

async function hmacHex(secret: string, data: string | Uint8Array): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, typeof data === 'string' ? enc.encode(data) : data);
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sameHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** True only if the request is fresh and signed with our webhook secret (V2 canonical, or raw bytes). */
export async function verifySignature(raw: Uint8Array, headers: Headers, secret: string, nowSec = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const ts = Number(headers.get('x-timestamp'));
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) return false;
  const v2 = (headers.get('x-signature-v2') || '').toLowerCase();
  const v1 = (headers.get('x-signature') || '').toLowerCase();
  if (v2) {
    let parsed: unknown;
    try { parsed = JSON.parse(new TextDecoder().decode(raw)); } catch { return false; }
    if (sameHex(v2, await hmacHex(secret, canonical(parsed)))) return true;
  }
  if (v1 && sameHex(v1, await hmacHex(secret, raw))) return true;
  return false;
}
