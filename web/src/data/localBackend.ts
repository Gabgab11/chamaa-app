import { read, readString, remove, write, writeString } from '../lib/storage';
import type { Backend, Result } from './backend';
import type { Dashboard, InviteRow, MyChama, Notice, Profile, RosterMember, SignUpInput } from './types';

// Device-only stand-in for the server. Passwords are salted + hashed (PBKDF2) so the
// raw password is never stored, even on the phone. Replaced by Supabase Auth.
interface StoredAccount extends Profile {
  salt: string;
  hash: string;
  verified: boolean;
}

const ACCOUNTS = 'chamaa-v2-accounts';
const SESSION = 'chamaa-v2-session';
const dataKey = (id: string) => `chamaa-v2-data:${id}`;
// Device-only chamas for local testing: only the signed-in person, nobody invented.
const CHAMAS = 'chamaa-v2-chamas';
interface LocalChama { chama: MyChama; owner: string; invites: InviteRow[] }
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => 'CH-' + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => ALPHA[b % 32]).join('');
const cleanCode = (c: string) => { let v = c.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v.startsWith('CH')) v = v.slice(2); return 'CH-' + v; };

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 120_000 }, key, 256);
  return hex(bits);
}

function newId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
}

const accounts = () => read<Record<string, StoredAccount>>(ACCOUNTS, {});
const strip = ({ salt: _s, hash: _h, verified: _v, ...p }: StoredAccount): Profile => p;
const emptyDashboard = (): Dashboard => ({ chamas: [], goals: [], notices: [], payments: [], payouts: [] });

const ok = <T>(value: T): Result<T> => ({ ok: true, value });

export function createLocalBackend(welcomeText: (first: string) => string): Backend {
  return {
    mode: 'local',

    async currentUser() {
      const email = readString(SESSION);
      const acc = email ? accounts()[email] : undefined;
      return acc ? strip(acc) : null;
    },

    async signUp(input: SignUpInput) {
      const email = input.email.trim().toLowerCase();
      const all = accounts();
      if (all[email]?.verified) return { ok: false, error: 'email_exists' };
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
      const acc: StoredAccount = {
        id: all[email]?.id ?? newId(),
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        email,
        phone: input.phone,
        city: input.city.trim(),
        country: input.country,
        createdAt: Date.now(),
        salt,
        hash: await hashPassword(input.password, salt),
        // On this device there is no email server, so the link is treated as tapped.
        verified: true,
      };
      all[email] = acc;
      write(ACCOUNTS, all);
      return ok({ email });
    },

    async resendVerification() {
      return ok(null);
    },

    async logIn(emailRaw, password) {
      const email = emailRaw.trim().toLowerCase();
      const acc = accounts()[email];
      if (!acc || (await hashPassword(password, acc.salt)) !== acc.hash) return { ok: false, error: 'invalid_credentials' };
      if (!acc.verified) return { ok: false, error: 'email_not_verified' };
      writeString(SESSION, email);
      const d = read<Dashboard | null>(dataKey(acc.id), null);
      if (!d) {
        const welcome: Notice = { id: newId(), kind: 'join', text: welcomeText(acc.firstName), at: Date.now(), read: false };
        write(dataKey(acc.id), { ...emptyDashboard(), notices: [welcome] });
      }
      return ok(strip(acc));
    },

    async requestPasswordReset() {
      // Same answer whether or not the account exists, so emails can't be probed.
      return ok(null);
    },

    // Device-only mode has no email; codes are only used with the real server.
    async requestLoginCode() { return ok(null); },
    async verifyCode() { return { ok: false, error: 'bad_code' }; },

    async logOut() {
      remove(SESSION);
    },

    async dashboard(userId) {
      return read<Dashboard>(dataKey(userId), emptyDashboard());
    },

    async kycStatus() {
      return 'none';
    },

    async startKyc() {
      // Identity checks need the real server.
      return { ok: false, error: 'not_ready' };
    },

    async myChamas() {
      const me = readString(SESSION);
      if (!me) return { ok: false, error: 'not_signed_in' };
      return { ok: true, value: read<LocalChama[]>(CHAMAS, []).filter((c) => c.owner === me).map((c) => c.chama) };
    },

    async createChama(input) {
      const me = readString(SESSION);
      if (!me) return { ok: false, error: 'not_signed_in' };
      const all = read<LocalChama[]>(CHAMAS, []);
      const chama: MyChama = {
        id: newId(), name: input.name.trim(), code: newCode(), country: input.country, currency: input.currency,
        contribution: input.contribution, frequency: input.frequency, approval: input.approval, role: 'treasurer', state: 'active', members: 1, pending: 0, penalty: input.penalty, officials: 1,
      };
      write(CHAMAS, [{ chama, owner: me, invites: [] }, ...all]);
      return { ok: true, value: { id: chama.id } };
    },

    async previewChama(code) {
      const me = readString(SESSION);
      const c = read<LocalChama[]>(CHAMAS, []).find((x) => x.chama.code === cleanCode(code));
      if (!c) return { ok: true, value: null };
      const { id, name, country, currency, contribution, frequency, members } = c.chama;
      return { ok: true, value: { id, name, country, currency, contribution, frequency, members, myState: c.owner === me ? 'active' : null } };
    },

    async requestJoin(code) {
      const me = readString(SESSION);
      const c = read<LocalChama[]>(CHAMAS, []).find((x) => x.chama.code === cleanCode(code));
      if (!c) return { ok: true, value: 'not_found' };
      return { ok: true, value: c.owner === me ? 'already_member' : 'requested' };
    },

    async decideJoin() {
      return { ok: true, value: 'not_pending' };
    },

    async roster(chamaId) {
      const me = readString(SESSION);
      const c = read<LocalChama[]>(CHAMAS, []).find((x) => x.chama.id === chamaId && x.owner === me);
      const acc = me ? accounts()[me] : undefined;
      if (!c || !acc) return { ok: true, value: [] };
      const r: RosterMember = { userId: acc.id, firstName: acc.firstName, lastName: acc.lastName, role: 'treasurer', state: 'active', pos: 1 };
      return { ok: true, value: [r] };
    },

    async inviteContact(chamaId, contact) {
      const all = read<LocalChama[]>(CHAMAS, []);
      const c = all.find((x) => x.chama.id === chamaId);
      if (!c) return { ok: false, error: 'unknown' };
      const v = contact.trim(); const d = v.replace(/\D/g, '');
      if (!(/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v) || (d.length >= 7 && d.length <= 15 && /^[+\d\s()-]+$/.test(v)))) return { ok: true, value: 'bad_contact' };
      if (c.invites.some((i) => i.contact.toLowerCase() === v.toLowerCase())) return { ok: true, value: 'already_invited' };
      c.invites.unshift({ id: newId(), contact: v.includes('@') ? v.toLowerCase() : v, accepted: false, at: Date.now() });
      write(CHAMAS, all);
      return { ok: true, value: 'invited' };
    },

    async invites(chamaId) {
      const c = read<LocalChama[]>(CHAMAS, []).find((x) => x.chama.id === chamaId);
      return { ok: true, value: c ? c.invites : [] };
    },

    async setNewPassword() {
      return { ok: false, error: 'not_ready' };
    },

    async markNoticesRead(userId) {
      const d = read<Dashboard>(dataKey(userId), emptyDashboard());
      d.notices = d.notices.map((n) => ({ ...n, read: true }));
      write(dataKey(userId), d);
    },

    // Money features need the server: on this device-only test backend they report "not ready".
    async rpc() {
      return { ok: false, error: 'not_ready' };
    },
    async api() {
      return { ok: false, error: 'not_ready' };
    },
  };
}
