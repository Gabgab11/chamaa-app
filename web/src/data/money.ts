import type { Minor } from '../lib/money';
import type { Backend, Result } from './backend';
import type { MemberRole } from './types';

// Steps 17-22: rules, roles, contributions, payout rotation, swaps, goals, payout accounts.
// Every amount is an integer in minor units, computed by the database. The app never does money maths
// beyond adding up numbers the database already checked, so what people see is what the ledger holds.

/** The database functions the app may call for money features. */
export type MoneyFn =
  | 'update_rules' | 'set_role' | 'chama_history'
  | 'start_cycle' | 'record_contribution' | 'confirm_cycle_settled' | 'reverse_contribution'
  | 'cycle_status' | 'cycle_payments' | 'payout_schedule' | 'my_money'
  | 'advance_payout' | 'approve_payout' | 'mark_payout_sent' | 'confirm_payout_received' | 'payout_destination'
  | 'request_swap' | 'answer_swap' | 'decide_swap' | 'cancel_swap' | 'chama_swaps'
  | 'add_payout_account' | 'my_payout_accounts' | 'set_default_payout_account'
  | 'create_goal' | 'add_to_goal' | 'archive_goal' | 'my_goals' | 'goal_lines'
  | 'create_chama_goal' | 'add_chama_goal_payment' | 'decide_chama_goal_payment' | 'close_chama_goal'
  | 'treasurer_overview' | 'resolve_alert' | 'register_push_device' | 'remove_push_device'
  | 'my_dues' | 'pay_status' | 'chama_settlement'
  | 'remind_member' | 'settle_penalty' | 'chama_standing' | 'chama_penalties' | 'my_streaks' | 'set_late_rules'
  | 'move_turn_to_end' | 'remove_after_round' | 'payout_not_received' | 'resume_payout' | 'payout_tries'
  | 'raise_dispute' | 'chama_disputes' | 'resolve_dispute' | 'submit_support_request' | 'my_support_requests'
  | 'accept_terms' | 'my_terms' | 'receipt' | 'my_statement' | 'chama_statement' | 'my_email_reminders' | 'set_email_reminders'
  | 'chama_close_check' | 'close_chama' | 'my_kyc';

type Json = Record<string, unknown>;
const str = (v: unknown) => (v == null ? '' : String(v));
const num = (v: unknown) => Number(v) || 0;
const rows = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const time = (v: unknown) => (v == null ? null : Date.parse(str(v)) || null);

export type PayoutState =
  | 'scheduled' | 'eligibility_check' | 'awaiting_contributions' | 'awaiting_settlement' | 'reconciliation'
  | 'awaiting_authorisation' | 'authorised' | 'processing' | 'awaiting_recipient' | 'successful'
  | 'failed' | 'suspended' | 'under_review' | 'reversed' | 'cancelled';

export type DueStatus = 'paid' | 'part' | 'due' | 'late';
export interface Due { userId: string; firstName: string; lastName: string; owed: Minor; paid: Minor; settled: Minor; status: DueStatus }
export interface Check { key: string; ok: boolean; detail?: string }
export interface CyclePayout {
  id: string; state: PayoutState; gross: Minor; fee: Minor; net: Minor; reference: string;
  checks: Check[]; approvals: number; needed: number; approvedByMe: boolean;
}
export interface CycleStatus {
  id: string; number: number; round: number; turn: number; size: number; dueAt: number; closed: boolean;
  contribution: Minor; recipientId: string; recipientFirst: string; dues: Due[]; payout: CyclePayout | null;
}

export function parseCycleStatus(v: unknown): CycleStatus | null {
  const b = obj(v);
  const c = obj(b.cycle);
  if (!c.id) return null;
  const p = b.payout ? obj(b.payout) : null;
  const el = p ? obj(p.eligibility) : {};
  return {
    id: str(c.id), number: num(c.number), round: num(c.round), turn: num(c.turn), size: num(c.size),
    dueAt: time(c.due_at) ?? 0, closed: c.closed === true, contribution: num(c.contribution),
    recipientId: str(c.recipient_id), recipientFirst: str(c.recipient_first),
    dues: rows(b.dues).map((d) => ({
      userId: str(d.user_id), firstName: str(d.first_name), lastName: str(d.last_name),
      owed: num(d.owed), paid: num(d.paid), settled: num(d.settled), status: (str(d.status) || 'due') as DueStatus,
    })),
    payout: p ? {
      id: str(p.id), state: str(p.state) as PayoutState, gross: num(p.gross), fee: num(p.fee), net: num(p.net), reference: str(p.reference),
      checks: rows(el.checks).map((x) => ({ key: str(x.key), ok: x.ok === true, detail: x.detail == null ? undefined : str(x.detail) })),
      approvals: num(p.approvals), needed: num(p.needed), approvedByMe: p.approved_by_me === true,
    } : null,
  };
}

export interface CyclePayment {
  id: string; memberId: string; firstName: string; lastName: string; amount: Minor; method: string; reference: string;
  status: string; recordedBy: string; at: number;
}
export const parsePayments = (v: unknown): CyclePayment[] => rows(v).map((r) => ({
  id: str(r.id), memberId: str(r.member_id), firstName: str(r.first_name), lastName: str(r.last_name), amount: num(r.amount_minor),
  method: str(r.method), reference: str(r.reference), status: str(r.status), recordedBy: str(r.recorded_by_first), at: time(r.created_at) ?? 0,
}));

export type TurnStatus = 'paid' | 'current' | 'upcoming' | 'planned';
export interface Turn {
  round: number; turn: number; userId: string; firstName: string; lastName: string; amount: Minor;
  dueAt: number | null; estimated: boolean; status: TurnStatus; payoutState: PayoutState | null;
}
export const parseSchedule = (v: unknown): Turn[] => rows(v).map((r) => ({
  round: num(r.round), turn: num(r.turn), userId: str(r.user_id), firstName: str(r.first_name), lastName: str(r.last_name),
  amount: num(r.amount_minor), dueAt: time(r.due_at), estimated: r.estimated === true, status: str(r.status) as TurnStatus,
  payoutState: r.payout_state == null ? null : (str(r.payout_state) as PayoutState),
}));

export interface MyMoney {
  paidAll: Minor; receivedAll: Minor;
  round: null | { number: number; size: number; contribution: Minor; myTurn: number | null; pot: Minor; totalToPay: Minor; owedSoFar: Minor; paidSoFar: Minor; received: Minor; inRound: boolean };
}
export function parseMyMoney(v: unknown): MyMoney {
  const b = obj(v);
  const r = b.round ? obj(b.round) : null;
  return {
    paidAll: num(b.paid_all), receivedAll: num(b.received_all),
    round: r ? {
      number: num(r.number), size: num(r.size), contribution: num(r.contribution), myTurn: r.my_turn == null ? null : num(r.my_turn),
      pot: num(r.pot), totalToPay: num(r.round_total_to_pay), owedSoFar: num(r.owed_so_far), paidSoFar: num(r.paid_so_far),
      received: num(r.received), inRound: r.in_round === true,
    } : null,
  };
}

export type SwapStatus = 'asked' | 'accepted' | 'swapped' | 'declined' | 'rejected' | 'cancelled' | 'expired';
export interface Swap { id: string; requester: string; requesterFirst: string; partner: string; partnerFirst: string; requesterTurn: number; partnerTurn: number; status: SwapStatus; at: number }
export const parseSwaps = (v: unknown): Swap[] => rows(v).map((r) => ({
  id: str(r.id), requester: str(r.requester), requesterFirst: str(r.requester_first), partner: str(r.partner), partnerFirst: str(r.partner_first),
  requesterTurn: num(r.requester_turn), partnerTurn: num(r.partner_turn), status: str(r.status) as SwapStatus, at: time(r.created_at) ?? 0,
}));

export interface Change { at: number; kind: 'rules' | 'role' | 'swap'; actor: string; target: string; detail: Json }
export const parseHistory = (v: unknown): Change[] => rows(v).map((r) => ({
  at: time(r.at) ?? 0, kind: str(r.kind) as Change['kind'], actor: str(r.actor_first), target: str(r.target_first), detail: obj(r.detail),
}));

export interface PayoutAccount { id: string; kind: 'mpesa' | 'bank'; masked: string; holder: string; country: string; isDefault: boolean; availableAt: number }
export const parseAccounts = (v: unknown): PayoutAccount[] => rows(v).map((r) => ({
  id: str(r.id), kind: str(r.kind) as PayoutAccount['kind'], masked: str(r.masked), holder: str(r.holder_name), country: str(r.country),
  isDefault: r.is_default === true, availableAt: time(r.available_at) ?? 0,
}));

export interface Destination { kind: string; masked: string; holder: string; number: string; bank: string }
export const parseDestination = (v: unknown): Destination | null => {
  const r = rows(v)[0];
  return r ? { kind: str(r.kind), masked: str(r.masked), holder: str(r.holder_name), number: str(r.number), bank: str(r.bank_name) } : null;
};

export interface GoalItem {
  id: string; kind: 'personal' | 'group'; name: string; currency: string; target: Minor; saved: Minor; mine: Minor; pending: Minor;
  date: string; chamaId: string | null; chamaName: string | null; closed: boolean;
}
export const parseGoals = (v: unknown): GoalItem[] => rows(v).map((r) => ({
  id: str(r.id), kind: str(r.kind) as GoalItem['kind'], name: str(r.name), currency: str(r.currency), target: num(r.target_minor),
  saved: num(r.saved_minor), mine: num(r.mine_minor), pending: num(r.pending_minor), date: str(r.target_date),
  chamaId: r.chama_id == null ? null : str(r.chama_id), chamaName: r.chama_name == null ? null : str(r.chama_name), closed: r.closed === true,
}));

export interface GoalLine { id: string; firstName: string | null; amount: Minor; reference: string; status: string; at: number; canDecide: boolean }
export const parseGoalLines = (v: unknown): GoalLine[] => rows(v).map((r) => ({
  id: str(r.id), firstName: r.first_name == null ? null : str(r.first_name), amount: num(r.amount_minor), reference: str(r.reference),
  status: str(r.status), at: time(r.created_at) ?? 0, canDecide: r.can_decide === true,
}));

export interface Alert { id: string; kind: string; severity: 'low' | 'medium' | 'high'; detail: string; at: number }
export const parseAlerts = (v: unknown): Alert[] => rows(v).map((r) => ({
  id: str(r.id), kind: str(r.kind), severity: str(r.severity) as Alert['severity'], detail: str(r.detail), at: time(r.created_at) ?? 0,
}));

/** Text answer from a function (e.g. 'recorded', 'over_amount'). */
export async function answer(b: Backend, fn: MoneyFn, args: Record<string, unknown>): Promise<Result<string>> {
  const r = await b.rpc(fn, args);
  return r.ok ? { ok: true, value: str(r.value) } : r;
}

export const roles: MemberRole[] = ['member', 'treasurer', 'chair'];

/** A fresh key per payment attempt, so a double tap or a retry is recorded once. */
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export interface Overview {
  joinRequests: number; swapsToApprove: number; goalPayments: number; unsettled: number; openDisputes: number;
  alerts: Alert[]; collectedAll: Minor; paidOutAll: Minor; heldNow: Minor;
}
export function parseOverview(v: unknown): Overview {
  const b = obj(v);
  return {
    joinRequests: num(b.join_requests), swapsToApprove: num(b.swaps_to_approve), goalPayments: num(b.goal_payments), unsettled: num(b.unsettled),
    openDisputes: num(b.open_disputes), alerts: parseAlerts(b.alerts), collectedAll: num(b.collected_all), paidOutAll: num(b.paid_out_all), heldNow: num(b.held_now),
  };
}

export interface DueItem {
  chamaId: string; chamaName: string; cycleId: string; turn: number; dueAt: number; recipientFirst: string; currency: string;
  left: Minor; canPay: boolean; reason: string; feeMpesa: Minor; feeCard: Minor; holdUntil: number | null;
}
export const parseDues = (v: unknown): DueItem[] => rows(v).map((r) => ({
  chamaId: str(r.chama_id), chamaName: str(r.chama_name), cycleId: str(r.cycle_id), turn: num(r.turn), dueAt: time(r.due_at) ?? 0,
  recipientFirst: str(r.recipient_first), currency: str(r.currency), left: num(r.left_minor), canPay: r.can_pay === true,
  reason: str(r.reason), feeMpesa: num(r.fee_mpesa), feeCard: num(r.fee_card), holdUntil: time(r.hold_until),
}));

export interface Settlement { bank: string; masked: string; name: string; activeFrom: number; addedAt: number }
export const parseSettlement = (v: unknown): Settlement | null => {
  const b = obj(v);
  return b.masked ? { bank: str(b.bank), masked: str(b.masked), name: str(b.name), activeFrom: time(b.active_from) ?? 0, addedAt: time(b.added_at) ?? 0 } : null;
};

// ---------- step 24: standing, streaks, penalties, disputes, support ----------
export interface Standing {
  userId: string; firstName: string; streak: number; best: number; lates: number; unpaid: Minor; onNotice: boolean;
  blocked: boolean; leaving: boolean; graceDays: number; lateLimit: number;
}
export const parseStanding = (v: unknown): Standing[] => rows(v).map((r) => ({
  userId: str(r.user_id), firstName: str(r.first_name), streak: num(r.streak), best: num(r.best), lates: num(r.lates),
  unpaid: num(r.unpaid_minor), onNotice: r.on_notice === true, blocked: r.blocked === true, leaving: r.leaving === true,
  graceDays: num(r.grace_days), lateLimit: num(r.late_limit),
}));

export interface Penalty { id: string; memberId: string; firstName: string; turn: number; amount: Minor; currency: string; status: 'unpaid' | 'paid' | 'waived'; at: number }
export const parsePenalties = (v: unknown): Penalty[] => rows(v).map((r) => ({
  id: str(r.id), memberId: str(r.member_id), firstName: str(r.first_name), turn: num(r.turn), amount: num(r.amount_minor),
  currency: str(r.currency), status: str(r.status) as Penalty['status'], at: time(r.created_at) ?? 0,
}));

export interface Streak { chamaId: string; chamaName: string; streak: number; best: number; onNotice: boolean }
export const parseStreaks = (v: unknown): Streak[] => rows(v).map((r) => ({
  chamaId: str(r.chama_id), chamaName: str(r.chama_name), streak: num(r.streak), best: num(r.best), onNotice: r.on_notice === true,
}));

export interface Dispute { id: string; raisedBy: string; raisedFirst: string; reason: string; status: 'open' | 'resolved'; resolution: string; at: number; what: 'payout' | 'payment'; amount: Minor }
export const parseDisputes = (v: unknown): Dispute[] => rows(v).map((r) => ({
  id: str(r.id), raisedBy: str(r.raised_by), raisedFirst: str(r.raised_first), reason: str(r.reason), status: str(r.status) as Dispute['status'],
  resolution: str(r.resolution), at: time(r.created_at) ?? 0, what: str(r.what) as Dispute['what'], amount: num(r.amount_minor),
}));

export interface SupportItem { ref: string; category: string; priority: string; status: string; message: string; at: number }
export const parseSupport = (v: unknown): SupportItem[] => rows(v).map((r) => ({
  ref: str(r.ref), category: str(r.category), priority: str(r.priority), status: str(r.status), message: str(r.message), at: time(r.created_at) ?? 0,
}));

/** Badges for an on-time streak: earned at 1, 3, 6 and 12 turns. */
export const BADGES = [[1, 'b1'], [3, 'b3'], [6, 'b6'], [12, 'b12']] as const;
export function badgeFor(best: number): { key: (typeof BADGES)[number][1] | null; next: (typeof BADGES)[number] | null } {
  let key: (typeof BADGES)[number][1] | null = null;
  for (const [n, k] of BADGES) if (best >= n) key = k;
  const next = BADGES.find(([n]) => best < n) ?? null;
  return { key, next };
}

// ---------- step 26: receipts and statements ----------
export interface StatementLine {
  at: number; chamaId: string; chamaName: string; currency: string; kind: 'payment' | 'payout' | 'penalty' | 'goal';
  itemId: string; amount: Minor; direction: 'in' | 'out'; who: string; reference: string; status: string; turn: number | null; method: string;
}
/** Does this line count in totals? Undone payments don't, and a payout counts once the receiver has confirmed it. */
export const counts = (l: StatementLine): boolean =>
  l.kind === 'payout' ? l.status === 'successful' : l.status !== 'reversed';
export const parseStatement = (v: unknown): StatementLine[] => rows(v).map((r) => ({
  at: time(r.at) ?? 0, chamaId: str(r.chama_id), chamaName: str(r.chama_name), currency: str(r.currency),
  kind: str(r.kind) as StatementLine['kind'], itemId: str(r.item_id), amount: num(r.amount_minor), direction: str(r.direction) === 'out' ? 'out' : 'in',
  who: str(r.who), reference: str(r.reference), status: str(r.status), turn: r.turn == null ? null : num(r.turn), method: str(r.method),
}));
