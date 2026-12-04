// POST /api/email/notice {id}: called by the database when a reminder message is created. Like
// /api/push/notice it carries no secret: the message is claimed with the server key, at most once.
import { APP, buildEmail, emailRpc, sendEmail, stopToken, UUID, type EmailEnv } from '../../../functions-lib/email';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

export const onRequestPost = async ({ request, env }: { request: Request; env: EmailEnv }): Promise<Response> => {
  if (!env.SUPABASE_SECRET_KEY || !env.RESEND_API_KEY) return json({ error: 'not_configured' }, 503);
  let id = '';
  try { id = String(((await request.json()) as { id?: unknown }).id ?? ''); } catch { /* bad body */ }
  if (!UUID.test(id)) return json({ error: 'bad_request' }, 400);
  const c = (await emailRpc(env, 'email_claim', { p_notice: id })) as { send?: boolean; to?: string; user?: string; first_name?: string; kind?: string; body?: string };
  if (!c?.send || !c.to || !c.user) return json({ sent: false });
  const stopUrl = `${APP}/api/email/stop?u=${c.user}&t=${await stopToken(env, c.user)}`;
  const mail = buildEmail(c.kind ?? 'remind', c.first_name ?? '', c.body ?? '', stopUrl);
  let r = { ok: false, id: '', error: '' };
  try { r = await sendEmail(env, c.to, mail, stopUrl, `notice-${id}`); } catch (e) { r.error = String(e); }
  if (!r.ok) console.log('email failed', r.error);
  await emailRpc(env, 'email_done', { p_notice: id, p_ok: r.ok, p_provider_id: r.id || r.error.slice(0, 90) });
  return json({ sent: r.ok });
};
