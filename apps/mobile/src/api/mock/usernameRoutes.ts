import { isReservedUsername, normalizeUsername, usernameIssue, type UserMe } from '@zornavo/shared';
import type { TransportResponse } from '../client';

/**
 * Mock server: ommaviy `@username` (W35). API bilan bir xil kodlar: VALIDATION_ERROR (details — validatsiya kodi),
 * USERNAME_RESERVED, USERNAME_TAKEN, USERNAME_CHANGE_COOLDOWN; eski nom oynasi davomida profilga yo'naltiradi.
 */
export const MOCK_USERNAME_COOLDOWN_DAYS = 30;
export const MOCK_USERNAME_RELEASE_DAYS = 14;
const DAY = 86_400_000;

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string, details?: unknown) =>
  json(statusCode, { statusCode, code, message, ...(details !== undefined ? { details } : {}) });

interface Ctx {
  users: Map<string, UserMe>;
  now: () => number;
  /** Demo foydalanuvchilar (mock social) — nomi band. */
  demo: { id: string; name: string }[];
  /** `GET /users/:id` javobi (mock social) — profil shu orqali quriladi. */
  profile: (id: string, viewer: string | null) => TransportResponse | null;
}

export function createUsernameRoutes(ctx: Ctx) {
  const setAt = new Map<string, number>();
  const history: { username: string; userId: string; releasedAt: number }[] = [];
  const demoNames = () => new Map(ctx.demo.map((d) => [normalizeUsername(d.name), d.id]));
  const ownerOf = (name: string): string | null => {
    const demo = demoNames().get(name);
    if (demo) return demo;
    for (const [id, u] of ctx.users) if (u.username === name) return id;
    return null;
  };
  const activeHistory = () => history.filter((h) => h.releasedAt > ctx.now());
  const nextChangeAt = (id: string) => {
    const at = setAt.get(id);
    if (!at || !ctx.users.get(id)?.username) return null;
    const next = at + MOCK_USERNAME_COOLDOWN_DAYS * DAY;
    return next > ctx.now() ? new Date(next).toISOString() : null;
  };
  const status = (id: string) => ({
    username: ctx.users.get(id)?.username ?? null,
    changedAt: setAt.has(id) ? new Date(setAt.get(id)!).toISOString() : null,
    nextChangeAt: nextChangeAt(id),
    cooldownDays: MOCK_USERNAME_COOLDOWN_DAYS,
    releaseDays: MOCK_USERNAME_RELEASE_DAYS,
  });
  const takenBy = (name: string, self: string) => {
    const owner = ownerOf(name);
    return (
      (owner && owner !== self) ||
      activeHistory().some((h) => h.username === name && h.userId !== self)
    );
  };

  function handle(
    method: string,
    parts: string[],
    query: URLSearchParams,
    userId: string | null,
    body: Record<string, unknown>,
  ): TransportResponse | null {
    const path = `/${parts.join('/')}`;
    if (path === '/me/username' && method === 'GET')
      return userId ? json(200, status(userId)) : error(401, 'TOKEN_EXPIRED', 'Unauthorized');
    if (path === '/me/username/availability' && method === 'GET') {
      if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
      const username = normalizeUsername(query.get('username') ?? '');
      const issue = usernameIssue(username);
      if (issue)
        return json(200, { username, available: false, reason: 'invalid', validationCode: issue });
      if (isReservedUsername(username))
        return json(200, { username, available: false, reason: 'reserved', validationCode: null });
      if (ctx.users.get(userId)?.username === username)
        return json(200, { username, available: false, reason: 'current', validationCode: null });
      const taken = takenBy(username, userId);
      return json(200, {
        username,
        available: !taken,
        reason: taken ? 'taken' : null,
        validationCode: null,
      });
    }
    if (path === '/me/username' && method === 'PUT') {
      const me = userId ? ctx.users.get(userId) : undefined;
      if (!userId || !me) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
      const username = normalizeUsername(String(body.username ?? ''));
      const issue = usernameIssue(username);
      if (issue)
        return error(400, 'VALIDATION_ERROR', 'Invalid', [
          { path: 'username', message: issue, code: 'custom' },
        ]);
      if (isReservedUsername(username)) return error(400, 'USERNAME_RESERVED', 'Reserved');
      if (me.username === username) return json(200, status(userId));
      const next = nextChangeAt(userId);
      if (next) return error(409, 'USERNAME_CHANGE_COOLDOWN', 'Cooldown', { nextChangeAt: next });
      if (takenBy(username, userId)) return error(409, 'USERNAME_TAKEN', 'Taken');
      for (let i = history.length - 1; i >= 0; i--)
        if (history[i]!.userId === userId && history[i]!.username === username)
          history.splice(i, 1);
      if (me.username)
        history.push({
          username: me.username,
          userId,
          releasedAt: ctx.now() + MOCK_USERNAME_RELEASE_DAYS * DAY,
        });
      ctx.users.set(userId, { ...me, username });
      setAt.set(userId, ctx.now());
      return json(200, status(userId));
    }
    if (
      parts[0] === 'users' &&
      parts[1] === 'by-username' &&
      parts.length === 3 &&
      method === 'GET'
    ) {
      const username = normalizeUsername(decodeURIComponent(parts[2]!));
      const owner = ownerOf(username);
      const old = owner ? null : activeHistory().find((h) => h.username === username);
      const id = owner ?? old?.userId;
      const res = id ? ctx.profile(id, userId) : null;
      if (!res || res.status !== 200) return error(404, 'USER_NOT_FOUND', 'User not found');
      const current =
        demoNames().get(username) === id ? username : (ctx.users.get(id!)?.username ?? null);
      return json(200, { ...(res.body as object), username: current, redirected: Boolean(old) });
    }
    return null;
  }
  return { handle };
}
