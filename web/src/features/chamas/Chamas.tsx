import { useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Icon } from '../../components/Icon';
import { TopBar } from '../../components/TopBar';
import type { MyChama } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { JoinSheet } from './JoinSheet';
import { initialsOf, isOfficial, takePendingJoin, useMyChamas } from './useMyChamas';

export function ChamaItem({ c, onOpen }: { c: MyChama; onOpen: (c: MyChama) => void }) {
  const { t } = useApp();
  const m = useMoney();
  const pend = c.state === 'invited';
  return (
    <button type="button" className="card row ch-item" onClick={() => onOpen(c)}>
      <div className="av ch" aria-hidden="true">{initialsOf(c.name)}</div>
      <div className="grow">
        <b className="ch-name">{c.name}</b>
        <div className="muted small">
          {c.members === 1 ? t.memberN : fill(t.membersN, { n: c.members })} · {m.own(c.contribution, c.currency)} {t.perFreq[c.frequency]}
        </div>
        <div className="ch-tags">
          {pend ? <span className="pill pend">{t.waiting}</span> : <span className="pill role">{t.role[c.role]}</span>}
          {isOfficial(c) && c.pending > 0 ? <span className="pill lime">{fill(t.requestsN, { n: c.pending })}</span> : null}
        </div>
      </div>
      <Icon name="chev" size={16} className="rot" />
    </button>
  );
}

/** My chamas: create one, join with a code, and open a chama. */
export function Chamas() {
  const { t, toast } = useApp();
  const nav = useNav();
  const { list, failed, reload } = useMyChamas();
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState<string | undefined>();

  // Arrived from an invite link: open the join sheet with the code filled in.
  useEffect(() => {
    const code = takePendingJoin();
    if (code) { setJoinCode(code); setJoinOpen(true); }
  }, []);

  const open = (c: MyChama) => (c.state === 'invited' ? toast(t.waitingS) : nav.go('chama', c.id));

  return (
    <main className="screen has-nav">
      <TopBar back={false} title={<h1 className="topbar-h">{t.chT}</h1>} />
      <div className="two">
        <button type="button" className="btn btn-pri sm" onClick={() => nav.go('create')}>{t.chNew}</button>
        <button type="button" className="btn btn-sec sm" onClick={() => { setJoinCode(undefined); setJoinOpen(true); }}>{t.chJoin}</button>
      </div>
      {failed && !list ? (
        <section className="card"><p className="muted small">{t.loadErr}</p><button type="button" className="btn btn-sec sm" onClick={() => void reload()}>{t.retry}</button></section>
      ) : list === null ? (
        <section className="card" aria-busy="true"><p className="muted small">…</p></section>
      ) : list.length === 0 ? (
        <section className="card"><h2 className="card-t">{t.noChT}</h2><p className="muted small">{t.noChS}</p></section>
      ) : (
        <div className="ch-list">{list.map((c) => <ChamaItem key={c.id} c={c} onOpen={open} />)}</div>
      )}
      <JoinSheet open={joinOpen} onClose={() => setJoinOpen(false)} initialCode={joinCode} onDone={() => void reload()} />
    </main>
  );
}
