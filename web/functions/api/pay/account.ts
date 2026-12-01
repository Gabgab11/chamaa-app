// POST /api/pay/account {chama, bank_code, account_number}: the treasurer or chair sets where the chama's
// payments go. Creates a Paystack subaccount (0% to us), so members' money settles into the chama's own account.
import { json, paystack, ready, srv, srvSelect, userFrom, UUID, type PayEnv } from '../../../functions-lib/pay';

export const onRequestPost = async ({ request, env }: { request: Request; env: PayEnv }): Promise<Response> => {
  if (!ready(env)) return json({ error: 'not_configured' }, 503);
  const me = await userFrom(request, env);
  if (!me) return json({ error: 'not_signed_in' }, 401);
  let b: { chama?: unknown; bank_code?: unknown; account_number?: unknown };
  try { b = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const chama = String(b.chama ?? '');
  const code = String(b.bank_code ?? '').trim();
  const acct = String(b.account_number ?? '').replace(/[\s-]/g, '');
  if (!UUID.test(chama) || !/^[A-Za-z0-9_-]{1,20}$/.test(code) || !/^[A-Za-z0-9]{5,34}$/.test(acct)) return json({ error: 'bad_request' }, 400);

  const allowed = await srv<string>(env, 'pay_can_set_account', { p_user: me.id, p_chama: chama });
  if (allowed !== 'ok') return json({ error: allowed }, 403);
  const [ch] = await srvSelect<{ name: string }>(env, `chamas?id=eq.${chama}&select=name`);
  if (!ch) return json({ error: 'not_found' }, 404);

  const s = await paystack<{ subaccount_code?: string; account_name?: string; settlement_bank?: string }>(env, '/subaccount', {
    business_name: `MyChamaa – ${ch.name}`.slice(0, 100),
    settlement_bank: code,
    account_number: acct,
    percentage_charge: 0,
    description: `Contributions for the chama "${ch.name}" on MyChamaa`,
    metadata: { chama_id: chama },
  });
  if (!s.ok || !s.data?.subaccount_code) return json({ error: 'account_rejected', message: s.message.slice(0, 160) }, 400);
  const saved = await srv<string>(env, 'pay_save_account', {
    p_user: me.id, p_chama: chama, p_code: s.data.subaccount_code, p_bank: s.data.settlement_bank || 'Bank',
    p_masked: `•••• ${acct.slice(-4)}`, p_name: s.data.account_name || null,
  });
  if (saved !== 'saved' && saved !== 'saved_on_hold') return json({ error: saved }, 403);
  return json({ result: saved, bank: s.data.settlement_bank || '', name: s.data.account_name || '' });
};
