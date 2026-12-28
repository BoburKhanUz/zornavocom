// Barcha marshrutlar (src/app) + interaktiv holatlar. `route` — to'g'ridan-to'g'ri ochiladi; `act` — ochilgandan keyingi amal.
const id = (prefix, n) => `${prefix}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ALBUM = id('a2', 1),
  ARTIST = id('a1', 1),
  COLLECTION = id('a4', 1),
  TRACK = id('a3', 1);
const tid = (page, t) => page.locator(`[data-testid="${t}"]`).first();

/** `file` — src/app dagi fayl (inventar to'liqligi shu orqali tekshiriladi: check.js). */
const SCREENS = [
  { id: 'home', file: '(tabs)/index', route: '/', main: true, states: true },
  {
    id: 'search',
    file: '(tabs)/search',
    route: '/search',
    main: true,
    states: true,
    keyboard: true,
  },
  { id: 'library', file: '(tabs)/library', route: '/library', main: true },
  { id: 'profile', file: '(tabs)/profile', route: '/profile', main: true },
  { id: 'home-guest', file: '(tabs)/index', route: '/', guest: true },
  { id: 'library-guest', file: '(tabs)/library', route: '/library', guest: true },
  { id: 'profile-guest', file: '(tabs)/profile', route: '/profile', guest: true },
  { id: 'login', file: '(auth)/login', route: '/login', guest: true, keyboard: true },
  {
    id: 'otp',
    file: '(auth)/otp',
    route: '/login',
    guest: true,
    keyboard: true,
    act: async (page) => {
      await tid(page, 'phone-input').fill('901234567');
      await tid(page, 'get-code').click();
      await tid(page, 'otp-input').waitFor();
    },
  },
  {
    id: 'otp-telegram',
    file: '(auth)/otp',
    route: '/login',
    guest: true,
    keyboard: true,
    act: async (page) => {
      await tid(page, 'telegram-login').click();
      await tid(page, 'telegram-open').waitFor();
    },
  },
  { id: 'email', file: '(auth)/email', route: '/email', guest: true, keyboard: true },
  { id: 'mfa', file: '(auth)/mfa', route: '/mfa', guest: true },
  { id: 'captcha', file: '(auth)/captcha', route: '/captcha', guest: true },
  { id: 'name', file: '(auth)/name', route: '/name', keyboard: true },
  { id: 'album', file: 'album/[id]', route: `/album/${ALBUM}`, main: true, states: true },
  { id: 'artist', file: 'artist/[id]', route: `/artist/${ARTIST}`, main: true, states: true },
  { id: 'collection', file: 'collection/[id]', route: `/collection/${COLLECTION}`, states: true },
  { id: 'track', file: 'track/[id]', route: `/track/${TRACK}`, states: true },
  { id: 'genres', file: 'genres', route: '/genres', states: true },
  { id: 'genre', file: 'genre/[id]', route: '/genre/milliy-pop', states: true },
  { id: 'moods', file: 'moods', route: '/moods', states: true },
  { id: 'mood', file: 'mood/[id]', route: `/mood/${id('a5', 1)}`, states: true },
  { id: 'charts', file: 'charts', route: '/charts', states: true },
  { id: 'discover-weekly', file: 'discover-weekly', route: '/discover-weekly', states: true },
  { id: 'following', file: 'following', route: '/following', states: true },
  { id: 'playlist-liked', file: 'playlist/[id]', route: '/playlist/liked' },
  {
    id: 'playlist-edit',
    file: 'playlist/edit/[id]',
    route: '/playlist/edit/__PLAYLIST__',
    keyboard: true,
  },
  { id: 'playlist-edit-404', file: 'playlist/edit/[id]', route: '/playlist/edit/yoq' },
  {
    id: 'playlist-shared',
    file: 'playlist/shared/[token]',
    route: `/playlist/shared/tok${COLLECTION.replace(/-/g, '')}`,
    states: true,
  },
  { id: 'short-link-404', file: 's/[code]', route: '/s/abc123' },
  { id: 'user', file: 'user/[id]', route: `/user/${id('b9', 1)}`, states: true },
  { id: 'username-404', file: 'u/[username]', route: '/u/topilmaydigan_nom' },
  { id: 'video', file: 'video/[id]', route: `/video/${id('a6', 1)}`, states: true },
  { id: 'notifications', file: 'notifications/index', route: '/notifications', states: true },
  {
    id: 'notification-settings',
    file: 'notifications/settings',
    route: '/notifications/settings',
    states: true,
  },
  {
    id: 'notification-settings-telegram',
    file: 'notifications/settings',
    route: '/notifications/settings',
    act: async (page) => {
      await tid(page, 'telegram-connect').click();
      await tid(page, 'telegram-disconnect').waitFor();
    },
  },
  { id: 'premium', file: 'premium/index', route: '/premium', main: true },
  { id: 'premium-invite', file: 'premium/invite', route: '/premium/invite', keyboard: true },
  {
    id: 'premium-return',
    file: 'premium/return',
    route: '/premium/return?paymentId=00000000-0000-4000-8000-000000000100',
  },
  { id: 'premium-return-invalid', file: 'premium/return', route: '/premium/return' },
  { id: 'subscription', file: 'premium/subscription', route: '/premium/subscription' },
  {
    id: 'subscription-premium',
    file: 'premium/subscription',
    route: '/premium/subscription',
    persona: 'premium',
  },
  {
    id: 'subscription-family',
    file: 'premium/subscription',
    route: '/premium/subscription',
    persona: 'family',
  },
  {
    id: 'subscription-change-plan',
    file: 'premium/subscription',
    route: '/premium/subscription',
    persona: 'family',
    act: async (page) => {
      await tid(page, 'change-plan').click();
      await page.waitForTimeout(600);
      await tid(page, 'change-plan-submit').scrollIntoViewIfNeeded();
    },
  },
  {
    id: 'subscription-past-due',
    file: 'premium/subscription',
    route: '/premium/subscription',
    persona: 'past_due',
  },
  {
    id: 'presale',
    file: 'presale/[id]',
    route: '/presale/00000000-0000-4000-9000-000000000001',
    main: true,
  },
  {
    id: 'presale-return',
    file: 'presale/return',
    route: '/presale/return?purchaseId=00000000-0000-4000-9000-000000000041',
  },
  { id: 'account-profile', file: 'account/profile', route: '/account/profile', keyboard: true },
  { id: 'account-privacy', file: 'account/privacy', route: '/account/privacy' },
  { id: 'login-methods', file: 'login-methods', route: '/login-methods', states: true },
  { id: 'sessions', file: 'sessions', route: '/sessions', states: true },
  { id: 'audio-effects', file: 'audio-effects', route: '/audio-effects' },
  { id: 'support', file: 'support/index', route: '/support' },
  { id: 'support-new', file: 'support/new', route: '/support/new', keyboard: true },
  {
    id: 'support-ticket',
    file: 'support/[id]',
    route: '/support/00000000-0000-4000-a000-000000000101',
    keyboard: true,
  },
  {
    id: 'report',
    file: 'report',
    route: `/report?type=track&id=${TRACK}&title=Toshkent%20oqshomi`,
    keyboard: true,
  },
  { id: 'not-found', file: '+not-found', route: '/bunday-sahifa-yoq' },
  // Interaktiv holatlar: pleyer, varaqlar.
  { id: 'mini-player', file: 'album/[id]', route: `/album/${ALBUM}`, main: true, act: play },
  { id: 'full-player', file: 'album/[id]', route: `/album/${ALBUM}`, main: true, act: openPlayer },
  {
    id: 'queue-sheet',
    file: 'album/[id]',
    route: `/album/${ALBUM}`,
    sheet: true,
    act: async (page) => {
      await openPlayer(page);
      await page.locator('[data-testid="full-player-queue"]').click();
    },
  },
  {
    id: 'track-actions',
    file: 'album/[id]',
    route: `/album/${ALBUM}`,
    sheet: true,
    act: async (page) => {
      await openPlayer(page);
      await tid(page, 'full-player-more').click();
    },
  },
  {
    id: 'upsell-sheet',
    file: 'album/[id]',
    route: `/album/${ALBUM}`,
    sheet: true,
    act: async (page) => {
      await tid(page, 'shuffle-only-hint').getByText('Premium', { exact: true }).click();
      await tid(page, 'premium-upsell').waitFor();
    },
  },
  {
    id: 'oqim-sheet',
    file: '(tabs)/index',
    route: '/',
    persona: 'premium',
    sheet: true,
    act: async (page) => {
      await tid(page, 'oqim-tune').click();
      await tid(page, 'oqim-sheet').waitFor();
    },
  },
];

async function play(page) {
  await tid(page, 'detail-play').click();
  await tid(page, 'mini-player').waitFor();
}
async function openPlayer(page) {
  await play(page);
  await tid(page, 'mini-player-open').click();
  await tid(page, 'full-player-more').waitFor();
}
module.exports = { SCREENS };
