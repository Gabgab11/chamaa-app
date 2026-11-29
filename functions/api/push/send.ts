// Team-only: notifies every phone that turned on updates. Removes phones that unsubscribed.
import { broadcast, json, verifyTeamToken, type Env } from '../../../functions-lib/push';

interface Ctx { request: Request; env: Env }

export const onRequestPost = async ({ request, env }: Ctx): Promise<Response> => {
  if (!env.VAPID_PRIVATE_JWK || !env.PUSH_SUBS) return json({ ok: false, error: 'not_configured' }, 503);
  const token = (request.headers.get('authorization') || '').replace(/^Team\s+/i, '');
  if (!(await verifyTeamToken(token, env))) return json({ ok: false, error: 'forbidden' }, 403);
  const r = await broadcast({ ...env, PUSH_SUBS: env.PUSH_SUBS });
  return json({ ok: true, ...r });
};
