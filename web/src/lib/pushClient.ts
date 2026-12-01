import type { Backend } from '../data/backend';
import { isIos, isStandalone } from './install';

// Phone notifications for the signed-in member. Same public key as the portal (the private half stays on the server).
const VAPID_PUBLIC = 'BDu3vhQ461FJKepd8NpbpOOKOfERhQhvC1pVm1vkvC6i--yQD2zGtzT4Uz0vlAvHVuNLGkAqGscfnm_AGkBHL_Y';

export type PushState = 'unsupported' | 'needs_install' | 'blocked' | 'off' | 'on';

const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function pushState(): Promise<PushState> {
  if (isIos() && !isStandalone()) return 'needs_install';   // iPhone: only apps on the Home Screen can get notifications
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

/** Ask permission (only after the member taps), subscribe this phone and save it to their account. */
export async function turnOn(backend: Backend): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
  const r = await backend.rpc('register_push_device', { p_endpoint: sub.endpoint });
  return r.ok && r.value === 'on' ? 'on' : 'off';
}

export async function turnOff(backend: Backend): Promise<PushState> {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      await backend.rpc('remove_push_device', { p_endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
  } catch { /* already off */ }
  return 'off';
}

/** On sign-in, keep this phone linked to whoever is signed in now (a shared phone moves to the new person). */
export async function relink(backend: Backend): Promise<void> {
  if (!supported() || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) await backend.rpc('register_push_device', { p_endpoint: sub.endpoint });
  } catch { /* try next time */ }
}
