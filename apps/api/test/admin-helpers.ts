/**
 * Admin e2e yordamchilari: ruxsatli xodim (TOTP 2FA tasdiqlangan sessiya), oddiy foydalanuvchi, katalog fixture'lari.
 * Ikki uslub: `AdminFixture` (klass, W4) va `adminHelpers(ctx)` (funksional, W5: royalti/ops e2e).
 *   const h = adminHelpers(() => ({ app, http, prisma }));
 *   const a = await h.makeAdmin('+998903000001', 'royalty.read');   // '*' — grantsAll
 *   await h.stepUp(a) / h.expireStepUp(a)
 */
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { expect } from 'expect';
import { authenticator } from 'otplib';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { flushRedis, lastOtp, type Inject } from './utils';

export const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
export const nextTotp = (secret: string) =>
  authenticator.clone({ epoch: Date.now() + 30_000 }).generate(secret);
export const ipFor = (phone: string) =>
  `10.88.${Number(phone.slice(-4, -2))}.${Number(phone.slice(-2))}`;

export interface Staff {
  userId: string;
  secret: string;
  at: string;
  rt: string;
}

export class AdminFixture {
  readonly prisma: PrismaService;
  private seq = 0;

  constructor(
    private readonly app: NestFastifyApplication,
    private readonly http: Inject,
  ) {
    this.prisma = app.get(PrismaService);
  }

  async phoneLogin(phone: string) {
    const remoteAddress = ipFor(phone);
    await flushRedis();
    const r = await this.http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      remoteAddress,
    });
    expect(r.statusCode).toBe(200);
    const v = await this.http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(this.app, phone) },
      remoteAddress,
    });
    expect(v.statusCode).toBe(200);
    return v.json();
  }

  async grant(userId: string, ...codes: string[]) {
    await this.prisma.userRole.upsert({
      where: { userId_role: { userId, role: 'staff' } },
      create: { userId, role: 'staff' },
      update: {},
    });
    const role = await this.prisma.adminRole.create({
      data: { code: `t-${userId.slice(-8)}-${++this.seq}`, name: 'Test' },
    });
    for (const code of codes) {
      const perm = await this.prisma.permission.upsert({
        where: { code },
        create: { code, group: 'test' },
        update: {},
      });
      await this.prisma.rolePermission.create({
        data: { adminRoleId: role.id, permissionId: perm.id },
      });
    }
    await this.prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
    return role.id;
  }

  /** Xodim: TOTP omili + 2FA tasdiqlangan sessiya (verify step-up vaqtini ham yangilaydi). */
  async staff(phone: string, ...perms: string[]): Promise<Staff> {
    const login = await this.phoneLogin(phone);
    const userId: string = login.user.id;
    await this.grant(userId, ...perms);
    const secret = authenticator.generateSecret(20);
    const factor = await this.prisma.mfaFactor.create({
      data: { userId, type: 'totp', label: 'Authenticator', verifiedAt: new Date() },
    });
    await this.prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: this.app.get(FieldEncryptionService).encrypt(secret, factor.id) },
    });
    await this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    const refreshed = (
      await this.http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login.tokens.refreshToken },
      })
    ).json();
    const v = await this.http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(refreshed.tokens.accessToken),
      payload: { code: authenticator.generate(secret) },
    });
    expect(v.statusCode).toBe(200);
    return { userId, secret, at: v.json().tokens.accessToken, rt: v.json().tokens.refreshToken };
  }

  /** Step-up muddatini eskirtirish (STEP_UP_REQUIRED tekshiruvi uchun). */
  async expireStepUp(userId: string) {
    await this.prisma.session.updateMany({
      where: { userId },
      data: { reauthenticatedAt: new Date(Date.now() - 24 * 3600_000) },
    });
  }

  async stepUp(s: Staff) {
    await flushRedis();
    const r = await this.http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(s.at),
      payload: { method: 'totp', code: nextTotp(s.secret) },
    });
    expect(r.statusCode).toBe(200);
  }

  async listener(phone: string) {
    const login = await this.phoneLogin(phone);
    return { userId: login.user.id as string, at: login.tokens.accessToken as string };
  }

  async artist(name = `Artist ${++this.seq}`) {
    return this.prisma.artist.create({
      data: { name, slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${this.seq}` },
    });
  }

  async track(
    artistId: string,
    opts: {
      title?: string;
      status?: 'draft' | 'in_review' | 'published';
      isrc?: string | null;
      explicit?: boolean;
    } = {},
  ) {
    const title = opts.title ?? `Track ${++this.seq}`;
    const t = await this.prisma.track.create({
      data: {
        title,
        slug: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${this.seq}`,
        durationMs: 180_000,
        status: opts.status ?? 'draft',
        isrc: opts.isrc ?? null,
        explicit: opts.explicit ?? false,
        rightsHolderType: 'artist',
        ownerArtistId: artistId,
        publishedAt: opts.status === 'published' ? new Date() : null,
      },
    });
    await this.prisma.trackArtist.create({ data: { trackId: t.id, artistId, role: 'primary' } });
    return t;
  }

  /** In_review reliz + moderatsiya elementi (worker auto_checks bilan). */
  async releaseInReview(
    artistId: string,
    opts: { trackCount?: number; isrc?: string; autoChecks?: object; submittedById?: string } = {},
  ) {
    const album = await this.prisma.album.create({
      data: {
        title: `Album ${++this.seq}`,
        slug: `album-${this.seq}`,
        type: 'single',
        status: 'in_review',
        rightsHolderType: 'artist',
        ownerArtistId: artistId,
      },
    });
    await this.prisma.albumArtist.create({
      data: { albumId: album.id, artistId, role: 'primary' },
    });
    const tracks = [];
    for (let i = 0; i < (opts.trackCount ?? 1); i++) {
      const t = await this.track(artistId, {
        status: 'in_review',
        isrc: i === 0 ? (opts.isrc ?? null) : null,
      });
      await this.prisma.releaseTrack.create({
        data: { albumId: album.id, trackId: t.id, position: i + 1 },
      });
      tracks.push(t);
    }
    const item = await this.prisma.moderationItem.create({
      data: {
        targetType: 'album',
        targetId: album.id,
        artistId,
        submittedById: opts.submittedById ?? null,
        autoChecks: (opts.autoChecks ?? {}) as object,
        snapshot: { title: album.title },
      },
    });
    return { album, tracks, item };
  }
}

// ---------------------------------------------------------------- W5: funksional yordamchilar

export interface TestAdmin {
  userId: string;
  secret: string;
  at: string;
  rt: string;
  phone: string;
}

export function adminHelpers(
  ctx: () => { app: NestFastifyApplication; http: Inject; prisma: PrismaService },
) {
  async function phoneLogin(phone: string) {
    const { app, http } = ctx();
    const remoteAddress = ipFor(phone);
    const r = await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      remoteAddress,
    });
    expect(r.statusCode).toBe(200);
    const v = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(app, phone) },
      remoteAddress,
    });
    expect(v.statusCode).toBe(200);
    return v.json();
  }

  async function grant(userId: string, ...codes: string[]) {
    const { prisma } = ctx();
    await prisma.userRole.upsert({
      where: { userId_role: { userId, role: 'staff' } },
      create: { userId, role: 'staff' },
      update: {},
    });
    const role = await prisma.adminRole.create({
      data: {
        code: `t-${userId.slice(-12)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: 'Test',
      },
    });
    for (const code of codes) {
      const perm = await prisma.permission.upsert({
        where: { code },
        create: { code, group: 'test' },
        update: {},
      });
      await prisma.rolePermission.create({ data: { adminRoleId: role.id, permissionId: perm.id } });
    }
    await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
    return role;
  }

  /** Super admin (grantsAll) roli. */
  async function grantAll(userId: string) {
    const { prisma } = ctx();
    await prisma.userRole.upsert({
      where: { userId_role: { userId, role: 'staff' } },
      create: { userId, role: 'staff' },
      update: {},
    });
    const role = await prisma.adminRole.create({
      data: {
        code: `sa-${userId.slice(-12)}-${Date.now().toString(36)}`,
        name: 'Super',
        grantsAll: true,
      },
    });
    await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
  }

  /** Oddiy foydalanuvchi (staff emas). */
  async function makeUser(phone: string) {
    const login = await phoneLogin(phone);
    return { userId: login.user.id as string, at: login.tokens.accessToken as string };
  }

  /** `perms` bo'sh va `opts.all` — grantsAll. Sessiya 2FA bilan tasdiqlangan; verify step-up vaqtini ham yangilaydi. */
  async function makeAdmin(phone: string, ...perms: string[]): Promise<TestAdmin> {
    const { app, http, prisma } = ctx();
    const login = await phoneLogin(phone);
    const userId: string = login.user.id;
    if (perms.length === 1 && perms[0] === '*') await grantAll(userId);
    else await grant(userId, ...perms);
    const secret = authenticator.generateSecret(20);
    const factor = await prisma.mfaFactor.create({
      data: { userId, type: 'totp', label: 'Authenticator', verifiedAt: new Date() },
    });
    await prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: app.get(FieldEncryptionService).encrypt(secret, factor.id) },
    });
    await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    const refreshed = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login.tokens.refreshToken },
      })
    ).json();
    const v = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(refreshed.tokens.accessToken),
      payload: { code: authenticator.generate(secret) },
    });
    expect(v.statusCode).toBe(200);
    return {
      userId,
      secret,
      phone,
      at: v.json().tokens.accessToken as string,
      rt: v.json().tokens.refreshToken as string,
    };
  }

  /** Step-up oynasini yangilash (TOTP kod qayta ishlatilmasligi uchun DB'da to'g'ridan-to'g'ri). */
  async function stepUp(a: TestAdmin) {
    const { prisma } = ctx();
    await prisma.session.updateMany({
      where: { userId: a.userId, revokedAt: null },
      data: { reauthenticatedAt: new Date() },
    });
  }

  /** Step-up'ni eskirtirish (STEP_UP_REQUIRED tekshiruvi uchun). */
  async function expireStepUp(a: TestAdmin) {
    const { prisma } = ctx();
    await prisma.session.updateMany({
      where: { userId: a.userId },
      data: { reauthenticatedAt: new Date(Date.now() - 3600_000) },
    });
  }

  return { phoneLogin, grant, grantAll, makeUser, makeAdmin, stepUp, expireStepUp, bearer };
}
