import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export type Route = 'welcome' | 'signup' | 'login' | 'forgot' | 'newpw' | 'home' | 'chamas' | 'goals' | 'me' | 'pay' | 'invite' | 'stmt' | 'verify' | 'create' | 'chama' | 'treasurer' | 'payacct' | 'help' | 'terms' | 'privacy' | 'receipt';

const ROOTS: Route[] = ['welcome', 'home', 'chamas', 'me'];
const SIGNED_IN: Route[] = ['receipt', 'help', 'home', 'chamas', 'goals', 'me', 'pay', 'invite', 'stmt', 'verify', 'newpw', 'create', 'chama', 'treasurer', 'payacct'];

interface Nav {
  route: Route;
  /** Extra detail for the screen, e.g. which chama is open. */
  param: string | null;
  go: (r: Route, param?: string | null) => void;
  back: () => void;
  reset: (r: Route) => void;
  /** Swap the current screen for another without adding a Back step (e.g. after finishing a form). */
  replace: (r: Route, param?: string | null) => void;
  /** Sheets register a closer so the phone's back button closes them first. */
  pushLayer: (close: () => void) => () => void;
}

const Ctx = createContext<Nav | null>(null);

export function NavProvider({ initial, children }: { initial: Route; children: ReactNode }) {
  const [route, setRoute] = useState<Route>(initial);
  const [param, setParam] = useState<string | null>(null);
  const stack = useRef<Array<{ r: Route; p: string | null }>>([]);
  const paramRef = useRef<string | null>(null);
  paramRef.current = param;
  const layers = useRef<Array<() => void>>([]);
  const routeRef = useRef(route);
  routeRef.current = route;

  const show = useCallback((r: Route, push: boolean, p: string | null = null) => {
    if (push && (r !== routeRef.current || p !== paramRef.current)) {
      if (ROOTS.includes(r)) stack.current = [];
      else stack.current.push({ r: routeRef.current, p: paramRef.current });
      try { history.pushState({ r }, ''); } catch { /* ignore */ }
    }
    setRoute(r);
    setParam(p);
    window.scrollTo(0, 0);
  }, []);

  const back = useCallback(() => {
    const prev = stack.current.pop();
    const cur = routeRef.current;
    if (prev) show(prev.r, false, prev.p);
    else show(SIGNED_IN.includes(cur) ? 'home' : cur === 'forgot' ? 'login' : 'welcome', false);
  }, [show]);

  useEffect(() => {
    try { history.replaceState({ r: initial }, ''); } catch { /* ignore */ }
    const onPop = () => {
      const top = layers.current.pop();
      if (top) {
        top();
        try { history.pushState({ r: routeRef.current }, ''); } catch { /* ignore */ }
        return;
      }
      if (stack.current.length || !ROOTS.includes(routeRef.current)) back();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [back, initial]);

  const value = useMemo<Nav>(() => ({
    route,
    param,
    go: (r, p = null) => show(r, true, p),
    back,
    reset: (r) => { stack.current = []; show(r, false); },
    replace: (r, p = null) => show(r, false, p),
    pushLayer: (close) => {
      layers.current.push(close);
      return () => { layers.current = layers.current.filter((c) => c !== close); };
    },
  }), [route, param, show, back]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNav(): Nav {
  const n = useContext(Ctx);
  if (!n) throw new Error('useNav outside NavProvider');
  return n;
}
