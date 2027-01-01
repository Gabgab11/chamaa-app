import type { Minor } from '../lib/money';

export interface Profile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string; // E.164-ish: +254712345678
  city: string;
  country: string; // ISO code picked at sign-up
  createdAt: number;
}

export type MemberStatus = 'paid' | 'due' | 'late' | 'invited';

export interface ChamaSummary {
  id: string;
  name: string;
  initials: string;
  currency: string;
  contribution: Minor;
  dueAt: string; // ISO
  myStatus: MemberStatus;
}

export interface Goal {
  id: string;
  name: string;
  currency: string;
  saved: Minor;
  target: Minor;
  date: string; // ISO date
}

export interface Notice {
  id: string;
  kind: 'pay' | 'remind' | 'payout' | 'join' | 'goal' | 'swap' | 'late';
  text: string;
  at: number;
  read: boolean;
}

export interface Payment {
  id: string;
  chamaId: string;
  amount: Minor;
  currency: string;
  at: number;
  mine: boolean;
}

/** What the dashboard needs for the signed-in member. Server-side this comes from RLS-protected views. */
export interface Dashboard {
  chamas: ChamaSummary[];
  goals: Goal[];
  notices: Notice[];
  payments: Payment[];
  payouts: Payment[];
}

export type AuthError = 'invalid_credentials' | 'email_exists' | 'email_not_verified' | 'weak_password' | 'rate_limited' | 'captcha' | 'not_signed_in' | 'not_ready' | 'bad_code' | 'join_first' | 'no_tries' | 'paused' | 'network' | 'unknown';

/** Identity check state, as stored on the server. Only the server can change it. */
export type KycStatus = 'none' | 'pending' | 'in_review' | 'verified' | 'rejected';

export interface SignUpInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  password: string;
  inviteCode?: string;
}

// ---------- Chamas (step 16) ----------
export type MemberRole = 'member' | 'treasurer' | 'chair';
export type MemberState = 'invited' | 'active' | 'suspended' | 'left';
export type Frequency = 'weekly' | 'fortnightly' | 'monthly';
export type Approval = 'auto' | 'one' | 'two';

/** A chama the signed-in member belongs to, or has asked to join (state 'invited'). */
export interface MyChama {
  id: string;
  name: string;
  /** Join code; only shown to real members. */
  code: string | null;
  country: string;
  currency: string;
  contribution: Minor;
  frequency: Frequency;
  approval: Approval;
  role: MemberRole;
  state: MemberState;
  members: number;
  /** Join requests waiting (treasurer and chair only). */
  pending: number;
  /** Late penalty in the chama's currency (0 = none). */
  penalty: Minor;
  /** Active treasurer + chair count. */
  officials: number;
}

export interface NewChama {
  name: string;
  country: string;
  currency: string;
  contribution: Minor;
  frequency: Frequency;
  firstDue: string; // ISO
  approval: Approval;
  penalty: Minor;
}

export interface ChamaPreview {
  id: string;
  name: string;
  country: string;
  currency: string;
  contribution: Minor;
  frequency: Frequency;
  members: number;
  myState: MemberState | null;
}

export interface RosterMember {
  userId: string;
  firstName: string;
  lastName: string;
  role: MemberRole;
  state: MemberState;
  pos: number;
}

export interface InviteRow {
  id: string;
  contact: string;
  accepted: boolean;
  at: number;
}

export type JoinResult = 'requested' | 'already_requested' | 'already_member' | 'not_found' | 'full';
/** What happened when an invitation email was sent again. */
export type ResendResult = 'sent' | 'recent' | 'answered' | 'not_sent' | 'not_found';
export type InviteResult = 'invited' | 'already_invited' | 'bad_contact' | 'too_many';
export type DecideResult = 'accepted' | 'declined' | 'not_pending';
