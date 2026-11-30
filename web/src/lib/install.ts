import { useEffect, useState } from 'react';

// "Add to Home Screen". Android/Chrome lets us show its own install box; iPhone needs a short guide.
interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const ping = () => listeners.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; ping(); });
  window.addEventListener('appinstalled', () => { deferred = null; ping(); });
}

export function isStandalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

export function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  const installed = isStandalone();
  return {
    installed,
    /** The phone can show its own install box (Android Chrome, desktop Chrome/Edge). */
    canPrompt: !installed && !!deferred,
    ios: isIos(),
    async prompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
      if (!deferred) return 'unavailable';
      const e = deferred;
      await e.prompt();
      const r = await e.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
      if (r.outcome === 'accepted') deferred = null;
      ping();
      return r.outcome;
    },
  };
}
