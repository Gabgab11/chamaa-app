import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Icon } from '../../components/Icon';
import { TopBar } from '../../components/TopBar';
import { LoadFailed } from '../../components/LoadFailed';
import type { MyChama, RosterMember } from '../../data/types';
import { fill } from '../../lib/i18n';
import { useMoney } from '../dashboard/money';
import { InviteCard } from './InviteCard';
import { GoalRow, GoalSheet, NewGoalSheet, useGoals } from '../goals/Goals';
import { HistoryCard, MyMoneyCard, RulesCard, ScheduleCard, SwapsCard } from '../money/ChamaSections';
import { RoleSheet, RulesSheet } from '../money/MoneySheets';
import { TurnCard } from '../money/TurnCard';
import { GroupAccount } from '../pay/GroupAccount';
import { useChamaMoney } from '../money/useChamaMoney';
import type { GoalItem } from '../../data/money';
import { initialsOf, isOfficial } from './useMyChamas';
import { LateRulesCard, PenaltiesCard, StandingCard, useStanding } from '../standing/Standing';
import { DisputesCard, useDisputes } from '../disputes/Disputes';
import { CloseChamaCard } from './CloseChama';

/** One chama: its members, join requests (treasurer and chair) and invites. */
export function ChamaPage() {
  const { t, backend, user, toast } = useApp();
  const nav = useNav();
  const m = useMoney();
  const id = nav.param;
  const [chama, setChama] = useState<MyChama | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [roster, setRoster] = useState<RosterMember[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'rules' | 'goal' | null>(null);
  const [roleFor, setRoleFor] = useState<RosterMember | null>(null);
  const [goalOpen, setGoalOpen] = useState<GoalItem | null>(null);
  const active = !!chama && chama.state === 'active';
  const { data: money, reload: reloadMoney } = useChamaMoney(id, active);
  const goals = useGoals();
  const standing = useStanding(id, active);
  const disputes = useDisputes(id, active);

  const load = useCallback(async () => {
    if (!id) { setChama(null); return; }
    const [list, rs] = await Promise.all([backend.myChamas(), backend.roster(id)]);
    if (list.ok) setChama(list.value.find((x) => x.id === id) ?? null);
    setFailed(!list.ok);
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

  if (chama === undefined) return <main className="screen" aria-busy={!failed}><TopBar />{failed ? <LoadFailed onRetry={load} /> : null}</main>;
  if (chama === null) {
    return (
      <main className="screen">
        <TopBar />
        <section className="card"><p className="muted small">{t.loadErr}</p><button type="button" className="btn btn-sec sm" onClick={() => nav.replace('chamas')}>{t.chT}</button></section>
      </main>
    );
  }

  const official = isOfficial(chama);
  const roundRunning = !!money?.schedule.length && money.schedule[0].status !== 'planned';
  const chamaGoals = (goals.list ?? []).filter((g) => g.chamaId === chama.id);
  const refreshAll = () => { void load(); void reloadMoney(); void standing.reload(); void disputes.reload(); };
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

      {official ? (
        <button type="button" className="card kyc-banner tr-open" onClick={() => nav.go('treasurer', chama.id)}>
          <span className="kyc-ic sm"><Icon name="stmt" size={20} /></span>
          <span className="grow"><b>{t.trT}</b><span className="muted small">{t.trLive}</span></span>
        </button>
      ) : null}

      {money ? (
        <>
          <div className="sec"><span>{t.rdT}</span></div>
          <TurnCard chama={chama} money={money} official={official} reload={refreshAll} />
          <MyMoneyCard chama={chama} money={money} />
          <SwapsCard swaps={money.swaps} official={official} reload={refreshAll} />
          <ScheduleCard chama={chama} money={money} reload={refreshAll} />
        </>
      ) : null}

      <div className="sec"><span>{t.glGroup}</span>{official ? <button type="button" className="link inline" onClick={() => setSheet('goal')}>+ {t.glGroupNew}</button> : null}</div>
      {chamaGoals.length ? chamaGoals.map((g) => <GoalRow key={g.id} g={g} onOpen={setGoalOpen} />)
        : <section className="card"><p className="muted small">{t.glGroupNone}</p></section>}

      {money ? (
        <StandingCard chama={chama} rows={standing.rows} official={official}
          openCycle={money.cycle && !money.cycle.closed ? money.cycle.id : null}
          owing={new Set((money.cycle && !money.cycle.closed ? money.cycle.dues : []).filter((d) => d.paid < d.owed).map((d) => d.userId))}
          onChanged={refreshAll} />
      ) : null}
      <PenaltiesCard penalties={standing.penalties} official={official} onChanged={refreshAll} />
      <DisputesCard currency={chama.currency} official={official} list={disputes.list} reload={refreshAll} />

      <RulesCard chama={chama} penalty={chama.penalty} official={official} onEdit={() => setSheet('rules')} />
      <LateRulesCard chama={chama} rows={standing.rows} official={official} onChanged={refreshAll} />
      {active ? <GroupAccount chama={chama} official={official} /> : null}

      <div className="sec"><span>{t.cmMembers}</span><span className="muted small">{members.length}</span></div>
      {official ? <p className="muted small hint-top">{t.rsHint}</p> : null}
      <section className="card list">
        {members.map((p) => (
          <div className={`mrow ${official ? 'tap' : ''}`} key={p.userId} role={official ? 'button' : undefined} tabIndex={official ? 0 : undefined}
            onClick={official ? () => setRoleFor(p) : undefined} onKeyDown={official ? (e) => { if (e.key === 'Enter') setRoleFor(p); } : undefined}>
            <span className="pos" aria-hidden="true">{p.pos}</span>
            <div className="av sm2" aria-hidden="true">{initialsOf(`${p.firstName} ${p.lastName}`)}</div>
            <div className="grow"><b>{p.firstName} {p.lastName}</b>{p.userId === user?.id ? <span className="muted small"> ({t.you})</span> : null}</div>
            {p.role !== 'member' ? <span className="pill role">{t.role[p.role]}</span> : null}
          </div>
        ))}
      </section>

      {money ? <HistoryCard items={money.history} /> : null}

      <div className="sec"><span>{t.cmInvite}</span></div>
      <InviteCard chama={chama} />

      {official && active ? <CloseChamaCard chama={chama} onClosed={refreshAll} /> : null}

      <RulesSheet open={sheet === 'rules'} onClose={() => setSheet(null)} chama={chama} penalty={chama.penalty} roundRunning={roundRunning} onDone={refreshAll} />
      <RoleSheet open={!!roleFor} onClose={() => setRoleFor(null)} chamaId={chama.id} member={roleFor} onDone={refreshAll} />
      <NewGoalSheet open={sheet === 'goal'} onClose={() => setSheet(null)} currency={chama.currency} chamaId={chama.id} onDone={() => void goals.reload()} />
      <GoalSheet goal={goalOpen ? chamaGoals.find((g) => g.id === goalOpen.id) ?? goalOpen : null} onClose={() => setGoalOpen(null)} official={official} onDone={() => void goals.reload()} />
    </main>
  );
}
