import { withCaptcha } from '../lib/captcha';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, appOrigin } from '../config';
import { read, remove, write } from '../lib/storage';
import { newKey } from './money';
import type { Backend, Result } from './backend';
import type { AuthError, ChamaPreview, Dashboard, DecideResult, Frequency, Approval, InviteResult, InviteRow, JoinResult, KycStatus, MemberRole, MemberState, MyChama, Notice, Profile, ResendResult, RosterMember, SignUpInput } from './types';

// Talks to Supabase Auth and the database over HTTPS with the publishable key.
// Every read goes through row-level security, so a member only ever gets their own rows.

interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number; // seconds
  user: { id: string; email: string };
}

const KEY = 'mc-auth';
const TIMEOUT = 15_000;
// Last known profile and "verified" state, so a weak connection never makes someone look logged out or unverified.
// Only for showing the right screen: the server checks every action itself. Removed on log out.
const ME = 'mc-me';
const KYC_OK = 'mc-kyc-ok';
const forget = () => { remove(KEY); remove(ME); remove(KYC_OK); };

/** fetch that gives up, so a reply that never comes can't freeze a screen. */
async function timed(path: string, init: RequestInit, ms: number): Promise<{ status: number; ok: boolean; body: Json }> {
  const ac = new AbortController();
  const id = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(path, { ...init, signal: ac.signal });
    const text = await r.text();
    let body: Json = {};
    try { body = (JSON.parse(text) || {}) as Json; } catch { /* not JSON */ }
    return { status: r.status, ok: r.ok, body };
  } finally {
    clearTimeout(id);
  }
}

type Json = Record<string, unknown>;

async function call(path: string, init: RequestInit & { token?: string } = {}): Promise<{ status: number; body: Json | Json[] | null }> {
  const headers: Record<string, string> = { apikey: SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json', ...(init.headers as Record<string, string>) };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const ac = new AbortController();
  const id = setTimeout(() => ac.abort(), TIMEOUT);
  try {
    const res = await fetch(SUPABASE_URL + path, { ...init, headers, signal: ac.signal });
    const text = await res.text();
    let body: Json | Json[] | null = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    return { status: res.status, body };
  } finally {
    clearTimeout(id);
  }
}

function errorOf(status: number, body: unknown): AuthError {
  const b = (body || {}) as Json;
  const code = String(b.error_code || b.code || b.error || '');
  const msg = String(b.msg || b.message || b.error_description || '').toLowerCase();
  if (status === 429 || code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') return 'rate_limited';
  if (code === 'email_not_confirmed' || msg.includes('not confirmed')) return 'email_not_verified';
  if (code === 'invalid_credentials' || code === 'invalid_grant' || msg.includes('invalid login')) return 'invalid_credentials';
  if (code === 'user_already_exists' || code === 'email_exists') return 'email_exists';
  if (code === 'weak_password') return 'weak_password';
  if (code === 'otp_expired' || code === 'otp_disabled' || msg.includes('expired or is invalid') || msg.includes('token has expired')) return 'bad_code';
  if (code === 'captcha_failed' || msg.includes('captcha')) return 'captcha';
  return 'unknown';
}

function saveSession(b: Json): Session | null {
  const user = (b.user || {}) as Json;
  if (typeof b.access_token !== 'string' || typeof b.refresh_token !== 'string' || typeof user.id !== 'string') return null;
  const s: Session = {
    access_token: b.access_token,
    refresh_token: b.refresh_token,
    expires_at: Number(b.expires_at) || Math.floor(Date.now() / 1000) + (Number(b.expires_in) || 3600),
    user: { id: user.id, email: String(user.email || '') },
  };
  write(KEY, s);
  return s;
}

let refreshing: Promise<Session | null> | null = null;
let kycTest = false; // set from the server's answer

/** A valid session, refreshed when it is about to expire. */
async function session(): Promise<Session | null> {
  const s = read<Session | null>(KEY, null);
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s;
  refreshing ??= (async () => {
    try {
      const r = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh_token }) });
      if (r.status === 200 && r.body) return saveSession(r.body as Json);
      if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) forget(); // refresh token revoked or used
      return null;
    } catch {
      return null; // offline: keep the session, try again later
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export type AuthRedirect = 'confirmed' | 'recovery' | 'error' | null;

/**
 * Reads an email link (confirm sign-up, confirm new email, reset password) from the address bar.
 * Security: a link only ever signs someone in for a password reset, and only after the account is
 * shown to them (see NewPassword). Confirmation links never sign in: that stops someone mailing a
 * victim a link into the attacker's own account. The confirmation's own session is thrown away.
 */
export async function takeAuthRedirect(): Promise<AuthRedirect> {
  const h = new URLSearchParams(location.hash.slice(1));
  const clean = () => { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ } };
  if (h.get('error') || h.get('error_description')) { clean(); return 'error'; }
  const token = h.get('access_token');
  const refresh = h.get('refresh_token');
  const type = h.get('type');
  if (!token && !refresh && !type) return null;
  clean();
  if (!token || !refresh || !/^[A-Za-z0-9._-]{20,4096}$/.test(token) || !/^[A-Za-z0-9_-]{6,512}$/.test(refresh)) return 'error';
  if (type === 'signup' || type === 'email_change' || type === 'invite') {
    // The email is confirmed by the time we get here; end the link's session instead of keeping it.
    try { await call('/auth/v1/logout?scope=local', { method: 'POST', token }); } catch { /* ignore */ }
    return 'confirmed';
  }
  if (type !== 'recovery') return 'error';
  try {
    const u = await call('/auth/v1/user', { token });
    if (u.status !== 200 || !u.body) return 'error';
    saveSession({ access_token: token, refresh_token: refresh, expires_at: h.get('expires_at'), expires_in: h.get('expires_in'), user: u.body });
  } catch {
    return 'error';
  }
  return 'recovery';
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: AuthError): Result<T> => ({ ok: false, error });
const redirect = () => `redirect_to=${encodeURIComponent(appOrigin() + '/')}`;

// ---------- chamas: database functions (RPC) ----------
// These save something new each time they run. Each attempt carries a key, and trying again after a lost reply
// reuses the same key, so the server does the work once (see migration 022).
const ONCE = new Set(['create_chama', 'create_goal', 'create_chama_goal', 'add_to_goal', 'raise_dispute', 'submit_support_request']);
const unanswered = new Map<string, string>();
async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<Result<unknown>> {
  if (!ONCE.has(fn)) return send(fn, args);
  const what = `${read<Session | null>(KEY, null)?.user.id}:${fn}:${JSON.stringify(args)}`;
  const key = unanswered.get(what) ?? newKey();
  unanswered.set(what, key);
  const r = await send('once', { p_key: key, p_fn: fn, p_args: args });
  if (r.ok || r.error !== 'network') unanswered.delete(what);
  if (!r.ok && r.error === 'not_ready') return send(fn, args); // the database doesn't have once() yet
  return r;
}
async function send(fn: string, args: Record<string, unknown>): Promise<Result<unknown>> {
  const s = await session();
  if (!s) return fail('not_signed_in');
  try {
    const r = await call(`/rest/v1/rpc/${fn}`, { method: 'POST', token: s.access_token, body: JSON.stringify(args) });
    if (r.status >= 200 && r.status < 300) return ok(r.body as unknown);
    if (r.status === 401) return fail('not_signed_in');
    if (r.status === 404) return fail('not_ready');
    if (r.status >= 502 && r.status <= 504) return fail('network'); // no answer from the server itself
    // 403 from a function means "not allowed" (e.g. only officials), not a lost session
    if (r.status === 403) return fail(String((r.body as Json | null)?.code || '') === '42501' ? 'unknown' : 'not_signed_in');
    return fail(r.status === 429 ? 'rate_limited' : 'unknown');
  } catch {
    return fail('network');
  }
}
const rows = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
const str = (v: unknown) => (v == null ? '' : String(v));
const num = (v: unknown) => Number(v) || 0;
export function toMyChama(r: Json): MyChama {
  return {
    id: str(r.id), name: str(r.name), code: r.code == null ? null : str(r.code), country: str(r.country), currency: str(r.currency),
    contribution: num(r.contribution_minor), frequency: str(r.frequency) as Frequency, approval: str(r.approval_policy) as Approval,
    role: str(r.role) as MemberRole, state: str(r.state) as MemberState, members: num(r.members), pending: num(r.pending),
    penalty: num(r.penalty_minor), officials: num(r.officials) || 1,
  };
}

const KINDS = new Set(['pay', 'remind', 'payout', 'join', 'goal', 'swap', 'late']);

/** The signed-in member's profile, or null when nobody is signed in. */
async function loadMe(): Promise<Profile | null> {
  const s = await session();
  // No answer from the server: still signed in, so show the app with what we last knew.
  const known = () => { const me = read<Profile | null>(ME, null); const k = read<Session | null>(KEY, null); return me && k && me.id === k.user.id ? me : null; };
  if (!s) return known();
  try {
    const r = await call(`/rest/v1/profiles?id=eq.${s.user.id}&select=id,first_name,last_name,phone,city,country,created_at`, { token: s.access_token });
    const p = Array.isArray(r.body) ? r.body[0] : null;
    if (r.status === 401) { forget(); return null; }
    if (r.status !== 200) return known();
    if (!p) return null;
    const me = {
      id: String(p.id), firstName: String(p.first_name), lastName: String(p.last_name), email: s.user.email,
      phone: String(p.phone), city: String(p.city), country: String(p.country), createdAt: Date.parse(String(p.created_at)) || Date.now(),
    } satisfies Profile;
    write(ME, me);
    return me;
  } catch {
    return known();
  }
}

export function createSupabaseBackend(): Backend {
  return {
    mode: 'supabase',

    async currentUser() {
      const fresh = loadMe();
      const me = read<Profile | null>(ME, null);
      const s = read<Session | null>(KEY, null);
      if (!me || !s || me.id !== s.user.id) return fresh;
      // Slow line: after 5 seconds open the app with what we last knew instead of a blank screen.
      let opened = false;
      const slow = new Promise<Profile>((done) => setTimeout(() => { opened = true; done(me); }, 5000));
      void fresh.then((x) => { if (opened && !x && !read(KEY, null)) location.reload(); }); // signed out elsewhere after all
      return Promise.race([fresh, slow]);
    },

    async signUp(input: SignUpInput) {
      const email = input.email.trim().toLowerCase();
      try {
        const r = await call(`/auth/v1/signup?${redirect()}`, {
          method: 'POST',
          body: await withCaptcha({
            email, password: input.password,
            data: { first_name: input.firstName.trim(), last_name: input.lastName.trim(), phone: input.phone, city: input.city.trim(), country: input.country },
          }),
        });
        // For an email that already has an account Supabase still answers "ok", but with no sign-in identity, and it
        // sends no code. Say so, or the person waits for a code that never comes.
        if (r.status >= 200 && r.status < 300) {
          const b = (r.body ?? {}) as Json;
          const made = ((b.user as Json | undefined) ?? b).identities;
          return Array.isArray(made) && made.length === 0 ? fail('email_exists') : ok({ email });
        }
        return fail(errorOf(r.status, r.body));
      } catch {
        return fail('network');
      }
    },

    async resendVerification(email) {
      try {
        const r = await call(`/auth/v1/resend?${redirect()}`, { method: 'POST', body: await withCaptcha({ type: 'signup', email: email.trim().toLowerCase() }) });
        return r.status < 300 ? ok(null) : fail(errorOf(r.status, r.body));
      } catch {
        return fail('network');
      }
    },

    async logIn(emailRaw, password) {
      try {
        const r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: await withCaptcha({ email: emailRaw.trim().toLowerCase(), password }) });
        if (r.status !== 200 || !r.body) return fail(errorOf(r.status, r.body));
        if (!saveSession(r.body as Json)) return fail('unknown');
        const me = await this.currentUser();
        return me ? ok(me) : fail('unknown');
      } catch {
        return fail('network');
      }
    },

    async requestPasswordReset(email) {
      try {
        const r = await call(`/auth/v1/recover?${redirect()}`, { method: 'POST', body: await withCaptcha({ email: email.trim().toLowerCase() }) });
        return r.status === 429 ? fail('rate_limited') : ok(null); // same answer whether or not the account exists
      } catch {
        return fail('network');
      }
    },

    async requestLoginCode(email) {
      try {
        const r = await call('/auth/v1/otp', { method: 'POST', body: await withCaptcha({ email: email.trim().toLowerCase(), create_user: false }) });
        // Same answer whether or not the account exists; only problems on our side are reported.
        if (r.status === 429) return fail('rate_limited');
        if (r.status >= 400 && errorOf(r.status, r.body) === 'captcha') return fail('captcha');
        return ok(null);
      } catch {
        return fail('network');
      }
    },

    async verifyCode(email, code, kind) {
      try {
        const token = code.replace(/\D/g, '');
        const r = await call('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: kind, email: email.trim().toLowerCase(), token }) });
        if (r.status !== 200 || !r.body) { const e = errorOf(r.status, r.body); return fail(e === 'unknown' || e === 'invalid_credentials' ? 'bad_code' : e); }
        if (!saveSession(r.body as Json)) return fail('unknown');
        const me = await this.currentUser();
        return me ? ok(me) : fail('unknown');
      } catch {
        return fail('network');
      }
    },

    async logOut() {
      const s = read<Session | null>(KEY, null);
      forget();
      if (s) await call('/auth/v1/logout?scope=local', { method: 'POST', token: s.access_token }).catch(() => undefined);
    },

    async dashboard(userId) {
      const empty: Dashboard = { chamas: [], goals: [], notices: [], payments: [], payouts: [] };
      const s = await session();
      if (!s || s.user.id !== userId) return empty;
      try {
        const r = await call('/rest/v1/notices?select=id,kind,body,read_at,created_at&order=created_at.desc&limit=50', { token: s.access_token });
        const rows = Array.isArray(r.body) ? r.body : [];
        empty.notices = rows.map((n): Notice => ({
          id: String(n.id),
          kind: (KINDS.has(String(n.kind)) ? n.kind : n.kind === 'welcome' ? 'join' : 'remind') as Notice['kind'],
          text: String(n.body),
          at: Date.parse(String(n.created_at)) || Date.now(),
          read: !!n.read_at,
        }));
      } catch { /* offline: show what we have */ }
      return empty;
    },

    async markNoticesRead(userId) {
      const s = await session();
      if (!s || s.user.id !== userId) return;
      await call(`/rest/v1/notices?user_id=eq.${userId}&read_at=is.null`, {
        method: 'PATCH', token: s.access_token, headers: { prefer: 'return=minimal' }, body: JSON.stringify({ read_at: new Date().toISOString() }),
      }).catch(() => undefined);
    },

    async kycStatus(): Promise<KycStatus | null> {
      const s = await session();
      const id = (s ?? read<Session | null>(KEY, null))?.user.id;
      const last = id && read<string>(KYC_OK, '') === id ? 'verified' as const : null; // null = couldn't find out
      const seen = (st: KycStatus) => { if (st === 'verified') write(KYC_OK, id); else remove(KYC_OK); return st; };
      if (!s) return last;
      try {
        const r = await timed('/api/kyc/status', { headers: { authorization: `Bearer ${s.access_token}` } }, 8000);
        const st = String(r.body.status || '');
        if (r.ok) kycTest = r.body.test === true;
        if (r.ok && ['none', 'pending', 'in_review', 'verified', 'rejected'].includes(st)) return seen(st as KycStatus);
      } catch { /* fall through to the stored row */ }
      try {
        const r = await call(`/rest/v1/kyc_records?user_id=eq.${s.user.id}&select=status`, { token: s.access_token });
        const row = Array.isArray(r.body) ? r.body[0] : null;
        if (r.status !== 200) return last;
        return seen((row ? String(row.status) : 'none') as KycStatus);
      } catch {
        return last;
      }
    },

    kycIsTest: () => kycTest,

    async startKyc() {
      const s = await session();
      if (!s) return fail('not_signed_in');
      try {
        const r = await timed('/api/kyc/start', { method: 'POST', headers: { authorization: `Bearer ${s.access_token}` } }, 30_000);
        const b = r.body;
        if (b.error === 'join_first' || b.error === 'no_tries' || b.error === 'paused') return fail(b.error);
        if (r.status === 503) return fail('not_ready');
        if (r.status === 429) return fail('rate_limited');
        if (!r.ok) return fail('unknown');
        const url = typeof b.url === 'string' && /^https:\/\/[a-z0-9.-]+\.didit\.me\//.test(b.url) ? b.url : undefined;
        return ok({ status: String(b.status || 'pending') as KycStatus, url });
      } catch {
        return fail('network');
      }
    },

    // ---------- chamas ----------
    async myChamas() {
      const r = await rpc('my_chamas');
      return r.ok ? ok(rows(r.value).map(toMyChama)) : r;
    },

    async createChama(c) {
      const r = await rpc('create_chama', {
        p_name: c.name.trim(), p_country: c.country, p_currency: c.currency, p_contribution_minor: c.contribution,
        p_frequency: c.frequency, p_first_due: c.firstDue, p_approval: c.approval, p_penalty_minor: c.penalty,
      });
      return r.ok && typeof r.value === 'string' ? ok({ id: r.value }) : r.ok ? fail('unknown') : r;
    },

    async previewChama(code) {
      const r = await rpc('chama_preview', { p_code: code });
      if (!r.ok) return r;
      const p = rows(r.value)[0];
      if (!p) return ok(null);
      const v: ChamaPreview = {
        id: str(p.id), name: str(p.name), country: str(p.country), currency: str(p.currency), contribution: num(p.contribution_minor),
        frequency: str(p.frequency) as Frequency, members: num(p.members), myState: p.my_state == null ? null : (str(p.my_state) as MemberState),
      };
      return ok(v);
    },

    async requestJoin(code) {
      const r = await rpc('request_join', { p_code: code });
      return r.ok ? ok(str(r.value) as JoinResult) : r;
    },

    async decideJoin(chamaId, userId, accept) {
      const r = await rpc('decide_join', { p_chama: chamaId, p_user: userId, p_accept: accept });
      return r.ok ? ok(str(r.value) as DecideResult) : r;
    },

    async roster(chamaId) {
      const r = await rpc('chama_roster', { p_chama: chamaId });
      if (!r.ok) return r;
      return ok(rows(r.value).map((m): RosterMember => ({
        userId: str(m.user_id), firstName: str(m.first_name), lastName: str(m.last_name),
        role: str(m.role) as MemberRole, state: str(m.state) as MemberState, pos: num(m.rotation_pos),
      })));
    },

    async inviteContact(chamaId, contact) {
      const r = await rpc('invite_contact', { p_chama: chamaId, p_contact: contact });
      return r.ok ? ok(str(r.value) as InviteResult) : r;
    },

    async resendInvite(inviteId) {
      const r = await rpc('resend_invite', { p_invite: inviteId });
      return r.ok ? ok(str(r.value) as ResendResult) : r;
    },

    async invites(chamaId) {
      const s = await session();
      if (!s) return fail('not_signed_in');
      try {
        const r = await call(`/rest/v1/invites?select=id,contact,accepted_by,created_at&chama_id=eq.${encodeURIComponent(chamaId)}&order=created_at.desc&limit=100`, { token: s.access_token });
        if (r.status !== 200) return fail('unknown');
        return ok(rows(r.body).map((i): InviteRow => ({ id: str(i.id), contact: str(i.contact), accepted: i.accepted_by != null, at: Date.parse(str(i.created_at)) || 0 })));
      } catch {
        return fail('network');
      }
    },

    async rpc(fn, args = {}) {
      return rpc(fn, args);
    },

    async api(path, body) {
      const s = await session();
      if (!s) return fail('not_signed_in');
      try {
        const r = await timed(path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { authorization: `Bearer ${s.access_token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
          body: body === undefined ? undefined : JSON.stringify(body),
        }, 25_000);
        const b = r.body;
        if (r.status === 401) return fail('not_signed_in');
        if (r.status === 503) return fail('not_ready');
        return ok({ status: r.status, body: b });
      } catch {
        return fail('network');
      }
    },

    async setNewPassword(password) {
      const s = await session();
      if (!s) return fail('not_signed_in');
      try {
        const r = await call('/auth/v1/user', { method: 'PUT', token: s.access_token, body: JSON.stringify({ password }) });
        return r.status === 200 ? ok(null) : fail(errorOf(r.status, r.body));
      } catch {
        return fail('network');
      }
    },
  };
}
