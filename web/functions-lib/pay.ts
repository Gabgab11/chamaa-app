// Server-only helpers for Paystack payments. Runs on Cloudflare; never shipped to browsers.
// Secrets from Cloudflare settings: PAYSTACK_SECRET_KEY, SUPABASE_SECRET_KEY.
import { DEFAULT_SUPABASE_URL, json } from './kyc';

export interface PayEnv { PAYSTACK_SECRET_KEY?: string; SUPABASE_SECRET_KEY?: string; SUPABASE_URL?: string }
export { json };

export const PAYSTACK = 'https://api.paystack.co';
export const APP = 'https://app.mychamaa.com';
const sb = (env: PayEnv) => env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
export const ready = (env: PayEnv) => !!(env.PAYSTACK_SECRET_KEY && env.SUPABASE_SECRET_KEY);
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed-in member (from their own access token), with the email Paystack needs for a receipt. */
export async function userFrom(request: Request, env: PayEnv): Promise<{ id: string; email: string } | null> {
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  const r = await fetch(`${sb(env)}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SECRET_KEY!, authorization: `Bearer ${m[1]}` } });
  if (r.status !== 200) return null;
  const u = (await r.json().catch(() => null)) as { id?: string; email?: string } | null;
  return u && typeof u.id === 'string' && UUID.test(u.id) && typeof u.email === 'string' ? { id: u.id, email: u.email } : null;
}

type ServerFn = 'pay_can_set_account' | 'pay_save_account' | 'pay_open' | 'pay_settle' | 'pay_failed' | 'pay_unsettled' | 'pay_mark_settled';
export async function srv<T = unknown>(env: PayEnv, fn: ServerFn, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${sb(env)}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: env.SUPABASE_SECRET_KEY!, 'content-type': 'application/json' }, body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return (await r.json()) as T;
}

export async function srvSelect<T>(env: PayEnv, path: string): Promise<T[]> {
  const r = await fetch(`${sb(env)}/rest/v1/${path}`, { headers: { apikey: env.SUPABASE_SECRET_KEY! } });
  if (!r.ok) throw new Error(`select ${r.status}`);
  return (await r.json()) as T[];
}

export async function paystack<T = unknown>(env: PayEnv, path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T | null; message: string }> {
  const r = await fetch(`${PAYSTACK}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as { status?: boolean; data?: T; message?: string };
  return { ok: r.ok && j.status === true, status: r.status, data: j.data ?? null, message: String(j.message || '') };
}

/** Paystack signs each webhook with HMAC-SHA512 of the raw body, using the secret key. */
export async function signatureOk(raw: ArrayBuffer, header: string | null, secret: string): Promise<boolean> {
  if (!header || !/^[0-9a-f]{128}$/i.test(header)) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, raw));
  const want = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  let diff = 0;
  const got = header.toLowerCase();
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/** Check a transaction with Paystack itself and record it if it succeeded. */
/** Why Paystack says a payment didn't go through, as one of a few plain categories the app can explain. */
export type FailWhy = 'funds' | 'auth' | 'timeout' | 'cancelled' | 'declined' | 'limit' | 'other';
export function failWhy(gateway: string, status: string): FailWhy {
  const g = (gateway || '').toLowerCase();
  if (/insufficient|not enough|low balance|balance/.test(g)) return 'funds';
  if (/limit|exceed/.test(g)) return 'limit';
  if (/pin|otp|auth|3ds|verification|incorrect/.test(g)) return 'auth';
  if (/time ?out|timed out|expired/.test(g)) return 'timeout';
  if (/cancel|abandon|not completed|did not complete/.test(g) || status === 'abandoned') return 'cancelled';
  if (/declin|do not honou?r|restricted|blocked|not permitted/.test(g)) return 'declined';
  return 'other';
}

/** Check a payment with Paystack and record the outcome. `state` is what Paystack says right now. */
export async function confirmDetailed(env: PayEnv, reference: string): Promise<{ result: string; state: string; why?: FailWhy }> {
  const v = await paystack<{ status?: string; amount?: number; currency?: string; id?: number; channel?: string; reference?: string; gateway_response?: string }>(env, `/transaction/verify/${encodeURIComponent(reference)}`);
  if (!v.ok || !v.data) return { result: 'unverified', state: '' };
  if (v.data.reference !== reference) return { result: 'unverified', state: '' };
  const state = String(v.data.status || '');
  if (state === 'success') {
    const result = await srv<string>(env, 'pay_settle', {
      p_reference: reference, p_paid_total: Number(v.data.amount), p_currency: String(v.data.currency || ''),
      p_provider_id: String(v.data.id ?? ''), p_channel: v.data.channel === 'card' ? 'card' : 'mobile_money',
    });
    return { result, state };
  }
  if (state === 'failed' || state === 'abandoned' || state === 'reversed') {
    await srv(env, 'pay_failed', { p_reference: reference });
    return { result: 'failed', state, why: failWhy(String(v.data.gateway_response || ''), state) };
  }
  return { result: 'pending', state };
}

export async function confirm(env: PayEnv, reference: string): Promise<string> {
  return (await confirmDetailed(env, reference)).result;
}

/** Paystack is still working on this payment (for example waiting for the member's M-Pesa PIN). */
export const IN_FLIGHT = new Set(['ongoing', 'pending', 'processing', 'queued']);

export const REF = /^MC-[A-Z0-9-]{10,40}$/;
export function newReference(): string {
  const a = new Uint8Array(10);
  crypto.getRandomValues(a);
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return `MC-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Array.from(a, (b) => abc[b % abc.length]).join('')}`;
}
