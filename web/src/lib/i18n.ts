import { enMoney, swMoney } from './i18n-money';
import { enMore } from './i18n-more';
import { swMore } from './i18n-more-sw';

// Strings for the screens moved so far. Kiswahili falls back to English where not yet translated.
const enBase = {
  tag: 'Save together.\nGrow together.',
  sub: 'Contributions, payouts and shared goals, tracked securely in one place.',
  create: 'Create account', login: 'Log in', inv: 'I have an invite code',
  suT: 'Create your account', suS: 'Join your chama in a minute.',
  first: 'First name', last: 'Last name', email: 'Email', phone: 'Phone number', city: 'City', country: 'Country',
  newpw: 'Create a password', pwHint: 'At least 8 characters, with letters and a number.',
  invCode: 'Invite code', optional: '(optional)', terms: 'I agree to the Terms and Privacy Policy',
  have: 'Already have an account?', liT: 'Welcome back', liS: 'Log in with your email and password.',
  pw: 'Password', forgot: 'Forgot password?', newTo: 'New to MyChamaa?',
  fgT: 'Reset your password', fgS: "Enter your email and we'll send you a code to choose a new password.",
  fgBtn: 'Send code', fgSent: 'If an account exists for {e}, a reset link is on its way.', backLogin: 'Back to log in',
  vfT: 'Check your email', vfS: "We've sent a verification link to", vfS2: 'Tap the link in the email to activate your account, then log in.',
  vfOk: 'Go to log in', vfResend: 'Resend email in {s}s', vfResendNow: "Didn't get it? Resend email", sent: 'Verification email sent again.',
  eFirst: 'Enter your first name.', eLast: 'Enter your last name.', eEmail: 'Enter a valid email address.', ePhone: 'Enter a valid phone number.',
  eCity: 'Enter your city.', ePw: 'Use at least 8 characters, with letters and a number.', eTerms: 'Please agree to the Terms to continue.',
  eLogin: 'Enter your email and password.', eCreds: "That email and password don't match.", eExists: 'An account with this email already exists. Log in instead.',
  eUnverified: 'Please verify your email first. We can send the link again.',
  showPw: 'Show password', hidePw: 'Hide password', search: 'Search country', pickCountry: 'Choose country',
  hi: 'Habari,', avail: 'Total saved', hideBal: 'Hide balance', showBal: 'Show balance',
  loc: "Amounts shown in {cur} because you're in {country}. Tap the currency to change it.",
  locPick: 'Amounts shown in {cur}. You picked {country}.', curT: 'Show amounts in',
  qa: ['Pay', 'Goals', 'Invite', 'Statement'], nav: ['Home', 'Chamas', 'Goals', 'Me'],
  notifT: 'Notifications', markAll: 'Mark all as read', justNow: 'Just now', minAgo: '{n} min ago', hAgo: '{n} h ago', dAgo: '{n} d ago', newTag: 'NEW',
  noNotes: 'No notifications yet.',
  noChT: "You're not in a chama yet", noChS: 'Create one for your group, or join with the code your treasurer shared.',
  chNew: '+ Create a chama', chJoin: 'Join with a code', allPaid: 'All paid up this cycle', allPaidS: 'Nice. Your next contribution opens with the next cycle.',
  dueIn: 'Due {d}', chamasN: '{n} chamas', chamaN: '1 chama', noChamas: 'No chamas', weekPill: '+ {a} this week',
  noGoalT: 'Set your first goal', noGoalS: 'School fees, rent, land, a business… save for anything.',
  demoNote: 'Your account is saved securely.',
  of: 'of', by: 'by', next: 'Next contribution', all: 'See all', pay: 'Pay',
  soonT: 'Coming soon', soon: 'This screen is coming soon.',
  welcomeN: 'Welcome to MyChamaa, {n}! Create or join a chama to get started.',
  back: 'Back', close: 'Close', light: 'Light mode', dark: 'Dark mode', logout: 'Log out',
  kycT: 'Verify your identity', kycNav: 'Identity',
  kycWhy: 'To keep every chama safe, we check that each member is a real person before they pay in, get paid out or add a bank account.',
  kycSteps: ['A photo of your ID or passport', 'A quick selfie to show it\'s really you', 'About 2 minutes'],
  kycPrivacy: 'Your ID and selfie go to our verification partner, not to other members. We only keep the result.',
  kycStart: 'Verify now', kycContinue: 'Continue verification', kycRefresh: 'Check again', kycTryAgain: 'Try again',
  kycNone: 'Not verified yet', kycPending: 'Verification started', kycPendingS: 'Finish the steps, then come back here. This page updates by itself.',
  kycReview: 'Being reviewed', kycReviewS: "A person is checking your details. We'll let you know. This usually takes less than a day.",
  kycOk: 'Identity verified', kycOkS: 'You can pay in, get paid out and add a bank account.',
  kycNo: "We couldn't verify you", kycNoS: 'Please try again with a clear photo of a valid ID, in good light.',
  kycBanner: 'Verify your identity to pay in and receive payouts.', kycNeeded: 'Verify your identity first.',
  kycNotReady: 'Identity checks are being switched on. Please try again soon.', kycErr: "Couldn't start the check. Please try again.",
  kycNoTries: "You've used all 3 tries. Contact support and we'll help you get verified.", kycHelp: "Contact support", kycJoinFirst: "Join or create a chama first. You only need this check before you pay in or get paid out.", kycGoChamas: "Go to my chamas", kycLeft: "You have {n} tries left.", kycLeft1: "You have 1 try left. Use a clear photo of a valid ID, in good light.", kycPaused: "ID checks are paused for a short time. Please try again later.",
  kycTest: 'Test mode: no real ID is needed and nothing is charged.',
  npT: 'Choose a new password', npS: 'Enter a new password for your account.', npBtn: 'Save password', npDone: 'Password updated.',
  linkBad: 'That link has expired or was already used. Please request a new one.', emailOk: 'Email confirmed. Welcome!', emailOkLogin: 'Email confirmed. Log in to continue.', npFor: 'For the account', npNotMe: 'Not your account? Cancel',
  eRate: 'Too many tries. Please wait a minute and try again.', eCaptcha: 'We couldn\'t confirm you\'re a person. Please try again.', eNet: 'No connection. Check your internet and try again.',
  // ---------- chamas (step 16) ----------
  chT: 'My chamas', role: { treasurer: 'Treasurer', chair: 'Chair', member: 'Member' }, waiting: 'Waiting for approval',
  waitingS: 'The treasurer or chair will accept you. We\'ll let you know.',
  membersN: '{n} members', memberN: '1 member', perFreq: { weekly: 'a week', fortnightly: 'every 2 weeks', monthly: 'a month' },
  requestsN: '{n} waiting to join', loadErr: "Couldn't load your chamas.", retry: 'Try again',
  crT: 'Create a chama', crSteps: ['Name your chama', 'Rules', 'Invite members'], stepOf: 'Step {a} of {b} · {t}',
  crName: 'Chama name', crNameHint: 'Up to 40 characters, e.g. Umoja Savers.', crCountry: 'Country', crCur: 'Currency',
  crAmt: 'Contribution per member', crFreq: 'How often', freqs: ['Weekly', 'Every 2 weeks', 'Monthly'],
  crStart: 'First contribution date', crPen: 'Late penalty', crMode: 'Money mode', crModeV: 'Record only',
  crModeS: 'The treasurer receives and pays out; MyChamaa keeps the records. A managed pool comes once it is approved.',
  crAppr: 'Payout approval', apprs: ['Automatic', '1 official', '2 officials'], crApprS: 'How many officials must approve a payout before it is sent.',
  nextK: 'Continue', crCreate: 'Create chama', crDone: '{n} is ready.', crFinish: 'Done',
  eCr0: 'Give your chama a name.', eCr1: 'Enter the contribution amount and the first date.', eCrDate: 'Pick a date from tomorrow on.',
  eCrFail: "Couldn't create the chama. Please try again.", eCrMany: 'You have created a lot of chamas today. Try again tomorrow.',
  crInvS: 'Share the code or link. People who join wait for you to accept them.',
  crCode: 'Chama code', copyLink: 'Copy invite link', copied: 'Invite link copied.', wa: 'Share on WhatsApp',
  waText: 'Hi! Join our chama "{n}" on MyChamaa, where we track every contribution and payout together. Tap to join: {l} (or enter code {c} in the app).',
  share: 'Share', waSend: 'Send on WhatsApp',
  invTo: 'Invite by email or phone', addBtn: 'Add', eInv: 'Enter an email address or phone number.',
  invAdded: '{who} is on your invite list. Send them the link.', invDup: 'Already on the invite list.', invMany: 'Too many invites today. Try again tomorrow.',
  invited: 'Invited', invPending: 'Not joined yet', invJoined: 'Asked to join', invNone: 'Nobody invited yet.',
  invNote: "We don't message people for you yet. Share the link with them on WhatsApp, SMS or email.",
  jnT: 'Join a chama', jnS: 'Enter the code your treasurer shared, like CH-7K2M9QXA.', jnCode: 'Chama code', jnFind: 'Find chama',
  jnBtn: 'Ask to join', eJn: 'Enter a valid chama code.', jnNotFound: 'No chama has that code. Check it and try again.',
  jnSent: 'Request sent. The treasurer or chair will accept you.', jnAlready: "You've already asked to join. The treasurer will accept you.",
  jnErr: "Couldn't check that code. Please try again.", jnMember: "You're already a member.", jnFull: 'This chama is full.', jnOther: 'Use a different code',
  cmMembers: 'Members', cmRequests: 'Waiting to join', accept: 'Accept', decline: 'Decline',
  acceptedN: '{n} is now a member.', declinedN: 'Request declined.', you: 'you', cmInvite: 'Invite people',
  cmNext: 'Contributions and payouts', cmNextS: 'The treasurer will open the first round here. This part is being moved over next.',
  invT: 'Invite people', invPick: 'Choose a chama', invNoChama: 'Create or join a chama first, then invite people to it.',
};
const en = { ...enBase, ...enMoney, ...enMore };

export type Strings = typeof en;
export type Lang = 'en' | 'sw' | 'fr' | 'pt';
/** Languages offered, each named in its own language. */
export const LANGS: Array<[Lang, string]> = [['en', 'English'], ['sw', 'Kiswahili'], ['fr', 'Français'], ['pt', 'Português']];
export const isLang = (v: unknown): v is Lang => v === 'en' || v === 'sw' || v === 'fr' || v === 'pt';

const sw: Partial<Strings> = {
  ...swMoney,
  chT: 'Chama zangu', role: { treasurer: 'Mweka hazina', chair: 'Mwenyekiti', member: 'Mwanachama' }, waiting: 'Inasubiri idhini',
  waitingS: 'Mweka hazina au mwenyekiti atakukubali. Tutakujulisha.',
  membersN: 'Wanachama {n}', memberN: 'Mwanachama 1', perFreq: { weekly: 'kwa wiki', fortnightly: 'kila wiki 2', monthly: 'kwa mwezi' },
  requestsN: '{n} wanasubiri kujiunga', loadErr: 'Imeshindwa kupakia chama zako.', retry: 'Jaribu tena',
  chNew: '+ Unda chama', chJoin: 'Jiunge kwa msimbo',
  crT: 'Unda chama', crSteps: ['Jina la chama', 'Sheria', 'Alika wanachama'], stepOf: 'Hatua {a} kati ya {b} · {t}',
  crName: 'Jina la chama', crNameHint: 'Hadi herufi 40, mfano Umoja Savers.', crCountry: 'Nchi', crCur: 'Sarafu',
  crAmt: 'Mchango kwa kila mwanachama', crFreq: 'Mara ngapi', freqs: ['Kila wiki', 'Kila wiki 2', 'Kila mwezi'],
  crStart: 'Tarehe ya mchango wa kwanza', crPen: 'Faini ya kuchelewa', crMode: 'Njia ya pesa', crModeV: 'Rekodi tu',
  crModeS: 'Mweka hazina anapokea na kulipa; MyChamaa inaweka rekodi. Hazina inayosimamiwa itakuja ikiidhinishwa.',
  crAppr: 'Idhini ya malipo', apprs: ['Moja kwa moja', 'Kiongozi 1', 'Viongozi 2'], crApprS: 'Viongozi wangapi lazima waidhinishe malipo kabla hayajatumwa.',
  nextK: 'Endelea', crCreate: 'Unda chama', crDone: '{n} iko tayari.', crFinish: 'Maliza',
  eCr0: 'Ipe chama chako jina.', eCr1: 'Weka kiasi cha mchango na tarehe ya kwanza.', eCrDate: 'Chagua tarehe kuanzia kesho.',
  eCrFail: 'Imeshindwa kuunda chama. Tafadhali jaribu tena.', eCrMany: 'Umeunda chama nyingi leo. Jaribu tena kesho.',
  crInvS: 'Shiriki msimbo au kiungo. Wanaojiunga wanasubiri uwakubali.',
  crCode: 'Msimbo wa chama', copyLink: 'Nakili kiungo', copied: 'Kiungo kimenakiliwa.', wa: 'Shiriki WhatsApp',
  waText: 'Habari! Jiunge na chama chetu "{n}" kwenye MyChamaa, tunapofuatilia kila mchango na malipo pamoja. Gusa ili ujiunge: {l} (au weka msimbo {c} kwenye programu).',
  share: 'Shiriki', waSend: 'Tuma WhatsApp',
  invTo: 'Alika kwa barua pepe au simu', addBtn: 'Ongeza', eInv: 'Weka barua pepe au nambari ya simu.',
  invAdded: '{who} yuko kwenye orodha ya mwaliko. Mtumie kiungo.', invDup: 'Tayari yuko kwenye orodha.', invMany: 'Mialiko mingi leo. Jaribu tena kesho.',
  invited: 'Walioalikwa', invPending: 'Bado hajajiunga', invJoined: 'Ameomba kujiunga', invNone: 'Bado hakuna aliyealikwa.',
  invNote: 'Bado hatutumi ujumbe kwa niaba yako. Mshirikishe kiungo kwa WhatsApp, SMS au barua pepe.',
  jnT: 'Jiunge na chama', jnS: 'Weka msimbo aliokupa mweka hazina, mfano CH-7K2M9QXA.', jnCode: 'Msimbo wa chama', jnFind: 'Tafuta chama',
  jnBtn: 'Omba kujiunga', eJn: 'Weka msimbo sahihi wa chama.', jnNotFound: 'Hakuna chama chenye msimbo huo. Kagua na ujaribu tena.',
  jnSent: 'Ombi limetumwa. Mweka hazina au mwenyekiti atakukubali.', jnAlready: 'Tayari umeomba kujiunga. Mweka hazina atakukubali.',
  jnErr: 'Imeshindwa kukagua msimbo huo. Tafadhali jaribu tena.', jnMember: 'Tayari wewe ni mwanachama.', jnFull: 'Chama hiki kimejaa.', jnOther: 'Tumia msimbo mwingine',
  cmMembers: 'Wanachama', cmRequests: 'Wanasubiri kujiunga', accept: 'Kubali', decline: 'Kataa',
  acceptedN: '{n} sasa ni mwanachama.', declinedN: 'Ombi limekataliwa.', you: 'wewe', cmInvite: 'Alika watu',
  cmNext: 'Michango na malipo', cmNextS: 'Mweka hazina atafungua mzunguko wa kwanza hapa. Sehemu hii inahamishwa hivi karibuni.',
  invT: 'Alika watu', invPick: 'Chagua chama', invNoChama: 'Unda au jiunge na chama kwanza, kisha alika watu.',
  tag: 'Tuweke pamoja.\nTukue pamoja.',
  sub: 'Michango, malipo ya zamu na malengo ya pamoja, yakifuatiliwa kwa usalama mahali pamoja.',
  create: 'Fungua akaunti', login: 'Ingia', inv: 'Nina msimbo wa mwaliko',
  suT: 'Fungua akaunti yako', suS: 'Jiunge na chama chako kwa dakika moja.',
  first: 'Jina la kwanza', last: 'Jina la mwisho', email: 'Barua pepe', phone: 'Nambari ya simu', city: 'Mji',
  newpw: 'Unda nenosiri', invCode: 'Msimbo wa mwaliko', optional: '(si lazima)', terms: 'Nakubali Masharti na Sera ya Faragha',
  have: 'Tayari una akaunti?', liT: 'Karibu tena', liS: 'Ingia kwa barua pepe na nenosiri lako.', pw: 'Nenosiri',
  forgot: 'Umesahau nenosiri?', newTo: 'Mpya kwa MyChamaa?',
  fgS: 'Weka barua pepe yako na tutakutumia msimbo wa kuchagua nenosiri jipya.', fgBtn: 'Tuma msimbo',
  vfT: 'Angalia barua pepe yako', vfS: 'Tumetuma kiungo cha uthibitisho kwa',
  vfS2: 'Gusa kiungo kwenye barua pepe kuwasha akaunti yako, kisha uingie.', vfOk: 'Nenda kuingia',
  vfResend: 'Tuma tena baada ya sekunde {s}', vfResendNow: 'Hukupokea? Tuma tena', sent: 'Barua pepe ya uthibitisho imetumwa tena.',
  eFirst: 'Weka jina lako la kwanza.', eLast: 'Weka jina lako la mwisho.', eEmail: 'Weka barua pepe sahihi.',
  ePhone: 'Weka nambari sahihi ya simu.', eCity: 'Weka mji wako.', eTerms: 'Tafadhali kubali Masharti ili uendelee.',
  eLogin: 'Weka barua pepe na nenosiri lako.',
  hi: 'Habari,', avail: 'Jumla ya akiba', weekPill: '+ {a} wiki hii',
  loc: 'Kiasi kinaonyeshwa kwa {cur} kwa sababu uko {country}. Gusa sarafu kubadilisha.',
  locPick: 'Kiasi kinaonyeshwa kwa {cur}. Ulichagua {country}.', curT: 'Onyesha kiasi kwa',
  qa: ['Lipa', 'Malengo', 'Alika', 'Taarifa'], nav: ['Nyumbani', 'Chama', 'Malengo', 'Mimi'],
  kycNoTries: "Umetumia majaribio yote 3. Wasiliana na msaada, tutakusaidia kuthibitishwa.", kycHelp: "Wasiliana na msaada", kycJoinFirst: "Jiunge na chama au unda chama kwanza. Uthibitisho huu unahitajika tu kabla ya kulipa au kupokea malipo.", kycGoChamas: "Nenda kwenye chama zangu", kycLeft: "Umebaki na majaribio {n}.", kycLeft1: "Umebaki na jaribio 1. Tumia picha wazi ya kitambulisho halali, kwenye mwanga mzuri.", kycPaused: "Uthibitishaji wa utambulisho umesimama kwa muda mfupi. Jaribu tena baadaye.",
  kycT: 'Thibitisha utambulisho wako', kycNav: 'Utambulisho', kycStart: 'Thibitisha sasa', kycOk: 'Utambulisho umethibitishwa',
  kycBanner: 'Thibitisha utambulisho wako ili kulipa na kupokea malipo.', kycNeeded: 'Thibitisha utambulisho wako kwanza.',
  notifT: 'Arifa', markAll: 'Soma zote', justNow: 'Sasa hivi', minAgo: 'Dakika {n} zilizopita', hAgo: 'Saa {n} zilizopita', newTag: 'MPYA',
  of: 'kati ya', by: 'kufikia', next: 'Mchango unaofuata', all: 'Ona zote', pay: 'Lipa',
};

const table: Record<Lang, Partial<Strings> | null> = { en, sw: { ...sw, ...swMore }, fr: null, pt: null };

/** French and Portuguese are downloaded only when someone picks them (keeps the first load small). */
export async function loadLang(lang: Lang): Promise<void> {
  if (table[lang]) return;
  if (lang === 'fr') table.fr = (await import('./i18n-fr')).fr;
  if (lang === 'pt') table.pt = (await import('./i18n-pt')).pt;
}

export function strings(lang: Lang): Strings {
  return { ...en, ...(table[lang] ?? {}) } as Strings;
}

export function fill(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}
