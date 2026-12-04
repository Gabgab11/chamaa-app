// Step 24 (3 Dec 2026): reminders, streaks, late payments, failed payouts, help, terms, demo, languages, looks.
export const enMore = {
  // streaks and badges
  stkT: 'On-time streak', stkTurns: '{n} turns on time', stkOne: '1 turn on time', stkNone: 'Pay on time to start a streak',
  stkBest: 'Best: {n}', stkHome: 'Your streaks',
  badges: { b1: 'First on time', b3: 'Steady', b6: 'Reliable', b12: 'Pillar' },
  badgeNext: '{n} more for "{b}"',
  // standing
  sdT: 'Members and standing', sdLates: '{n} late this rotation', sdNotice: 'On notice', sdLeaving: 'Leaves after this rotation',
  sdOwes: 'Penalties to pay: {a}', sdHint: 'Tap a member for reminders, turn changes and removal.',
  sdRemind: 'Send a reminder', sdReminded: 'Reminder sent.', sdRemindedAlready: 'Already reminded today.', sdNothingDue: 'Nothing left to pay this turn.',
  sdMove: 'Move their turn to the end', sdMoveQ: "Move {n}'s turn to the end of this rotation? Everyone after moves up one turn, and everyone is told.",
  sdMoved: 'Turn moved to the end.', sdRemove: 'Remove from the group', sdRemoveQ: 'Remove {n}? If they are in this rotation they stay until it ends (they still pay and receive their turn). Their records are kept.',
  sdKeep: 'Keep in the group', sdRemoved: 'Removed.', sdAfter: 'They will leave when this rotation ends.', sdKept: 'They stay in the group.',
  sdErr: { turn_taken: 'Their turn has already been opened.', already_last: 'Their turn is already last.', no_round: 'No rotation is running.', not_in_round: 'They are not in this rotation.', treasurer: 'The treasurer cannot be removed. Make someone else treasurer first.', self: 'You cannot remove yourself.', not_member: 'They are no longer a member.' } as Record<string, string>,
  // late rules
  lrT: 'Late payments', lrGrace: 'Grace period', lrGraceV: '{n} days after the due date', lrGraceV1: '1 day after the due date', lrGrace0: 'None',
  lrLimit: 'On notice after', lrLimitV: '{n} late turns', lrLimit0: 'Never', lrS: 'After the grace period a late payment is marked Late and the late penalty (if any) is added. Penalties go to the group, never into the payout. A member on notice receives their payout only after paying their penalties.',
  lrSave: 'Save', lrSaved: 'Late payment rules saved.', lrEdit: 'Edit',
  // penalties
  pnT: 'Late penalties', pnTurn: 'Turn {n}', pnPaid: 'Paid', pnWaive: 'Waive', pnWaived: 'Waived', pnUnpaid: 'Unpaid', pnNone: 'No late penalties.',
  pnPayT: 'Record a penalty payment', pnPayDone: 'Penalty recorded as paid.', pnWaiveT: 'Waive this penalty', pnWaiveL: 'Why? (everyone can see this)', pnWaiveDone: 'Penalty waived.',
  pnErr: { duplicate_reference: 'That reference was already used.', reference_required: 'Enter the M-Pesa code or receipt number.', note_required: 'Please give a reason.', already: 'This penalty is already settled.' } as Record<string, string>,
  // payout problems
  poNotGot: "I didn't get it", poNotGotT: 'The payout did not arrive?', poNotGotS: 'Tell the treasurer so they can check the account and send it again. After 3 failed attempts the payout is reviewed by MyChamaa support.',
  poNotGotL: 'What happened? (optional)', poNotGotBtn: 'It did not arrive', poFailedMe: 'Thanks. The treasurer has been told.', poReview: 'Under review: 3 attempts failed. MyChamaa support has been told.',
  poAttempt: 'Attempt {a} of 3 failed', poSendAgain: 'Send again', poResume: 'Resume after review', poResumeL: 'What did you check or fix?', poResumed: 'Payout resumed: 3 more attempts.',
  poResumeErr: { open_dispute: 'Resolve the open problem report first.', not_under_review: 'This payout is not under review.' } as Record<string, string>,
  // reminders and settlement on the turn card
  rdRemind: 'Remind', rdSettleCheck: 'Check with Paystack', rdSettleChecking: 'Checking with Paystack…', rdSettleN: '{n} payments are now in the account.',
  rdSettleNone: 'Paystack has not paid these into the account yet. In Kenya this usually takes 2 working days.', rdSettleWait: 'Paid in the app. Paystack pays it into the group account after about 2 working days.',
  stPayoutHint: 'Payments made in the app reach the group account about 2 working days later, so plan the payout for around {d}.',
  // disputes
  dpReport: 'Report a problem', dpT: 'Report a problem', dpS: 'Officials see it and must resolve it with a note. A payout waits while a problem about it is open.',
  dpReason: 'What is wrong?', dpSend: 'Send report', dpSent: 'Reported. The officials have been told.', dpErr: 'Please describe the problem (at least 5 characters).',
  dpList: 'Problem reports', dpOpen: 'Open', dpResolved: 'Resolved', dpResolve: 'Resolve', dpResolveL: 'How was it resolved? (everyone can see this)', dpDone: 'Marked as resolved.',
  dpOther: 'Another official must resolve a problem you reported.', dpNone: 'No problem reports.', dpPayout: 'Payout', dpPayment: 'Payment', dpBy: 'by {n}',
  // help and support
  hpT: 'Help and support', hpS: 'Most answers are here. If not, send us a message and quote your reference.',
  hpFaq: 'Common questions', hpLevels: 'How to get help', hpContact: 'Contact MyChamaa support', hpMine: 'Your requests',
  hpCat: 'What is it about?', cats: { account: 'My account', payment: 'A payment', payout: 'A payout', app: 'The app', complaint: 'A complaint' } as Record<string, string>,
  hpMsg: 'Describe the problem', hpRef: 'M-Pesa code or payment reference', hpChama: 'Which chama?', hpNoChama: 'Not about a chama', hpSend: 'Send',
  hpSent: 'Sent. Your reference is {r}.', hpEmail: 'Also email support', hpErr: { too_short: 'Please write at least 10 characters.', too_many: 'You have sent 5 requests today. Please email support instead.' } as Record<string, string>,
  hpPrio: { high: 'Priority', normal: 'Normal' } as Record<string, string>, hpSt: { open: 'Open', answered: 'Answered', closed: 'Closed' } as Record<string, string>,
  hpLevelsRows: [
    ['1', 'This help page', 'Common questions', 'Instant'],
    ['2', 'Your chama officials (Report a problem)', 'Disagreements inside the group', 'Set by your chama'],
    ['3', 'MyChamaa support (form below or support@mychamaa.com)', 'Account, app or payment problems', 'Within 1 working day'],
    ['4', 'Priority money issue', 'Payment missing or wrong amount; we contact Paystack for you', 'Within 4 working hours'],
    ['5', 'Formal complaint', 'Not resolved after level 4', 'Within 5 working days'],
  ],
  hpLevelsHead: ['', 'Who', 'For', 'Answer'],
  faq: [
    ["Why can't I pay in the app?", "The Pay screen says why: verify your identity first, your treasurer hasn't set the group account, a new group account is in its 48-hour safety hold, or the chama isn't in KSh. Until then, pay your treasurer directly."],
    ["I paid but it doesn't show.", 'Payments in the app record themselves within seconds of Paystack confirming. Paid your treasurer directly? Ask them to record it with your M-Pesa code.'],
    ['Why is the payout on hold?', 'Open the turn. The "Before paying out" list shows what is missing, usually a member who has not paid in full or money not yet in the account.'],
    ['What happens if I pay late?', 'After the grace period your payment is marked Late and the late penalty (if your chama has one) is added. It goes to the group, not the payout. After several late turns you are put on notice.'],
    ['How do streaks work?', 'Every turn you pay in full by the end of the grace period adds 1 to your streak. A late turn starts it again. Badges come at 1, 3, 6 and 12 turns.'],
    ['Can we change the contribution mid-rotation?', 'Yes, but it starts with the next rotation, so the current one stays fair for everyone.'],
    ['The payout did not arrive.', 'Tap "I didn\'t get it" on the turn. The treasurer checks and sends again. After 3 failed attempts MyChamaa support reviews it.'],
    ['Do I need an app store?', 'No. Under Me, tap Install to add MyChamaa to your phone like a normal app, and save your password when your phone offers.'],
  ],
  // terms
  tmT: 'Terms of use', pvT: 'Privacy policy', tmNav: 'Terms and privacy', tmUpdated: 'Last updated {d}',
  tmGateT: 'We updated our terms', tmGateS: 'Please read and accept the terms of use and the privacy policy to keep using MyChamaa.',
  tmAgree: 'I have read and accept the terms of use and the privacy policy', tmAccept: 'Accept and continue', tmRead: 'Read',
  // statement
  smS: 'What you have paid in and received in each chama, from the records.', smPaid: 'Paid in', smNone: 'Join or create a chama to see your statement here.',
  smRound: 'Rotation {r}: you have paid {a} of {b}.',
  rpT: 'Receipt', rpPayment: 'Payment receipt', rpPayout: 'Payout receipt', rpErr: "This receipt couldn't be opened.",
  rpChama: 'Chama', rpPaidBy: 'Paid by', rpPaidTo: 'Paid to', rpTurn: 'Turn', rpTurnV: 'Turn {a}, rotation {r}', rpFor: 'This turn goes to',
  rpMethod: 'Paid with', rpInApp: 'in the app (Paystack)', rpRef: 'Reference', rpFee: 'Paystack fee', rpTotal: 'Total charged', rpDate: 'Date',
  rpRecorded: 'Recorded by', rpMath: 'Worked out as', rpMathV: '{n} members × {a}', rpTo: 'Sent to', rpApproved: 'Approved by', rpAuto: 'Automatic (group rule)',
  rpSent: 'Sent', rpSentBy: 'Sent by', rpReceived: 'Confirmed received', rpPrint: 'Save as PDF or print', rpShare: 'Share',
  rpFooter: "Issued by MyChamaa from the chama's records. MyChamaa keeps the records; the money is held by the chama.",
  rpSt: { initiated: 'Started', successful: 'Paid', settled: 'In the account', available: 'In the account', reversed: 'Undone', failed: 'Failed', pending: 'Pending' } as Record<string, string>,
  smPeriod: 'Period', smPer: { month: 'This month', m3: 'Last 3 months', year: 'This year', all: 'All time' }, smRange: 'From {a} to {b}',
  smKinds: { payment: 'Contribution', payout: 'Payout received', penalty: 'Late penalty', goal: 'Group goal' }, smEmpty: 'Nothing in this period.',
  smChamaT: '{n} statement', smChamaS: 'Every payment and payout in this chama, from the records. Tap a line for its receipt.',
  smInChama: 'Paid in', smOutChama: 'Paid out', smPayoutTo: 'Payout to {n}', smOpen: 'Chama statement', rpView: 'View receipt',
  emT: 'Reminder emails', emS: 'Payment reminders by email too, from hello@mychamaa.com.', emOn: 'Reminder emails on.', emOff: 'Reminder emails off. You still see reminders in the app.',
  // guest
  guestBtn: 'Continue as a guest', guestBar: "You're browsing as a guest", guestOnly: 'Create an account to do this.',
  guestT: 'Create an account to continue', guestS: 'Guests can look around. To create or join a chama, pay, or save, create a free account. It takes a minute.',
  // looks and language
  lookT: 'Look', looks: { light: 'Light', dark: 'Dark', gradient: 'Gradient' } as Record<string, string>, langT: 'Language', helpNav: 'Help and support',
};
export type MoreStrings = typeof enMore;
