// /api/email/stop?u=<user>&t=<token>: the "stop payment reminder emails" link (and one-click unsubscribe).
import { APP, emailRpc, stopToken, UUID, type EmailEnv } from '../../../functions-lib/email';

const page = (title: string, text: string, status = 200) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#EEF4FB;color:#0B1B3F;">
<div style="max-width:460px;margin:60px auto;padding:28px;background:#fff;border:1px solid #D9E3F1;border-radius:18px;">
<h1 style="font-size:22px;margin:0 0 10px;">${title}</h1><p style="font-size:16px;line-height:1.6;margin:0 0 20px;">${text}</p>
<a href="${APP}/" style="display:inline-block;padding:12px 18px;background:#2F6BFF;color:#fff;border-radius:12px;text-decoration:none;font-weight:700;">Open MyChamaa</a></div></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

async function stop(request: Request, env: EmailEnv): Promise<Response> {
  if (!env.SUPABASE_SECRET_KEY || !env.RESEND_API_KEY) return page('Not available', 'Please try again later, or turn emails off in the app under Me.', 503);
  const q = new URL(request.url).searchParams;
  const u = q.get('u') ?? '', t = q.get('t') ?? '';
  if (!UUID.test(u) || t.length !== 32 || t !== (await stopToken(env, u))) return page('Link not valid', 'This link is not valid. You can turn reminder emails off in the app under Me.', 400);
  await emailRpc(env, 'email_opt_out', { p_user: u });
  return page('Reminder emails stopped', "You won't get payment reminder emails any more. You'll still see reminders in the app. You can turn emails back on under Me.");
}

export const onRequestGet = ({ request, env }: { request: Request; env: EmailEnv }) => stop(request, env);
export const onRequestPost = ({ request, env }: { request: Request; env: EmailEnv }) => stop(request, env);
