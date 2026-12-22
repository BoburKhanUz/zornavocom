import { Controller, Delete, Get, HttpCode, OnModuleInit, Param, ParseUUIDPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, type ApprovalRequest } from '@prisma/client';
import {
  ADMIN_PERMISSIONS,
  adminCreateSchema,
  adminRoleUpsertSchema,
  auditSearchQuerySchema,
  ipAllowlistChangeSchema,
  type AdminMe,
  type AdminPermission,
  type AdminRole,
  type AuditLogEntry,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { isIP } from 'node:net';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { AuditService } from '../../audit/audit.service';
import { CurrentUser, RequirePermission, Roles, StepUp } from '../../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodQuery, ZodBody, ZodQuery } from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import { clientIp, requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { maskPhone } from '../../common/security/mask.util';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../rbac/permission.service';
import { SettingsService } from '../../settings/settings.service';
import { ApprovalService } from '../approval.service';
import { buildBlockList, ipAllowed, IpAllowlistGuard } from './ip-allowlist.guard';

const adminRolesSchema = z.object({ roleIds: z.array(z.string().uuid()).max(10), reason: z.string().max(500).optional() });
const adminPatchSchema = z.object({ status: z.literal('inactive') });
const enforcementSchema = z.object({ enabled: z.boolean(), reason: z.string().max(500).optional() });
const loginsQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).default(200), userId: z.string().uuid().optional() });

/** CIDR'ni normallashtiradi (`1.2.3.4` → `1.2.3.4/32`). Noto'g'ri — null. */
export function normalizeCidr(raw: string): string | null {
  const [addr, bits] = raw.trim().split('/');
  const family = isIP(addr ?? '');
  if (!family) return null;
  const max = family === 6 ? 128 : 32;
  const b = bits === undefined ? max : Number(bits);
  if (!Number.isInteger(b) || b < (family === 6 ? 16 : 8) || b > max) return null;
  return `${addr}/${b}`;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Xavfsizlik: joriy admin (`/admin/me`), adminlar va maxsus rollar (ruxsatlar matritsasi), kirishlar tarixi,
 * IP ro'yxati (to'rt ko'z) va cheklovni yoqish, audit jurnali qidiruvi va CSV eksport.
 * To'rt ko'z amallari: `admins.create` (admins.manage), `roles.grant` (roles.manage), `ip_allowlist.update` (security.manage).
 */
@ApiTags('admin-security')
@ApiBearerAuth()
@Controller('admin')
export class AdminSecurityController implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly approvals: ApprovalService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly ipGuard: IpAllowlistGuard,
  ) {}

  onModuleInit(): void {
    this.approvals.registerExecutor({
      action: 'admins.create',
      permission: 'admins.manage',
      summary: (r) => `Yangi admin: ${(r.payload as { label?: string }).label ?? r.entityId}`,
      execute: (row, approverId) => this.applyRoles(row, approverId, true),
    });
    this.approvals.registerExecutor({
      action: 'roles.grant',
      permission: 'roles.manage',
      summary: (r) => `Rollar: ${(r.payload as { label?: string }).label ?? r.entityId}`,
      execute: (row, approverId) => (row.entityType === 'admin_role' ? this.applyRolePermissions(row) : this.applyRoles(row, approverId, false)),
    });
    this.approvals.registerExecutor({
      action: 'ip_allowlist.update',
      permission: 'security.manage',
      summary: (r) => {
        const p = r.payload as { op: string; cidr: string };
        return `IP ro'yxati: ${p.op === 'add' ? '+' : '−'} ${p.cidr}`;
      },
      execute: async (row) => {
        const p = row.payload as { op: 'add' | 'remove'; cidr: string; label?: string };
        if (p.op === 'add') {
          await this.prisma.$executeRaw`
            INSERT INTO ip_allowlist (id, cidr, scope, label, created_by_id, created_at)
            VALUES (uuidv7(), ${p.cidr}::inet, 'admin', ${p.label ?? null}, ${row.requestedById}::uuid, now())
            ON CONFLICT (scope, cidr) DO UPDATE SET label = EXCLUDED.label, expires_at = NULL`;
        } else {
          await this.prisma.$executeRaw`DELETE FROM ip_allowlist WHERE scope = 'admin' AND cidr = ${p.cidr}::inet`;
        }
        this.ipGuard.invalidate();
      },
    });
  }

  // ---------------------------------------------------------------- joriy admin

  @Roles('staff')
  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<AdminMe & { phone: string | null }> {
    const [u, set, assignments] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { displayName: true, email: true, phone: true, mfaEnabled: true } }),
      this.permissions.forUser(user),
      this.prisma.adminRoleAssignment.findMany({ where: { userId: user.id }, select: { adminRole: { select: { code: true } } } }),
    ]);
    return {
      id: user.id,
      displayName: u.displayName,
      email: u.email ?? '',
      phone: u.phone ? maskPhone(u.phone) : null,
      // Ko'rsatish uchun rol kodlari (masalan `super_admin`); boshqaruv endpoint'lari esa rol UUID'larini ishlatadi.
      roleIds: assignments.map((a) => a.adminRole.code),
      permissions: set.all ? [...ADMIN_PERMISSIONS] : ADMIN_PERMISSIONS.filter((p) => set.codes.has(p)),
      totpEnabled: u.mfaEnabled,
    };
  }

  // ---------------------------------------------------------------- adminlar

  @RequirePermission('admins.manage')
  @Get('admins')
  async admins() {
    const rows = await this.prisma.user.findMany({
      where: { OR: [{ roles: { some: { role: 'staff' } } }, { adminRoleAssignments: { some: {} } }], deletedAt: null },
      select: { id: true, displayName: true, email: true, phone: true, mfaEnabled: true, lastLoginAt: true, roles: { select: { role: true } }, adminRoleAssignments: { select: { adminRoleId: true } } },
      orderBy: { displayName: 'asc' },
      take: 500,
    });
    return rows.map((u) => ({
      id: u.id,
      displayName: u.displayName,
      email: u.email ?? '',
      phone: u.phone ? maskPhone(u.phone) : null,
      roleIds: u.adminRoleAssignments.map((a) => a.adminRoleId),
      totp: u.mfaEnabled,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      status: u.roles.some((r) => r.role === 'staff') && u.adminRoleAssignments.length ? ('active' as const) : ('inactive' as const),
    }));
  }

  /** Yangi admin (mavjud foydalanuvchiga staff + rollar) — to'rt ko'z: boshqa admin tasdiqlagach beriladi. */
  @RequirePermission('admins.manage')
  @StepUp(600)
  @Audit('admins.create.request', { entityType: 'user' })
  @Post('admins')
  @ApiZodBody(adminCreateSchema)
  async createAdmin(@ZodBody(adminCreateSchema) b: z.infer<typeof adminCreateSchema>, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) reply: FastifyReply) {
    const target = await this.prisma.user.findFirst({
      where: { deletedAt: null, ...(b.userId ? { id: b.userId } : b.phone ? { phone: b.phone } : { email: { equals: b.email, mode: 'insensitive' } }) },
      select: { id: true, displayName: true },
    });
    if (!target) throw Errors.badRequest('USER_NOT_FOUND', 'Foydalanuvchi topilmadi (avval ro\'yxatdan o\'tishi kerak)');
    if (target.id === user.id) throw Errors.forbidden('O\'zingizga rol bera olmaysiz', 'FOUR_EYES_SELF');
    await this.assertRoles(b.roleIds);
    void reply.status(202);
    return {
      approvalRequired: true as const,
      approvalRequest: await this.approvals.request('admins.create', user.id, { entityType: 'user', entityId: target.id, payload: { roleIds: b.roleIds, label: target.displayName }, reason: b.reason }),
    };
  }

  /** Admin rollarini to'liq almashtirish (to'rt ko'z `roles.grant`). Bo'sh ro'yxat — barcha rollarni olish (darhol emas, tasdiq bilan). */
  @RequirePermission('roles.manage')
  @StepUp(600)
  @Audit('roles.grant.request', { entityType: 'user', entityIdParam: 'id' })
  @Post('admins/:id/roles')
  @ApiZodBody(adminRolesSchema)
  async setAdminRoles(@Param('id', new ParseUUIDPipe()) id: string, @ZodBody(adminRolesSchema) b: z.infer<typeof adminRolesSchema>, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) reply: FastifyReply) {
    if (id === user.id) throw Errors.forbidden('O\'z rollaringizni o\'zgartira olmaysiz', 'FOUR_EYES_SELF');
    const target = await this.prisma.user.findFirst({ where: { id, deletedAt: null }, select: { id: true, displayName: true } });
    if (!target) throw Errors.notFound('Foydalanuvchi topilmadi');
    await this.assertRoles(b.roleIds);
    void reply.status(202);
    return {
      approvalRequired: true as const,
      approvalRequest: await this.approvals.request('roles.grant', user.id, { entityType: 'user', entityId: id, payload: { roleIds: b.roleIds, label: target.displayName }, reason: b.reason }),
    };
  }

  /** O'chirish (vakolatlarni olish) — darhol: imtiyozni kamaytirish to'rt ko'z talab qilmaydi. Oxirgi super admin olinmaydi. */
  @RequirePermission('admins.manage')
  @StepUp(600)
  @Audit('admins.deactivate', { entityType: 'user', entityIdParam: 'id' })
  @Patch('admins/:id')
  @ApiZodBody(adminPatchSchema)
  async deactivate(@Param('id', new ParseUUIDPipe()) id: string, @ZodBody(adminPatchSchema) _b: z.infer<typeof adminPatchSchema>, @CurrentUser() user: AuthUser) {
    if (id === user.id) throw Errors.forbidden('O\'zingizni o\'chira olmaysiz', 'FOUR_EYES_SELF');
    const superRoles = await this.prisma.adminRoleAssignment.findMany({ where: { adminRole: { grantsAll: true } }, select: { userId: true } });
    const superUsers = new Set(superRoles.map((r) => r.userId));
    if (superUsers.has(id) && superUsers.size <= 1) throw Errors.conflict('LAST_SUPER_ADMIN', 'Oxirgi super adminni o\'chirib bo\'lmaydi');
    await this.prisma.$transaction([this.prisma.adminRoleAssignment.deleteMany({ where: { userId: id } }), this.prisma.userRole.deleteMany({ where: { userId: id, role: 'staff' } })]);
    await this.permissions.invalidate(id);
    return { id, status: 'inactive' as const };
  }

  private async applyRoles(row: ApprovalRequest, approverId: string, addStaff: boolean) {
    const userId = row.entityId ?? '';
    const roleIds = (row.payload as { roleIds: string[] }).roleIds ?? [];
    await this.prisma.$transaction(async (tx) => {
      if (addStaff || roleIds.length) await tx.userRole.upsert({ where: { userId_role: { userId, role: 'staff' } }, create: { userId, role: 'staff', grantedById: approverId }, update: {} });
      await tx.adminRoleAssignment.deleteMany({ where: { userId, adminRoleId: { notIn: roleIds } } });
      for (const adminRoleId of roleIds) {
        await tx.adminRoleAssignment.upsert({ where: { userId_adminRoleId: { userId, adminRoleId } }, create: { userId, adminRoleId, grantedById: approverId }, update: {} });
      }
    });
    await this.permissions.invalidate(userId);
  }

  private async assertRoles(ids: string[]) {
    if (!ids.length) return;
    const n = await this.prisma.adminRole.count({ where: { id: { in: ids } } });
    if (n !== new Set(ids).size) throw Errors.badRequest('ROLE_NOT_FOUND', 'Rol topilmadi');
  }

  // ---------------------------------------------------------------- rollar va ruxsatlar

  @Roles('staff')
  @Get('roles')
  async roles(@CurrentUser() user: AuthUser): Promise<Array<AdminRole & { code: string; grantsAll: boolean }>> {
    if (!(await this.permissions.hasAny(user, 'roles.manage', 'admins.manage'))) throw Errors.forbidden();
    const rows = await this.prisma.adminRole.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: { permissions: { select: { permission: { select: { code: true } } } }, _count: { select: { assignments: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description ?? '',
      builtin: r.isSystem,
      grantsAll: r.grantsAll,
      permissions: r.grantsAll ? [...ADMIN_PERMISSIONS] : (r.permissions.map((p) => p.permission.code).filter((c) => (ADMIN_PERMISSIONS as readonly string[]).includes(c)) as AdminPermission[]),
      memberCount: r._count.assignments,
    }));
  }

  /** Ruxsatlar matritsasi uchun: barcha kodlar guruhlari bilan. */
  @Roles('staff')
  @Get('permissions')
  async permissionList(@CurrentUser() user: AuthUser) {
    if (!(await this.permissions.hasAny(user, 'roles.manage', 'admins.manage'))) throw Errors.forbidden();
    return ADMIN_PERMISSIONS.map((code) => ({ code, group: code.split('.')[0] }));
  }

  @RequirePermission('roles.manage')
  @StepUp(600)
  @Audit('roles.create', { entityType: 'admin_role' })
  @Post('roles')
  @ApiZodBody(adminRoleUpsertSchema)
  async createRole(@ZodBody(adminRoleUpsertSchema) b: z.infer<typeof adminRoleUpsertSchema>, @CurrentUser() user: AuthUser) {
    const code = b.code ?? `custom_${Date.now().toString(36)}`;
    if (await this.prisma.adminRole.findUnique({ where: { code } })) throw Errors.conflict('ROLE_EXISTS', 'Bu kodli rol mavjud');
    // Yangi rolning a'zosi yo'q — ruxsatlar darhol yoziladi (hech kimga imtiyoz bermaydi).
    const role = await this.prisma.adminRole.create({ data: { code, name: b.name, description: b.description || null } });
    await this.writePermissions(role.id, b.permissions);
    return (await this.roles(user)).find((r) => r.id === role.id);
  }

  /**
   * Rol tahriri. A'zolari bor rolga ruxsat QO'SHISH — to'rt ko'z (`roles.grant`, 202). Nom/tavsif va ruxsat olib tashlash — darhol.
   * Tizim rollari (seed) o'zgartirilmaydi.
   */
  @RequirePermission('roles.manage')
  @StepUp(600)
  @Audit('roles.update', { entityType: 'admin_role', entityIdParam: 'id' })
  @Patch('roles/:id')
  @ApiZodBody(adminRoleUpsertSchema.partial())
  async updateRole(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(adminRoleUpsertSchema.partial()) b: Partial<z.infer<typeof adminRoleUpsertSchema>>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const role = await this.prisma.adminRole.findUnique({ where: { id }, include: { permissions: { select: { permission: { select: { code: true } } } }, _count: { select: { assignments: true } } } });
    if (!role) throw Errors.notFound('Rol topilmadi');
    if (role.isSystem || role.grantsAll) throw Errors.conflict('ROLE_BUILTIN', 'Tizim rolini o\'zgartirib bo\'lmaydi');
    if (b.name || b.description !== undefined) await this.prisma.adminRole.update({ where: { id }, data: { ...(b.name ? { name: b.name } : {}), ...(b.description !== undefined ? { description: b.description || null } : {}) } });
    if (b.permissions) {
      const current = new Set(role.permissions.map((p) => p.permission.code));
      const added = b.permissions.filter((p) => !current.has(p));
      if (added.length && role._count.assignments > 0) {
        void reply.status(202);
        return {
          approvalRequired: true as const,
          approvalRequest: await this.approvals.request('roles.grant', user.id, { entityType: 'admin_role', entityId: id, payload: { permissions: b.permissions, label: role.name, added } }),
        };
      }
      await this.writePermissions(id, b.permissions);
      await this.invalidateRoleMembers(id);
    }
    return (await this.roles(user)).find((r) => r.id === id);
  }

  @RequirePermission('roles.manage')
  @StepUp(600)
  @Audit('roles.delete', { entityType: 'admin_role', entityIdParam: 'id' })
  @Delete('roles/:id')
  @HttpCode(204)
  async deleteRole(@Param('id', new ParseUUIDPipe()) id: string) {
    const role = await this.prisma.adminRole.findUnique({ where: { id }, include: { _count: { select: { assignments: true } } } });
    if (!role) throw Errors.notFound('Rol topilmadi');
    if (role.isSystem || role.grantsAll) throw Errors.conflict('ROLE_BUILTIN', 'Tizim rolini o\'chirib bo\'lmaydi');
    if (role._count.assignments) throw Errors.conflict('ROLE_IN_USE', 'Rolda a\'zolar bor');
    await this.prisma.adminRole.delete({ where: { id } });
  }

  private async applyRolePermissions(row: ApprovalRequest) {
    const id = row.entityId ?? '';
    const perms = (row.payload as { permissions: AdminPermission[] }).permissions ?? [];
    await this.writePermissions(id, perms);
    await this.invalidateRoleMembers(id);
  }

  private async writePermissions(roleId: string, codes: readonly string[]) {
    await this.prisma.$transaction(async (tx) => {
      const perms = await Promise.all(codes.map((code) => tx.permission.upsert({ where: { code }, create: { code, group: code.split('.')[0] ?? 'other' }, update: {}, select: { id: true } })));
      await tx.rolePermission.deleteMany({ where: { adminRoleId: roleId, permissionId: { notIn: perms.map((p) => p.id) } } });
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ adminRoleId: roleId, permissionId: p.id })), skipDuplicates: true });
    });
  }

  private async invalidateRoleMembers(roleId: string) {
    const members = await this.prisma.adminRoleAssignment.findMany({ where: { adminRoleId: roleId }, select: { userId: true } });
    await Promise.all(members.map((m) => this.permissions.invalidate(m.userId)));
  }

  // ---------------------------------------------------------------- kirishlar tarixi

  @RequirePermission('security.manage')
  @Get('logins')
  @ApiZodQuery(loginsQuery)
  async logins(@ZodQuery(loginsQuery) q: z.infer<typeof loginsQuery>) {
    const rows = await this.prisma.adminLoginHistory.findMany({ where: q.userId ? { userId: q.userId } : {}, orderBy: { createdAt: 'desc' }, take: q.limit });
    const ids = [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))];
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, displayName: true } })).map((u) => [u.id, u.email ?? u.displayName]));
    return rows.map((r) => ({
      id: r.id,
      admin: (r.userId && users.get(r.userId)) || r.identifier || '—',
      ip: r.ip ?? '',
      location: r.countryCode ?? '—',
      device: summarizeUa(r.userAgent),
      result: r.success ? ('success' as const) : ('failed' as const),
      reason: r.failReason,
      mfa: r.mfaUsed,
      at: r.createdAt.toISOString(),
    }));
  }

  // ---------------------------------------------------------------- IP ro'yxati

  @RequirePermission('security.manage')
  @Get('ipAllowlist')
  async ipAllowlist() {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; cidr: string; label: string | null; expires_at: Date | null; created_at: Date }>>`
      SELECT id::text, cidr::text AS cidr, label, expires_at, created_at FROM ip_allowlist WHERE scope = 'admin' ORDER BY created_at`;
    return rows.map((r) => ({ id: r.id, cidr: r.cidr, label: r.label ?? '', expiresAt: r.expires_at?.toISOString() ?? null, createdAt: r.created_at.toISOString() }));
  }

  @RequirePermission('security.manage')
  @Get('security/ip-allowlist/status')
  async ipStatus(@Req() req: FastifyRequest) {
    const enabled = await this.settings.get('admin_ip_allowlist_enabled');
    const cidrs = (await this.ipAllowlist()).map((r) => r.cidr);
    const ip = clientIp(req);
    return { enabled, enforced: enabled && cidrs.length > 0, entries: cidrs.length, yourIp: ip, yourIpAllowed: cidrs.length ? ipAllowed(ip, buildBlockList(cidrs)) : true };
  }

  /** Qo'shish/olib tashlash so'rovi (to'rt ko'z). Cheklov yoqilgan bo'lsa, so'rovchining IP'si natijada ro'yxatda qolishi shart. */
  @RequirePermission('security.manage')
  @StepUp(600)
  @Audit('ip_allowlist.update.request', { entityType: 'ip_allowlist' })
  @Post('ipAllowlist')
  @ApiZodBody(ipAllowlistChangeSchema.partial({ op: true }))
  async changeIp(@ZodBody(ipAllowlistChangeSchema.partial({ op: true })) b: Partial<z.infer<typeof ipAllowlistChangeSchema>> & { cidr: string }, @CurrentUser() user: AuthUser, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    return this.requestIpChange(b.op ?? 'add', b.cidr, b.label ?? '', b.reason, user, req, reply);
  }

  @RequirePermission('security.manage')
  @StepUp(600)
  @Audit('ip_allowlist.update.request', { entityType: 'ip_allowlist' })
  @Delete('ipAllowlist/:cidr')
  async removeIp(@Param('cidr') cidr: string, @CurrentUser() user: AuthUser, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    return this.requestIpChange('remove', decodeURIComponent(cidr), '', undefined, user, req, reply);
  }

  /** Cheklovni yoqish/o'chirish (to'rt ko'z `settings.update`). Yoqishda ro'yxat bo'sh bo'lmasligi va joriy IP unda bo'lishi shart. */
  @RequirePermission('security.manage', 'settings.manage')
  @StepUp(600)
  @Audit('ip_allowlist.enforcement.request', { entityType: 'setting' })
  @Post('security/ip-allowlist/enforcement')
  @ApiZodBody(enforcementSchema)
  async enforcement(@ZodBody(enforcementSchema) b: z.infer<typeof enforcementSchema>, @CurrentUser() user: AuthUser, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    if (b.enabled) {
      const cidrs = (await this.ipAllowlist()).map((r) => r.cidr);
      if (!cidrs.length) throw Errors.badRequest('IP_ALLOWLIST_EMPTY', 'Avval IP ro\'yxatiga kamida bitta manzil qo\'shing');
      if (!ipAllowed(clientIp(req), buildBlockList(cidrs))) throw Errors.conflict('LOCKOUT_PREVENTED', 'Joriy IP manzilingiz ro\'yxatda yo\'q — o\'zingizni bloklab qo\'yasiz');
    }
    void reply.status(202);
    return { key: 'admin_ip_allowlist_enabled', approvalRequired: true as const, approvalRequest: await this.approvals.requestSettingChange('admin_ip_allowlist_enabled', b.enabled, user.id, b.reason) };
  }

  private async requestIpChange(op: 'add' | 'remove', rawCidr: string, label: string, reason: string | undefined, user: AuthUser, req: FastifyRequest, reply: FastifyReply) {
    const cidr = normalizeCidr(rawCidr);
    if (!cidr) throw Errors.badRequest('VALIDATION_ERROR', 'IP yoki CIDR noto\'g\'ri (masalan 213.230.64.0/24)', { field: 'cidr' });
    const current = (await this.ipAllowlist()).map((r) => r.cidr);
    const exists = current.includes(cidr);
    if (op === 'add' && exists) throw Errors.conflict('IP_ALLOWLIST_EXISTS', 'Bu manzil ro\'yxatda bor');
    if (op === 'remove' && !exists) throw Errors.notFound('Manzil ro\'yxatda yo\'q');
    if (await this.settings.get('admin_ip_allowlist_enabled')) {
      const next = op === 'add' ? [...current, cidr] : current.filter((c) => c !== cidr);
      if (next.length && !ipAllowed(clientIp(req), buildBlockList(next))) throw Errors.conflict('LOCKOUT_PREVENTED', 'Bu o\'zgarishdan keyin joriy IP manzilingiz ro\'yxatdan chiqib qoladi');
    }
    void reply.status(202);
    return {
      approvalRequired: true as const,
      approvalRequest: await this.approvals.request('ip_allowlist.update', user.id, { entityType: 'ip_allowlist', entityId: `${op}:${cidr}`, payload: { op, cidr, label }, reason }),
    };
  }

  // ---------------------------------------------------------------- audit

  /** `useResource('audit')` — auditLogEntrySchema; qidiruv: harakat/obyekt/aktyor/vaqt oralig'i. */
  @RequirePermission('audit.read')
  @Get('audit')
  @ApiZodQuery(auditSearchQuerySchema)
  async auditSearch(@ZodQuery(auditSearchQuerySchema) q: z.infer<typeof auditSearchQuerySchema>): Promise<AuditLogEntry[]> {
    const rows = await this.auditRows(q, q.limit);
    return rows.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      actor: r.actor,
      action: r.action,
      target: [r.entityType, r.entityId].filter(Boolean).join(':'),
      ip: r.ip ?? '',
      details: JSON.stringify({ before: r.before ?? undefined, after: r.after ?? undefined, meta: r.meta ?? undefined }).slice(0, 2000),
    }));
  }

  /** CSV eksport (ko'pi bilan 10 000 qator). Step-up + o'zi ham auditga yoziladi. Formula injection'dan himoyalangan. */
  @RequirePermission('audit.read')
  @StepUp(300)
  @Get('audit/export.csv')
  @ApiZodQuery(auditSearchQuerySchema)
  async auditCsv(@ZodQuery(auditSearchQuerySchema) q: z.infer<typeof auditSearchQuerySchema>, @CurrentUser() user: AuthUser, @Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    const rows = await this.auditRows(q, 10_000);
    const lines = ['id,at,actor,action,entity_type,entity_id,ip,before,after,meta'];
    for (const r of rows) {
      lines.push([r.id, r.createdAt.toISOString(), r.actor, r.action, r.entityType, r.entityId, r.ip, j(r.before), j(r.after), j(r.meta)].map(csvCell).join(','));
    }
    const meta = requestMeta(req);
    await this.audit.log({ actorUserId: user.id, action: 'audit.export', entityType: 'audit_log', meta: { rows: rows.length, filters: q }, ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId });
    void reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`)
      .header('Cache-Control', 'no-store')
      .send(`\uFEFF${lines.join('\n')}\n`);
  }

  private async auditRows(q: z.infer<typeof auditSearchQuerySchema>, limit: number) {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}),
      ...(q.from || q.to || q.before
        ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}), ...(q.before ? { lt: new Date(q.before) } : {}) } }
        : {}),
      ...(q.q ? { OR: [{ action: { contains: q.q, mode: 'insensitive' } }, { entityId: { contains: q.q } }, { entityType: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const rows = await this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit });
    const ids = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true, email: true } })).map((u) => [u.id, u.email ?? u.displayName]));
    return rows.map((r) => ({ ...r, actor: (r.actorUserId && users.get(r.actorUserId)) || (r.actorUserId ? r.actorUserId : 'system') }));
  }
}

function j(v: unknown) {
  return v === null || v === undefined ? '' : JSON.stringify(v);
}

function summarizeUa(ua: string | null): string {
  if (!ua) return '—';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Boshqa';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} · ${os}` : browser;
}
