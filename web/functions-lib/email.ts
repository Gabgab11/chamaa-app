// Reminder emails, sent with Resend from hello@mychamaa.com. The database decides what may be sent
// (email_claim); this file only builds and sends the message.
export interface EmailEnv { RESEND_API_KEY?: string; SUPABASE_URL?: string; SUPABASE_SECRET_KEY?: string }

const DEFAULT_SUPABASE_URL = 'https://yrbeylwuppcybklsrftx.supabase.co';
const APP = 'https://app.mychamaa.com';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function emailRpc(env: EmailEnv, fn: 'email_claim' | 'email_done' | 'email_opt_out', args: Record<string, unknown>): Promise<unknown> {
  const r = await fetch(`${env.SUPABASE_URL || DEFAULT_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SECRET_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`rpc ${fn} ${r.status}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** A token for the unsubscribe link, so nobody can turn off someone else's emails. */
export async function stopToken(env: EmailEnv, user: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`stop:${env.RESEND_API_KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(user))).slice(0, 32);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function buildEmail(kind: string, firstName: string, body: string, stopUrl: string) {
  const late = kind === 'late';
  const subject = late ? 'Your chama payment is late' : 'Your chama payment is due soon';
  const lead = late ? 'Payment reminder' : 'Coming up';
  const [chama, ...rest] = body.split(': ');
  const message = rest.length ? rest.join(': ') : body;
  const title = late ? `${esc(firstName)}, your payment is waiting.` : `${esc(firstName)}, a payment is coming up.`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF4FB;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(message)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF4FB;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="background:#08132B;border-radius:18px 18px 0 0;padding:26px 28px 20px;" align="left"><img src="https://mychamaa.com/email/logo-reversed.png" width="200" height="54" alt="MyChamaa" style="display:block;border:0;width:200px;height:auto;"></td></tr>
<tr><td style="background:#08132B;padding:0 28px 26px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<p style="margin:0;color:#C6F432;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;">${lead}</p>
<h1 style="margin:8px 0 0;color:#FFFFFF;font-size:24px;line-height:1.3;font-weight:800;">${title}</h1></td></tr>
<tr><td style="background:#FFFFFF;border:1px solid #D9E3F1;border-top:0;border-radius:0 0 18px 18px;padding:28px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0B1B3F;">
<p style="margin:0 0 6px;font-size:13px;color:#50607D;font-weight:700;">${esc(chama)}</p>
<p style="margin:0 0 22px;font-size:16px;line-height:1.6;">${esc(message)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td align="center" style="border-radius:14px;background:#2F6BFF;">
<a href="${APP}/#pay" style="display:block;padding:15px 22px;color:#FFFFFF;font-size:16px;font-weight:700;text-decoration:none;border-radius:14px;">Open MyChamaa</a></td></tr></table>
<p style="margin:22px 0 0;font-size:13px;line-height:1.6;color:#50607D;">Already paid your treasurer? They record it in the app, and the reminders stop.</p>
<p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#7A879F;">The MyChamaa team · support@mychamaa.com<br><a href="${stopUrl}" style="color:#7A879F;">Stop payment reminder emails</a> (you'll still see them in the app).</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `${chama}\n\n${message}\n\nOpen MyChamaa: ${APP}/\n\nStop payment reminder emails: ${stopUrl}\n\nThe MyChamaa team · support@mychamaa.com`;
  return { subject, html, text };
}

export async function sendEmail(env: EmailEnv, to: string, mail: { subject: string; html: string; text: string }, stopUrl: string, key: string) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({
      from: 'MyChamaa <hello@mychamaa.com>', to: [to], reply_to: 'support@mychamaa.com', subject: mail.subject, html: mail.html, text: mail.text,
      headers: { 'List-Unsubscribe': `<${stopUrl}>, <mailto:support@mychamaa.com?subject=Stop%20reminder%20emails>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }),
  });
  const body = (await r.json().catch(() => ({}))) as { id?: string; message?: string };
  return { ok: r.ok, id: body.id ?? '', error: body.message ?? '' };
}

export { APP };
