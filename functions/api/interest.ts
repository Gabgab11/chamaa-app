// Demand check for the phone apps: the website's App Store / Google Play buttons (which say "coming soon")
// record each tap here. POST {store:'ios'|'android', vid} counts a tap; GET shows the totals.
import type { KV } from '../../functions-lib/push';

interface Env { PUSH_SUBS?: KV }
interface Ctx { request: Request; env: Env }

const STORES = ['ios', 'android'] as const;
type Store = (typeof STORES)[number];
const num = async (kv: KV, k: string) => Number((await kv.get(k)) || 0);
const bump = async (kv: KV, k: string) => kv.put(k, String((await num(kv, k)) + 1));

export const onRequestPost = async ({ request, env }: Ctx): Promise<Response> => {
  const kv = env.PUSH_SUBS;
  if (!kv) return new Response('{"ok":false}', { status: 503 });
  let store = '', vid = '';
  try { const b = (await request.json()) as { store?: string; vid?: string }; store = String(b.store || ''); vid = String(b.vid || ''); } catch { /* ignore */ }
  if (!STORES.includes(store as Store) || !/^[a-z0-9]{8,40}$/.test(vid)) return new Response('{"ok":false}', { status: 400 });
  // Each visitor counts once per store as a "person"; every tap also counts as a tap (max one per visitor per hour).
  const seen = `int:${store}:v:${vid}`;
  const last = await kv.get(seen);
  if (!last) { await bump(kv, `int:${store}:people`); await bump(kv, `int:${store}:taps`); await kv.put(seen, String(Date.now())); }
  else if (Date.now() - Number(last) > 3600_000) { await bump(kv, `int:${store}:taps`); await kv.put(seen, String(Date.now())); }
  return new Response('{"ok":true}', { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
};

export const onRequestGet = async ({ request, env }: Ctx): Promise<Response> => {
  const kv = env.PUSH_SUBS;
  if (!kv) return new Response('Not available', { status: 503 });
  const d: Record<Store, { people: number; taps: number }> = { ios: { people: 0, taps: 0 }, android: { people: 0, taps: 0 } };
  for (const s of STORES) d[s] = { people: await num(kv, `int:${s}:people`), taps: await num(kv, `int:${s}:taps`) };
  if (!(request.headers.get('accept') || '').includes('text/html')) {
    return new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
  const total = d.ios.people + d.android.people;
  const row = (n: string, x: { people: number; taps: number }) => `<div class="r"><b>${n}</b><span><strong>${x.people}</strong> people</span><small>${x.taps} taps</small></div>`;
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>MyChamaa · App demand</title>
<style>body{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;background:#EEF4FB;color:#0B1B3F;display:grid;place-items:center;min-height:100vh;padding:20px}main{background:#fff;border-radius:18px;padding:24px;width:100%;max-width:420px;box-shadow:0 6px 20px rgba(11,27,63,.08)}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 16px;color:#5A6A86;font-size:14px}.big{font-size:44px;font-weight:800;letter-spacing:-.03em;margin:0}.r{display:flex;align-items:baseline;gap:10px;padding:14px 0;border-top:1px solid #E1E9F4}.r b{flex:1}.r small{color:#5A6A86}</style>
<main><h1>App demand</h1><p>People who tapped the App Store or Google Play buttons on mychamaa.com. Each person counts once per store.</p>
<p class="big">${total}</p>${row('App Store (iPhone)', d.ios)}${row('Google Play (Android)', d.android)}</main>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
};
