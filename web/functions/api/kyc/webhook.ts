// POST /api/kyc/webhook: Didit tells us a check changed. Nothing is trusted unless the signature
// matches our secret and the message is fresh; each event is applied once, in order, to its owner only.
import { configured, json, rpc, verifySignature, type Env } from '../../../functions-lib/kyc';

interface Event {
  event_id?: string; webhook_type?: string; session_id?: string; status?: string;
  vendor_data?: string; created_at?: number; application_id?: string;
}

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (!configured(env, true)) return json({ error: 'not_configured' }, 503);
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.length > 512 * 1024) return json({ error: 'too_large' }, 413);
  if (!(await verifySignature(raw, request.headers, env.DIDIT_WEBHOOK_SECRET!))) return json({ error: 'bad_signature' }, 401);

  let e: Event;
  try { e = JSON.parse(new TextDecoder().decode(raw)) as Event; } catch { return json({ error: 'bad_json' }, 400); }
  if (env.DIDIT_APP_ID && e.application_id && e.application_id !== env.DIDIT_APP_ID) return json({ ok: true, outcome: 'other_application' });
  if (e.webhook_type !== 'status.updated') return json({ ok: true, outcome: 'not_handled' });
  if (!e.event_id || !e.session_id || !e.status || !e.vendor_data) return json({ ok: true, outcome: 'incomplete' });

  const at = Number(e.created_at);
  const outcome = await rpc(env, 'kyc_apply_event', {
    p_event_id: e.event_id, p_session: e.session_id, p_vendor_data: e.vendor_data, p_status: e.status,
    p_event_at: new Date((Number.isFinite(at) && at > 0 ? at : Date.now() / 1000) * 1000).toISOString(),
  });
  return json({ ok: true, outcome });
};
