// Pings every phone once per new portal update. Safe to call by anyone, any number of times:
// it only sends when the newest update in the deployed progress.json hasn't been pinged yet.
import { autoDecision, broadcast, json, LAST_PINGED_KEY, type Env } from '../../../functions-lib/push';

interface Ctx { request: Request; env: Env }

async function newestNewsId(request: Request, env: Env): Promise<string | null> {
  const url = new URL('/progress/progress.json', request.url);
  const res = env.ASSETS ? await env.ASSETS.fetch(new Request(url)) : await fetch(url, { cf: { cacheTtl: 0 } } as RequestInit);
  if (!res.ok) return null;
  const data = (await res.json()) as { news?: { id?: string }[] };
  const id = data.news?.[0]?.id;
  return typeof id === 'string' && id ? id : null;
}

export const onRequestPost = async ({ request, env }: Ctx): Promise<Response> => {
  if (!env.VAPID_PRIVATE_JWK || !env.PUSH_SUBS) return json({ ok: false, error: 'not_configured' }, 503);
  let newest: string | null = null;
  try { newest = await newestNewsId(request, env); } catch { newest = null; }
  const last = await env.PUSH_SUBS.get(LAST_PINGED_KEY);
  const decision = autoDecision(newest, last);
  if (decision === 'none' || decision === 'already') return json({ ok: true, action: decision, newest });
  // Remember first, so two calls at the same moment don't ping twice.
  await env.PUSH_SUBS.put(LAST_PINGED_KEY, newest as string);
  if (decision === 'seed') return json({ ok: true, action: 'seed', newest });
  const r = await broadcast({ ...env, PUSH_SUBS: env.PUSH_SUBS });
  return json({ ok: true, action: 'sent', newest, sent: r.sent, removed: r.removed, failed: r.failed, results: r.results });
};
