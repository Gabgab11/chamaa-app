// GET /api/pay/banks: Kenyan banks and mobile-money options a chama can receive into (from Paystack).
import { json, paystack, ready, userFrom, type PayEnv } from '../../../functions-lib/pay';

export const onRequestGet = async ({ request, env }: { request: Request; env: PayEnv }): Promise<Response> => {
  if (!ready(env)) return json({ error: 'not_configured' }, 503);
  if (!(await userFrom(request, env))) return json({ error: 'not_signed_in' }, 401);
  const r = await paystack<Array<{ name: string; code: string; type?: string; active?: boolean; currency?: string }>>(env, '/bank?country=kenya&perPage=200');
  if (!r.ok || !r.data) return json({ error: 'provider_error' }, 502);
  const banks = r.data.filter((b) => b.active !== false && b.code).map((b) => ({ code: b.code, name: b.name, type: b.type || 'bank' }));
  return json({ banks });
};
