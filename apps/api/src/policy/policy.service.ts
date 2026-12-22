import { Injectable } from '@nestjs/common';
import type { LabelMemberRole } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import { isStaff, type AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';

export type ArtistAction = 'view' | 'edit_profile' | 'upload' | 'view_stats' | 'view_revenue' | 'manage_members';
export type ContentAction = 'view' | 'edit' | 'delete' | 'view_stats' | 'view_revenue';

const LABEL_RANK: Record<LabelMemberRole, number> = { viewer: 1, manager: 2, owner: 3 };

/** Leybl a'zosining roli qaysi amallarga yetadi. */
const LABEL_ROLE_FOR_ARTIST_ACTION: Record<ArtistAction, LabelMemberRole> = {
  view: 'viewer',
  view_stats: 'viewer',
  view_revenue: 'viewer',
  edit_profile: 'manager',
  upload: 'manager',
  manage_members: 'owner',
};
const LABEL_ROLE_FOR_CONTENT_ACTION: Record<ContentAction, LabelMemberRole> = {
  view: 'viewer',
  view_stats: 'viewer',
  view_revenue: 'viewer',
  edit: 'manager',
  delete: 'manager',
};

/**
 * Markazlashgan resurs avtorizatsiyasi (RBAC + egalik). Har bir studio/admin endpoint shu servis orqali tekshiradi.
 *
 * Qoidalar:
 * - admin/super_admin — hammasi (moderator — faqat ko'rish).
 * - Artist a'zosi (artist_members): owner — hammasi; manager — a'zolarni boshqarishdan boshqa hammasi.
 *   Artist faol leyblga bog'langan bo'lsa, o'zi yuklash/profil/daromad — label_artists bayroqlariga bog'liq.
 * - Leybl a'zosi (label_members): faqat leybl bilan FAOL bog'langan artistlar va leybl egalik qiladigan kontent;
 *   owner > manager > viewer (viewer faqat ko'radi).
 * - Ruxsat bo'lmasa 404 qaytariladi (resurs mavjudligi oshkor qilinmaydi — IDOR'ga qarshi).
 */
@Injectable()
export class PolicyService {
  constructor(private readonly prisma: PrismaService) {}

  private isAdmin(user: AuthUser) {
    return user.roles.includes('admin') || user.roles.includes('super_admin');
  }

  async canArtist(user: AuthUser, artistId: string, action: ArtistAction): Promise<boolean> {
    if (this.isAdmin(user)) return true;
    if (isStaff(user.roles) && (action === 'view' || action === 'view_stats')) return true;

    const [member, links] = await Promise.all([
      this.prisma.artistMember.findUnique({ where: { artistId_userId: { artistId, userId: user.id } } }),
      this.prisma.labelArtist.findMany({ where: { artistId, status: 'active' }, select: { labelId: true, canUpload: true, canEditProfile: true, canViewRevenue: true } }),
    ]);

    if (member) {
      if (action === 'manage_members') return member.role === 'owner';
      if (action === 'view' || action === 'view_stats') return true;
      if (!links.length) return true; // mustaqil artist — to'liq huquq
      // Leyblga bog'langan: kamida bitta faol bog'lanishda ruxsat bo'lsa.
      if (action === 'upload') return links.some((l) => l.canUpload);
      if (action === 'edit_profile') return links.some((l) => l.canEditProfile);
      if (action === 'view_revenue') return links.some((l) => l.canViewRevenue);
    }

    if (links.length) {
      const memberships = await this.prisma.labelMember.findMany({
        where: { userId: user.id, labelId: { in: links.map((l) => l.labelId) } },
        select: { role: true },
      });
      const need = LABEL_RANK[LABEL_ROLE_FOR_ARTIST_ACTION[action]];
      if (memberships.some((m) => LABEL_RANK[m.role] >= need)) return true;
    }
    return false;
  }

  async assertArtist(user: AuthUser, artistId: string, action: ArtistAction): Promise<void> {
    if (!(await this.canArtist(user, artistId, action))) throw Errors.notFound('Artist topilmadi');
  }

  async labelRole(user: AuthUser, labelId: string): Promise<LabelMemberRole | null> {
    const m = await this.prisma.labelMember.findUnique({ where: { labelId_userId: { labelId, userId: user.id } }, select: { role: true } });
    return m?.role ?? null;
  }

  async canLabel(user: AuthUser, labelId: string, minRole: LabelMemberRole): Promise<boolean> {
    if (this.isAdmin(user)) return true;
    if (isStaff(user.roles) && minRole === 'viewer') return true;
    const role = await this.labelRole(user, labelId);
    return role !== null && LABEL_RANK[role] >= LABEL_RANK[minRole];
  }

  async assertLabel(user: AuthUser, labelId: string, minRole: LabelMemberRole): Promise<void> {
    if (!(await this.canLabel(user, labelId, minRole))) throw Errors.notFound('Leybl topilmadi');
  }

  /** Trek/albom/video bo'yicha amal: huquq egasi (leybl yoki artist) va trekdagi asosiy artistlar orqali. */
  async canContent(user: AuthUser, kind: 'track' | 'album' | 'video', id: string, action: ContentAction): Promise<boolean> {
    if (this.isAdmin(user)) return true;
    if (isStaff(user.roles) && (action === 'view' || action === 'view_stats')) return true;

    const owner = await this.loadOwner(kind, id);
    if (!owner) return false;

    if (owner.rightsHolderType === 'label' && owner.ownerLabelId) {
      if (await this.canLabel(user, owner.ownerLabelId, LABEL_ROLE_FOR_CONTENT_ACTION[action])) return true;
      // Leybl kontentida artist faqat ko'radi/statistika; tahrir — leybl bergan canUpload bayrog'i bilan; daromad — canViewRevenue.
      for (const artistId of owner.primaryArtistIds) {
        const member = await this.prisma.artistMember.findUnique({ where: { artistId_userId: { artistId, userId: user.id } } });
        if (!member) continue;
        if (action === 'view' || action === 'view_stats') return true;
        const link = await this.prisma.labelArtist.findFirst({ where: { artistId, labelId: owner.ownerLabelId, status: 'active' } });
        if (!link) continue;
        if ((action === 'edit' || action === 'delete') && link.canUpload) return true;
        if (action === 'view_revenue' && link.canViewRevenue) return true;
      }
      return false;
    }

    if (owner.ownerArtistId) {
      const map: Record<ContentAction, ArtistAction> = {
        view: 'view',
        view_stats: 'view_stats',
        view_revenue: 'view_revenue',
        edit: 'upload',
        delete: 'upload',
      };
      return this.canArtist(user, owner.ownerArtistId, map[action]);
    }
    return false;
  }

  async assertContent(user: AuthUser, kind: 'track' | 'album' | 'video', id: string, action: ContentAction): Promise<void> {
    if (!(await this.canContent(user, kind, id, action))) throw Errors.notFound();
  }

  private async loadOwner(kind: 'track' | 'album' | 'video', id: string) {
    const select = { rightsHolderType: true, ownerArtistId: true, ownerLabelId: true } as const;
    if (kind === 'track') {
      const t = await this.prisma.track.findFirst({
        where: { id, deletedAt: null },
        select: { ...select, artists: { where: { role: 'primary' }, select: { artistId: true } } },
      });
      return t && { ...t, primaryArtistIds: t.artists.map((a) => a.artistId) };
    }
    if (kind === 'album') {
      const a = await this.prisma.album.findFirst({
        where: { id, deletedAt: null },
        select: { ...select, artists: { where: { role: 'primary' }, select: { artistId: true } } },
      });
      return a && { ...a, primaryArtistIds: a.artists.map((x) => x.artistId) };
    }
    const v = await this.prisma.video.findFirst({
      where: { id, deletedAt: null },
      select: { ...select, artists: { where: { role: 'primary' }, select: { artistId: true } } },
    });
    return v && { ...v, primaryArtistIds: v.artists.map((x) => x.artistId) };
  }
}
