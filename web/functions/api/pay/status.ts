// POST /api/pay/status {reference}: after coming back from Paystack, check (and record) the member's payment,
// in case the webhook hasn't arrived yet.
import { confirmDetailed, failWhy, json, paystack, ready, REF, srvSelect, userFrom, type PayEnv } from '../../../functions-lib/pay';

export const onRequestPost = async ({ request, env }: { request: Request; env: PayEnv }): Promise<Response> => {
  if (!ready(env)) return json({ error: 'not_configured' }, 503);
  const me = await userFrom(request, env);
  if (!me) return json({ error: 'not_signed_in' }, 401);
  let ref = '';
  try { ref = String(((await request.json()) as { reference?: unknown }).reference ?? ''); } catch { /* bad body */ }
  if (!REF.test(ref)) return json({ error: 'bad_request' }, 400);
  const rows = await srvSelect<{ status: string; amount_minor: number; total_minor: number; currency: string; chama_id: string }>(
    env, `payment_intents?reference=eq.${encodeURIComponent(ref)}&member_id=eq.${me.id}&select=status,amount_minor,total_minor,currency,chama_id`);
  const row = rows[0];
  if (!row) return json({ status: 'unknown' });
  if (row.status === 'pending') {
    const c = await confirmDetailed(env, ref);
    const r = c.result;
    const status = r === 'paid' || r === 'already' ? 'paid' : r === 'failed' ? 'failed' : r === 'refund_needed' || r === 'mismatch' ? 'refund_needed' : 'pending';
    return json({ status, why: c.why, amount: row.amount_minor, total: row.total_minor, currency: row.currency, chama_id: row.chama_id });
  }
  if (row.status === 'failed') {
    // Already marked failed (usually by the webhook): ask Paystack why, so the member gets a clear reason.
    const v = await paystack<{ status?: string; gateway_response?: string; reference?: string }>(env, `/transaction/verify/${encodeURIComponent(ref)}`);
    const why = v.ok && v.data?.reference === ref ? failWhy(String(v.data.gateway_response || ''), String(v.data.status || '')) : 'other';
    return json({ status: 'failed', why, amount: row.amount_minor, total: row.total_minor, currency: row.currency, chama_id: row.chama_id });
  }
  return json({ status: row.status, amount: row.amount_minor, total: row.total_minor, currency: row.currency, chama_id: row.chama_id });
};
