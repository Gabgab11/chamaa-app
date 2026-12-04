import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { Sheet } from '../../components/Sheet';
import { useInstall } from '../../lib/install';
import { pushState, turnOff, turnOn, type PushState } from '../../lib/pushClient';
import { readString, writeString } from '../../lib/storage';

/** Install on this phone: the phone's own box where possible, otherwise a short guide. */
export function InstallSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, toast } = useApp();
  const inst = useInstall();
  const safari = /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);
  return (
    <Sheet open={open} onClose={onClose} title={inst.ios ? t.inIosT : t.inT}>
      {inst.installed ? <p className="muted">✓ {t.inInstalled}</p> : inst.ios ? (
        <>
          {!safari ? <p className="err">{t.inIosSafari}</p> : null}
          <ol className="steps">
            <li><span className="ios-share" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
            </span>{t.inIos1}</li>
            <li>{t.inIos2}</li>
            <li>{t.inIos3}</li>
          </ol>
        </>
      ) : inst.canPrompt ? (
        <>
          <p className="muted">{t.inS}</p>
          <button type="button" className="btn btn-pri" onClick={async () => {
            const r = await inst.prompt();
            if (r === 'accepted') { toast(t.inDone); onClose(); }
          }}>{t.inBtn}</button>
        </>
      ) : <p className="muted">{t.inOther}</p>}
    </Sheet>
  );
}

export function usePush() {
  const { backend } = useApp();
  const [state, setState] = useState<PushState | null>(null);
  const refresh = useCallback(() => { void pushState().then(setState); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return {
    state,
    refresh,
    async on() { const s = await turnOn(backend); setState(s); return s; },
    async off() { const s = await turnOff(backend); setState(s); return s; },
  };
}

/** Me screen rows: install, and the notifications switch for this phone. */
export function PhoneRows() {
  const { t, toast } = useApp();
  const inst = useInstall();
  const push = usePush();
  const [installOpen, setInstallOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const note: Record<PushState, string> = {
    unsupported: t.ntUnsupported, needs_install: t.ntNeedsInstall, blocked: t.ntBlocked, off: t.ntS, on: t.ntS,
  };
  const on = push.state === 'on';
  const canSwitch = push.state === 'on' || push.state === 'off';
  return (
    <>
      {!inst.installed ? (
        <button type="button" className="lrow" onClick={() => setInstallOpen(true)}>{t.inT}<span className="muted">›</span></button>
      ) : null}
      <div className="lrow nt-row">
        <span className="grow"><span>{t.ntT}</span><span className="muted small nt-note">{push.state ? note[push.state] : '…'}</span></span>
        {canSwitch ? (
          <button type="button" role="switch" aria-checked={on} aria-label={t.ntT} className={`switch ${on ? 'on' : ''}`} disabled={busy}
            onClick={async () => {
              setBusy(true);
              const s = on ? await push.off() : await push.on();
              setBusy(false);
              toast(s === 'on' ? t.ntOnDone : s === 'blocked' ? t.ntBlocked : t.ntOffDone);
            }}><i /></button>
        ) : push.state === 'needs_install' ? (
          <button type="button" className="btn-sm sec" onClick={() => setInstallOpen(true)}>{t.inBtn}</button>
        ) : null}
      </div>
      <InstallSheet open={installOpen} onClose={() => { setInstallOpen(false); push.refresh(); }} />
    </>
  );
}

const HIDE_KEY = 'mc-phone-nudge';
const HIDE_DAYS = 14;

/** One card on Home, at most: install first, then notifications. "Not now" hides it for two weeks. */
export function PhoneNudge({ hasChama }: { hasChama: boolean }) {
  const { t, toast } = useApp();
  const inst = useInstall();
  const push = usePush();
  const [hidden, setHidden] = useState(() => {
    const at = Number(readString(HIDE_KEY) || 0);
    return at > 0 && Date.now() - at < HIDE_DAYS * 864e5;
  });
  const [installOpen, setInstallOpen] = useState(false);
  if (hidden || push.state === null) return null;
  const later = () => { writeString(HIDE_KEY, String(Date.now())); setHidden(true); };
  const wantInstall = !inst.installed && (inst.canPrompt || inst.ios);
  const wantPush = hasChama && push.state === 'off';
  if (!wantInstall && !wantPush) return null;
  return (
    <section className="card nudge">
      <div className="grow">
        <b>{wantInstall ? t.inT : t.ntT}</b>
        <p className="muted small">{wantInstall ? t.inS : t.ntS}</p>
      </div>
      <div className="two">
        <button type="button" className="btn btn-sec sm" onClick={later}>{t.nudgeLater}</button>
        <button type="button" className="btn btn-pri sm" onClick={async () => {
          if (wantInstall) {
            if (inst.canPrompt) { const r = await inst.prompt(); if (r === 'accepted') toast(t.inDone); } else setInstallOpen(true);
          } else {
            const s = await push.on();
            toast(s === 'on' ? t.ntOnDone : s === 'blocked' ? t.ntBlocked : t.ntOffDone);
          }
        }}>{wantInstall ? t.inBtn : t.ntTurnOn}</button>
      </div>
      <InstallSheet open={installOpen} onClose={() => setInstallOpen(false)} />
    </section>
  );
}

/** Me: payment reminder emails on or off. */
export function EmailRow() {
  const { t, backend, toast, user } = useApp();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user || backend.mode !== 'supabase') return;
    void backend.rpc('my_email_reminders').then((r) => setOn(r.ok ? r.value !== false : null));
  }, [backend, user]);
  if (on === null) return null;
  return (
    <div className="lrow nt-row">
      <span className="grow"><span>{t.emT}</span><span className="muted small nt-note">{t.emS}</span></span>
      <button type="button" role="switch" aria-checked={on} aria-label={t.emT} className={`switch ${on ? 'on' : ''}`} disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await backend.rpc('set_email_reminders', { p_on: !on });
          setBusy(false);
          if (!r.ok) return toast(t.eSave);
          setOn(!on); toast(!on ? t.emOn : t.emOff);
        }}><i /></button>
    </div>
  );
}
