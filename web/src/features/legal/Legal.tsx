import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '../../app/app-state';
import { useNav } from '../../app/nav';
import { TopBar } from '../../components/TopBar';
import { LogoMark } from '../../components/Logo';
import { fill } from '../../lib/i18n';
import { readString, remove } from '../../lib/storage';
export const SUPPORT_EMAIL = 'support@mychamaa.com';

/** Bump when the terms or the privacy policy change: everyone is asked to accept again. */
export const TERMS_VERSION = '2026-12-03';
export const TERMS_AGREED_AT_SIGNUP = 'mc-terms-agreed';

type Section = [string, string[]];

const TERMS: Section[] = [
  ['1. What MyChamaa is', [
    'MyChamaa is an app for running a savings group (chama): its members, rules, contributions, payout rotation, goals and records. It is operated by MyChamaa ("we").',
    'MyChamaa is not a bank, a SACCO or a deposit-taker. We never hold members\' money. Payments made in the app go through Paystack (licensed by the Central Bank of Kenya) straight into the chama\'s own account. Payments made outside the app stay between members and their treasurer.',
  ]],
  ['2. Who can use it', [
    'You must be 18 or older and able to enter into a contract. You agree to give true details and keep them up to date.',
    'Before paying in, receiving a payout or adding a payout account, you must verify your identity with our identity provider. You agree that we may check your ID, a selfie and your details for that purpose.',
  ]],
  ['3. Your chama and its rules', [
    'Each chama sets its own rules in the app (contribution, frequency, penalties, grace period, payout approval). Those rules are an agreement between the chama\'s members. MyChamaa records and applies them but is not a party to that agreement.',
    'Officials (treasurer and chair) are chosen by the chama. They record payments, open turns, approve and send payouts, and resolve problem reports. Every action is kept in a history that cannot be edited or deleted.',
    'A payout is released only when every member has paid in full for that turn and the money is confirmed in the account. Late penalties go to the group and never into a payout.',
  ]],
  ['4. Payments and fees', [
    'When you pay in the app, the payment provider\'s fee is shown before you pay and is added on top, so your chama receives your full contribution. Card payments from abroad may also be converted by your own bank.',
    'In-app payments usually reach the chama\'s account about 2 working days later. A payment of the wrong amount, or one made after you had already paid, is not counted; your treasurer refunds it.',
  ]],
  ['5. Problems and disputes', [
    'If something is wrong with a payment or payout, use "Report a problem" in the app. A payout waits while a problem about it is open. Disagreements between members are for the chama to settle under its own rules; MyChamaa support can help with the app and with payments made through it.',
    `You can contact us at ${SUPPORT_EMAIL}. Payment problems are treated as priority.`,
  ]],
  ['6. Your account', [
    'Keep your password private. MyChamaa will never ask for your password or your M-Pesa PIN.',
    'We may suspend an account that is used for fraud, abuse, or against the law, after telling you why where the law allows. You can stop using MyChamaa at any time; records already shared with your chama stay in its history.',
  ]],
  ['7. Responsibility', [
    'We work to keep MyChamaa accurate, secure and available, but we are not responsible for decisions a chama or its members make, for money paid outside the app, or for delays caused by banks, mobile money or payment providers. Nothing in these terms limits rights you have under Kenyan consumer law.',
  ]],
  ['8. Changes and law', [
    'If we change these terms we will tell you in the app and ask you to accept them again. These terms are governed by the laws of Kenya.',
  ]],
];

const PRIVACY: Section[] = [
  ['What we collect', [
    'Account details you give us: name, email, phone number, city and country.',
    'Identity check results from our identity provider (whether you are verified, the country of your ID). Your ID photos and selfie are kept by the provider, not in MyChamaa.',
    'Chama records: memberships, roles, rules, contributions, payouts, goals, penalties, problem reports and support requests.',
    'Payout accounts you add (M-Pesa number or bank account). Other members only ever see them masked; only your treasurer or chair sees the full number when sending you a payout.',
    'Device details needed for phone notifications. Notifications never carry the details themselves.',
  ]],
  ['Why we use it', [
    'To run the app for you and your chama, to check identities and prevent fraud, to process payments through Paystack, to send you reminders and notices, and to answer support requests. We do not sell your data or use it for advertising.',
  ]],
  ['Who we share it with', [
    'The members of your chama see what the chama needs: names, payment status, streaks and the group\'s records.',
    'Service providers that work for us: Supabase (database and sign-in), Cloudflare (hosting), Didit (identity checks), Paystack (payments) and our email provider. Each may only use the data to provide its service.',
    'Authorities, when the law requires it.',
  ]],
  ['How long we keep it', [
    'Money records are kept for as long as the law requires for financial records, even after you leave a chama, so that every chama\'s history stays complete. Other data is deleted or anonymised when it is no longer needed.',
  ]],
  ['Your rights', [
    'Under Kenya\'s Data Protection Act 2019 you can ask to see, correct or delete your personal data, object to its use, or ask for a copy. Write to us at ' + SUPPORT_EMAIL + '. You can also complain to the Office of the Data Protection Commissioner.',
  ]],
  ['Security', [
    'Data is encrypted in transit, every table is protected so members only see their own chamas, and money records cannot be edited or deleted. Payment card details are handled by Paystack and never reach MyChamaa.',
  ]],
];

function LegalBody({ sections }: { sections: Section[] }) {
  const { t } = useApp();
  return (
    <>
      <p className="muted small hint-top">{fill(t.tmUpdated, { d: '3 Dec 2026' })}</p>
      {sections.map(([h, ps]) => (
        <section className="card legal" key={h}>
          <h2 className="card-t">{h}</h2>
          {ps.map((p) => <p className="small" key={p.slice(0, 24)}>{p}</p>)}
        </section>
      ))}
    </>
  );
}

export function TermsScreen({ which }: { which: 'terms' | 'privacy' }) {
  const { t } = useApp();
  return (
    <main className="screen">
      <TopBar title={<h1 className="topbar-h">{which === 'terms' ? t.tmT : t.pvT}</h1>} />
      <LegalBody sections={which === 'terms' ? TERMS : PRIVACY} />
    </main>
  );
}

/** Signed-in people who haven't accepted the current terms see this before anything else. */
export function TermsGate({ children }: { children: ReactNode }) {
  const { t, backend, user, setUser } = useApp();
  const nav = useNav();
  const [need, setNeed] = useState<boolean | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user || backend.mode !== 'supabase') { setNeed(false); return; }
    void backend.rpc('my_terms').then(async (r) => {
      const v = r.ok ? String(((r.value ?? {}) as { version?: unknown }).version ?? '') : TERMS_VERSION;
      if (v === TERMS_VERSION) return setNeed(false);
      // They ticked the box at sign-up: record it now that they are signed in.
      if (readString(TERMS_AGREED_AT_SIGNUP) === TERMS_VERSION) {
        const a = await backend.rpc('accept_terms', { p_version: TERMS_VERSION });
        if (a.ok) { remove(TERMS_AGREED_AT_SIGNUP); return setNeed(false); }
      }
      setNeed(true);
    });
  }, [backend, user]);

  if (need !== true || nav.route === 'terms' || nav.route === 'privacy') return <>{children}</>;
  return (
    <main className="screen gate">
      <div className="gate-logo"><LogoMark size={56} /></div>
      <h1 className="disp h1">{t.tmGateT}</h1>
      <p className="muted lead">{t.tmGateS}</p>
      <section className="card list">
        <button type="button" className="lrow" onClick={() => nav.go('terms')}>{t.tmT}<span className="muted">{t.tmRead} ›</span></button>
        <button type="button" className="lrow" onClick={() => nav.go('privacy')}>{t.pvT}<span className="muted">{t.tmRead} ›</span></button>
      </section>
      <label className="chk"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>{t.tmAgree}</span></label>
      <button type="button" className="btn btn-pri" disabled={!agree || busy} onClick={async () => {
        setBusy(true);
        const r = await backend.rpc('accept_terms', { p_version: TERMS_VERSION });
        setBusy(false);
        if (r.ok) setNeed(false);
      }}>{t.tmAccept}</button>
      <button type="button" className="link" onClick={async () => { await backend.logOut(); setUser(null); nav.reset('welcome'); }}>{t.logout}</button>
    </main>
  );
}
