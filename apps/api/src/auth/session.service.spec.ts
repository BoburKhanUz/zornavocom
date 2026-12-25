import { JwtService } from '@nestjs/jwt';
import type { AppException } from '../common/errors/app-exception';
import { FakeRedis, fakeConfig } from '../test-utils/fakes';
import { RevocationService } from './revocation.service';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

interface S {
  id: string;
  userId: string;
  refreshTokenHash: string;
  generation: number;
  revokedAt: Date | null;
  revokeReason: string | null;
  expiresAt: Date;
}

function fakePrisma() {
  const sessions = new Map<string, S>();
  let n = 0;
  return {
    sessions,
    device: { upsert: jest.fn(), count: async () => 0 },
    session: {
      create: async ({ data }: { data: Partial<S> }) => {
        const id = `0000000${++n}-0000-4000-8000-000000000000`
          .slice(-36)
          .replace(/^.{8}/, `0000000${n}`.slice(-8));
        const s = { id, generation: 0, revokedAt: null, revokeReason: null, ...data } as S;
        sessions.set(id, s);
        return { ...s };
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const s = sessions.get(where.id);
        return s ? { ...s } : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => ({
        ...sessions.get(where.id)!,
      }),
      updateMany: async ({ where, data }: { where: Partial<S>; data: Record<string, unknown> }) => {
        const s = sessions.get(where.id as string);
        if (!s) return { count: 0 };
        if (where.refreshTokenHash !== undefined && s.refreshTokenHash !== where.refreshTokenHash)
          return { count: 0 };
        if (where.revokedAt === null && s.revokedAt) return { count: 0 };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as object))
            (s as unknown as Record<string, number>)[k] += 1;
          else (s as unknown as Record<string, unknown>)[k] = v;
        }
        return { count: 1 };
      },
    },
  };
}

const meta = { ip: '1.2.3.4', userAgent: 'jest', requestId: 'r', deviceInstallId: null };

function setup() {
  const config = fakeConfig({
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'r'.repeat(32),
    JWT_ACCESS_TTL: 900,
    JWT_REFRESH_TTL: 3600,
  });
  const tokens = new TokenService(new JwtService({}), config as never);
  const prisma = fakePrisma();
  const redis = new FakeRedis();
  const revocation = new RevocationService(prisma as never, redis as never, config as never);
  return { svc: new SessionService(prisma as never, tokens, revocation), prisma, tokens, redis };
}

const code = (e: unknown) => (e as AppException).code;

describe('SessionService: refresh rotation va qayta ishlatishni aniqlash', () => {
  it('refresh token har safar almashadi, eskisi xesh sifatida ham saqlanmaydi', async () => {
    const { svc, prisma } = setup();
    const { session, refreshToken: t1 } = await svc.create('u1', meta, 'bearer');
    expect(prisma.sessions.get(session.id)!.refreshTokenHash).not.toContain(t1.split('.')[1]);
    const { refreshToken: t2 } = await svc.rotate(t1, meta);
    expect(t2).not.toEqual(t1);
    expect(t2.startsWith(`${session.id}.`)).toBe(true);
    const { refreshToken: t3 } = await svc.rotate(t2, meta);
    expect(prisma.sessions.get(session.id)!.generation).toBe(2);
    expect(t3).not.toEqual(t2);
  });

  it('eski tokenni qayta ishlatish butun sessiyani bekor qiladi (yangi token ham ishlamaydi)', async () => {
    const { svc, prisma } = setup();
    const { session, refreshToken: t1 } = await svc.create('u1', meta, 'bearer');
    const { refreshToken: t2 } = await svc.rotate(t1, meta);

    const reuse = await svc.rotate(t1, meta).catch((e) => e);
    expect(code(reuse)).toBe('REFRESH_TOKEN_REUSED');
    expect(prisma.sessions.get(session.id)).toMatchObject({ revokeReason: 'reuse_detected' });
    expect(await svc.isRevoked(session.id)).toBe(true);

    const after = await svc.rotate(t2, meta).catch((e) => e);
    expect(code(after)).toBe('SESSION_REVOKED');
  });

  it("noto'g'ri formatdagi token", async () => {
    const { svc } = setup();
    expect(code(await svc.rotate('garbage', meta).catch((e) => e))).toBe('INVALID_REFRESH_TOKEN');
    expect(
      code(await svc.rotate('not-a-uuid.aaaaaaaaaaaaaaaaaaaaaaaaaaaa', meta).catch((e) => e)),
    ).toBe('INVALID_REFRESH_TOKEN');
  });

  it('muddati tugagan sessiya', async () => {
    const { svc, prisma } = setup();
    const { session, refreshToken } = await svc.create('u1', meta, 'bearer');
    prisma.sessions.get(session.id)!.expiresAt = new Date(Date.now() - 1);
    expect(code(await svc.rotate(refreshToken, meta).catch((e) => e))).toBe('SESSION_EXPIRED');
  });

  it("parallel ikki refresh: faqat bittasi o'tadi, ikkinchisi oilani bekor qiladi", async () => {
    const { svc, prisma } = setup();
    const { session, refreshToken } = await svc.create('u1', meta, 'bearer');
    const results = await Promise.allSettled([
      svc.rotate(refreshToken, meta),
      svc.rotate(refreshToken, meta),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(prisma.sessions.get(session.id)!.revokedAt).not.toBeNull();
  });

  it('logout (revoke) dan keyin access token ham Redis orqali rad etiladi', async () => {
    const { svc } = setup();
    const { session } = await svc.create('u1', meta, 'bearer');
    expect(await svc.isRevoked(session.id)).toBe(false);
    await svc.revoke(session.id, 'logout');
    expect(await svc.isRevoked(session.id)).toBe(true);
  });

  it("M6: Redis yozilmasa revoke 503 bilan rad etiladi (fail closed), DB o'zgarmaydi", async () => {
    const { svc, prisma, redis } = setup();
    const { session } = await svc.create('u1', meta, 'bearer');
    redis.failWrites = true;
    const err = await svc.revoke(session.id, 'logout').catch((e) => e);
    expect(code(err)).toBe('REVOCATION_UNAVAILABLE');
    expect((err as AppException).getStatus()).toBe(503);
    expect(prisma.sessions.get(session.id)!.revokedAt).toBeNull();
    redis.failWrites = false;
    await svc.revoke(session.id, 'logout');
    expect(await svc.isRevoked(session.id)).toBe(true);
  });
});

describe('TokenService', () => {
  it('access token imzosi, issuer/audience tekshiriladi', () => {
    const { tokens } = setup();
    const t = tokens.signAccess({
      sub: 'u',
      sid: 's',
      roles: ['listener'],
      mfa: false,
      mfae: false,
      tv: 3,
    });
    expect(tokens.verifyAccess(t)).toMatchObject({ sub: 'u', sid: 's', typ: 'access', tv: 3 });
    const other = new TokenService(
      new JwtService({}),
      fakeConfig({ JWT_ACCESS_SECRET: 'x'.repeat(32), JWT_ACCESS_TTL: 900 }) as never,
    );
    expect(other.verifyAccess(t)).toBeNull();
    expect(tokens.verifyAccess(t.slice(0, -2) + 'xx')).toBeNull();
  });
});
