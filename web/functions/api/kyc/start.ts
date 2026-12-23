// POST /api/kyc/start: create (or reuse) a Didit session for the signed-in member and return its link.
import { DEFAULT_WORKFLOW_ID, DIDIT_API, callbackFor, configured, json, kycRow, memberFrom, rpc, type Env } from '../../../functions-lib/kyc';

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (!configured(env)) return json({ error: 'not_configured' }, 503);
  const me = await memberFrom(request, env);
  if (!me) return json({ error: 'not_signed_in' }, 401);

  const row = await kycRow(env, me.id);
  if (!row) return json({ error: 'no_profile' }, 404);
  if (row.status === 'verified' || row.status === 'in_review') return json({ status: row.status });

  // Every finished check costs money: only chama members, and only 3 declined tries (migration 023).
  const gate = await rpc(env, 'kyc_can_start', { p_user: me.id });
  if (gate !== 'ok') return json({ error: gate }, 403);

  // Didit returns the member's unfinished session again for the same vendor_data, so retries don't pile up.
  const r = await fetch(`${DIDIT_API}/v3/session/`, {
    method: 'POST',
    headers: { 'x-api-key': env.DIDIT_API_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({ workflow_id: env.DIDIT_WORKFLOW_ID || DEFAULT_WORKFLOW_ID, vendor_data: me.id, callback: callbackFor(request) }),
  });
  if (r.status === 429) return json({ error: 'rate_limited' }, 429);
  if (!r.ok) {
    // 403 (or an insufficient_credits body) = the prepaid ID-check credit has run out.
    const why = (await r.text().catch(() => '')).slice(0, 300);
    const paused = /credit/i.test(why);
    console.error(paused ? 'ID CHECKS PAUSED: Didit credit has run out, top up' : 'didit session create failed', r.status);
    if (paused) return json({ error: 'paused' }, 503);
    return json({ error: 'provider_error' }, 502);
  }
  const s = (await r.json()) as { session_id?: string; url?: string };
  if (!s.session_id || !s.url || !/^https:\/\/[a-z0-9.-]+\.didit\.me\//.test(s.url)) return json({ error: 'provider_error' }, 502);

  const saved = await rpc(env, 'kyc_record_session', { p_user: me.id, p_session: s.session_id });
  if (saved === 'already_verified') return json({ status: 'verified' });
  if (saved !== 'ok') return json({ error: 'no_profile' }, 404);
  return json({ status: 'pending', url: s.url });
};
