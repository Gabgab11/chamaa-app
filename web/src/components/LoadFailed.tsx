import { useEffect, useRef } from 'react';
import { useApp } from '../app/app-state';

/**
 * Shown instead of an empty screen when something couldn't be loaded, so "no connection" never looks like
 * "you have nothing". Tries again by itself when the phone is back online and every few seconds.
 */
export function LoadFailed({ onRetry }: { onRetry: () => unknown }) {
  const { t } = useApp();
  const retry = useRef(onRetry);
  retry.current = onRetry;
  useEffect(() => {
    const go = () => { if (navigator.onLine !== false && document.visibilityState !== 'hidden') void retry.current(); };
    window.addEventListener('online', go);
    const id = setInterval(go, 10_000);
    return () => { window.removeEventListener('online', go); clearInterval(id); };
  }, []);
  return (
    <section className="card" role="status">
      <p className="muted small">{t.eNet}</p>
      <button type="button" className="btn btn-sec sm" onClick={() => void retry.current()}>{t.retry}</button>
    </section>
  );
}
