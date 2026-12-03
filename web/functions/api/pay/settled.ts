// POST /api/pay/settled {chama}: an official asks whether Paystack has paid the group's in-app payments into
// the group's own account. Each payment Paystack lists in a successful settlement is marked as in the account.
import { json, paystack, ready, srv, userFrom, UUID, type PayEnv } from '../../../functions-lib/pay';

interface Unsettled { ok: boolean; reason?: string; subaccount?: string | null; refs?: string[]; since?: string | null }

export const onRequestPost = async ({ request, env }: { request: Request; env: PayEnv }): Promise<Response> => {
  if (!ready(env)) return json({ error: 'not_configured' }, 503);
  const me = await userFrom(request, env);
  if (!me) return json({ error: 'not_signed_in' }, 401);
  let chama = '';
  try { chama = String(((await request.json()) as { chama?: unknown }).chama ?? ''); } catch { /* bad body */ }
  if (!UUID.test(chama)) return json({ error: 'bad_request' }, 400);
  const u = await srv<Unsettled>(env, 'pay_unsettled', { p_user: me.id, p_chama: chama });
  if (!u.ok) return json({ error: u.reason || 'officials_only' }, 403);
  const waiting = new Set(u.refs ?? []);
  if (!u.subaccount || waiting.size === 0) return json({ settled: 0, waiting: waiting.size });

  const sub = await paystack<{ id?: number }>(env, `/subaccount/${encodeURIComponent(u.subaccount)}`);
  if (!sub.ok || !sub.data?.id) return json({ error: 'provider' }, 502);
  const from = (u.since ? new Date(u.since) : new Date(Date.now() - 30 * 864e5)).toISOString().slice(0, 10);
  const found: string[] = [];
  for (let page = 1; page <= 5 && found.length < waiting.size; page++) {
    const list = await paystack<Array<{ id: number; status: string }>>(env, `/settlement?subaccount=${sub.data.id}&status=success&from=${from}&perPage=50&page=${page}`);
    if (!list.ok || !list.data) break;
    for (const st of list.data) {
      for (let tp = 1; tp <= 10; tp++) {
        const tx = await paystack<Array<{ reference?: string; status?: string }>>(env, `/settlement/${st.id}/transactions?perPage=100&page=${tp}`);
        if (!tx.ok || !tx.data || tx.data.length === 0) break;
        for (const x of tx.data) if (x.reference && waiting.has(x.reference) && !found.includes(x.reference)) found.push(x.reference);
        if (tx.data.length < 100) break;
      }
    }
    if (list.data.length < 50) break;
  }
  const settled = found.length ? await srv<number>(env, 'pay_mark_settled', { p_refs: found }) : 0;
  return json({ settled, waiting: waiting.size - settled });
};
