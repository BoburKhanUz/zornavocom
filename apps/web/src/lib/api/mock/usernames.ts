/**
 * `@username` mock'i (faqat dev/demo build): demo foydalanuvchilar band nomlari, cooldown, eski nom yo'naltirishi.
 * Qoidalar `@zornavo/shared` dan (struktura, band nomlar) — API bilan bir xil xato kodlari.
 */
import {
  isReservedUsername,
  normalizeUsername,
  usernameIssue,
  type PublicUserProfile,
  type UserMe,
  type UsernameProfile,
  type UsernameStatus,
} from '@zornavo/shared';
import type { UsernamesApi } from '../usernames';
import { ids } from './seed';

export interface MockUsernamesCtx {
  delay<T>(fn: () => T): Promise<T>;
  fail(statusCode: number, code: string, message: string, details?: unknown): never;
  user(): UserMe | null;
  requireUser(): UserMe;
  patchUser(patch: Partial<UserMe>): void;
  /** Ommaviy profil (mock social): demo foydalanuvchi yoki o'zi. */
  profileOf(userId: string): Promise<PublicUserProfile>;
}

/** Demo foydalanuvchilarning nomlari (mock social DEMO_USERS bilan mos). */
export const MOCK_DEMO_USERNAMES: Record<string, string> = {
  dilnoza: ids.user(201),
  jasur: ids.user(202),
  malika: ids.user(203),
  sardor: ids.user(204),
  nodira: ids.user(205),
};
export const mockUsernameOf = (userId: string): string | null =>
  Object.entries(MOCK_DEMO_USERNAMES).find(([, id]) => id === userId)?.[0] ?? null;

export const MOCK_USERNAME_COOLDOWN_DAYS = 30;
export const MOCK_USERNAME_RELEASE_DAYS = 14;
const KEY = 'zn-mock-usernames-v1';
const DAY = 86_400_000;

interface State {
  setAt: string | null;
  history: Array<{ username: string; userId: string; releasedAt: string }>;
}

function load(): State {
  if (typeof localStorage === 'undefined') return { setAt: null, history: [] };
  try {
    return {
      setAt: null,
      history: [],
      ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<State>),
    };
  } catch {
    return { setAt: null, history: [] };
  }
}

export function createMockUsernamesApi(ctx: MockUsernamesCtx): UsernamesApi {
  const st = load();
  const save = () => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(st));
  };
  const nextChangeAt = (u: UserMe) => {
    if (!u.username || !st.setAt) return null;
    const next = new Date(st.setAt).getTime() + MOCK_USERNAME_COOLDOWN_DAYS * DAY;
    return next > Date.now() ? new Date(next).toISOString() : null;
  };
  const status = (u: UserMe): UsernameStatus => ({
    username: u.username ?? null,
    changedAt: st.setAt,
    nextChangeAt: nextChangeAt(u),
    cooldownDays: MOCK_USERNAME_COOLDOWN_DAYS,
    releaseDays: MOCK_USERNAME_RELEASE_DAYS,
  });
  const activeHistory = () =>
    st.history.filter((h) => new Date(h.releasedAt).getTime() > Date.now());
  const takenBy = (name: string, selfId: string | undefined) =>
    (MOCK_DEMO_USERNAMES[name] && MOCK_DEMO_USERNAMES[name] !== selfId) ||
    activeHistory().some((h) => h.username === name && h.userId !== selfId);

  return {
    status: () => ctx.delay(() => status(ctx.requireUser())),
    check: (raw) =>
      ctx.delay(() => {
        const me = ctx.requireUser();
        const username = normalizeUsername(raw);
        const issue = usernameIssue(username);
        if (issue)
          return { username, available: false, reason: 'invalid' as const, validationCode: issue };
        if (isReservedUsername(username))
          return { username, available: false, reason: 'reserved' as const, validationCode: null };
        if (me.username === username)
          return { username, available: false, reason: 'current' as const, validationCode: null };
        const taken = Boolean(takenBy(username, me.id));
        return {
          username,
          available: !taken,
          reason: taken ? ('taken' as const) : null,
          validationCode: null,
        };
      }),
    set: (raw) =>
      ctx.delay(() => {
        const me = ctx.requireUser();
        const username = normalizeUsername(raw);
        const issue = usernameIssue(username);
        if (issue)
          ctx.fail(400, 'VALIDATION_ERROR', 'Invalid', [
            { path: 'username', message: issue, code: 'custom' },
          ]);
        if (isReservedUsername(username)) ctx.fail(400, 'USERNAME_RESERVED', 'Reserved');
        if (me.username === username) return status(me);
        const next = nextChangeAt(me);
        if (next) ctx.fail(409, 'USERNAME_CHANGE_COOLDOWN', 'Cooldown', { nextChangeAt: next });
        if (takenBy(username, me.id)) ctx.fail(409, 'USERNAME_TAKEN', 'Taken');
        st.history = st.history.filter((h) => !(h.userId === me.id && h.username === username));
        if (me.username)
          st.history.push({
            username: me.username,
            userId: me.id,
            releasedAt: new Date(Date.now() + MOCK_USERNAME_RELEASE_DAYS * DAY).toISOString(),
          });
        st.setAt = new Date().toISOString();
        save();
        ctx.patchUser({ username });
        return status({ ...me, username });
      }),
    profile: async (raw): Promise<UsernameProfile> => {
      const username = normalizeUsername(raw);
      const me = ctx.user();
      const demo = MOCK_DEMO_USERNAMES[username];
      if (demo) return { ...(await ctx.profileOf(demo)), username, redirected: false };
      if (me?.username === username)
        return { ...(await ctx.profileOf(me.id)), username, redirected: false };
      const old = activeHistory().find((h) => h.username === username);
      if (old && me && old.userId === me.id)
        return { ...(await ctx.profileOf(me.id)), username: me.username ?? null, redirected: true };
      return ctx.delay(() => ctx.fail(404, 'USER_NOT_FOUND', 'User not found'));
    },
  };
}
