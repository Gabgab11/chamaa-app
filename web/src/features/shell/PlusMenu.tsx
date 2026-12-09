import { useState } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { Icon, type IconName } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { JoinSheet } from '../chamas/JoinSheet';

/** The + button: the main things a member can start from anywhere. */
export function PlusMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useApp();
  const nav = useNav();
  const [joining, setJoining] = useState(false);
  const items: Array<{ icon: IconName; label: string; sub: string; go: () => void }> = [
    { icon: 'pay', label: t.pmPay, sub: t.pmPayS, go: () => nav.go('pay') },
    { icon: 'chamas', label: t.pmCreate, sub: t.pmCreateS, go: () => nav.go('create') },
    { icon: 'plus', label: t.pmJoin, sub: t.pmJoinS, go: () => setJoining(true) },
    { icon: 'goals', label: t.pmGoal, sub: t.pmGoalS, go: () => nav.go('goals', 'new') },
    { icon: 'invite', label: t.pmInvite, sub: t.pmInviteS, go: () => nav.go('invite') },
    { icon: 'stmt', label: t.pmStmt, sub: t.pmStmtS, go: () => nav.go('stmt') },
  ];
  return (
    <>
      <Sheet open={open} onClose={onClose} title={t.pmT}>
        <div className="pm-list">
          {items.map((x) => (
            <button type="button" key={x.label} className="pm-item" onClick={() => { onClose(); x.go(); }}>
              <span className="pm-ic"><Icon name={x.icon} size={20} /></span>
              <span className="pm-tx"><b>{x.label}</b><small>{x.sub}</small></span>
              <Icon name="chev" size={16} />
            </button>
          ))}
        </div>
      </Sheet>
      <JoinSheet open={joining} onClose={() => setJoining(false)} initialCode="" onDone={() => setJoining(false)} />
    </>
  );
}
