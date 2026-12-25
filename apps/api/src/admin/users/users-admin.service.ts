import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import {
  adminInviteSchema,
  roleChangeSchema,
  staffMfaResetSchema,
  type AdminListQuery,
  type AdminUserRow,
} from '@zornavo/shared';
import { z } from 'zod';
import { AuditService } from '../../audit/audit.service';
import { MfaEnrolmentService } from '../../auth/mfa-enrolment.service';
import { RevocationService } from '../../auth/revocation.service';
import { SecurityNotifier } from '../../auth/security-notifier.service';
import { Errors } from '../../common/errors/app-exception';
import { isStaff, type AuthUser } from '../../common/security/auth-user';
import { maskEmail, maskPhone } from '../../common/security/mask.util';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../rbac/permission.service';
import { SettingsService } from '../../settings/settings.service';
import { UsersService } from '../../users/users.service';
import { ApprovalService } from '../approval.service';
import { iso } from '../common/admin-view.util';

const userSelect = {
  id: true,
  displayName: true,
  phone: true,
  email: true,
  city: true,
  status: true,
  createdAt: true,
  lastActiveAt: true,
  lastLoginAt: true,
  mfaEnabled: true,
  premiumUntil: true,
  roles: { select: { role: true } },
  bans: {
    where: { liftedAt: null },
    select: { id: true, scope: true, until: true, reason: true, createdAt: true },
  },
  subscriptions: {
    where: { status: { in: ['active', 'trialing', 'past_due'] } },
    select: { plan: { select: { code: true } } },
    take: 1,
  },
  sessions: {
    where: { revokedAt: null },
    orderBy: { lastUsedAt: 'desc' },
    take: 1,
    select: { platform: true, lastUsedAt: true },
  },
} satisfies Prisma.UserSelect;
type UserRowSrc = Prisma.UserGetPayload<{ select: typeof userSelect }>;

const roleGrantPayload = roleChangeSchema.extend({ userId: z.string().uuid() });
const mfaResetPayload = staffMfaResetSchema.extend({ userId: z.string().uuid() });

/**
 * Foydalanuvchilar admini: qidiruv, tafsilot, blok/ban (UsersService), sessiyalarni bekor qilish, rollar (to'rt ko'z),
 * "view-as" (faqat o'qish, audit), xodim 2FA'sini tiklash (to'rt ko'z + step-up, yangi enrolment tokeni).
 */
@Injectable()
export class UsersAdminService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly revocation: RevocationService,
    private readonly approvals: ApprovalService,
    private readonly permissions: PermissionService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly notifier: SecurityNotifier,
    private readonly enrolment: MfaEnrolmentService,
  ) {}

  onModuleInit() {
    this.approvals.register('roles.grant', {
      requestPermission: 'users.roles',
      approvePermission: 'users.roles',
      payload: roleGrantPayload,
      precheck: async (p, requester) => {
        const body = p as z.infer<typeof roleGrantPayload>;
        if (body.userId === requester.id)
          throw Errors.forbidden("O'z rollaringizni o'zgartira olmaysiz", 'FOUR_EYES_SELF');
        await this.assertUser(body.userId);
        if (body.adminRoleIds?.length) await this.assertAdminRoles(body.adminRoleIds, requester);
        await this.assertSuperTargetChange(body.userId, requester.id, body);
        return { entityType: 'user', entityId: body.userId };
      },
      bootstrapSelfApproval: true,
      summary: (r, ctx) => `Rollar: ${ctx?.entityLabel ?? r.entityId}`,
      execute: async (row, approverId) => {
        const body = row.payload as z.infer<typeof roleGrantPayload>;
        await this.assertSuperTargetChange(body.userId, approverId, body);
        return this.applyRoles(body, approverId, row.requestedById);
      },
    });
    this.approvals.register('admins.create', {
      requestPermission: 'admins.manage',
      approvePermission: 'admins.manage',
      payload: adminInviteSchema,
      precheck: async (p, requester) => {
        const body = p as z.infer<typeof adminInviteSchema>;
        if (body.userId === requester.id)
          throw Errors.forbidden("O'zingizni admin qila olmaysiz", 'FOUR_EYES_SELF');
        await this.assertUser(body.userId);
        await this.assertAdminRoles(body.adminRoleIds, requester);
        await this.assertSuperTargetChange(body.userId, requester.id, {
          adminRoleIds: body.adminRoleIds,
          addStaff: true,
        });
        return { entityType: 'user', entityId: body.userId };
      },
      bootstrapSelfApproval: true,
      summary: (r, ctx) => `Yangi admin: ${ctx?.entityLabel ?? r.entityId}`,
      execute: async (row, approverId) => {
        const body = row.payload as z.infer<typeof adminInviteSchema>;
        await this.assertSuperTargetChange(body.userId, approverId, {
          adminRoleIds: body.adminRoleIds,
          addStaff: true,
        });
        const out = await this.applyRoles(
          {
            userId: body.userId,
            roles: undefined,
            adminRoleIds: body.adminRoleIds,
            reason: body.reason,
            addStaff: true,
          },
          approverId,
          row.requestedById,
        );
        const factor = await this.prisma.mfaFactor.count({
          where: { userId: body.userId, verifiedAt: { not: null } },
        });
        // Birinchi 2FA omili uchun enrolment tokeni — faqat tasdiqlovchiga bir marta qaytadi (shaxsan topshiriladi).
        if (!factor) {
          const issued = await this.enrolment.issue(body.userId);
          await this.notifier.notify(body.userId, 'mfa_enrolment_token_issued');
          return { response: { enrolment: issued }, auditMeta: out.auditMeta };
        }
        return out;
      },
    });
    this.approvals.register('staff.mfa_reset', {
      requestPermission: 'admins.manage',
      approvePermission: 'admins.manage',
      payload: mfaResetPayload,
      precheck: async (p, requester) => {
        const body = p as z.infer<typeof mfaResetPayload>;
        if (body.userId === requester.id)
          throw Errors.forbidden("O'z 2FA'ingizni tiklay olmaysiz", 'FOUR_EYES_SELF');
        if (!isStaff(await this.users.rolesOf(body.userId)))
          throw Errors.notFound('Xodim topilmadi');
        return { entityType: 'user', entityId: body.userId };
      },
      summary: (r, ctx) => `Xodim 2FA tiklash: ${ctx?.entityLabel ?? r.entityId}`,
      execute: async (row) => {
        const { userId } = row.payload as z.infer<typeof mfaResetPayload>;
        // Avval barcha sessiyalar va tokenlar bekor (yo'qolgan qurilmadagi sessiya ham), keyin omillar o'chiriladi.
        await this.revocation.revokeUser(userId, 'admin_revoked');
        await this.prisma.$transaction([
          this.prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
          this.prisma.mfaFactor.deleteMany({ where: { userId } }),
          this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: false } }),
        ]);
        await this.permissions.invalidate(userId);
        const issued = await this.enrolment.issue(userId);
        await this.notifier.notify(userId, 'mfa_enrolment_token_issued');
        return { response: { enrolment: issued }, auditMeta: { userId, factorsRemoved: true } };
      },
    });
  }

  private async assertUser(id: string) {
    const u = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!u) throw Errors.notFound('Foydalanuvchi topilmadi');
  }

  /**
   * Super admin rollarini o'zgartirish (SEC2-N12 bilan bir xil qoida): so'rovchi ham, tasdiqlovchi ham super admin
   * bo'lishi shart; super admin vakolatini olib tashlaydigan o'zgarish oxirgi faol super adminni qoldirmaydi.
   * Aks holda `users.roles` / `admins.manage` egasi bo'lgan ikki oddiy xodim super admin rolini olib qo'yishi mumkin edi.
   */
  private async assertSuperTargetChange(
    targetId: string,
    actorId: string,
    change: { roles?: Role[]; adminRoleIds?: string[]; addStaff?: boolean },
  ) {
    const targetSuper =
      (await this.prisma.adminRoleAssignment.count({
        where: { userId: targetId, adminRole: { grantsAll: true } },
      })) > 0;
    if (!targetSuper) return;
    if (!(await this.permissions.load(actorId)).all)
      throw Errors.forbidden(
        "Super admin rollarini faqat super admin o'zgartira oladi",
        'SUPER_ADMIN_REQUIRED',
      );
    const keepsGrantsAll =
      change.adminRoleIds === undefined ||
      (await this.prisma.adminRole.count({
        where: { id: { in: change.adminRoleIds }, grantsAll: true },
      })) > 0;
    const keepsStaff =
      change.roles === undefined || change.addStaff === true || change.roles.includes('staff');
    if (keepsGrantsAll && keepsStaff) return;
    const others = await this.prisma.user.count({
      where: {
        id: { not: targetId },
        deletedAt: null,
        status: 'active',
        mfaEnabled: true,
        roles: { some: { role: 'staff' } },
        adminRoleAssignments: { some: { adminRole: { grantsAll: true } } },
      },
    });
    if (others === 0)
      throw Errors.conflict('LAST_SUPER_ADMIN', "Oxirgi super adminni o'chirib bo'lmaydi");
  }

  /** Admin rollari mavjud; grantsAll (super_admin) rolini faqat grantsAll egasi so'ray oladi. */
  private async assertAdminRoles(ids: string[], requester: AuthUser) {
    const roles = await this.prisma.adminRole.findMany({
      where: { id: { in: ids } },
      select: { id: true, grantsAll: true },
    });
    if (roles.length !== new Set(ids).size)
      throw Errors.badRequest('UNKNOWN_ADMIN_ROLE', "Noma'lum admin roli");
    if (roles.some((r) => r.grantsAll) && !(await this.permissions.load(requester.id)).all)
      throw Errors.forbidden('Super admin rolini faqat super admin bera oladi');
  }

  private async applyRoles(
    body: z.infer<typeof roleGrantPayload> & { addStaff?: boolean },
    approverId: string,
    requestedById: string,
  ) {
    const before = {
      roles: await this.users.rolesOf(body.userId),
      adminRoleIds: (
        await this.prisma.adminRoleAssignment.findMany({
          where: { userId: body.userId },
          select: { adminRoleId: true },
        })
      ).map((a) => a.adminRoleId),
    };
    await this.prisma.$transaction(async (tx) => {
      if (body.roles) {
        const next = new Set<Role>([...body.roles, 'listener']);
        await tx.userRole.deleteMany({
          where: { userId: body.userId, role: { notIn: [...next] } },
        });
        for (const role of next)
          await tx.userRole.upsert({
            where: { userId_role: { userId: body.userId, role } },
            create: { userId: body.userId, role },
            update: {},
          });
      }
      if (body.addStaff)
        await tx.userRole.upsert({
          where: { userId_role: { userId: body.userId, role: 'staff' } },
          create: { userId: body.userId, role: 'staff' },
          update: {},
        });
      if (body.adminRoleIds) {
        await tx.adminRoleAssignment.deleteMany({
          where: { userId: body.userId, adminRoleId: { notIn: body.adminRoleIds } },
        });
        for (const adminRoleId of body.adminRoleIds) {
          await tx.adminRoleAssignment.upsert({
            where: { userId_adminRoleId: { userId: body.userId, adminRoleId } },
            create: { userId: body.userId, adminRoleId, grantedById: approverId },
            update: {},
          });
        }
      }
    });
    await this.permissions.invalidate(body.userId);
    // Rollar JWT'da: yangi rollar kuchga kirishi (va olib tashlanganlari darhol yo'qolishi) uchun sessiyalar bekor.
    await this.revocation.revokeUser(body.userId, 'admin_revoked');
    const after = {
      roles: await this.users.rolesOf(body.userId),
      adminRoleIds: body.adminRoleIds ?? before.adminRoleIds,
    };
    await this.audit.log({
      actorUserId: approverId,
      action: 'user.roles.change',
      entityType: 'user',
      entityId: body.userId,
      before,
      after,
      meta: { requestedBy: requestedById, reason: body.reason },
    });
    return { auditMeta: { before, after } };
  }

  // ------------------------------------------------------------------ ro'yxat va tafsilot

  private async streams30d(ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.$queryRaw<{ user_id: string; n: bigint }[]>`
      SELECT user_id::text, count(*)::bigint AS n FROM play_events
      WHERE user_id = ANY(${ids}::uuid[]) AND occurred_at > now() - interval '30 days' AND counted
      GROUP BY user_id`;
    return new Map(rows.map((r) => [r.user_id, Number(r.n)]));
  }

  private toRow(u: UserRowSrc, streams: number, canSeePii: boolean): AdminUserRow {
    const ban = u.bans.find((b) => b.scope === 'full' && (!b.until || b.until > new Date()));
    return {
      id: u.id,
      name: u.displayName,
      phone: u.phone ? (canSeePii ? u.phone : maskPhone(u.phone)) : '',
      email: u.email ? (canSeePii ? u.email : maskEmail(u.email)) : null,
      plan: u.subscriptions[0]?.plan.code ?? 'free',
      region: u.city ?? '',
      status: u.status === 'blocked' || ban ? 'blocked' : 'active',
      blockedUntil: ban?.until?.toISOString() ?? null,
      registeredAt: u.createdAt.toISOString(),
      lastSeenAt: (
        u.lastActiveAt ??
        u.sessions[0]?.lastUsedAt ??
        u.lastLoginAt ??
        u.createdAt
      ).toISOString(),
      roles: u.roles.map((r) => r.role),
      streams30d: streams,
      device: u.sessions[0]?.platform ?? 'web',
    };
  }

  async list(
    q: AdminListQuery & { status?: 'active' | 'blocked'; role?: Role },
    viewer: AuthUser,
  ): Promise<AdminUserRow[]> {
    const term = q.q?.trim();
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(q.status === 'blocked'
        ? { status: 'blocked' }
        : q.status === 'active'
          ? { status: 'active' }
          : {}),
      ...(q.role ? { roles: { some: { role: q.role } } } : {}),
      ...(term
        ? /^[0-9a-f-]{36}$/i.test(term)
          ? { id: term }
          : {
              OR: [
                { displayName: { contains: term, mode: 'insensitive' } },
                { email: { equals: term.toLowerCase() } },
                { phone: { contains: term.replace(/[^\d+]/g, '') || term } },
                { username: { equals: term.toLowerCase() } },
              ],
            }
        : {}),
    };
    const rows = await this.prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      select: userSelect,
    });
    const streams = await this.streams30d(rows.map((r) => r.id));
    const pii = await this.permissions.has(viewer, 'users.block');
    return rows.map((u) => this.toRow(u, streams.get(u.id) ?? 0, pii));
  }

  async detail(id: string, viewer: AuthUser) {
    const u = await this.prisma.user.findFirst({
      where: { id },
      select: {
        ...userSelect,
        username: true,
        locale: true,
        deletedAt: true,
        identities: { select: { provider: true, createdAt: true, verifiedAt: true } },
      },
    });
    if (!u) throw Errors.notFound('Foydalanuvchi topilmadi');
    const pii = await this.permissions.has(viewer, 'users.block');
    const [sessions, bans, adminRoles, dataRequests, tickets, streams, recovery] =
      await Promise.all([
        this.prisma.session.findMany({
          where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } },
          orderBy: { lastUsedAt: 'desc' },
          take: 50,
          select: {
            id: true,
            platform: true,
            deviceName: true,
            city: true,
            countryCode: true,
            lastUsedAt: true,
            createdAt: true,
            mfaVerifiedAt: true,
          },
        }),
        this.prisma.userBan.findMany({
          where: { userId: id },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        this.prisma.adminRoleAssignment.findMany({
          where: { userId: id },
          select: { adminRole: { select: { id: true, code: true, name: true } } },
        }),
        this.prisma.dataRequest.findMany({
          where: { userId: id },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, type: true, status: true, createdAt: true },
        }),
        this.prisma.supportTicket.findMany({
          where: { userId: id },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, number: true, subject: true, status: true, createdAt: true },
        }),
        this.streams30d([id]),
        // 2FA zaxira kodlari: faqat soni va yaratilgan vaqti (kodlar xesh, hech qachon ko'rsatilmaydi).
        this.prisma.mfaRecoveryCode.groupBy({
          by: ['userId'],
          where: { userId: id },
          _count: { _all: true },
          _min: { createdAt: true },
        }),
      ]);
    const remaining = u.mfaEnabled
      ? await this.prisma.mfaRecoveryCode.count({ where: { userId: id, usedAt: null } })
      : null;
    return {
      ...this.toRow(u, streams.get(id) ?? 0, pii),
      username: u.username,
      locale: u.locale,
      mfaEnabled: u.mfaEnabled,
      mfa: {
        enabled: u.mfaEnabled,
        recoveryCodesRemaining: remaining,
        recoveryCodesGeneratedAt: u.mfaEnabled ? iso(recovery[0]?._min.createdAt ?? null) : null,
      },
      deleted: Boolean(u.deletedAt),
      identities: u.identities.map((i) => ({
        provider: i.provider,
        linkedAt: i.createdAt.toISOString(),
        verified: Boolean(i.verifiedAt),
      })),
      sessions: sessions.map((s) => ({
        ...s,
        lastUsedAt: s.lastUsedAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        mfaVerifiedAt: iso(s.mfaVerifiedAt),
      })),
      bans: bans.map((b) => ({
        id: b.id,
        scope: b.scope,
        reason: b.reason,
        until: iso(b.until),
        liftedAt: iso(b.liftedAt),
        createdAt: b.createdAt.toISOString(),
      })),
      adminRoles: adminRoles.map((a) => a.adminRole),
      dataRequests: dataRequests.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
      tickets: tickets.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
    };
  }

  // ------------------------------------------------------------------ blok / ban / sessiyalar

  async ban(
    id: string,
    body: {
      reason: string;
      days: number;
      scope: 'full' | 'comments' | 'uploads' | 'payments';
      note?: string;
    },
    actor: AuthUser,
  ) {
    if (id === actor.id) throw Errors.forbidden("O'zingizni ban qila olmaysiz", 'FOUR_EYES_SELF');
    await this.assertNotPrivileged(id, actor);
    const until = body.days > 0 ? new Date(Date.now() + body.days * 86_400_000) : null;
    const r = await this.users.ban(id, {
      scope: body.scope,
      reason: body.note ? `${body.reason}\n${body.note}` : body.reason,
      until,
      createdById: actor.id,
    });
    if (body.scope === 'full' && !until) await this.users.block(id);
    return r;
  }

  async unban(id: string, reason: string, actor: AuthUser) {
    await this.assertUser(id);
    const now = new Date();
    const res = await this.prisma.userBan.updateMany({
      where: { userId: id, liftedAt: null },
      data: { liftedAt: now, liftedById: actor.id, liftReason: reason },
    });
    await this.prisma.user.updateMany({
      where: { id, status: 'blocked' },
      data: { status: 'active' },
    });
    return { lifted: res.count };
  }

  async revokeSessions(id: string, actor: AuthUser) {
    if (id === actor.id)
      throw Errors.forbidden(
        "O'z sessiyalaringizni bu yerda bekor qila olmaysiz",
        'FOUR_EYES_SELF',
      );
    await this.assertUser(id);
    await this.assertNotPrivileged(id, actor);
    const n = await this.prisma.session.count({ where: { userId: id, revokedAt: null } });
    await this.revocation.revokeUser(id, 'admin_revoked');
    return { revoked: n };
  }

  /**
   * Xodimga (yoki super adminga) nisbatan blok/ban/sessiyalarni bekor qilish/view-as — faqat `admins.manage` egasi.
   * AdminController (`/admin/users/:id/block|bans`) ham shu tekshiruvdan foydalanadi.
   */
  async assertNotPrivileged(id: string, actor: AuthUser) {
    if (
      isStaff(await this.users.rolesOf(id)) &&
      !(await this.permissions.has(actor, 'admins.manage'))
    )
      throw Errors.forbidden('Xodimni bloklash uchun admins.manage kerak');
  }

  // ------------------------------------------------------------------ to'rt ko'z so'rovlari

  requestRoles(id: string, body: z.infer<typeof roleChangeSchema>, actor: AuthUser) {
    return this.approvals.request(actor, 'roles.grant', { ...body, userId: id }, body.reason);
  }

  requestMfaReset(id: string, body: z.infer<typeof staffMfaResetSchema>, actor: AuthUser) {
    return this.approvals.request(actor, 'staff.mfa_reset', { ...body, userId: id }, body.reason);
  }

  // ------------------------------------------------------------------ view-as (faqat o'qish)

  /**
   * "Foydalanuvchi ko'zi bilan" ko'rish: token berilmaydi — admin faqat o'qish uchun tayyorlangan ko'rinishni oladi.
   * Har bir ochilish impersonation_sessions + audit'ga yoziladi; sessiya `impersonation_minutes` dan keyin tugaydi.
   */
  async startViewAs(
    id: string,
    reason: string,
    actor: AuthUser,
    meta: { ip: string | null; userAgent: string | null },
  ) {
    if (id === actor.id) throw Errors.badRequest('VIEW_AS_SELF', "O'zingizni ko'rish shart emas");
    await this.assertUser(id);
    await this.assertNotPrivileged(id, actor);
    const minutes = await this.settings.get('impersonation_minutes');
    const s = await this.prisma.impersonationSession.create({
      data: {
        adminUserId: actor.id,
        targetUserId: id,
        reason,
        readOnly: true,
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 512) ?? null,
        expiresAt: new Date(Date.now() + minutes * 60_000),
      },
    });
    await this.audit.log({
      actorUserId: actor.id,
      action: 'user.view_as.start',
      entityType: 'user',
      entityId: id,
      meta: { impersonationId: s.id, reason },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { impersonationId: s.id, expiresAt: s.expiresAt.toISOString(), readOnly: true };
  }

  async viewAs(id: string, impersonationId: string, actor: AuthUser) {
    const s = await this.prisma.impersonationSession.findFirst({
      where: {
        id: impersonationId,
        targetUserId: id,
        adminUserId: actor.id,
        endedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!s)
      throw Errors.forbidden('View-as sessiyasi tugagan yoki boshqa adminniki', 'VIEW_AS_EXPIRED');
    const [user, playlists, likes, follows, recent] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id },
        select: {
          displayName: true,
          locale: true,
          hideExplicit: true,
          premiumUntil: true,
          createdAt: true,
        },
      }),
      this.prisma.playlist.findMany({
        where: { ownerUserId: id, deletedAt: null },
        select: { id: true, title: true, trackCount: true, visibility: true },
        take: 50,
      }),
      this.prisma.trackLike.count({ where: { userId: id } }),
      this.prisma.artistFollow.count({ where: { userId: id } }),
      this.prisma.$queryRaw<{ track_id: string; title: string; occurred_at: Date }[]>`
        SELECT p.track_id::text, t.title, p.occurred_at FROM play_events p JOIN tracks t ON t.id = p.track_id
        WHERE p.user_id = ${id}::uuid ORDER BY p.occurred_at DESC LIMIT 30`,
    ]);
    await this.audit.log({
      actorUserId: actor.id,
      action: 'user.view_as.read',
      entityType: 'user',
      entityId: id,
      meta: { impersonationId },
    });
    return {
      readOnly: true,
      expiresAt: s.expiresAt.toISOString(),
      profile: {
        ...user,
        premiumUntil: iso(user.premiumUntil),
        createdAt: user.createdAt.toISOString(),
      },
      library: { likedTracks: likes, followedArtists: follows, playlists },
      recentlyPlayed: recent.map((r) => ({
        trackId: r.track_id,
        title: r.title,
        at: r.occurred_at.toISOString(),
      })),
    };
  }

  async endViewAs(id: string, impersonationId: string, actor: AuthUser) {
    await this.prisma.impersonationSession.updateMany({
      where: { id: impersonationId, targetUserId: id, adminUserId: actor.id, endedAt: null },
      data: { endedAt: new Date() },
    });
    await this.audit.log({
      actorUserId: actor.id,
      action: 'user.view_as.end',
      entityType: 'user',
      entityId: id,
      meta: { impersonationId },
    });
  }
}
