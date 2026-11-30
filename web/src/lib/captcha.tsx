// Bot check for sign-up, log-in and password-reset forms (Cloudflare Turnstile, free).
// Most people never see it: it only asks for a tap when traffic looks automated.
// The server (Supabase Auth) checks each token once, so a script can't skip this screen.
import { useEffect, useRef } from 'react';
import { TURNSTILE_SITE_KEY } from '../config';

interface Turnstile {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global { interface Window { turnstile?: Turnstile } }

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<Turnstile | null> | null = null;
// Open checks, newest last (a pop-up can sit on top of a form); the newest one is used.
const widgets: Array<{ id: string; token: string }> = [];
const top = () => widgets[widgets.length - 1];
let waiters: Array<(t: string) => void> = [];

// Off in the on-device test mode (localhost with ?backend=local), which never talks to the server.
const LOCAL_TEST = typeof location !== 'undefined' && location.hostname === 'localhost' && new URLSearchParams(location.search).get('backend') === 'local';
export const captchaOn = (): boolean => TURNSTILE_SITE_KEY.length > 0 && !LOCAL_TEST;

function load(): Promise<Turnstile | null> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = SCRIPT;
      s.async = true;
      s.onload = () => resolve(window.turnstile ?? null);
      s.onerror = () => { loading = null; resolve(null); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/** Put this inside a form. Renders nothing visible unless a check is needed. */
export function Captcha({ action }: { action: 'signup' | 'login' | 'reset' | 'resend' }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!captchaOn()) return;
    let id = '';
    let gone = false;
    void load().then((ts) => {
      if (!ts || gone || !box.current) return;
      id = ts.render(box.current, {
        sitekey: TURNSTILE_SITE_KEY,
        action,
        appearance: 'interaction-only',
        size: 'flexible',
        theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        callback: (token: string) => {
          const w = widgets.find((x) => x.id === id);
          if (w) w.token = token;
          if (top()?.id === id) { waiters.forEach((f) => f(token)); waiters = []; }
        },
        'expired-callback': () => { const w = widgets.find((x) => x.id === id); if (w) w.token = ''; },
        'error-callback': () => { const w = widgets.find((x) => x.id === id); if (w) w.token = ''; },
      });
      widgets.push({ id, token: '' });
    });
    return () => {
      gone = true;
      if (id && window.turnstile) { try { window.turnstile.remove(id); } catch { /* ignore */ } }
      const i = widgets.findIndex((x) => x.id === id);
      if (i >= 0) widgets.splice(i, 1);
      waiters = [];
    };
  }, [action]);
  return <div ref={box} className="captcha" />;
}

/**
 * The token for the next request (each token works once). Waits briefly for the check to finish,
 * then resets the widget so a retry gets a fresh token. Returns '' when the check is switched off.
 */
export async function takeCaptcha(waitMs = 12000): Promise<string> {
  if (!captchaOn()) return '';
  let token = top()?.token || '';
  if (!token) {
    token = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve(''), waitMs);
      waiters.push((t) => { clearTimeout(timer); resolve(t); });
    });
  }
  const w = top();
  if (w && window.turnstile) {
    w.token = '';
    try { window.turnstile.reset(w.id); } catch { /* ignore */ }
  }
  return token;
}

/** Adds the bot-check token to an Auth request body. */
export async function withCaptcha(body: Record<string, unknown>): Promise<string> {
  const token = await takeCaptcha();
  return JSON.stringify(token ? { ...body, gotrue_meta_security: { captcha_token: token } } : body);
}
