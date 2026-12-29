import { AUTH_COOKIES, type UserMe } from '@zornavo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/errors';

const me = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { me, auth: { logout: vi.fn(async () => undefined) } } }));

import { useAuth } from './auth';

const user: UserMe = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Ali',
  avatarUrl: null,
  username: 'ali',
  phone: '+998901234567',
  email: 'a@b.uz',
  locale: 'uz-Latn',
  roles: ['listener'],
  hideExplicit: false,
  createdAt: '2026-01-01T00:00:00.000Z',
} as UserMe;
const err = (statusCode: number) => new ApiError({ statusCode, code: 'X', message: 'x' });
const cookie = (on: boolean) =>
  (document.cookie = `${AUTH_COOKIES.csrf}=t; path=/${on ? '' : '; max-age=0'}`);
/** Sahifa qayta ochilgandek: xotira bo'sh, brauzer xotirasi joyida. */
const reload = () => {
  const saved = localStorage.getItem('zn-session-user');
  useAuth.setState({ user: null, status: 'unknown', mfaPending: false });
  if (saved) localStorage.setItem('zn-session-user', saved);
};

describe('sessiyani tiklash', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    me.mockReset();
    cookie(true);
    useAuth.setState({ user: null, status: 'unknown', mfaPending: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    cookie(false);
  });

  it("qayta ochilganda hisob server javobini kutmay ko'rinadi; telefon va email saqlanmaydi", async () => {
    useAuth.getState().setUser(user);
    expect(localStorage.getItem('zn-session-user')).not.toMatch(/998901234567|a@b\.uz/);
    reload();
    let done!: (u: UserMe) => void;
    me.mockReturnValue(new Promise((r) => (done = r)));
    const p = useAuth.getState().bootstrap();
    expect(useAuth.getState()).toMatchObject({
      status: 'authenticated',
      user: { displayName: 'Ali', phone: null },
    });
    done(user);
    await p;
    expect(useAuth.getState().user?.phone).toBe('+998901234567');
  });

  it("server uzilsa chiqarib yuborilmaydi, qayta so'raladi", async () => {
    me.mockRejectedValueOnce(err(502)).mockRejectedValueOnce(err(0)).mockResolvedValueOnce(user);
    const p = useAuth.getState().bootstrap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(useAuth.getState().status).toBe('unknown');
    await vi.advanceTimersByTimeAsync(10_000);
    await p;
    expect(useAuth.getState().status).toBe('authenticated');
  });

  it("sessiya bekor bo'lsa (401) chiqariladi va kesh tozalanadi", async () => {
    useAuth.getState().setUser(user);
    reload();
    me.mockRejectedValueOnce(err(401));
    await useAuth.getState().bootstrap();
    expect(useAuth.getState()).toMatchObject({ status: 'anonymous', user: null });
    expect(localStorage.getItem('zn-session-user')).toBeNull();
  });

  it("cookie yo'q bo'lsa kesh ishlatilmaydi; chiqishda kesh o'chadi", async () => {
    useAuth.getState().setUser(user);
    reload();
    cookie(false);
    me.mockRejectedValueOnce(err(401));
    const p = useAuth.getState().bootstrap();
    expect(useAuth.getState().user).toBeNull();
    await p;
    useAuth.getState().setUser(user);
    await useAuth.getState().logout();
    expect(localStorage.getItem('zn-session-user')).toBeNull();
  });
});
