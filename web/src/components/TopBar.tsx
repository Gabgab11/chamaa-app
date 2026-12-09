import type { ReactNode } from 'react';
import { useApp } from '../app/app-state';
import { useNav } from '../app/nav';
import { Icon } from './Icon';

export function ThemeButton() {
  const { theme, toggleTheme, t } = useApp();
  return (
    <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={theme === 'light' ? t.dark : t.light}>
      <Icon name={theme === 'light' ? 'moon' : 'sun'} />
    </button>
  );
}

export function TopBar({ back = true, title, right, onBack }: { back?: boolean; title?: ReactNode; right?: ReactNode; onBack?: () => void }) {
  const nav = useNav();
  const { t } = useApp();
  return (
    <header className="topbar">
      {back ? (
        <button type="button" className="icon-btn" aria-label={t.back} onClick={onBack ?? nav.back}><Icon name="back" size={18} /></button>
      ) : <span />}
      {title ? <div className="topbar-t">{title}</div> : <span className="grow" />}
      <div className="topbar-r">{right ?? <ThemeButton />}</div>
    </header>
  );
}
