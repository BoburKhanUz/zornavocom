import { Injectable } from '@nestjs/common';
import type { LabelMemberRole } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionService } from '../rbac/permission.service';

export type ArtistAction =
  'view' | 'edit_profile' | 'upload' | 'view_stats' | 'view_revenue' | 'manage_members';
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
 * - Xodimlar (staff) — admin ruxsatlari bo'yicha: catalog.read → ko'rish/statistika, catalog.write → tahrir,
 *   billing.read yoki royalty.calculate → daromad; grantsAll (super admin) — hammasi.
 * - Artist a'zosi (artist_members): owner — hammasi; manager — a'zolarni boshqarishdan boshqa hammasi.
 *   Artist bir vaqtda bir nechta leyblda bo'lishi mumkin. Huquq egasi reliz/trek darajasida (artist yoki aniq
 *   leybl). Artist nomidagi relizlar — artistniki (leybl cheklamaydi). Leybl relizida artistning tahrir/daromad
 *   huquqi faqat O'SHA leybl bilan bog'lanish bayroqlaridan (canUpload, canViewRevenue). Profil tahriri — har
 *   bir faol bog'lanish canEditProfile=true bo'lsa.
 * - Leybl a'zosi (label_members): faqat leybl bilan FAOL bog'langan artistlar (ko'rish/profil/yuklash) va leybl
 *   egalik qiladigan kontent; owner > manager > viewer (viewer faqat ko'radi). Artist relizlari daromadi — yo'q.
 * - Ruxsat bo'lmasa 404 qaytariladi (resurs mavjudligi oshkor qilinmaydi — IDOR'ga qarshi).
 */
@Injectable()
export class PolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
  ) {}

  /**
   * Xodim ruxsati amalni qoplaydimi (xodim bo'lmasa yoki 2FA yoqilgan-u sessiya tasdiqlanmagan bo'lsa — false).
   * `manage_members` (artist egasi) va `label_owner` — pul (rekvizit, chiqarib olish, daromad bo'linishi), shartnoma
   * imzosi va a'zolik amallari: katalog ruxsati (`catalog.write`) ularni bermaydi, faqat super admin (grantsAll).
   */
  private async staffAllows(
    user: AuthUser,
    action: ArtistAction | ContentAction | 'label_view' | 'label_manage' | 'label_owner',
  ): Promise<boolean> {
    if (user.mfaEnabled && !user.mfa) return false;
    const p = await this.permissions.forUser(user);
    if (p.all) return true;
    switch (action) {
      case 'manage_members':
      case 'label_owner':
        return false;
      case 'view':
      case 'view_stats':
      case 'label_view':
        return p.codes.has('catalog.read');
      case 'view_revenue':
        return (
          p.codes.has('billing.read') ||
          p.codes.has('royalty.read') ||
          p.codes.has('royalty.calculate')
        );
      default:
        return p.codes.has('catalog.write');
    }
  }

  async canArtist(user: AuthUser, artistId: string, action: ArtistAction): Promise<boolean> {
    if (await this.staffAllows(user, action)) return true;

    const member = await this.prisma.artistMember.findUnique({
      where: { artistId_userId: { artistId, userId: user.id } },
    });
    if (member) {
      if (action === 'manage_members') return member.role === 'owner';
      if (action === 'edit_profile') {
        // Profil bitta — har qaysi faol leybl shartnomasi profilni tahrirlashni cheklashi mumkin.
        const restricted = await this.prisma.labelArtist.count({
          where: { artistId, status: 'active', canEditProfile: false },
        });
        return restricted === 0;
      }
      // Artist nomidagi (artist egalik qiladigan) relizlar va daromad — leybl bog'lanishlari cheklamaydi.
      // Leyblga tegishli relizlar uchun ruxsat canContent/canActForLabel'da O'SHA leybl bog'lanishidan olinadi.
      return true;
    }

    // Leybl a'zosi: artist bilan FAOL bog'langan leyblda. Artist egalik qiladigan relizlar daromadi artistniki —
    // leybl faqat o'z relizlari daromadini ko'radi (canContent / canLabel orqali).
    if (action === 'view_revenue') return false;
    const memberships = await this.prisma.labelMember.findMany({
      where: { userId: user.id, label: { artists: { some: { artistId, status: 'active' } } } },
      select: { role: true },
    });
    const need = LABEL_RANK[LABEL_ROLE_FOR_ARTIST_ACTION[action]];
    return memberships.some((m) => LABEL_RANK[m.role] >= need);
  }

  /**
   * Artist uchun aynan shu leybl nomidan reliz yaratish/tahrirlash mumkinmi (artist bir nechta leyblda bo'lishi mumkin).
   * Leybl a'zosi: shu leyblda manager+ va artist bilan faol bog'lanish. Artist a'zosi: shu (label, artist)
   * bog'lanishida canUpload.
   */
  async canActForLabel(user: AuthUser, artistId: string, labelId: string): Promise<boolean> {
    if (await this.staffAllows(user, 'upload')) return true;
    const link = await this.prisma.labelArtist.findFirst({
      where: { labelId, artistId, status: 'active' },
      select: { canUpload: true },
    });
    if (!link) return false;
    if (await this.canLabel(user, labelId, 'manager')) return true;
    const member = await this.prisma.artistMember.findUnique({
      where: { artistId_userId: { artistId, userId: user.id } },
    });
    return Boolean(member) && link.canUpload;
  }

  async assertArtist(user: AuthUser, artistId: string, action: ArtistAction): Promise<void> {
    if (!(await this.canArtist(user, artistId, action))) throw Errors.notFound('Artist topilmadi');
  }

  async labelRole(user: AuthUser, labelId: string): Promise<LabelMemberRole | null> {
    const m = await this.prisma.labelMember.findUnique({
      where: { labelId_userId: { labelId, userId: user.id } },
      select: { role: true },
    });
    return m?.role ?? null;
  }

  async canLabel(user: AuthUser, labelId: string, minRole: LabelMemberRole): Promise<boolean> {
    if (
      await this.staffAllows(
        user,
        minRole === 'viewer' ? 'label_view' : minRole === 'owner' ? 'label_owner' : 'label_manage',
      )
    )
      return true;
    const role = await this.labelRole(user, labelId);
    return role !== null && LABEL_RANK[role] >= LABEL_RANK[minRole];
  }

  async assertLabel(user: AuthUser, labelId: string, minRole: LabelMemberRole): Promise<void> {
    if (!(await this.canLabel(user, labelId, minRole))) throw Errors.notFound('Leybl topilmadi');
  }

  /** Trek/albom/video bo'yicha amal: huquq egasi (leybl yoki artist) va trekdagi asosiy artistlar orqali. */
  async canContent(
    user: AuthUser,
    kind: 'track' | 'album' | 'video',
    id: string,
    action: ContentAction,
  ): Promise<boolean> {
    if (await this.staffAllows(user, action)) return true;

    const owner = await this.loadOwner(kind, id);
    if (!owner) return false;

    if (owner.rightsHolderType === 'label' && owner.ownerLabelId) {
      if (await this.canLabel(user, owner.ownerLabelId, LABEL_ROLE_FOR_CONTENT_ACTION[action]))
        return true;
      // Leybl kontentida artist faqat ko'radi/statistika; tahrir — leybl bergan canUpload bayrog'i bilan; daromad — canViewRevenue.
      for (const artistId of owner.primaryArtistIds) {
        const member = await this.prisma.artistMember.findUnique({
          where: { artistId_userId: { artistId, userId: user.id } },
        });
        if (!member) continue;
        if (action === 'view' || action === 'view_stats') return true;
        const link = await this.prisma.labelArtist.findFirst({
          where: { artistId, labelId: owner.ownerLabelId, status: 'active' },
        });
        if (!link) continue;
        if ((action === 'edit' || action === 'delete') && link.canUpload) return true;
        if (action === 'view_revenue' && link.canViewRevenue) return true;
      }
      return false;
    }

    if (owner.ownerArtistId) {
      // Artist nomidagi (mustaqil) kontent — faqat artist a'zolari (va yuqoridagi xodimlar). Leybl a'zolari
      // artist bilan bog'langan bo'lsa ham mustaqil relizlarni ko'rmaydi/tahrirlamaydi: leybl faqat o'z relizlarini ko'radi.
      const member = await this.prisma.artistMember.findUnique({
        where: { artistId_userId: { artistId: owner.ownerArtistId, userId: user.id } },
      });
      if (!member) return false;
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

  /**
   * Kontent daromadini kimga yo'naltirishni (daromad bo'linishi) o'zgartirish: faqat huquq egasining egasi —
   * leybl kontenti uchun leybl `owner`, artist kontenti uchun artist `owner` (super admin ham). Leybl menejeri yoki
   * leybldan `canUpload` olgan artist kontentni tahrirlay oladi, lekin daromadni o'ziga burib ololmaydi.
   */
  async canControlRevenue(
    user: AuthUser,
    kind: 'track' | 'album' | 'video',
    id: string,
  ): Promise<boolean> {
    if (await this.staffAllows(user, 'manage_members')) return true;
    const owner = await this.loadOwner(kind, id);
    if (!owner) return false;
    if (owner.rightsHolderType === 'label' && owner.ownerLabelId)
      return this.canLabel(user, owner.ownerLabelId, 'owner');
    if (owner.ownerArtistId) return this.canArtist(user, owner.ownerArtistId, 'manage_members');
    return false;
  }

  async assertContent(
    user: AuthUser,
    kind: 'track' | 'album' | 'video',
    id: string,
    action: ContentAction,
  ): Promise<void> {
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
