import { Injectable, Logger } from '@nestjs/common';
import type { LabelInvitation, LabelMemberRole, Prisma } from '@prisma/client';
import {
  labelArtistPermissionsSchema,
  socialLinksSchema,
  type LabelArtist,
  type LabelArtistInvite,
  type LabelArtistPermissions,
  type LabelInvitation as LabelInvitationDto,
  type LabelMemberInvite,
  type LabelProfile,
  type LabelTeamMember,
  type MyInvitation,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import type { z } from 'zod';
import type { labelProfileUpdateSchema } from '@zornavo/shared';
import { AuditService } from '../../audit/audit.service';
import { AppConfig } from '../../config/app-config.service';
import { Errors } from '../../common/errors/app-exception';
import { requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { maskPhone } from '../../common/security/mask.util';
import { PolicyService } from '../../policy/policy.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SmsService } from '../../sms/sms.service';
import { SMS_BRAND } from '../../sms/sms-text';
import { StudioUploadsService } from '../uploads/studio-uploads.service';

/** Taklif havolasi amal qilish muddati (texnik qiymat). */
const INVITE_TTL_MS = 14 * 86400_000;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
type LabelProfileUpdate = z.infer<typeof labelProfileUpdateSchema>;

/**
 * Leybl kabineti: profil, artistlar ro'yxati (roster), bog'lanish ruxsatlari, xodimlar va taklifnomalar.
 * Artist bir vaqtda bir nechta leyblda bo'lishi mumkin; har bog'lanishda alohida ruxsatlar (canUpload/canEditProfile/canViewRevenue).
 * Taklif tokeni faqat xesh ko'rinishida saqlanadi; ochiq token faqat havolada (SMS yoki nusxa).
 */
@Injectable()
export class StudioLabelsService {
  private readonly logger = new Logger(StudioLabelsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
    private readonly uploads: StudioUploadsService,
    private readonly sms: SmsService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  private async log(
    user: AuthUser,
    req: FastifyRequest,
    action: string,
    entityType: string,
    entityId: string,
    meta?: unknown,
  ) {
    const m = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action,
      entityType,
      entityId,
      meta,
      ip: m.ip,
      userAgent: m.userAgent,
      requestId: m.requestId,
    });
  }

  // ---------- Profil ----------

  async profile(user: AuthUser, labelId: string): Promise<LabelProfile> {
    const l = await this.prisma.label.findFirstOrThrow({
      where: { id: labelId, deletedAt: null },
      include: {
        logo: { select: { bucket: true, storageKey: true, status: true } },
        banner: { select: { bucket: true, storageKey: true, status: true } },
      },
    });
    const socials = socialLinksSchema.safeParse(l.socialLinks ?? {});
    return {
      id: l.id,
      name: l.name,
      legalName: l.legalName,
      description: l.description,
      website: l.website,
      contactEmail: l.contactEmail,
      contactPhone: l.contactPhone,
      countryCode: l.countryCode,
      logoUrl: await this.uploads.previewUrl(l.logo),
      bannerUrl: await this.uploads.previewUrl(l.banner),
      socials: socials.success ? socials.data : {},
      verified: Boolean(l.verifiedAt),
      status: l.status,
      role: await this.policy.labelRole(user, labelId),
    };
  }

  async updateProfile(
    user: AuthUser,
    labelId: string,
    body: LabelProfileUpdate,
    req: FastifyRequest,
  ): Promise<LabelProfile> {
    await this.policy.assertLabel(user, labelId, 'manager');
    await this.prisma.$transaction(async (tx) => {
      const owner = { type: 'label', id: labelId };
      const data: Prisma.LabelUpdateInput = {};
      if (body.description !== undefined) data.description = body.description;
      if (body.website !== undefined) data.website = body.website || null;
      if (body.contactEmail !== undefined) data.contactEmail = body.contactEmail;
      if (body.contactPhone !== undefined) data.contactPhone = body.contactPhone;
      if (body.socials !== undefined) data.socialLinks = body.socials as Prisma.InputJsonValue;
      if (body.logoUploadId) {
        await this.uploads.requireUploaded(tx, user.id, body.logoUploadId, 'avatar', owner);
        data.logo = { connect: { id: body.logoUploadId } };
      }
      if (body.bannerUploadId) {
        await this.uploads.requireUploaded(tx, user.id, body.bannerUploadId, 'banner', owner);
        data.banner = { connect: { id: body.bannerUploadId } };
      }
      await tx.label.update({ where: { id: labelId }, data });
      await this.uploads.attach(
        tx,
        [body.logoUploadId, body.bannerUploadId].filter((x): x is string => Boolean(x)),
        owner,
      );
    });
    await this.log(user, req, 'studio.label.profile.update', 'label', labelId, {
      fields: Object.keys(body),
    });
    return this.profile(user, labelId);
  }

  // ---------- Roster ----------

  async roster(labelId: string): Promise<LabelArtist[]> {
    const links = await this.prisma.labelArtist.findMany({
      where: { labelId },
      orderBy: [{ status: 'asc' }, { startedAt: 'desc' }],
      include: {
        artist: {
          select: {
            id: true,
            name: true,
            verifiedAt: true,
            monthlyListeners: true,
            avatar: { select: { bucket: true, storageKey: true, status: true } },
          },
        },
      },
      take: 500,
    });
    const invites = await this.prisma.labelInvitation.findMany({
      where: {
        labelId,
        type: 'artist',
        status: 'pending',
        artistId: { not: null },
        expiresAt: { gt: new Date() },
      },
      include: {
        artist: { select: { id: true, name: true, verifiedAt: true, monthlyListeners: true } },
      },
    });
    const releaseCounts = await this.prisma.albumArtist.groupBy({
      by: ['artistId'],
      where: { role: 'primary', album: { ownerLabelId: labelId, deletedAt: null } },
      _count: { _all: true },
    });
    const releases = new Map(releaseCounts.map((r) => [r.artistId, r._count._all]));
    const seen = new Set<string>();
    const out: LabelArtist[] = [];
    for (const l of links) {
      if (seen.has(l.artistId)) continue;
      seen.add(l.artistId);
      out.push({
        artistId: l.artistId,
        name: l.artist.name,
        avatarUrl: await this.uploads.previewUrl(l.artist.avatar),
        verified: Boolean(l.artist.verifiedAt),
        status: l.status === 'active' ? 'active' : 'left',
        joinedAt: l.startedAt.toISOString(),
        monthlyListeners: l.artist.monthlyListeners,
        releases: releases.get(l.artistId) ?? 0,
        permissions: {
          canUpload: l.canUpload,
          canEditProfile: l.canEditProfile,
          canViewRevenue: l.canViewRevenue,
        },
      });
    }
    for (const i of invites) {
      if (
        !i.artist ||
        (seen.has(i.artist.id) && out.find((o) => o.artistId === i.artist!.id)?.status === 'active')
      )
        continue;
      const idx = out.findIndex((o) => o.artistId === i.artist!.id);
      const row: LabelArtist = {
        artistId: i.artist.id,
        name: i.artist.name,
        avatarUrl: null,
        verified: Boolean(i.artist.verifiedAt),
        status: 'invited',
        joinedAt: null,
        monthlyListeners: i.artist.monthlyListeners,
        releases: releases.get(i.artist.id) ?? 0,
        permissions: this.permissions(i.permissions) ?? {
          canUpload: true,
          canEditProfile: true,
          canViewRevenue: false,
        },
      };
      if (idx >= 0) out[idx] = row;
      else out.push(row);
    }
    return out;
  }

  private permissions(raw: Prisma.JsonValue | null): LabelArtistPermissions | null {
    const p = labelArtistPermissionsSchema.safeParse(raw);
    return p.success ? p.data : null;
  }

  private inviteUrl(type: 'artist' | 'member', token: string): string {
    const base = (
      type === 'artist' ? this.config.get('STUDIO_ARTIST_URL') : this.config.get('STUDIO_LABEL_URL')
    ).replace(/\/$/, '');
    return `${base}/invitations?token=${encodeURIComponent(token)}`;
  }

  private async sendInviteSms(phone: string, labelName: string, url: string, purpose: string) {
    try {
      await this.sms.send(
        phone,
        `${SMS_BRAND}: "${labelName}" sizni taklif qildi. Qabul qilish: ${url}`,
        { purpose, logText: `${SMS_BRAND}: "${labelName}" taklifi (havola yashirilgan)` },
      );
    } catch (err) {
      // Taklif yaratilgan; SMS yetkazilmasa havolani nusxa qilib yuborish mumkin.
      this.logger.warn({ err, phone: maskPhone(phone) }, 'Taklif SMS yuborilmadi');
    }
  }

  async inviteArtist(
    user: AuthUser,
    labelId: string,
    body: LabelArtistInvite,
    req: FastifyRequest,
  ) {
    await this.policy.assertLabel(user, labelId, 'manager');
    const label = await this.prisma.label.findFirstOrThrow({
      where: { id: labelId, deletedAt: null },
      select: { name: true, status: true },
    });
    if (label.status === 'suspended')
      throw Errors.forbidden("Leybl faoliyati to'xtatilgan", 'LABEL_SUSPENDED');
    if (body.artistId) {
      if (!(await this.prisma.artist.count({ where: { id: body.artistId, deletedAt: null } })))
        throw Errors.badRequest('ARTIST_NOT_FOUND', 'Artist topilmadi');
      if (
        await this.prisma.labelArtist.count({
          where: { labelId, artistId: body.artistId, status: 'active' },
        })
      )
        throw Errors.conflict('ALREADY_LINKED', 'Artist allaqachon leyblda');
    }
    const dupWhere: Prisma.LabelInvitationWhereInput[] = [];
    if (body.artistId) dupWhere.push({ artistId: body.artistId });
    if (body.phone) dupWhere.push({ phone: body.phone });
    if (body.email) dupWhere.push({ email: body.email.toLowerCase() });
    if (
      dupWhere.length &&
      (await this.prisma.labelInvitation.count({
        where: {
          labelId,
          type: 'artist',
          status: 'pending',
          expiresAt: { gt: new Date() },
          OR: dupWhere,
        },
      }))
    ) {
      throw Errors.conflict('INVITATION_EXISTS', 'Bu artistga taklif allaqachon yuborilgan');
    }
    const token = randomBytes(32).toString('base64url');
    const inv = await this.prisma.labelInvitation.create({
      data: {
        labelId,
        type: 'artist',
        artistId: body.artistId ?? null,
        phone: body.phone ?? null,
        email: body.email?.toLowerCase() ?? null,
        tokenHash: hashToken(token),
        permissions: body.permissions,
        message: body.message ?? null,
        invitedById: user.id,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    });
    const url = this.inviteUrl('artist', token);
    if (body.phone) await this.sendInviteSms(body.phone, label.name, url, 'label_invite');
    await this.log(user, req, 'studio.label.artist.invite', 'label_invitation', inv.id, {
      labelId,
      artistId: body.artistId ?? null,
      phone: maskPhone(body.phone),
      permissions: body.permissions,
    });
    return { invitationId: inv.id, inviteUrl: url, expiresAt: inv.expiresAt.toISOString() };
  }

  async updateArtistPermissions(
    user: AuthUser,
    labelId: string,
    artistId: string,
    permissions: LabelArtistPermissions,
    req: FastifyRequest,
  ): Promise<LabelArtist> {
    await this.policy.assertLabel(user, labelId, 'manager');
    const link = await this.prisma.labelArtist.findFirst({
      where: { labelId, artistId, status: 'active' },
    });
    if (!link) throw Errors.notFound('Artist leyblda emas');
    await this.prisma.labelArtist.update({ where: { id: link.id }, data: permissions });
    await this.log(user, req, 'studio.label.artist.permissions', 'label_artist', link.id, {
      labelId,
      artistId,
      before: {
        canUpload: link.canUpload,
        canEditProfile: link.canEditProfile,
        canViewRevenue: link.canViewRevenue,
      },
      after: permissions,
    });
    return (await this.roster(labelId)).find((a) => a.artistId === artistId)!;
  }

  async removeArtist(
    user: AuthUser,
    labelId: string,
    artistId: string,
    req: FastifyRequest,
  ): Promise<void> {
    await this.policy.assertLabel(user, labelId, 'manager');
    const link = await this.prisma.labelArtist.findFirst({
      where: { labelId, artistId, status: 'active' },
    });
    if (!link) throw Errors.notFound('Artist leyblda emas');
    // Tarix saqlanadi: bog'lanish yopiladi. Leybl relizlari leyblda qoladi; artist kabineti saqlanadi.
    await this.prisma.labelArtist.update({
      where: { id: link.id },
      data: { status: 'ended', endedAt: new Date(), endedReason: 'label_removed' },
    });
    await this.log(user, req, 'studio.label.artist.remove', 'label_artist', link.id, {
      labelId,
      artistId,
    });
  }

  async sentInvitations(labelId: string) {
    const rows = await this.prisma.labelInvitation.findMany({
      where: { labelId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      phone: r.phone,
      email: r.email,
      artistId: r.artistId,
      role: r.memberRole,
      status: r.status === 'pending' && r.expiresAt <= new Date() ? ('expired' as const) : r.status,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
    }));
  }

  async revokeInvitation(
    user: AuthUser,
    labelId: string,
    id: string,
    req: FastifyRequest,
  ): Promise<void> {
    const inv = await this.prisma.labelInvitation.findFirst({ where: { id, labelId } });
    if (!inv) throw Errors.notFound('Taklif topilmadi');
    await this.policy.assertLabel(user, labelId, inv.type === 'member' ? 'owner' : 'manager');
    if (inv.status !== 'pending')
      throw Errors.conflict('INVITATION_NOT_PENDING', 'Taklif allaqachon yopilgan');
    await this.prisma.labelInvitation.update({
      where: { id },
      data: { status: 'revoked', respondedAt: new Date() },
    });
    await this.log(user, req, 'studio.label.invitation.revoke', 'label_invitation', id, {
      labelId,
    });
  }

  // ---------- Xodimlar ----------

  async team(labelId: string): Promise<(LabelTeamMember & { invitationId?: string })[]> {
    const [members, invites] = await Promise.all([
      this.prisma.labelMember.findMany({
        where: { labelId },
        orderBy: { createdAt: 'asc' },
        include: { user: { select: { displayName: true, phone: true, email: true } } },
      }),
      this.prisma.labelInvitation.findMany({
        where: { labelId, type: 'member', status: 'pending', expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return [
      ...members.map((m) => ({
        userId: m.userId,
        name: m.user.displayName ?? m.user.phone ?? m.user.email ?? '—',
        phone: m.user.phone ? maskPhone(m.user.phone) : null,
        email: m.user.email,
        role: m.role,
        status: 'active' as const,
        addedAt: m.createdAt.toISOString(),
      })),
      ...invites.map((i) => ({
        userId: i.id,
        invitationId: i.id,
        name: i.phone ? maskPhone(i.phone) : (i.email ?? '—'),
        phone: i.phone ? maskPhone(i.phone) : null,
        email: i.email,
        role: i.memberRole ?? 'viewer',
        status: 'invited' as const,
        addedAt: i.createdAt.toISOString(),
      })),
    ];
  }

  async inviteMember(
    user: AuthUser,
    labelId: string,
    body: LabelMemberInvite,
    req: FastifyRequest,
  ) {
    await this.policy.assertLabel(user, labelId, 'owner');
    const label = await this.prisma.label.findFirstOrThrow({
      where: { id: labelId },
      select: { name: true },
    });
    const email = body.email?.toLowerCase();
    const existingUser = await this.prisma.user.findFirst({
      where: {
        deletedAt: null,
        OR: [...(body.phone ? [{ phone: body.phone }] : []), ...(email ? [{ email }] : [])],
      },
      select: { id: true },
    });
    if (
      existingUser &&
      (await this.prisma.labelMember.count({ where: { labelId, userId: existingUser.id } }))
    )
      throw Errors.conflict('ALREADY_MEMBER', 'Foydalanuvchi allaqachon leybl xodimi');
    const or: Prisma.LabelInvitationWhereInput[] = [
      ...(body.phone ? [{ phone: body.phone }] : []),
      ...(email ? [{ email }] : []),
    ];
    if (
      await this.prisma.labelInvitation.count({
        where: {
          labelId,
          type: 'member',
          status: 'pending',
          expiresAt: { gt: new Date() },
          OR: or,
        },
      })
    ) {
      throw Errors.conflict('INVITATION_EXISTS', 'Bu foydalanuvchiga taklif allaqachon yuborilgan');
    }
    const token = randomBytes(32).toString('base64url');
    const inv = await this.prisma.labelInvitation.create({
      data: {
        labelId,
        type: 'member',
        memberRole: body.role,
        phone: body.phone ?? null,
        email: email ?? null,
        tokenHash: hashToken(token),
        invitedById: user.id,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    });
    const url = this.inviteUrl('member', token);
    if (body.phone) await this.sendInviteSms(body.phone, label.name, url, 'label_member_invite');
    await this.log(user, req, 'studio.label.member.invite', 'label_invitation', inv.id, {
      labelId,
      role: body.role,
      phone: maskPhone(body.phone),
    });
    return {
      userId: inv.id,
      invitationId: inv.id,
      inviteUrl: url,
      name: body.phone ? maskPhone(body.phone) : (email ?? '—'),
      phone: body.phone ? maskPhone(body.phone) : null,
      email: email ?? null,
      role: body.role,
      status: 'invited' as const,
      addedAt: inv.createdAt.toISOString(),
    };
  }

  private async assertNotLastOwner(tx: Prisma.TransactionClient, labelId: string, userId: string) {
    const owners = await tx.labelMember.findMany({
      where: { labelId, role: 'owner' },
      select: { userId: true },
    });
    if (owners.length === 1 && owners[0].userId === userId)
      throw Errors.conflict('LAST_OWNER', 'Leyblda kamida bitta egasi qolishi kerak');
  }

  async updateMemberRole(
    user: AuthUser,
    labelId: string,
    userId: string,
    role: LabelMemberRole,
    req: FastifyRequest,
  ) {
    await this.policy.assertLabel(user, labelId, 'owner');
    const before = await this.prisma.$transaction(async (tx) => {
      const m = await tx.labelMember.findUnique({ where: { labelId_userId: { labelId, userId } } });
      if (!m) throw Errors.notFound('Xodim topilmadi');
      if (m.role === 'owner' && role !== 'owner')
        await this.assertNotLastOwner(tx, labelId, userId);
      await tx.labelMember.update({ where: { id: m.id }, data: { role } });
      return m.role;
    });
    await this.log(user, req, 'studio.label.member.role', 'label_member', userId, {
      labelId,
      before,
      after: role,
    });
    return (await this.team(labelId)).find((m) => m.userId === userId)!;
  }

  async removeMember(
    user: AuthUser,
    labelId: string,
    userId: string,
    req: FastifyRequest,
  ): Promise<void> {
    // Pending taklif id'si bilan chaqirilsa — taklifni bekor qilish.
    const invite = await this.prisma.labelInvitation.findFirst({
      where: { id: userId, labelId, type: 'member', status: 'pending' },
    });
    if (invite) return this.revokeInvitation(user, labelId, invite.id, req);
    if (userId !== user.id) await this.policy.assertLabel(user, labelId, 'owner');
    else await this.policy.assertLabel(user, labelId, 'viewer');
    await this.prisma.$transaction(async (tx) => {
      const m = await tx.labelMember.findUnique({ where: { labelId_userId: { labelId, userId } } });
      if (!m) throw Errors.notFound('Xodim topilmadi');
      if (m.role === 'owner') await this.assertNotLastOwner(tx, labelId, userId);
      await tx.labelMember.delete({ where: { id: m.id } });
      if (!(await tx.labelMember.count({ where: { userId } })))
        await tx.userRole.deleteMany({ where: { userId, role: 'label_member' } });
    });
    await this.log(user, req, 'studio.label.member.remove', 'label_member', userId, {
      labelId,
      self: userId === user.id,
    });
  }

  // ---------- Menga kelgan takliflar ----------

  private async addressedToMe(user: AuthUser): Promise<Prisma.LabelInvitationWhereInput> {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { phone: true, email: true },
    });
    const own = await this.prisma.artistMember.findMany({
      where: { userId: user.id, role: 'owner' },
      select: { artistId: true },
    });
    const or: Prisma.LabelInvitationWhereInput[] = [];
    if (u.phone) or.push({ phone: u.phone });
    if (u.email) or.push({ email: u.email.toLowerCase() });
    if (own.length) or.push({ type: 'artist', artistId: { in: own.map((o) => o.artistId) } });
    return or.length ? { OR: or } : { id: '00000000-0000-0000-0000-000000000000' };
  }

  private toMine(i: LabelInvitation & { label: { name: string } }): MyInvitation {
    const status = i.status === 'pending' && i.expiresAt <= new Date() ? 'expired' : i.status;
    return {
      id: i.id,
      type: i.type,
      labelId: i.labelId,
      labelName: i.label.name,
      role: i.memberRole,
      permissions: i.type === 'artist' ? this.permissions(i.permissions) : null,
      message: i.message,
      invitedAt: i.createdAt.toISOString(),
      expiresAt: i.expiresAt.toISOString(),
      status,
    };
  }

  async myInvitations(user: AuthUser, type?: 'artist' | 'member'): Promise<MyInvitation[]> {
    const where = await this.addressedToMe(user);
    const rows = await this.prisma.labelInvitation.findMany({
      where: {
        AND: [where, ...(type ? [{ type }] : [])],
        status: { in: ['pending', 'accepted', 'declined'] },
      },
      include: { label: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => this.toMine(r));
  }

  /** Artist kabineti uchun eski ko'rinish (labelInvitationSchema). */
  toArtistDto(i: MyInvitation): LabelInvitationDto {
    return {
      id: i.id,
      labelId: i.labelId,
      labelName: i.labelName,
      invitedAt: i.invitedAt,
      permissions: i.permissions ?? {
        canUpload: true,
        canEditProfile: true,
        canViewRevenue: false,
      },
      status: i.status === 'revoked' ? 'expired' : i.status,
    };
  }

  private async loadForResponse(user: AuthUser, id: string | null, token?: string) {
    const inv = await this.prisma.labelInvitation.findFirst({
      where: token ? { tokenHash: hashToken(token) } : { id: id! },
      include: { label: { select: { name: true } } },
    });
    if (!inv) throw Errors.notFound('Taklif topilmadi');
    if (!token) {
      // ID bo'yicha — faqat menga qaratilgan taklif.
      const mine = await this.prisma.labelInvitation.count({
        where: { AND: [{ id: inv.id }, await this.addressedToMe(user)] },
      });
      if (!mine) throw Errors.notFound('Taklif topilmadi');
    } else if (inv.phone || inv.email) {
      // Token bilan, lekin aniq telefon/emailga yuborilgan — faqat o'sha foydalanuvchi.
      const u = await this.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { phone: true, email: true },
      });
      if (!(
        (inv.phone && inv.phone === u.phone) ||
        (inv.email && inv.email === u.email?.toLowerCase())
      )) {
        throw Errors.forbidden(
          'Taklif boshqa foydalanuvchiga yuborilgan',
          'INVITATION_NOT_FOR_YOU',
        );
      }
    }
    if (inv.status !== 'pending')
      throw Errors.conflict('INVITATION_NOT_PENDING', 'Taklif allaqachon yopilgan');
    if (inv.expiresAt <= new Date()) {
      await this.prisma.labelInvitation.update({
        where: { id: inv.id },
        data: { status: 'expired' },
      });
      throw Errors.conflict('INVITATION_EXPIRED', 'Taklif muddati tugagan');
    }
    return inv;
  }

  /** I-11: token bo'yicha taklifni ko'rish (holat o'zgarmaydi). Boshqaga yuborilgan / yopilgan / eskirgan — xato. */
  async previewToken(user: AuthUser, token: string): Promise<MyInvitation> {
    return this.toMine(await this.loadForResponse(user, null, token));
  }

  async respond(
    user: AuthUser,
    ref: { id?: string; token?: string },
    accept: boolean,
    artistIdInput: string | undefined,
    req: FastifyRequest,
  ): Promise<MyInvitation> {
    const inv = await this.loadForResponse(user, ref.id ?? null, ref.token);
    if (!accept) {
      const r = await this.prisma.labelInvitation.update({
        where: { id: inv.id },
        data: { status: 'declined', respondedAt: new Date(), acceptedByUserId: null },
        include: { label: { select: { name: true } } },
      });
      await this.log(user, req, 'studio.invitation.decline', 'label_invitation', inv.id, {
        labelId: inv.labelId,
      });
      return this.toMine(r);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      // Bir martalik: parallel qabul qilishda (ochiq havola — ikki xil artist egasi) faqat bittasi o'tadi.
      const claimed = await tx.labelInvitation.updateMany({
        where: { id: inv.id, status: 'pending', expiresAt: { gt: new Date() } },
        data: { respondedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw Errors.conflict('INVITATION_NOT_PENDING', 'Taklif allaqachon yopilgan');
      if (inv.type === 'artist') {
        const artistId = inv.artistId ?? artistIdInput ?? (await this.onlyOwnedArtist(tx, user.id));
        const owner = await tx.artistMember.findFirst({
          where: { artistId, userId: user.id, role: 'owner' },
        });
        if (!owner)
          throw Errors.forbidden(
            'Taklifni faqat artist profili egasi qabul qiladi',
            'ARTIST_OWNER_REQUIRED',
          );
        if (
          await tx.labelArtist.count({
            where: { labelId: inv.labelId, artistId, status: 'active' },
          })
        )
          throw Errors.conflict('ALREADY_LINKED', 'Artist allaqachon shu leyblda');
        const p = this.permissions(inv.permissions) ?? {
          canUpload: true,
          canEditProfile: true,
          canViewRevenue: false,
        };
        await tx.labelArtist.create({
          data: { labelId: inv.labelId, artistId, invitationId: inv.id, ...p },
        });
        return tx.labelInvitation.update({
          where: { id: inv.id },
          data: {
            status: 'accepted',
            respondedAt: new Date(),
            acceptedByUserId: user.id,
            artistId,
          },
          include: { label: { select: { name: true } } },
        });
      }
      if (await tx.labelMember.count({ where: { labelId: inv.labelId, userId: user.id } }))
        throw Errors.conflict('ALREADY_MEMBER', 'Siz allaqachon leybl xodimisiz');
      await tx.labelMember.create({
        data: {
          labelId: inv.labelId,
          userId: user.id,
          role: inv.memberRole ?? 'viewer',
          invitedById: inv.invitedById,
        },
      });
      await tx.userRole.upsert({
        where: { userId_role: { userId: user.id, role: 'label_member' } },
        create: { userId: user.id, role: 'label_member', grantedById: inv.invitedById },
        update: {},
      });
      return tx.labelInvitation.update({
        where: { id: inv.id },
        data: { status: 'accepted', respondedAt: new Date(), acceptedByUserId: user.id },
        include: { label: { select: { name: true } } },
      });
    });
    await this.log(user, req, 'studio.invitation.accept', 'label_invitation', inv.id, {
      labelId: inv.labelId,
      type: inv.type,
    });
    return this.toMine(updated);
  }

  private async onlyOwnedArtist(tx: Prisma.TransactionClient, userId: string): Promise<string> {
    const own = await tx.artistMember.findMany({
      where: { userId, role: 'owner' },
      select: { artistId: true },
      take: 2,
    });
    if (own.length !== 1)
      throw Errors.badRequest(
        'ARTIST_REQUIRED',
        own.length
          ? 'Qaysi artist nomidan qabul qilishni tanlang'
          : 'Avval artist profilini yarating',
      );
    return own[0].artistId;
  }

  /** Artist leybldan chiqadi (bog'lanish yopiladi, kabinet saqlanadi). */
  async leaveLabel(
    user: AuthUser,
    artistId: string,
    labelId: string,
    req: FastifyRequest,
  ): Promise<void> {
    const owner = await this.prisma.artistMember.findFirst({
      where: { artistId, userId: user.id, role: 'owner' },
    });
    if (!owner) throw Errors.notFound('Artist topilmadi');
    const link = await this.prisma.labelArtist.findFirst({
      where: { labelId, artistId, status: 'active' },
    });
    if (!link) throw Errors.notFound("Bog'lanish topilmadi");
    await this.prisma.labelArtist.update({
      where: { id: link.id },
      data: { status: 'ended', endedAt: new Date(), endedReason: 'artist_left' },
    });
    await this.log(user, req, 'studio.artist.label.leave', 'label_artist', link.id, {
      labelId,
      artistId,
    });
  }
}
