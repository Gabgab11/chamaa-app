import type { Backend, Result } from './backend';
import type { Profile } from './types';

// Guest mode: someone looks around the app before signing up. Nothing is loaded or saved; every action
// asks them to create an account first. Nothing is sent to the server.
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const needsAccount = <T>(): Result<T> => ({ ok: false, error: 'not_signed_in' });

export const GUEST: Profile = {
  id: 'guest', firstName: 'Guest', lastName: '', email: '', phone: '', city: '', country: 'KE', createdAt: Date.now(),
};

export function createGuestBackend(): Backend {
  return {
    mode: 'guest',
    async currentUser() { return GUEST; },
    async signUp() { return needsAccount(); },
    async resendVerification() { return needsAccount(); },
    async logIn() { return needsAccount(); },
    async requestPasswordReset() { return needsAccount(); },
    async requestLoginCode() { return needsAccount(); },
    async verifyCode() { return needsAccount(); },
    async logOut() { /* leaving guest mode is handled by the app */ },
    async dashboard() { return { chamas: [], goals: [], notices: [], payments: [], payouts: [] }; },
    async markNoticesRead() { /* nothing to mark */ },
    async kycStatus() { return 'none'; },
    async startKyc() { return needsAccount(); },
    async setNewPassword() { return needsAccount(); },
    async myChamas() { return ok([]); },
    async createChama() { return needsAccount(); },
    async previewChama() { return needsAccount(); },
    async requestJoin() { return needsAccount(); },
    async decideJoin() { return needsAccount(); },
    async roster() { return ok([]); },
    async inviteContact() { return needsAccount(); },
    async invites() { return ok([]); },
    async rpc(fn) {
      if (fn === 'my_goals' || fn === 'my_statement' || fn === 'my_streaks' || fn === 'my_dues' || fn === 'my_support_requests' || fn === 'my_payout_accounts') return ok([]);
      return needsAccount();
    },
    async api() { return needsAccount(); },
  };
}
