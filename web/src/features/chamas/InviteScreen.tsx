import { useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { InviteCard } from './InviteCard';
import { useMyChamas } from './useMyChamas';

/** Invite people to one of my chamas (the Invite shortcut on Home). */
export function InviteScreen() {
  const { t } = useApp();
  const nav = useNav();
  const { list } = useMyChamas();
  const [pick, setPick] = useState<string | null>(null);
  const mine = (list ?? []).filter((c) => c.state === 'active' && c.code);
  const chama = mine.find((c) => c.id === pick) ?? mine[0];

  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{t.invT}</h1>} />
      {list === null ? (
        <section className="card" aria-busy="true"><p className="muted small">…</p></section>
      ) : !chama ? (
        <section className="card">
          <p className="muted small">{t.invNoChama}</p>
          <div className="two">
            <button type="button" className="btn btn-pri sm" onClick={() => nav.go('create')}>{t.chNew}</button>
            <button type="button" className="btn btn-sec sm" onClick={() => nav.go('chamas')}>{t.chJoin}</button>
          </div>
        </section>
      ) : (
        <>
          {mine.length > 1 ? (
            <>
              <div className="lbl2">{t.invPick}</div>
              <div className="chips" role="group" aria-label={t.invPick}>
                {mine.map((c) => <button type="button" key={c.id} aria-pressed={c.id === chama.id} onClick={() => setPick(c.id)}>{c.name}</button>)}
              </div>
            </>
          ) : null}
          <InviteCard key={chama.id} chama={chama} />
        </>
      )}
    </main>
  );
}
