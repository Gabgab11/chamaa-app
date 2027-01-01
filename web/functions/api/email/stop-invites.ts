// /api/email/stop-invites?i=<message>&t=<token>: the "Stop invitation emails" link (and one-click unsubscribe).
// Opening the link only shows a button, so mail scanners that open links can't unsubscribe anyone.
import { APP, emailRpc, stopToken, UUID, type EmailEnv } from '../../../functions-lib/email';

const page = (title: string, body: string, status = 200) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#EEF4FB;color:#0B1B3F;">
<div style="max-width:460px;margin:60px auto;padding:28px;background:#fff;border:1px solid #D9E3F1;border-radius:18px;">
<h1 style="font-size:22px;margin:0 0 10px;">${title}</h1><div style="font-size:16px;line-height:1.6;">${body}</div></div></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });

async function check(request: Request, env: EmailEnv): Promise<string | Response> {
  if (!env.SUPABASE_SECRET_KEY || !env.RESEND_API_KEY) return page('Not available', 'Please try again later.', 503);
  const q = new URL(request.url).searchParams;
  const i = q.get('i') ?? '', t = q.get('t') ?? '';
  if (!UUID.test(i) || t.length !== 32 || t !== (await stopToken(env, i))) return page('Link not valid', 'Write to support@mychamaa.com and we will stop the emails for you.', 400);
  return i;
}

export const onRequestGet = async ({ request, env }: { request: Request; env: EmailEnv }) => {
  const i = await check(request, env);
  return typeof i !== 'string' ? i : page('Stop invitation emails?', `<p style="margin:0 0 20px;">We won't email you again when someone invites you to a chama.</p>
<form method="post"><button type="submit" style="padding:12px 18px;background:#2F6BFF;color:#fff;border:0;border-radius:12px;font-size:16px;font-weight:700;">Stop these emails</button></form>`);
};
export const onRequestPost = async ({ request, env }: { request: Request; env: EmailEnv }) => {
  const i = await check(request, env);
  if (typeof i !== 'string') return i;
  await emailRpc(env, 'invite_mail_stop', { p_mail: i });
  return page('Invitation emails stopped', `<p style="margin:0;">You won't get invitation emails any more. <a href="${APP}/" style="color:#2F6BFF;">Open MyChamaa</a></p>`);
};
