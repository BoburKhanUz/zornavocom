import { FieldEncryptionService } from '../../common/security/field-encryption.service';
import { payoutAccountCreateData, type Holder } from '../../studio/revenue/studio-revenue.service';
import { Injectable } from '@nestjs/common';
import { Prisma, type ApplicationStatus } from '@prisma/client';
import {
  LOCALES,
  OPEN_PAYOUT_REQUEST_STATUSES,
  type ArtistAccountLinkResult,
  type ArtistAccountUnlinkInput,
  type applicationDecisionSchema,
  type claimDecisionSchema,
  type contractTemplateCreateSchema,
  type contractVersionDraftSchema,
  type labelArtistLinkSchema,
  type LabelPatch,
  type Locale,
} from '@zornavo/shared';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { AuthService } from '../../auth/auth.service';
import { OtpService } from '../../auth/otp.service';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { maskPhone } from '../../common/security/mask.util';
import { LegalPublishPolicy } from '../../legal/legal-publish.policy';
import { pickVersions } from '../../legal/legal-versions';
import { PartnerApplicationCrypto } from '../../partners/partner-application.crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../rbac/permission.service';
import { iso, slugify } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';
import { holderLockKey, PAYOUT_EXPORT_LOCK } from '../royalties/payout-requests.service';
import { normalizeApplicationSummary } from './application-summary';
import { PrivateFilesService } from '../common/private-files.service';

const OPEN_APP: ApplicationStatus[] = ['submitted', 'in_review'];
const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
/** STIR faqat yashirilgan ko'rinishda chiqadi: 305***56. */
const maskInn = (v: string | null) => (v ? `${v.slice(0, 3)}***${v.slice(-2)}` : '');
const HTML_TAG = /<\s*\/?\s*[a-z!?][^>]*>/i;

/**
 * Hamkorlar: artist/leybl arizalari (shaxsiy ma'lumot faqat `partners.manage` + step-up bilan ochiladi va auditga yoziladi),
 * sahifa egaligi da'volari, leybl ↔ artist bog'lanishlari, shartnoma shablonlari (qoralama → chop etilgan, o'zgarmas),
 * imzolar va platforma tomonidan qarshi imzo (countersign).
 */
@Injectable()
export class PartnersAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: PartnerApplicationCrypto,
    private readonly audit: AuditService,
    private readonly files: PrivateFilesService,
    private readonly jobs: JobQueueService,
    private readonly permissions: PermissionService,
    private readonly legal: LegalPublishPolicy,
    private readonly enc: FieldEncryptionService,
    private readonly otp: OtpService,
    private readonly auth: AuthService,
  ) {}

  // ------------------------------------------------------------------ arizalar

  async applications(q: { limit: number; offset: number; status?: string }) {
    const rows = await this.prisma.partnerApplication.findMany({
      where: { status: q.status === 'open' ? { in: OPEN_APP } : { not: 'draft' } },
      orderBy: { submittedAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      include: { user: { select: { displayName: true, phone: true } } },
    });
    return rows.map((a) => {
      const s = normalizeApplicationSummary(a.summary);
      return {
        id: a.id,
        kind: a.kind,
        name: s.name ?? '—',
        applicant: a.user?.displayName ?? '—',
        phone: maskPhone(a.user?.phone),
        documents: a.documentAssetIds.length,
        submittedAt: (a.submittedAt ?? a.createdAt).toISOString(),
        status: OPEN_APP.includes(a.status) ? ('pending' as const) : a.status,
        genres: s.genres,
        links: s.links,
        city: s.city,
        decisionNote: a.decisionNote,
      };
    });
  }

  /** Shaxsiy ma'lumotlarni ochish: faqat ruxsat + step-up, har safar audit (qiymatlarsiz). */
  async decrypt(id: string, user: AuthUser, meta: { ip: string | null; userAgent: string | null }) {
    const a = await this.prisma.partnerApplication.findUnique({ where: { id } });
    if (!a) throw Errors.notFound('Ariza topilmadi');
    const payload = this.crypto.open(a.id, a.payloadEnc);
    await this.audit.log({
      actorUserId: user.id,
      action: 'partner.application.decrypt',
      entityType: 'partner_application',
      entityId: id,
      meta: { fields: Object.keys(payload) },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    // Hujjat fayllari haqida faqat meta (nom, tur, hajm) — fayl o'zi alohida, auditlanadigan imzolangan havola orqali.
    const assets = a.documentAssetIds.length
      ? await this.prisma.mediaAsset.findMany({
          where: { id: { in: a.documentAssetIds }, deletedAt: null },
          select: { id: true, originalFilename: true, mimeType: true, sizeBytes: true },
        })
      : [];
    const byId = new Map(assets.map((x) => [x.id, x]));
    const files = a.documentAssetIds.flatMap((docId) => {
      const x = byId.get(docId);
      return x
        ? [
            {
              id: x.id,
              filename: x.originalFilename,
              mimeType: x.mimeType,
              sizeBytes: x.sizeBytes === null ? null : Number(x.sizeBytes),
            },
          ]
        : [];
    });
    return { id, kind: a.kind, payload, documents: a.documentAssetIds, files };
  }

  async documentUrl(id: string, assetId: string, user: AuthUser) {
    const a = await this.prisma.partnerApplication.findUnique({
      where: { id },
      select: { documentAssetIds: true },
    });
    if (!a || !a.documentAssetIds.includes(assetId)) throw Errors.notFound('Hujjat topilmadi');
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: assetId, deletedAt: null },
      select: { storageKey: true, originalFilename: true, mimeType: true },
    });
    if (!asset) throw Errors.notFound('Hujjat topilmadi');
    await this.audit.log({
      actorUserId: user.id,
      action: 'partner.application.document',
      entityType: 'partner_application',
      entityId: id,
      meta: { assetId },
    });
    return this.files.downloadUrl(asset.storageKey, asset.originalFilename, 60, asset.mimeType);
  }

  /** Tasdiq: artist (yoki leybl) yaratiladi/bog'lanadi, ariza egasi owner bo'ladi va tegishli rol oladi. */
  async decideApplication(
    id: string,
    body: z.infer<typeof applicationDecisionSchema>,
    user: AuthUser,
  ) {
    const a = await this.prisma.partnerApplication.findUnique({ where: { id } });
    if (!a) throw Errors.notFound('Ariza topilmadi');
    if (!OPEN_APP.includes(a.status))
      throw Errors.conflict('APPLICATION_NOT_OPEN', "Ariza ko'rib chiqishda emas");
    if (a.userId === user.id)
      throw Errors.forbidden("O'z arizangizni ko'rib chiqa olmaysiz", 'FOUR_EYES_SELF');
    if (body.decision !== 'approve' && !body.note)
      throw Errors.badRequest('REASON_REQUIRED', 'Sabab kerak');
    const summary = normalizeApplicationSummary(a.summary);
    const now = new Date();
    let payoutAccount: { id: string; mask: string } | null = null;
    const out = await this.prisma.$transaction(async (tx) => {
      let artistId = a.artistId;
      let labelId = a.labelId;
      if (body.decision === 'approve') {
        if (!a.userId) throw Errors.conflict('APPLICANT_DELETED', "Ariza egasi o'chirilgan");
        const name = summary.name ?? 'Yangi hamkor';
        if (a.kind === 'artist') {
          if (!artistId) {
            const artist = await tx.artist.create({
              data: {
                name,
                slug: `${slugify(name)}-${now.getTime().toString(36)}`,
                city: summary.city,
                verifiedAt: now,
                status: 'active',
              },
            });
            artistId = artist.id;
          } else
            await tx.artist.update({
              where: { id: artistId },
              data: { verifiedAt: now, status: 'active', isClaimable: false },
            });
          await tx.artistMember.upsert({
            where: { artistId_userId: { artistId, userId: a.userId } },
            create: { artistId, userId: a.userId, role: 'owner' },
            update: { role: 'owner' },
          });
          await tx.userRole.upsert({
            where: { userId_role: { userId: a.userId, role: 'artist' } },
            create: { userId: a.userId, role: 'artist' },
            update: {},
          });
        } else {
          const payload = this.crypto.open(a.id, a.payloadEnc);
          if (!labelId) {
            const label = await tx.label.create({
              data: {
                name,
                slug: `${slugify(name)}-${now.getTime().toString(36)}`,
                status: 'active',
                verifiedAt: now,
                legalName: payload.kind === 'label' ? payload.legalName : null,
                taxId: payload.kind === 'label' ? payload.stir : null,
              },
            });
            labelId = label.id;
          } else
            await tx.label.update({
              where: { id: labelId },
              data: { status: 'active', verifiedAt: now },
            });
          const existing = await tx.labelMember.findFirst({ where: { labelId, userId: a.userId } });
          if (!existing)
            await tx.labelMember.create({
              data: { labelId, userId: a.userId, role: 'owner', invitedById: user.id },
            });
          await tx.userRole.upsert({
            where: { userId_role: { userId: a.userId, role: 'label_member' } },
            create: { userId: a.userId, role: 'label_member' },
            update: {},
          });
        }
      }
      // I-4: arizadagi bank rekvizitlari — qayta kiritmasdan `pending_verification` to'lov rekvizitiga (studio bilan
      // bir xil shifrlash). Egasida amaldagi rekvizit bo'lsa tegilmaydi.
      if (body.decision === 'approve')
        payoutAccount = await this.accountFromApplication(
          tx,
          a.id,
          a.payloadEnc,
          a.userId,
          artistId,
          labelId,
          a.kind,
        );
      const status: ApplicationStatus =
        body.decision === 'approve'
          ? 'approved'
          : body.decision === 'reject'
            ? 'rejected'
            : 'needs_changes';
      const res = await tx.partnerApplication.updateMany({
        where: { id, status: { in: OPEN_APP } },
        data: {
          status,
          reviewedById: user.id,
          reviewedAt: now,
          decisionNote: body.note ?? null,
          artistId,
          labelId,
        },
      });
      if (res.count !== 1)
        throw Errors.conflict('APPLICATION_NOT_OPEN', "Ariza ko'rib chiqishda emas");
      // Studiya arizasi bilan yaratilgan moderatsiya elementi ham yopiladi (avval abadiy `pending` qolib,
      // admin "Moderatsiya" hisoblagichini oshirib turardi).
      await tx.moderationItem.updateMany({
        where: {
          targetType: 'partner_application',
          targetId: id,
          status: { in: ['pending', 'in_review', 'escalated'] },
        },
        data: {
          status:
            body.decision === 'approve'
              ? 'approved'
              : body.decision === 'reject'
                ? 'rejected'
                : 'changes_requested',
          resolvedAt: body.decision === 'approve' || body.decision === 'reject' ? now : null,
          assignedToId: user.id,
        },
      });
      return { status, artistId, labelId };
    });
    await this.audit.log({
      actorUserId: user.id,
      action: `partner.application.${body.decision}`,
      entityType: 'partner_application',
      entityId: id,
      meta: { artistId: out.artistId, labelId: out.labelId, ...accountMeta(payoutAccount) },
    });
    await this.jobs.notify({
      kind: 'partner.application_decided',
      applicationId: id,
      userId: a.userId,
      approved: body.decision === 'approve',
    });
    if (body.decision === 'approve' && out.artistId)
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'artist',
        entityIds: [out.artistId],
        reason: 'partner',
      });
    return { id, ...out };
  }

  private async accountFromApplication(
    tx: Prisma.TransactionClient,
    applicationId: string,
    payloadEnc: string | null,
    userId: string | null,
    artistId: string | null,
    labelId: string | null,
    kind: string,
  ): Promise<{ id: string; mask: string } | null> {
    if (!payloadEnc) return null;
    const holder: Holder | null =
      kind === 'artist' && artistId
        ? { type: 'artist', id: artistId }
        : kind === 'label' && labelId
          ? { type: 'label', id: labelId }
          : null;
    if (!holder) return null;
    const p = this.crypto.open(applicationId, payloadEnc);
    const bank =
      p.kind === 'artist'
        ? p.bank && p.bank.account
          ? {
              holderName: p.bank.holderName,
              bankName: p.bank.bankName,
              account: p.bank.account,
              mfo: p.bank.mfo || null,
              inn: p.bank.inn || null,
            }
          : null
        : p.bankAccount
          ? {
              holderName: p.legalName,
              bankName: null,
              account: p.bankAccount,
              mfo: p.bankMfo ?? null,
              inn: p.stir,
            }
          : null;
    if (!bank) return null;
    const where =
      holder.type === 'artist'
        ? { holderType: 'artist' as const, artistId: holder.id }
        : { holderType: 'label' as const, labelId: holder.id };
    if (await tx.payoutAccount.count({ where: { ...where, isDefault: true, deletedAt: null } }))
      return null;
    const row = await tx.payoutAccount.create({
      data: payoutAccountCreateData(this.enc, holder, bank, userId),
    });
    return { id: row.id, mask: row.displayMask };
  }

  // ------------------------------------------------------------------ da'volar

  async claims(q: { limit: number; offset: number }) {
    const rows = await this.prisma.artistProfileClaim.findMany({
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      include: {
        artist: { select: { name: true, slug: true } },
        user: { select: { displayName: true } },
      },
    });
    return rows.map((c) => ({
      id: c.id,
      artistId: c.artistId,
      artistPage: c.artist.name,
      claimant: c.user.displayName,
      evidence:
        c.message ?? (c.documentAssetIds.length ? `${c.documentAssetIds.length} hujjat` : ''),
      documents: c.documentAssetIds.length,
      submittedAt: c.createdAt.toISOString(),
      status: c.status === 'cancelled' ? ('rejected' as const) : c.status,
    }));
  }

  async decideClaim(id: string, body: z.infer<typeof claimDecisionSchema>, user: AuthUser) {
    const c = await this.prisma.artistProfileClaim.findUnique({ where: { id } });
    if (!c) throw Errors.notFound("Da'vo topilmadi");
    if (c.status !== 'pending')
      throw Errors.conflict('CLAIM_NOT_PENDING', "Da'vo allaqachon ko'rib chiqilgan");
    if (c.userId === user.id)
      throw Errors.forbidden("O'z da'voingizni ko'rib chiqa olmaysiz", 'FOUR_EYES_SELF');
    if (body.decision === 'reject' && !body.note)
      throw Errors.badRequest('REASON_REQUIRED', 'Sabab kerak');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.artistProfileClaim.updateMany({
        where: { id, status: 'pending' },
        data: {
          status: body.decision === 'approve' ? 'approved' : 'rejected',
          reviewedById: user.id,
          reviewedAt: now,
          decisionNote: body.note ?? null,
        },
      });
      if (res.count !== 1)
        throw Errors.conflict('CLAIM_NOT_PENDING', "Da'vo allaqachon ko'rib chiqilgan");
      if (body.decision === 'approve') {
        await tx.artist.update({
          where: { id: c.artistId },
          data: { isClaimable: false, verifiedAt: now },
        });
        await this.makeOwner(tx, c.artistId, c.userId);
        await tx.artistProfileClaim.updateMany({
          where: { artistId: c.artistId, status: 'pending', id: { not: id } },
          data: {
            status: 'rejected',
            reviewedById: user.id,
            reviewedAt: now,
            decisionNote: "Boshqa da'vo tasdiqlandi",
          },
        });
      }
    });
    await this.audit.log({
      actorUserId: user.id,
      action: `partner.claim.${body.decision}`,
      entityType: 'artist_claim',
      entityId: id,
      meta: { artistId: c.artistId, userId: c.userId },
    });
    return { id, status: body.decision === 'approve' ? 'approved' : 'rejected' };
  }

  private async makeOwner(tx: Prisma.TransactionClient, artistId: string, userId: string) {
    await tx.artistMember.upsert({
      where: { artistId_userId: { artistId, userId } },
      create: { artistId, userId, role: 'owner' },
      update: { role: 'owner' },
    });
    await tx.userRole.upsert({
      where: { userId_role: { userId, role: 'artist' } },
      create: { userId, role: 'artist' },
      update: {},
    });
  }

  // ------------------------------------------------------------------ artistni akkauntga biriktirish

  /** Egasi yo'q sahifa. Bor bo'lsa almashtirilmaydi: daromad ham o'sha akkauntga ko'rinadi. */
  private async ownerless(artistId: string) {
    const a = await this.prisma.artist.findFirst({
      where: { id: artistId, deletedAt: null },
      select: { name: true, _count: { select: { members: { where: { role: 'owner' } } } } },
    });
    if (!a) throw Errors.notFound('Artist topilmadi');
    if (a._count.members)
      throw Errors.conflict('ARTIST_HAS_OWNER', 'Sahifa boshqa akkauntga biriktirilgan');
    return a;
  }

  /** 1-qadam: artistning telefoniga kod (Telegram botga ulangan bo'lsa o'sha yerga, aks holda SMS). */
  async sendAccountCode(artistId: string, phone: string, user: AuthUser) {
    const a = await this.ownerless(artistId);
    // Xodimning IP/qurilmasi berilmaydi: cheklov telefon bo'yicha, xabarda ham xodim qurilmasi ko'rinmaydi.
    const res = await this.otp.request(
      phone,
      'artist_link',
      { ip: null, userAgent: null, deviceInstallId: null },
      { userId: user.id, artistName: a.name },
    );
    await this.audit.log({
      actorUserId: user.id,
      action: 'partner.artist.account.code',
      entityType: 'artist',
      entityId: artistId,
      meta: { phone: maskPhone(phone) },
    });
    return res;
  }

  /** 2-qadam: kod to'g'ri bo'lsa sahifa shu raqam akkauntiniki (akkaunt bo'lmasa ochiladi). */
  async linkAccount(
    artistId: string,
    body: { phone: string; code: string },
    user: AuthUser,
  ): Promise<ArtistAccountLinkResult> {
    const { name } = await this.ownerless(artistId);
    await this.otp.verify(body.phone, 'artist_link', body.code, { userId: user.id });
    const { userId, isNew } = await this.auth.accountForVerifiedPhone(
      body.phone,
      name.slice(0, 80),
    );
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Avval artist qatori yangilanadi (qulflanadi), keyin egasi tekshiriladi: parallel so'rovlar ikki ega yaratmaydi.
      const a = await tx.artist.update({ where: { id: artistId }, data: { isClaimable: false } });
      if (await tx.artistMember.count({ where: { artistId, role: 'owner' } }))
        throw Errors.conflict('ARTIST_HAS_OWNER', 'Sahifa boshqa akkauntga biriktirilgan');
      if (!a.isAi && !a.verifiedAt)
        await tx.artist.update({ where: { id: artistId }, data: { verifiedAt: now } });
      await this.makeOwner(tx, artistId, userId);
      const reviewed = { reviewedById: user.id, reviewedAt: now };
      await tx.artistProfileClaim.updateMany({
        where: { artistId, status: 'pending', userId },
        data: { ...reviewed, status: 'approved' },
      });
      await tx.artistProfileClaim.updateMany({
        where: { artistId, status: 'pending' },
        data: { ...reviewed, status: 'rejected', decisionNote: 'Sahifa boshqa akkauntga berildi' },
      });
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'partner.artist.account.link',
      entityType: 'artist',
      entityId: artistId,
      meta: { userId, phone: maskPhone(body.phone), created: isNew },
    });
    await this.jobs.searchIndex({
      op: 'upsert',
      entityType: 'artist',
      entityIds: [artistId],
      reason: 'admin_edit',
    });
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { displayName: true },
    });
    return {
      account: {
        userId,
        name: u.displayName,
        phone: maskPhone(body.phone) ?? '',
        since: now.toISOString(),
      },
      created: isNew,
    };
  }

  /**
   * Sahifani akkauntdan uzish. Sahifa, qo'shiqlar, statistika, huquqlar, ulushlar va balans artistda qoladi (ledger'ga
   * tegilmaydi). Tugallanmagan to'lov bo'lsa rad etiladi: pul kimga ketayotgani noaniq qolmasin. Eski egasining to'lov
   * rekviziti yopiladi — keyingi ega uni ko'rmaydi va pul eski kartaga ketmaydi.
   */
  async unlinkAccount(artistId: string, body: ArtistAccountUnlinkInput, user: AuthUser) {
    const res = await this.prisma.$transaction(async (tx) => {
      // Qulflar tartibi studio so'rovi (`requestPayout`) va to'lov paketi eksporti bilan bir xil.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${PAYOUT_EXPORT_LOCK}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${holderLockKey('artist', artistId)}))`;
      const [a] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM artists WHERE id = ${artistId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!a) throw Errors.notFound('Artist topilmadi');
      const members = await tx.artistMember.findMany({
        where: { artistId },
        select: { userId: true, role: true },
      });
      const owners = members.filter((m) => m.role === 'owner');
      if (!owners.length)
        throw Errors.conflict('ARTIST_NOT_LINKED', 'Sahifa akkauntga biriktirilmagan');
      if (!owners.some((m) => m.userId === body.userId))
        throw Errors.conflict('ARTIST_OWNER_CHANGED', "Sahifaning egasi o'zgargan");
      const open =
        (await tx.payoutRequest.count({
          where: { artistId, status: { in: [...OPEN_PAYOUT_REQUEST_STATUSES] } },
        })) + (await tx.payout.count({ where: { artistId, status: 'processing' } }));
      if (open)
        throw Errors.conflict(
          'ARTIST_PAYOUT_IN_PROGRESS',
          "Tugallanmagan to'lov bor: avval uni yakunlang",
        );
      const accounts = await tx.payoutAccount.updateMany({
        where: { artistId, deletedAt: null },
        data: { isDefault: false, deletedAt: new Date() },
      });
      await tx.artistMember.deleteMany({ where: { artistId } });
      const userIds = members.map((m) => m.userId);
      // Boshqa artist sahifasi qolmagan odamdan "artist" roli olinadi.
      await tx.userRole.deleteMany({
        where: {
          userId: { in: userIds },
          role: 'artist',
          user: { artistMemberships: { none: {} } },
        },
      });
      return { removed: userIds, payoutAccountsClosed: accounts.count };
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'partner.artist.account.unlink',
      entityType: 'artist',
      entityId: artistId,
      meta: { userId: body.userId, reason: body.reason, ...res },
    });
    return { ok: true as const };
  }

  // ------------------------------------------------------------------ leybllar va bog'lanishlar

  async labels(q: { limit: number; offset: number; q?: string; id?: string }) {
    const rows = await this.prisma.label.findMany({
      where: {
        deletedAt: null,
        ...(q.id ? { id: q.id } : {}),
        ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      include: {
        _count: { select: { artists: { where: { status: 'active' } } } },
        members: {
          where: { role: 'owner' },
          take: 1,
          select: { user: { select: { displayName: true } } },
        },
      },
    });
    return rows.map((l) => ({
      id: l.id,
      name: l.name,
      inn: maskInn(l.taxId),
      artists: l._count.artists,
      owner: l.members[0]?.user.displayName ?? '—',
      status:
        l.status === 'active'
          ? ('active' as const)
          : l.status === 'suspended'
            ? ('suspended' as const)
            : ('pending' as const),
      verified: Boolean(l.verifiedAt),
      createdAt: l.createdAt.toISOString(),
    }));
  }

  async patchLabel(id: string, body: LabelPatch, user: AuthUser) {
    const l = await this.prisma.label.findFirst({ where: { id, deletedAt: null } });
    if (!l) throw Errors.notFound('Leybl topilmadi');
    const data: Prisma.LabelUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.inn !== undefined) data.taxId = body.inn;
    if (body.status) data.status = body.status;
    if (body.verified !== undefined)
      data.verifiedAt = body.verified ? (l.verifiedAt ?? new Date()) : null;
    if (body.autoApprove !== undefined) data.autoApprove = body.autoApprove;
    // Auditda STIR faqat yashirilgan ko'rinishda.
    const before: Record<string, unknown> = {
      name: l.name,
      innMasked: maskInn(l.taxId),
      status: l.status,
      verified: Boolean(l.verifiedAt),
      autoApprove: l.autoApprove,
    };
    const { inn, ...rest } = body;
    const after = { ...rest, ...(inn === undefined ? {} : { innMasked: maskInn(inn) }) };
    await this.prisma.label.update({ where: { id }, data });
    await this.audit.recordChange({
      entityType: 'label',
      entityId: id,
      diff: Object.fromEntries(
        Object.entries(after).map(([k, v]) => [k, { from: before[k] ?? null, to: v }]),
      ),
      actorUserId: user.id,
      source: 'admin',
    });
    return (await this.labels({ limit: 1, offset: 0, id }))[0];
  }

  async labelArtists(labelId?: string) {
    const rows = await this.prisma.labelArtist.findMany({
      where: { ...(labelId ? { labelId } : {}) },
      orderBy: { startedAt: 'desc' },
      take: 500,
      include: { label: { select: { name: true } }, artist: { select: { name: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      labelId: r.labelId,
      label: r.label.name,
      artistId: r.artistId,
      artist: r.artist.name,
      status: r.status,
      canUpload: r.canUpload,
      canEditProfile: r.canEditProfile,
      canViewRevenue: r.canViewRevenue,
      startedAt: r.startedAt.toISOString(),
      endedAt: iso(r.endedAt),
      endedReason: r.endedReason,
    }));
  }

  async link(body: z.infer<typeof labelArtistLinkSchema>, user: AuthUser) {
    const [l, a] = await Promise.all([
      this.prisma.label.findFirst({
        where: { id: body.labelId, deletedAt: null },
        select: { id: true },
      }),
      this.prisma.artist.findFirst({
        where: { id: body.artistId, deletedAt: null },
        select: { id: true },
      }),
    ]);
    if (!l || !a) throw Errors.notFound('Leybl yoki artist topilmadi');
    const existing = await this.prisma.labelArtist.findFirst({
      where: { labelId: body.labelId, artistId: body.artistId, status: 'active' },
    });
    if (existing)
      throw Errors.conflict('ALREADY_LINKED', "Artist bu leyblga allaqachon bog'langan");
    const r = await this.prisma.labelArtist.create({ data: { ...body, status: 'active' } });
    await this.audit.log({
      actorUserId: user.id,
      action: 'partner.label_artist.link',
      entityType: 'label_artist',
      entityId: r.id,
      meta: body,
    });
    return r;
  }

  async unlink(id: string, reason: string, user: AuthUser) {
    const res = await this.prisma.labelArtist.updateMany({
      where: { id, status: 'active' },
      data: { status: 'ended', endedAt: new Date(), endedReason: reason },
    });
    if (!res.count) throw Errors.notFound("Faol bog'lanish topilmadi");
    await this.audit.log({
      actorUserId: user.id,
      action: 'partner.label_artist.unlink',
      entityType: 'label_artist',
      entityId: id,
      meta: { reason },
    });
  }

  // ------------------------------------------------------------------ shartnomalar

  async templates() {
    const rows = await this.prisma.contractTemplate.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          include: {
            texts: true,
            _count: { select: { signatures: { where: { revokedAt: null, supersededAt: null } } } },
          },
        },
      },
    });
    const out = [];
    for (const t of rows) {
      // Kuchdagi versiya (yangi versiya 13²-modda bo'yicha kelajakda kuchga kirishi mumkin — u `upcoming`).
      const { current: published, upcoming } = pickVersions(t.versions);
      const draft = t.versions.find((v) => v.status === 'draft');
      const audience = t.audience === 'artist' ? 'artist' : t.audience === 'label' ? 'label' : null;
      // Kutilayotgan imzolar: auditoriyadagi faol hamkorlar soni − joriy versiyani imzolaganlar
      const population =
        audience === 'artist'
          ? await this.prisma.artist.count({
              where: { deletedAt: null, status: 'active', members: { some: {} } },
            })
          : audience === 'label'
            ? await this.prisma.label.count({ where: { deletedAt: null, status: 'active' } })
            : 0;
      const signed = published?._count.signatures ?? 0;
      const title = (t.titleI18n ?? {}) as Partial<Record<Locale, string>>;
      out.push({
        id: t.id,
        code: t.code,
        audience: t.audience,
        name: title['uz-Latn'] ?? t.code,
        title,
        version: published?.version ?? 0,
        versionId: published?.id ?? null,
        body: published?.texts.find((x) => x.locale === 'uz-Latn')?.body ?? '',
        /** Kuchdagi versiyaning barcha tillardagi matni (admin yangi versiyani shu asosda tahrirlaydi). */
        texts: Object.fromEntries(
          (published?.texts ?? []).map((x) => [x.locale, x.body]),
        ) as Partial<Record<Locale, string>>,
        changes: published?.changelog ?? '',
        publishedAt: published?.publishedAt?.toISOString() ?? '',
        effectiveAt: iso(published?.effectiveAt ?? null),
        upcoming: upcoming
          ? {
              id: upcoming.id,
              version: upcoming.version,
              publishedAt: iso(upcoming.publishedAt),
              effectiveAt: iso(upcoming.effectiveAt),
            }
          : null,
        signatures: signed,
        pending: Math.max(0, population - signed),
        draft: draft
          ? {
              id: draft.id,
              version: draft.version,
              changelog: draft.changelog,
              texts: Object.fromEntries(draft.texts.map((x) => [x.locale, x.body])),
            }
          : null,
        versions: t.versions.map((v) => ({
          id: v.id,
          version: v.version,
          status: v.status,
          publishedAt: iso(v.publishedAt),
          effectiveAt: iso(v.effectiveAt),
          changelog: v.changelog,
          sha256: Object.fromEntries(v.texts.map((x) => [x.locale, x.sha256])),
        })),
      });
    }
    return out;
  }

  async createTemplate(body: z.infer<typeof contractTemplateCreateSchema>, user: AuthUser) {
    try {
      const t = await this.prisma.contractTemplate.create({
        data: {
          code: body.code,
          audience: body.audience,
          titleI18n: body.title,
          requiresSignature: body.requiresSignature,
        },
      });
      await this.audit.log({
        actorUserId: user.id,
        action: 'contract.template.create',
        entityType: 'contract_template',
        entityId: t.id,
        meta: { code: body.code },
      });
      return t;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw Errors.conflict('CODE_TAKEN', 'Bu kod band');
      throw err;
    }
  }

  private checkTexts(texts: Partial<Record<Locale, string>>) {
    for (const [l, v] of Object.entries(texts))
      if (v && HTML_TAG.test(v))
        throw Errors.badRequest('HTML_NOT_ALLOWED', 'HTML teglar qabul qilinmaydi', { locale: l });
  }

  /** Yangi qoralama (yoki mavjud qoralamani yangilash). Chop etilgan versiya hech qachon o'zgarmaydi. */
  async saveDraft(
    templateId: string,
    body: z.infer<typeof contractVersionDraftSchema>,
    user: AuthUser,
  ) {
    this.checkTexts(body.texts);
    const t = await this.prisma.contractTemplate.findUnique({ where: { id: templateId } });
    if (!t) throw Errors.notFound('Shablon topilmadi');
    return this.prisma.$transaction(async (tx) => {
      let draft = await tx.contractVersion.findFirst({ where: { templateId, status: 'draft' } });
      if (!draft) {
        const max =
          (await tx.contractVersion.aggregate({ where: { templateId }, _max: { version: true } }))
            ._max.version ?? 0;
        draft = await tx.contractVersion.create({
          data: {
            templateId,
            version: max + 1,
            status: 'draft',
            changelog: body.changelog,
            requiresResign: body.requiresResign,
            createdById: user.id,
          },
        });
      } else
        await tx.contractVersion.update({
          where: { id: draft.id },
          data: { changelog: body.changelog, requiresResign: body.requiresResign },
        });
      for (const l of LOCALES) {
        const text = body.texts[l];
        if (text === undefined) continue;
        await tx.contractVersionText.upsert({
          where: { versionId_locale: { versionId: draft.id, locale: l } },
          create: { versionId: draft.id, locale: l, body: text, sha256: sha256(text) },
          update: { body: text, sha256: sha256(text) },
        });
      }
      return { id: draft.id, version: draft.version, status: 'draft' as const };
    });
  }

  async publishVersion(versionId: string, effectiveAt: string | undefined, user: AuthUser) {
    const v = await this.prisma.contractVersion.findUnique({
      where: { id: versionId },
      include: { texts: true },
    });
    if (!v) throw Errors.notFound('Versiya topilmadi');
    if (v.status !== 'draft')
      throw Errors.conflict('VERSION_IMMUTABLE', "Chop etilgan versiya o'zgarmaydi");
    if (!v.texts.some((t) => t.locale === 'uz-Latn' && t.body.trim()))
      throw Errors.badRequest('MISSING_DEFAULT_LOCALE', 'Asosiy til (uz-Latn) matni majburiy');
    const now = new Date();
    // 13²-modda: birinchi versiyadan boshqasi kamida N kun oldin e'lon qilinadi (LegalPublishPolicy).
    const plan = await this.legal.plan(v.templateId, versionId, effectiveAt, now);
    await this.prisma.$transaction([
      this.prisma.contractVersion.updateMany({
        where: { id: { in: plan.retire }, status: 'published' },
        data: { status: 'retired' },
      }),
      this.prisma.contractVersion.update({
        where: { id: versionId },
        data: { status: 'published', publishedAt: now, effectiveAt: plan.effectiveAt },
      }),
    ]);
    const notified = await this.legal.afterPublish(versionId, plan.first);
    await this.audit.log({
      actorUserId: user.id,
      action: 'contract.version.publish',
      entityType: 'contract_version',
      entityId: versionId,
      meta: {
        templateId: v.templateId,
        version: v.version,
        effectiveAt: plan.effectiveAt.toISOString(),
        first: plan.first,
        noticeDays: plan.noticeDays,
        notifyQueued: notified,
        sha256: Object.fromEntries(v.texts.map((t) => [t.locale, t.sha256])),
      },
    });
    return {
      id: versionId,
      version: v.version,
      status: 'published' as const,
      publishedAt: now.toISOString(),
      effectiveAt: plan.effectiveAt.toISOString(),
    };
  }

  async signatures(q: { limit: number; offset: number }) {
    const rows = await this.prisma.contractSignature.findMany({
      orderBy: { signedAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      include: {
        signer: { select: { displayName: true } },
        artist: { select: { name: true } },
        label: { select: { name: true } },
        version: {
          select: { version: true, template: { select: { titleI18n: true, code: true } } },
        },
      },
    });
    const counters = await this.prisma.entityChange.findMany({
      where: {
        entityType: 'contract_signature',
        entityId: { in: rows.map((r) => r.id) },
        source: 'countersign',
      },
      select: { entityId: true, createdAt: true, actorUserId: true },
    });
    return rows.map((s) => {
      const cs = counters.find((c) => c.entityId === s.id);
      return {
        id: s.id,
        signer: s.artist?.name ?? s.label?.name ?? s.signer.displayName,
        template:
          ((s.version.template.titleI18n ?? {}) as Record<string, string>)['uz-Latn'] ??
          s.version.template.code,
        version: s.version.version,
        method: s.method,
        signedAt: s.signedAt.toISOString(),
        ip: s.ip,
        hash: s.textSha256,
        revoked: Boolean(s.revokedAt),
        countersignedAt: cs?.createdAt.toISOString() ?? null,
      };
    });
  }

  /** Platforma nomidan qarshi imzo: imzo + matn hash'i qayd etiladi (entity_changes + audit), qayta imzolab bo'lmaydi. */
  async countersign(id: string, note: string | undefined, user: AuthUser) {
    const s = await this.prisma.contractSignature.findUnique({
      where: { id },
      include: { version: { include: { texts: true } } },
    });
    if (!s) throw Errors.notFound('Imzo topilmadi');
    if (s.revokedAt || s.supersededAt)
      throw Errors.conflict('SIGNATURE_INACTIVE', 'Imzo bekor qilingan yoki eskirgan');
    if (s.signerUserId === user.id)
      throw Errors.forbidden("O'z imzongizga qarshi imzo qo'ya olmaysiz", 'FOUR_EYES_SELF');
    const text = s.version.texts.find((t) => t.locale === s.locale);
    if (!text || text.sha256 !== s.textSha256)
      throw Errors.conflict(
        'TEXT_HASH_MISMATCH',
        "Imzolangan matn hash'i versiya matniga mos emas",
      );
    const already = await this.prisma.entityChange.findFirst({
      where: { entityType: 'contract_signature', entityId: id, source: 'countersign' },
    });
    if (already) throw Errors.conflict('ALREADY_COUNTERSIGNED', 'Allaqachon qarshi imzolangan');
    await this.prisma.entityChange.create({
      data: {
        entityType: 'contract_signature',
        entityId: id,
        diff: {
          countersign: {
            from: null,
            to: { by: user.id, textSha256: s.textSha256, note: note ?? null },
          },
        },
        actorUserId: user.id,
        source: 'countersign',
      },
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'contract.countersign',
      entityType: 'contract_signature',
      entityId: id,
      meta: { textSha256: s.textSha256, versionId: s.versionId },
    });
    return { id, countersignedAt: new Date().toISOString() };
  }

  /** Ruxsat yordamchisi (controller uchun). */
  has(user: AuthUser, code: 'partners.manage' | 'contracts.manage') {
    return this.permissions.has(user, code);
  }
}

/** Audit meta: ariza rekvizitlaridan yaratilgan to'lov rekviziti (I-4). */
function accountMeta(a: { id: string; mask: string } | null): Record<string, string> {
  return a ? { payoutAccountId: a.id, payoutAccountMask: a.mask } : {};
}
