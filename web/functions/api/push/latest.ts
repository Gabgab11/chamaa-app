// POST /api/push/latest {endpoint}: what a phone's notification should say.
// Only the phone itself knows its push address. The answer is only the kind of update, never amounts or names.
import { json } from '../../../functions-lib/kyc';
import { okEndpoint, serverRpc, TITLES, type PushEnv } from '../../../functions-lib/push';

export const onRequestPost = async ({ request, env }: { request: Request; env: PushEnv }): Promise<Response> => {
  const fallback = { title: 'MyChamaa', body: 'You have a new update.', url: '/?open=bell' };
  if (!env.SUPABASE_SECRET_KEY) return json(fallback);
  let endpoint: unknown;
  try { endpoint = ((await request.json()) as { endpoint?: unknown }).endpoint; } catch { /* bad body */ }
  if (!okEndpoint(endpoint)) return json(fallback);
  try {
    const r = (await serverRpc(env, 'push_latest', { p_endpoint: endpoint })) as { kind?: string; unread?: number };
    const n = Number(r?.unread) || 0;
    return json({
      title: (r?.kind && TITLES[r.kind]) || 'MyChamaa',
      body: n > 1 ? `You have ${n} new updates. Tap to open MyChamaa.` : 'Tap to open MyChamaa.',
      url: '/?open=bell',
    });
  } catch {
    return json(fallback);
  }
};
