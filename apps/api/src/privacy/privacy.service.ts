import { HttpStatus, Injectable } from '@nestjs/common';
import type { DataRequest } from '@prisma/client';
import type {
  AccountDeletionStatus,
  DataExportDownload,
  DataRequestView,
  ReauthMethod,
} from '@zornavo/shared';
import { PrivateFilesService } from '../admin/common/private-files.service';
import { AuditService } from '../audit/audit.service';
import { AppException, Errors } from '../common/errors/app-exception';
import type { RequestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { ListenerQueuesService } from '../notifications/listener-queues.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { UsersService } from '../users/users.service';

/** delete so'rovida `expires_at` = imtiyoz muddati tugashi (o'chirish shu vaqtdan keyin bajariladi). */
const scheduledFor = (r: DataRequest): Date | null => (r.type === 'delete' ? r.expiresAt : null);

/**
 * Maxfiylik: avatar, ma'lumot eksporti va akkauntni o'chirish so'rovlari (`data_requests`). Og'ir ish — worker
 * (`privacy` navbati, `privacyJobSchema`). O'chirish: step-up talab qilinadi, `account_deletion_grace_days` kun
 * kutiladi (shu muddatda bekor qilish mumkin), foydalanuvchi holati `pending_deletion`.
 */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly queues: ListenerQueuesService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly files: PrivateFilesService,
  ) {}

  /** Step-up oynasi (`@StepUp()` standarti bilan bir xil). */
  private static readonly REAUTH_WINDOW_MS = 300_000;

  toView(r: DataRequest): DataRequestView {
    return {
      id: r.id,
      type: r.type,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      processedAt: r.processedAt?.toISOString() ?? null,
      scheduledFor: scheduledFor(r)?.toISOString() ?? null,
      expiresAt: r.type === 'export' ? (r.expiresAt?.toISOString() ?? null) : null,
      downloadReady:
        r.type === 'export' &&
        r.status === 'completed' &&
        Boolean(r.resultAssetId) &&
        (!r.expiresAt || r.expiresAt.getTime() > Date.now()),
    };
  }

  /**
   * Eksport faylini yuklab olish: faqat o'z so'rovi (boshqasiniki — 404), tayyor va muddati o'tmagan;
   * 5 daqiqalik imzolangan havola (attachment), audit.
   */
  async download(userId: string, id: string, meta: RequestMeta): Promise<DataExportDownload> {
    const r = await this.prisma.dataRequest.findFirst({ where: { id, userId, type: 'export' } });
    if (!r) throw Errors.notFound("So'rov topilmadi");
    if (r.status !== 'completed' || !r.resultAssetId)
      throw Errors.conflict('EXPORT_NOT_READY', 'Eksport fayli hali tayyor emas');
    if (r.expiresAt && r.expiresAt.getTime() <= Date.now())
      throw new AppException(
        HttpStatus.GONE,
        'EXPORT_EXPIRED',
        "Eksport havolasi muddati tugagan — yangisini so'rang",
      );
    const asset = await this.prisma.mediaAsset.findFirst({
      where: {
        id: r.resultAssetId,
        bucket: this.files.bucket,
        deletedAt: null,
        status: { in: ['uploaded', 'ready'] },
      },
      select: { storageKey: true },
    });
    if (!asset)
      throw new AppException(
        HttpStatus.GONE,
        'EXPORT_EXPIRED',
        "Eksport fayli mavjud emas — yangisini so'rang",
      );
    await this.audit.log({
      actorUserId: userId,
      action: 'privacy.export_downloaded',
      entityType: 'data_request',
      entityId: id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.files.downloadUrl(asset.storageKey, 'zornavo-data.zip', 300);
  }

  /** Qaysi usullar bilan qayta tasdiqlash mumkin va sessiya hozir "yangi"mi. */
  private async reauth(user: AuthUser): Promise<{ methods: ReauthMethod[]; fresh: boolean }> {
    const [u, password, totp, session] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: user.id },
        select: { phone: true, mfaEnabled: true },
      }),
      this.prisma.authIdentity.findFirst({
        where: { userId: user.id, provider: 'email', passwordHash: { not: null } },
        select: { id: true },
      }),
      this.prisma.mfaFactor.count({ where: { userId: user.id, verifiedAt: { not: null } } }),
      this.prisma.session.findUnique({
        where: { id: user.sessionId },
        select: { reauthenticatedAt: true, createdAt: true },
      }),
    ]);
    const now = Date.now();
    const stepUpFresh = Boolean(
      session?.reauthenticatedAt &&
      now - session.reauthenticatedAt.getTime() < PrivacyService.REAUTH_WINDOW_MS,
    );
    // 2FA yoqilgan: faqat TOTP (AuthService.stepUp ham boshqasini rad etadi).
    if ((u?.mfaEnabled || user.mfaEnabled) && totp > 0)
      return { methods: ['totp'], fresh: stepUpFresh };
    const methods: ReauthMethod[] = [];
    if (password) methods.push('password');
    if (u?.phone) methods.push('sms');
    if (methods.length) return { methods, fresh: stepUpFresh };
    // Faqat ijtimoiy kirish: step-up imkoni yo'q — yangi kirish (sessiya yaratilgan vaqt) qayta tasdiqlash hisoblanadi.
    const reloginMs = (await this.settings.get('account_deletion_relogin_minutes')) * 60_000;
    const reloginFresh = Boolean(session && now - session.createdAt.getTime() < reloginMs);
    return { methods: ['relogin'], fresh: stepUpFresh || reloginFresh };
  }

  async deletionStatus(user: AuthUser): Promise<AccountDeletionStatus> {
    const [graceDays, pending, reauth] = await Promise.all([
      this.settings.get('account_deletion_grace_days'),
      this.prisma.dataRequest.findFirst({
        where: { userId: user.id, type: 'delete', status: { in: ['pending', 'processing'] } },
        orderBy: { createdAt: 'desc' },
      }),
      this.reauth(user),
    ]);
    return {
      graceDays,
      pending: pending ? this.toView(pending) : null,
      reauthMethods: reauth.methods,
      reauthFresh: reauth.fresh,
    };
  }

  async setAvatar(userId: string, assetId: string | null) {
    if (assetId) {
      const asset = await this.prisma.mediaAsset.findFirst({
        where: {
          id: assetId,
          uploadedById: userId,
          usage: 'avatar',
          deletedAt: null,
          status: { in: ['uploaded', 'processing', 'ready'] },
        },
        select: { id: true },
      });
      if (!asset)
        throw Errors.badRequest('INVALID_AVATAR_ASSET', 'Rasm topilmadi yoki hali yuklanmagan');
      await this.prisma.mediaAsset.update({
        where: { id: assetId },
        data: { ownerEntityType: 'user', ownerEntityId: userId },
      });
    }
    await this.prisma.user.update({ where: { id: userId }, data: { avatarAssetId: assetId } });
    return this.users.getMe(userId);
  }

  async list(userId: string) {
    const rows = await this.prisma.dataRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { items: rows.map((r) => this.toView(r)) };
  }

  async requestExport(userId: string, meta: RequestMeta): Promise<DataRequestView> {
    const open = await this.prisma.dataRequest.findFirst({
      where: { userId, type: 'export', status: { in: ['pending', 'processing'] } },
    });
    if (open)
      throw Errors.conflict('DATA_EXPORT_IN_PROGRESS', "Eksport so'rovi allaqachon jarayonda");
    const cooldownH = await this.settings.get('data_export_cooldown_hours');
    if (cooldownH > 0) {
      const recent = await this.prisma.dataRequest.findFirst({
        where: {
          userId,
          type: 'export',
          status: 'completed',
          createdAt: { gt: new Date(Date.now() - cooldownH * 3600_000) },
        },
        select: { createdAt: true },
      });
      if (recent) {
        const retry = Math.ceil(
          (recent.createdAt.getTime() + cooldownH * 3600_000 - Date.now()) / 1000,
        );
        throw Errors.tooManyRequests(retry, 'DATA_EXPORT_COOLDOWN', "Eksportni keyinroq so'rang");
      }
    }
    const now = new Date();
    const r = await this.prisma.dataRequest.create({ data: { userId, type: 'export' } });
    await this.queues.privacy({
      version: 1,
      requestId: r.id,
      userId,
      type: 'export',
      notBefore: now.toISOString(),
      requestedAt: now.toISOString(),
    });
    await this.audit.log({
      actorUserId: userId,
      action: 'privacy.export_requested',
      entityType: 'data_request',
      entityId: r.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.toView(r);
  }

  async requestDeletion(
    user: AuthUser,
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<DataRequestView> {
    const userId = user.id;
    const reauth = await this.reauth(user);
    if (!reauth.fresh) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'STEP_UP_REQUIRED',
        'Bu amal uchun qayta tasdiqlash kerak',
        { methods: reauth.methods },
      );
    }
    const open = await this.prisma.dataRequest.findFirst({
      where: { userId, type: 'delete', status: { in: ['pending', 'processing'] } },
    });
    if (open)
      throw Errors.conflict('ACCOUNT_DELETION_PENDING', "O'chirish so'rovi allaqachon mavjud");
    const graceDays = await this.settings.get('account_deletion_grace_days');
    const now = new Date();
    const notBefore = new Date(now.getTime() + graceDays * 86_400_000);
    const r = await this.prisma.$transaction(async (tx) => {
      const req = await tx.dataRequest.create({
        data: { userId, type: 'delete', reason: reason ?? null, expiresAt: notBefore },
      });
      await tx.user.update({ where: { id: userId }, data: { status: 'pending_deletion' } });
      return req;
    });
    await this.queues.privacy({
      version: 1,
      requestId: r.id,
      userId,
      type: 'delete',
      notBefore: notBefore.toISOString(),
      requestedAt: now.toISOString(),
    });
    await this.audit.log({
      actorUserId: userId,
      action: 'privacy.deletion_requested',
      entityType: 'data_request',
      entityId: r.id,
      meta: { notBefore },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.toView(r);
  }

  async cancelDeletion(userId: string, meta: RequestMeta): Promise<DataRequestView> {
    const r = await this.prisma.dataRequest.findFirst({
      where: { userId, type: 'delete', status: 'pending' },
      orderBy: { createdAt: 'desc' },
    });
    if (!r)
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'NO_PENDING_DELETION',
        "Bekor qilinadigan so'rov yo'q",
      );
    const updated = await this.prisma.$transaction(async (tx) => {
      // Shartli: worker shu orada `processing` ga o'tkazgan bo'lsa bekor qilib bo'lmaydi (anonimlashtirish boshlangan).
      const moved = await tx.dataRequest.updateMany({
        where: { id: r.id, status: 'pending' },
        data: { status: 'cancelled', processedAt: new Date() },
      });
      if (moved.count !== 1)
        throw new AppException(
          HttpStatus.NOT_FOUND,
          'NO_PENDING_DELETION',
          "Bekor qilinadigan so'rov yo'q",
        );
      const x = await tx.dataRequest.findUniqueOrThrow({ where: { id: r.id } });
      await tx.user.updateMany({
        where: { id: userId, status: 'pending_deletion' },
        data: { status: 'active' },
      });
      return x;
    });
    await this.queues.cancelPrivacy(r.id);
    await this.audit.log({
      actorUserId: userId,
      action: 'privacy.deletion_cancelled',
      entityType: 'data_request',
      entityId: r.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.toView(updated);
  }
}
