import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import type { MyChama, RosterMember } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { InviteCard } from './InviteCard';
import { initialsOf, isOfficial } from './useMyChamas';

/** One chama: its members, join requests (treasurer and chair) and invites. */
export function ChamaPage() {
  const { t, backend, user, toast } = useApp();
  const nav = useNav();
  const m = useMoney();
  const id = nav.param;
  const [chama, setChama] = useState<MyChama | null | undefined>(undefined);
  const [roster, setRoster] = useState<RosterMember[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) { setChama(null); return; }
    const [list, rs] = await Promise.all([backend.myChamas(), backend.roster(id)]);
    setChama(list.ok ? list.value.find((x) => x.id === id) ?? null : null);
    if (rs.ok) setRoster(rs.value);
  }, [backend, id]);
  useEffect(() => { void load(); }, [load]);

  async function decide(p: RosterMember, accept: boolean) {
    if (!id) return;
    setBusy(p.userId);
    const r = await backend.decideJoin(id, p.userId, accept);
    setBusy(null);
    if (!r.ok) { toast(r.error === 'network' ? t.eNet : t.retry); return; }
    if (r.value === 'accepted') toast(fill(t.acceptedN, { n: p.firstName || t.role.member }));
    else if (r.value === 'declined') toast(t.declinedN);
    void load();
  }

  if (chama === undefined) return <main className="screen" aria-busy="true"><TopBar /></main>;
  if (chama === null) {
    return (
      <main className="screen">
        <TopBar />
        <section className="card"><p className="muted small">{t.loadErr}</p><button type="button" className="btn btn-sec sm" onClick={() => nav.replace('chamas')}>{t.chT}</button></section>
      </main>
    );
  }

  const official = isOfficial(chama);
  const members = roster.filter((r) => r.state === 'active' || r.state === 'suspended');
  const waiting = roster.filter((r) => r.state === 'invited');
  const sub = `${chama.members === 1 ? t.memberN : fill(t.membersN, { n: chama.members })} · ${m.own(chama.contribution, chama.currency)} ${t.perFreq[chama.frequency]}`;

  return (
    <main className="screen">
      <TopBar title={
        <div className="ch-head">
          <div className="av ch" aria-hidden="true">{initialsOf(chama.name)}</div>
          <div className="ch-head-t"><h1 className="ch-title">{chama.name}</h1><div className="muted small">{sub}</div></div>
        </div>
      } />

      {official && waiting.length > 0 ? (
        <>
          <div className="sec"><span>{t.cmRequests}</span><span className="pill lime">{waiting.length}</span></div>
          <section className="card list">
            {waiting.map((p) => (
              <div className="mrow req" key={p.userId}>
                <div className="av sm2" aria-hidden="true">{initialsOf(`${p.firstName} ${p.lastName}`)}</div>
                <div className="grow"><b>{p.firstName} {p.lastName}</b></div>
                <div className="req-btns">
                  <button type="button" className="btn-sm pri" disabled={busy === p.userId} onClick={() => void decide(p, true)}>{t.accept}</button>
                  <button type="button" className="btn-sm sec" disabled={busy === p.userId} onClick={() => void decide(p, false)}>{t.decline}</button>
                </div>
              </div>
            ))}
          </section>
        </>
      ) : null}

      <div className="sec"><span>{t.cmMembers}</span><span className="muted small">{members.length}</span></div>
      <section className="card list">
        {members.map((p) => (
          <div className="mrow" key={p.userId}>
            <span className="pos" aria-hidden="true">{p.pos}</span>
            <div className="av sm2" aria-hidden="true">{initialsOf(`${p.firstName} ${p.lastName}`)}</div>
            <div className="grow"><b>{p.firstName} {p.lastName}</b>{p.userId === user?.id ? <span className="muted small"> ({t.you})</span> : null}</div>
            {p.role !== 'member' ? <span className="pill role">{t.role[p.role]}</span> : null}
          </div>
        ))}
      </section>

      <section className="card">
        <h2 className="card-t">{t.cmNext}</h2>
        <p className="muted small">{t.cmNextS}</p>
      </section>

      <div className="sec"><span>{t.cmInvite}</span></div>
      <InviteCard chama={chama} />
    </main>
  );
}
