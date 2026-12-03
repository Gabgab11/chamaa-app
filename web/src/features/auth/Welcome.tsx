import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { ThemeButton } from '../../components/TopBar';
import { LogoStacked } from '../../components/Logo';
import { LANGS } from '../../lib/i18n';
import { enterGuest } from '../../data';

export function Welcome({ onInvite }: { onInvite: () => void }) {
  const { t, lang, setLang } = useApp();
  const nav = useNav();
  return (
    <main className="screen welcome">
      <header className="topbar"><span /><span className="grow" /><div className="topbar-r"><ThemeButton /></div></header>
      <div className="welcome-body">
        <div className="logo-hero"><LogoStacked width={176} /></div>
        <h1 className="disp tag">{t.tag.split('\n').map((l) => <span key={l}>{l}<br /></span>)}</h1>
        <p className="muted sub">{t.sub}</p>
      </div>
      <div className="stack">
        <button type="button" className="btn btn-pri" onClick={() => nav.go('signup')}>{t.create}</button>
        <button type="button" className="btn btn-sec" onClick={() => nav.go('login')}>{t.login}</button>
        <button type="button" className="link" onClick={onInvite}>{t.inv}</button>
        <button type="button" className="link" onClick={enterGuest}>{t.guestBtn}</button>
        <div className="langs" role="group" aria-label={t.langT}>
          {LANGS.map(([k, name]) => <button type="button" key={k} aria-pressed={lang === k} onClick={() => setLang(k)}>{name}</button>)}
        </div>
      </div>
    </main>
  );
}
