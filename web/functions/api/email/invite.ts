// POST /api/email/invite {id}: called by the database when someone is invited by email. It carries no secret:
// the queued message is claimed with the server key, at most once, and the database decides who it goes to.
import { APP, buildInvite, emailRpc, sendEmail, stopToken, UUID, type EmailEnv } from '../../../functions-lib/email';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

export const onRequestPost = async ({ request, env }: { request: Request; env: EmailEnv }): Promise<Response> => {
  if (!env.SUPABASE_SECRET_KEY || !env.RESEND_API_KEY) return json({ error: 'not_configured' }, 503);
  let id = '';
  try { id = String(((await request.json()) as { id?: unknown }).id ?? ''); } catch { /* bad body */ }
  if (!UUID.test(id)) return json({ error: 'bad_request' }, 400);
  const c = (await emailRpc(env, 'invite_mail_claim', { p_mail: id })) as { send?: boolean; to?: string; by?: string; chama?: string; code?: string; has_account?: boolean };
  if (!c?.send || !c.to || !c.code) return json({ sent: false });
  const stopUrl = `${APP}/api/email/stop-invites?i=${id}&t=${await stopToken(env, id)}`;
  let r = { ok: false, id: '', error: '' };
  try { r = await sendEmail(env, c.to, buildInvite(c.by ?? '', c.chama ?? '', c.code, c.has_account === true, stopUrl), stopUrl, `invite-${id}`); } catch (e) { r.error = String(e); }
  if (!r.ok) console.log('invite email failed', r.error);
  await emailRpc(env, 'invite_mail_done', { p_mail: id, p_ok: r.ok, p_provider_id: r.id || r.error.slice(0, 90) });
  return json({ sent: r.ok });
};
