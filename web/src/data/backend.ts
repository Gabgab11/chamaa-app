import type { MoneyFn } from './money';
import type { AuthError, ChamaPreview, Dashboard, DecideResult, InviteResult, InviteRow, ResendResult, JoinResult, KycStatus, MyChama, NewChama, Profile, RosterMember, SignUpInput } from './types';

export type Result<T> = { ok: true; value: T } | { ok: false; error: AuthError };

/**
 * Everything the app needs from the server. The local backend keeps data on this device
 * until Supabase is connected; the Supabase backend implements the same contract.
 */
export interface Backend {
  readonly mode: 'local' | 'supabase' | 'guest';
  currentUser(): Promise<Profile | null>;
  signUp(input: SignUpInput): Promise<Result<{ email: string }>>;
  resendVerification(email: string): Promise<Result<null>>;
  logIn(email: string, password: string): Promise<Result<Profile>>;
  requestPasswordReset(email: string): Promise<Result<null>>;
  /** Email a one-time sign-in code to an existing account (no new accounts are made this way). */
  requestLoginCode(email: string): Promise<Result<null>>;
  /** Check an emailed code: 'signup' confirms a new account, 'recovery' is for a forgotten password, 'email' signs in. Signs the person in. */
  verifyCode(email: string, code: string, kind: 'signup' | 'recovery' | 'email'): Promise<Result<Profile>>;
  logOut(): Promise<void>;
  dashboard(userId: string): Promise<Dashboard>;
  markNoticesRead(userId: string): Promise<void>;
  /** Signed-in member's identity check state; null when the server couldn't be reached. */
  kycStatus(): Promise<KycStatus | null>;
  /** True while the server says identity checks run in the provider's test mode. */
  kycIsTest?(): boolean;
  /** Ask the server for a verification link (or the current state if no link is needed). */
  startKyc(): Promise<Result<{ status: KycStatus; url?: string }>>;
  /** After a password-reset link: set the new password. */
  setNewPassword(password: string): Promise<Result<null>>;

  // ---------- chamas ----------
  myChamas(): Promise<Result<MyChama[]>>;
  createChama(input: NewChama): Promise<Result<{ id: string }>>;
  /** Look up a chama by its join code (null when no chama has that code). */
  previewChama(code: string): Promise<Result<ChamaPreview | null>>;
  requestJoin(code: string): Promise<Result<JoinResult>>;
  /** Treasurer or chair: accept or decline a join request. */
  decideJoin(chamaId: string, userId: string, accept: boolean): Promise<Result<DecideResult>>;
  roster(chamaId: string): Promise<Result<RosterMember[]>>;
  inviteContact(chamaId: string, contact: string): Promise<Result<InviteResult>>;
  /** Email an invitation again (at most once a day per person). Only the live app sends emails. */
  resendInvite?(inviteId: string): Promise<Result<ResendResult>>;
  invites(chamaId: string): Promise<Result<InviteRow[]>>;

  // ---------- money (steps 17-22): database functions, checked on the server ----------
  rpc(fn: MoneyFn, args?: Record<string, unknown>): Promise<Result<unknown>>;
  /** The app's own server routes for payments (they hold the provider keys). GET without a body, POST with one. */
  api(path: ApiPath, body?: Record<string, unknown>): Promise<Result<{ status: number; body: Record<string, unknown> }>>;
}

export type ApiPath = '/api/pay/banks' | '/api/pay/account' | '/api/pay/start' | '/api/pay/status' | '/api/pay/settled';
