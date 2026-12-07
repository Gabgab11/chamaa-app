// POST /api/pay/start {cycle, channel}: start paying this turn's contribution with M-Pesa or card.
// The amount comes from the database (what's left to pay + the fee), never from the app.
import { APP, confirmDetailed, IN_FLIGHT, json, newReference, paystack, ready, srv, srvSelect, userFrom, UUID, type PayEnv } from '../../../functions-lib/pay';

export const onRequestPost = async ({ request, env }: { request: Request; env: PayEnv }): Promise<Response> => {
  if (!ready(env)) return json({ error: 'not_configured' }, 503);
  const me = await userFrom(request, env);
  if (!me) return json({ error: 'not_signed_in' }, 401);
  let b: { cycle?: unknown; channel?: unknown };
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const cycle = String(b.cycle ?? '');
  const channel = b.channel === 'card' ? 'card' : b.channel === 'mpesa' ? 'mpesa' : '';
  if (!UUID.test(cycle) || !channel) return json({ error: 'bad_request' }, 400);

  // Charge once: if this member already started paying this turn in the last 30 minutes, look at that payment
  // first. Paid → say so. Still being processed (e.g. waiting for the M-Pesa PIN) → don't start a second one.
  // Abandoned or failed → it's closed off and a new payment can start.
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const open1 = await srvSelect<{ reference: string }>(env,
    `payment_intents?member_id=eq.${me.id}&cycle_id=eq.${cycle}&status=eq.pending&created_at=gt.${encodeURIComponent(since)}&select=reference&order=created_at.desc&limit=3`);
  for (const p of open1) {
    const c = await confirmDetailed(env, p.reference);
    if (c.result === 'paid' || c.result === 'already') return json({ error: 'already_paid', reference: p.reference }, 409);
    if (c.result === 'refund_needed' || c.result === 'mismatch') return json({ error: 'refund_needed', reference: p.reference }, 409);
    if (c.result === 'pending' && IN_FLIGHT.has(c.state)) return json({ error: 'in_progress', reference: p.reference }, 409);
  }

  const reference = newReference();
  const open = await srv<{ ok: boolean; reason?: string; total?: number; fee?: number; amount?: number; currency?: string; subaccount?: string; chama_name?: string }>(
    env, 'pay_open', { p_user: me.id, p_cycle: cycle, p_channel: channel, p_reference: reference });
  if (!open.ok) return json({ error: open.reason || 'not_allowed' }, 409);

  const init = await paystack<{ authorization_url?: string }>(env, '/transaction/initialize', {
    email: me.email,
    amount: open.total,                 // KES in cents, same as our minor units
    currency: open.currency,
    reference,
    channels: channel === 'mpesa' ? ['mobile_money'] : ['card'],
    subaccount: open.subaccount,        // the chama's own account receives the contribution
    transaction_charge: open.fee,       // the fee the member paid on top stays with the main account...
    bearer: 'account',                  // ...which also pays Paystack's fee, so the chama gets the exact contribution
    callback_url: `${APP}/?pay=${reference}`,
    metadata: { cycle_id: cycle, member_id: me.id, chama: open.chama_name, cancel_action: `${APP}/?pay=${reference}` },
  });
  if (!init.ok || !init.data?.authorization_url || !/^https:\/\/checkout\.paystack\.com\//.test(init.data.authorization_url)) {
    await srv(env, 'pay_failed', { p_reference: reference }).catch(() => undefined);
    console.log('paystack initialize failed', init.status, init.message);
    return json({ error: 'provider_error' }, 502);
  }
  return json({ url: init.data.authorization_url, reference, amount: open.amount, fee: open.fee, total: open.total, currency: open.currency });
};
