// POST /api/push/notice {id}: called by the database when a bell message is created.
// Carries no secret: the message is looked up and claimed with the server key, at most once and only
// while fresh, so calling it again (or with a made-up id) sends nothing.
import { json } from '../../../functions-lib/kyc';
import { isGone, sendPush, serverRpc, type PushEnv } from '../../../functions-lib/push';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const onRequestPost = async ({ request, env }: { request: Request; env: PushEnv }): Promise<Response> => {
  if (!env.SUPABASE_SECRET_KEY || !env.VAPID_PRIVATE_JWK) return json({ error: 'not_configured' }, 503);
  let id = '';
  try { id = String(((await request.json()) as { id?: unknown }).id ?? ''); } catch { /* bad body */ }
  if (!UUID.test(id)) return json({ error: 'bad_request' }, 400);
  const claim = (await serverRpc(env, 'push_claim', { p_notice: id })) as { send?: boolean; endpoints?: string[] };
  if (!claim?.send) return json({ sent: 0 });
  let sent = 0;
  for (const ep of (claim.endpoints ?? []).slice(0, 10)) {
    try {
      const r = await sendPush(ep, env);
      if (r.status >= 200 && r.status < 300) sent++;
      else if (isGone(r.status, r.reason)) await serverRpc(env, 'push_forget', { p_endpoint: ep });
    } catch (e) {
      console.log('push failed', String(e));
    }
  }
  return json({ sent });
};
