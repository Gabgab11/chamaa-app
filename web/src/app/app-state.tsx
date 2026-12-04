import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Backend } from '../data/backend';
import type { Dashboard, Profile } from '../data/types';
import { country } from '../lib/countries';
import { initialCountry, refreshCountry } from '../lib/geo';
import { isLang, loadLang, strings, type Lang, type Strings } from '../lib/i18n';
import { readString, writeString } from '../lib/storage';

export type Theme = 'light' | 'dark' | 'gradient';

interface AppState {
  t: Strings;
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (m: Theme) => void;
  /** Country whose currency amounts are shown in. */
  displayCountry: string;
  pickedCountry: boolean;
  setDisplayCountry: (cc: string) => void;
  displayCurrency: string;
  backend: Backend;
  user: Profile | null;
  setUser: (p: Profile | null) => void;
  dashboard: Dashboard | null;
  reloadDashboard: () => Promise<void>;
  toast: (msg: string) => void;
  toastMsg: string;
  hideBalance: boolean;
  setHideBalance: (v: boolean) => void;
}

const Ctx = createContext<AppState | null>(null);

function systemTheme(): Theme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function AppProvider({ backend, initialUser, initialToast = '', children }: { backend: Backend; initialUser: Profile | null; initialToast?: string; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => { const v = readString('chamaa-lang'); return isLang(v) ? v : 'en'; });
  // A guest who tries to do something is asked to create an account.
  const t = useMemo(() => { const s = strings(lang); return backend.mode === 'guest' ? { ...s, eSave: s.guestOnly, eNet: s.guestOnly } : s; }, [lang, backend.mode]);
  const [theme, setTheme] = useState<Theme>(() => {
    const m = readString('chamaa-mode');
    return m === 'dark' || m === 'light' || m === 'gradient' ? m : systemTheme();
  });
  const [geo, setGeo] = useState(initialCountry);
  const [picked, setPicked] = useState<string | null>(() => readString('chamaa-cc'));
  const [user, setUser] = useState<Profile | null>(initialUser);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [toastMsg, setToastMsg] = useState(initialToast);
  const [hideBalance, setHide] = useState(() => readString('chamaa-hide') === '1');

  useEffect(() => {
    const ac = new AbortController();
    refreshCountry(ac.signal).then((c) => c && setGeo(c));
    return () => ac.abort();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = lang;
    const meta = document.querySelectorAll('meta[name="theme-color"]');
    meta.forEach((m) => m.setAttribute('content', theme === 'dark' ? '#08132B' : theme === 'gradient' ? '#0B1B3F' : '#EEF4FB'));
  }, [theme, lang]);

  const reloadDashboard = useCallback(async () => {
    if (!user) { setDashboard(null); return; }
    setDashboard(await backend.dashboard(user.id));
  }, [backend, user]);

  useEffect(() => { void reloadDashboard(); }, [reloadDashboard]);

  useEffect(() => {
    if (!toastMsg) return;
    const id = setTimeout(() => setToastMsg(''), 2200);
    return () => clearTimeout(id);
  }, [toastMsg]);

  const displayCountry = picked || geo;
  const value: AppState = {
    t, lang,
    setLang: (l) => { writeString('chamaa-lang', l); void loadLang(l).then(() => setLangState(l)); },
    theme,
    toggleTheme: () => setTheme((m) => { const n = m === 'light' ? 'dark' : 'light'; writeString('chamaa-mode', n); return n; }),
    setTheme: (n) => { setTheme(n); writeString('chamaa-mode', n); },
    displayCountry,
    pickedCountry: !!picked,
    setDisplayCountry: (cc) => { setPicked(cc); writeString('chamaa-cc', cc); },
    displayCurrency: country(displayCountry)[3],
    backend, user, setUser, dashboard, reloadDashboard,
    toast: setToastMsg, toastMsg,
    hideBalance,
    setHideBalance: (v) => { setHide(v); writeString('chamaa-hide', v ? '1' : '0'); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const a = useContext(Ctx);
  if (!a) throw new Error('useApp outside AppProvider');
  return a;
}
