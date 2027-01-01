// GET /api/kyc/status: the signed-in member's identity state. If a check is still open, ask Didit
// for the latest decision (in case a webhook was missed) and record it through the same safe path.
import { DIDIT_API, configured, isLive, json, kycRow, memberFrom, rpc, STATUSES, type Env } from '../../../functions-lib/kyc';

export const onRequestGet = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (!env.SUPABASE_SECRET_KEY) return json({ error: 'not_configured' }, 503);
  const me = await memberFrom(request, env);
  if (!me) return json({ error: 'not_signed_in' }, 401);

  let row = await kycRow(env, me.id);
  if (!row) return json({ status: 'none' });

  if (row.status === 'pending' && row.session_id && configured(env)) {
    try {
      const r = await fetch(`${DIDIT_API}/v3/session/${encodeURIComponent(row.session_id)}/decision/`, { headers: { 'x-api-key': env.DIDIT_API_KEY! } });
      if (r.ok) {
        const d = (await r.json()) as { status?: string; session_id?: string; vendor_data?: string };
        // Only for the stored session, and only if it really belongs to this member.
        if (d.status && (!d.session_id || d.session_id === row.session_id) && (!d.vendor_data || d.vendor_data === me.id)) {
          await rpc(env, 'kyc_apply_event', {
            p_event_id: `decision:${row.session_id}:${d.status}`, p_session: row.session_id, p_vendor_data: me.id,
            p_status: d.status, p_event_at: new Date().toISOString(),
          });
          row = (await kycRow(env, me.id)) ?? row;
        }
      }
    } catch (e) {
      console.log('decision check failed', String(e));
    }
  }
  return json({ status: (STATUSES as readonly string[]).includes(row.status) ? row.status : 'none', test: !isLive(env) });
};
