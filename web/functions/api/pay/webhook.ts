// POST /api/pay/webhook: Paystack tells us a payment happened. Signature checked, then the transaction is
// re-checked with Paystack itself before anything is recorded. Each payment is recorded once.
import { confirm, json, ready, REF, signatureOk, type PayEnv } from '../../../functions-lib/pay';

export const onRequestPost = async ({ request, env }: { request: Request; env: PayEnv }): Promise<Response> => {
  if (!ready(env)) return json({ error: 'not_configured' }, 503);
  const raw = await request.arrayBuffer();
  if (raw.byteLength > 100_000) return json({ error: 'too_large' }, 413);
  if (!(await signatureOk(raw, request.headers.get('x-paystack-signature'), env.PAYSTACK_SECRET_KEY!))) return json({ error: 'bad_signature' }, 401);
  let ev: { event?: string; data?: { reference?: string } };
  try { ev = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: 'bad_request' }, 400); }
  const ref = String(ev.data?.reference || '');
  if (!REF.test(ref)) return json({ ok: true, ignored: true });   // not one of ours
  if (ev.event === 'charge.success' || ev.event === 'charge.failed') {
    const result = await confirm(env, ref);
    return json({ ok: true, result });
  }
  return json({ ok: true, ignored: true });
};
