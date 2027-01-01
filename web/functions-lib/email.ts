// Reminder emails, sent with Resend from hello@mychamaa.com. The database decides what may be sent
// (email_claim); this file only builds and sends the message.
export interface EmailEnv { RESEND_API_KEY?: string; SUPABASE_URL?: string; SUPABASE_SECRET_KEY?: string }

const DEFAULT_SUPABASE_URL = 'https://yrbeylwuppcybklsrftx.supabase.co';
const APP = 'https://app.mychamaa.com';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function emailRpc(env: EmailEnv, fn: 'email_claim' | 'email_done' | 'email_opt_out' | 'invite_mail_claim' | 'invite_mail_done' | 'invite_mail_stop', args: Record<string, unknown>): Promise<unknown> {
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
  if (kind === 'welcome') return buildWelcome(firstName, stopUrl);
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
<tr><td style="background:#08132B;border-radius:18px 18px 0 0;padding:26px 28px 20px;" align="left"><img src="https://mychamaa.com/email/logo-badge.png" width="228" height="75" alt="MyChamaa" style="display:block;border:0;width:228px;height:auto;"></td></tr>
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


function buildWelcome(firstName: string, stopUrl: string) {
  const name = firstName.trim() || 'there';
  const subject = 'Welcome to MyChamaa';
  const steps: [string, string][] = [
    ['Verify your identity', 'An ID, a selfie and your address. It takes about three minutes and keeps everyone’s money safe.'],
    ['Create or join a chama', 'Start your own group, or open the invite link your chairperson or treasurer sent you.'],
    ['Add where you’ll receive payouts', 'Your M-Pesa number or bank account, in your own name.'],
  ];
  const stepRows = steps.map(([h, p], i) => `<tr><td valign="top" style="padding:0 14px 18px 0;width:34px;"><div style="width:30px;height:30px;border-radius:15px;background:#C6F432;color:#0B1B3F;font-weight:800;font-size:14px;line-height:30px;text-align:center;">${i + 1}</div></td>
<td valign="top" style="padding:0 0 18px;"><p style="margin:3px 0 2px;font-size:16px;font-weight:700;color:#0B1B3F;">${h}</p><p style="margin:0;font-size:14px;line-height:1.55;color:#50607D;">${p}</p></td></tr>`).join('');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#EEF4FB;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Three quick steps to get your chama going.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF4FB;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="background:#08132B;border-radius:18px 18px 0 0;padding:26px 28px 20px;" align="left"><img src="https://mychamaa.com/email/logo-badge.png" width="228" height="75" alt="MyChamaa" style="display:block;border:0;width:228px;height:auto;"></td></tr>
<tr><td style="background:#08132B;padding:0 28px 26px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<p style="margin:0;color:#C6F432;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;">Welcome</p>
<h1 style="margin:8px 0 0;color:#FFFFFF;font-size:24px;line-height:1.3;font-weight:800;">Karibu, ${esc(name)}! Your account is ready.</h1></td></tr>
<tr><td style="background:#FFFFFF;border:1px solid #D9E3F1;border-top:0;border-radius:0 0 18px 18px;padding:28px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0B1B3F;">
<p style="margin:0 0 20px;font-size:16px;line-height:1.6;">MyChamaa keeps your chama’s money clear and fair: every payment recorded, every turn on time. Here’s how to get started:</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${stepRows}</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:6px;"><tr><td align="center" style="border-radius:14px;background:#2F6BFF;">
<a href="${APP}/" style="display:block;padding:15px 22px;color:#FFFFFF;font-size:16px;font-weight:700;text-decoration:none;border-radius:14px;">Open MyChamaa</a></td></tr></table>
<p style="margin:22px 0 0;font-size:13px;line-height:1.6;color:#50607D;">Tip: on your phone, add MyChamaa to your home screen to open it like an app. Questions? Just reply to this email.</p>
<p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#7A879F;">The MyChamaa team · support@mychamaa.com<br><a href="${stopUrl}" style="color:#7A879F;">Stop payment reminder emails</a></p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `Karibu, ${name}! Your MyChamaa account is ready.\n\n${steps.map(([h, p], i) => `${i + 1}. ${h}: ${p}`).join('\n')}\n\nOpen MyChamaa: ${APP}/\n\nQuestions? Just reply to this email.\n\nThe MyChamaa team · support@mychamaa.com`;
  return { subject, html, text };
}

/** Names are typed by members: keep them short and make sure they can't turn into links in an email. */
const plain = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/https?:\/\//gi, '').replace(/(\w)\.(?=\w)/g, '$1 ').replace(/\s+/g, ' ').trim().slice(0, 60);

/** "Auguster invited you to join Test Chama". People who already have an account are asked to log in, not sign up. */
export function buildInvite(byRaw: string, chamaRaw: string, code: string, hasAccount: boolean, stopUrl: string) {
  const by = plain(byRaw) || 'A member', chama = plain(chamaRaw) || 'a chama';
  const link = `${APP}/join/${encodeURIComponent(code)}${hasAccount ? '?in=1' : ''}`;
  const subject = `${by} invited you to join ${chama}`;
  const how = hasAccount
    ? 'You already have a MyChamaa account with this email. Log in and tap “Ask to join”.'
    : 'Create a free account with this email, then tap “Ask to join”.';
  const button = hasAccount ? 'Log in and join' : 'Accept the invitation';
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF4FB;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(how)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF4FB;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="background:#08132B;border-radius:18px 18px 0 0;padding:26px 28px 20px;" align="left"><img src="https://mychamaa.com/email/logo-badge.png" width="228" height="75" alt="MyChamaa" style="display:block;border:0;width:228px;height:auto;"></td></tr>
<tr><td style="background:#08132B;padding:0 28px 26px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<p style="margin:0;color:#C6F432;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;">You’re invited</p>
<h1 style="margin:8px 0 0;color:#FFFFFF;font-size:24px;line-height:1.3;font-weight:800;">${esc(by)} invited you to join ${esc(chama)}.</h1></td></tr>
<tr><td style="background:#FFFFFF;border:1px solid #D9E3F1;border-top:0;border-radius:0 0 18px 18px;padding:28px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0B1B3F;">
<p style="margin:0 0 14px;font-size:16px;line-height:1.6;">MyChamaa is where the group keeps track of every contribution and payout together.</p>
<p style="margin:0 0 22px;font-size:16px;line-height:1.6;">${esc(how)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td align="center" style="border-radius:14px;background:#2F6BFF;">
<a href="${link}" style="display:block;padding:15px 22px;color:#FFFFFF;font-size:16px;font-weight:700;text-decoration:none;border-radius:14px;">${button}</a></td></tr></table>
<p style="margin:22px 0 0;font-size:14px;line-height:1.6;color:#50607D;">Or enter this code in the app: <b style="color:#0B1B3F;">${esc(code)}</b></p>
<p style="margin:14px 0 0;font-size:13px;line-height:1.6;color:#50607D;">Don’t know ${esc(by)}? You can ignore this email. Nobody joins until they ask and the group accepts.</p>
<p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#7A879F;">The MyChamaa team · support@mychamaa.com<br><a href="${stopUrl}" style="color:#7A879F;">Stop invitation emails</a></p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `${by} invited you to join ${chama} on MyChamaa.\n\n${how}\n\n${link}\n\nOr enter this code in the app: ${code}\n\nDon't know ${by}? You can ignore this email. Nobody joins until they ask and the group accepts.\n\nStop invitation emails: ${stopUrl}\n\nThe MyChamaa team · support@mychamaa.com`;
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
