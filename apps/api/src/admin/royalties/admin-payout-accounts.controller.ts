import {
  Controller,
  Get,
  Header,
  HttpCode,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { PayoutAccount } from '@prisma/client';
import {
  PAYOUT_ACCOUNT_ERROR_CODES,
  payoutAccountAdminDetailsSchema,
  payoutAccountAdminQuerySchema,
  payoutAccountAdminSchema,
  payoutAccountRejectSchema,
  payoutAccountVerifySchema,
  type PayoutAccountAdmin,
  type PayoutAccountAdminDetails,
} from '@zornavo/shared';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { AuditService } from '../../audit/audit.service';
import { CurrentUser, RequirePermission, StepUp } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { FieldEncryptionService } from '../../common/security/field-encryption.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';

type Row = PayoutAccount & { artist: { name: string } | null; label: { name: string } | null };

/**
 * SEC2-N10: to'lov rekvizitlarini tekshirish (tasdiqlash / rad etish). Ruxsat — `payouts.execute`, qaror step-up +
 * audit bilan. Rekvizitni kiritgan foydalanuvchi yoki shu artist/leybl a'zosi uni tasdiqlay olmaydi. Holat o'tishi
 * atomar (`updateMany where status = pending_verification`). To'lov eksporti faqat `verified` hisoblarni oladi.
 */
@ApiTags('admin-payout-accounts')
@ApiBearerAuth()
@RequirePermission('payouts.execute')
@Controller('admin/payout-accounts')
export class AdminPayoutAccountsController {
  private readonly logger = new Logger(AdminPayoutAccountsController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @ApiZodQuery(payoutAccountAdminQuerySchema)
  @ApiZodResponse(z.array(payoutAccountAdminSchema))
  async list(
    @ZodQuery(payoutAccountAdminQuerySchema) q: z.infer<typeof payoutAccountAdminQuerySchema>,
  ): Promise<PayoutAccountAdmin[]> {
    const rows = await this.prisma.payoutAccount.findMany({
      where: { deletedAt: null, ...(q.status === 'all' ? {} : { status: q.status }) },
      include: { artist: { select: { name: true } }, label: { select: { name: true } } },
      orderBy: { createdAt: q.status === 'pending_verification' ? 'asc' : 'desc' },
      take: q.limit,
    });
    return rows.map(view);
  }

  /** To'liq rekvizitlar — hujjat bilan solishtirish uchun. Har ko'rish audit'ga yoziladi. */
  @StepUp(300)
  @Audit('payout_account.details.view', { entityType: 'payout_account', entityIdParam: 'id' })
  @Get(':id/details')
  @Header('Cache-Control', 'no-store')
  @ApiZodResponse(payoutAccountAdminDetailsSchema)
  async details(@Param('id', new ParseUUIDPipe()) id: string): Promise<PayoutAccountAdminDetails> {
    const a = await this.prisma.payoutAccount.findFirst({ where: { id, deletedAt: null } });
    if (!a) throw Errors.notFound('Rekvizit topilmadi');
    const d = this.crypto.decryptJson<
      Partial<Record<'accountNumber' | 'cardNumber' | 'mfo' | 'stir' | 'bankName', string>>
    >(a.detailsEnc, `payout_account:${a.id}`);
    return {
      id: a.id,
      accountNumber: d.accountNumber ?? null,
      cardNumber: d.cardNumber ?? null,
      mfo: d.mfo ?? null,
      stir: d.stir ?? null,
      bankName: d.bankName ?? a.bankName ?? null,
    };
  }

  @StepUp(600)
  @Post(':id/verify')
  @HttpCode(200)
  @ApiZodBody(payoutAccountVerifySchema)
  @ApiZodResponse(payoutAccountAdminSchema)
  verify(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(payoutAccountVerifySchema) b: z.infer<typeof payoutAccountVerifySchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.decide(id, 'verified', user, b.note);
  }

  @StepUp(600)
  @Post(':id/reject')
  @HttpCode(200)
  @ApiZodBody(payoutAccountRejectSchema)
  @ApiZodResponse(payoutAccountAdminSchema)
  reject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(payoutAccountRejectSchema) b: z.infer<typeof payoutAccountRejectSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.decide(id, 'rejected', user, b.reason);
  }

  private async decide(
    id: string,
    status: 'verified' | 'rejected',
    user: AuthUser,
    note?: string,
  ): Promise<PayoutAccountAdmin> {
    const a = await this.prisma.payoutAccount.findFirst({ where: { id, deletedAt: null } });
    if (!a) throw Errors.notFound('Rekvizit topilmadi');
    if (a.createdByUserId === user.id || (await this.isHolderMember(a, user.id))) {
      throw Errors.forbidden(
        "O'zingizga tegishli rekvizitni tasdiqlay olmaysiz",
        PAYOUT_ACCOUNT_ERROR_CODES.self,
      );
    }
    const now = new Date();
    const r = await this.prisma.payoutAccount.updateMany({
      where: { id, deletedAt: null, status: 'pending_verification' },
      data: {
        status,
        verifiedById: user.id,
        verifiedAt: now,
        rejectionReason: status === 'rejected' ? (note ?? null) : null,
      },
    });
    if (r.count !== 1)
      throw Errors.conflict(
        PAYOUT_ACCOUNT_ERROR_CODES.notPending,
        'Rekvizit tekshiruv kutilayotgan holatda emas',
      );
    await this.audit.log({
      actorUserId: user.id,
      action: status === 'verified' ? 'payout_account.verify' : 'payout_account.reject',
      entityType: 'payout_account',
      entityId: id,
      meta: {
        holderType: a.holderType,
        holderId: a.artistId ?? a.labelId,
        mask: a.displayMask,
        ...(note ? { note } : {}),
      },
    });
    const row = await this.prisma.payoutAccount.findUniqueOrThrow({
      where: { id },
      include: { artist: { select: { name: true } }, label: { select: { name: true } } },
    });
    await this.notifyOwners(row, status);
    return view(row);
  }

  /**
   * Artist/leybl egalariga (owner; egasi bo'lmasa — barcha a'zolarga) bildirishnoma. Xato qarorni buzmaydi
   * (holat allaqachon saqlangan, audit yozilgan) — faqat log.
   */
  private async notifyOwners(a: Row, status: 'verified' | 'rejected'): Promise<void> {
    try {
      const members = a.artistId
        ? await this.prisma.artistMember.findMany({
            where: { artistId: a.artistId },
            select: { userId: true, role: true },
          })
        : a.labelId
          ? await this.prisma.labelMember.findMany({
              where: { labelId: a.labelId },
              select: { userId: true, role: true },
            })
          : [];
      const owners = members.filter((m) => m.role === 'owner');
      const userIds = [...new Set((owners.length ? owners : members).map((m) => m.userId))];
      for (const userId of userIds) {
        await this.notifications.notify(userId, {
          type: 'payout',
          titleKey:
            status === 'verified'
              ? 'notifications.payout_account_verified'
              : 'notifications.payout_account_rejected',
          params: {
            account: a.displayMask,
            holder: a.artist?.name ?? a.label?.name ?? '',
            ...(status === 'rejected' ? { reason: a.rejectionReason ?? '' } : {}),
          },
          data: {
            route: '/settings?tab=payout',
            studio: a.holderType,
            payoutAccountId: a.id,
            status,
          },
          dedupeKey: `payout-account:${a.id}:${status}:${userId}`,
        });
      }
    } catch (err) {
      this.logger.error(
        { err, payoutAccountId: a.id },
        'rekvizit qarori bildirishnomasi yuborilmadi',
      );
    }
  }

  private async isHolderMember(a: PayoutAccount, userId: string): Promise<boolean> {
    if (a.artistId)
      return (
        (await this.prisma.artistMember.count({ where: { artistId: a.artistId, userId } })) > 0
      );
    if (a.labelId)
      return (await this.prisma.labelMember.count({ where: { labelId: a.labelId, userId } })) > 0;
    return false;
  }
}

function view(a: Row): PayoutAccountAdmin {
  return {
    id: a.id,
    holderType: a.holderType,
    holderId: (a.artistId ?? a.labelId)!,
    holderDisplayName: a.artist?.name ?? a.label?.name ?? '—',
    accountHolderName: a.holderName,
    bankName: a.bankName,
    type: a.type,
    accountMasked: a.displayMask,
    status: a.status,
    isDefault: a.isDefault,
    createdAt: a.createdAt.toISOString(),
    verifiedAt: a.verifiedAt ? a.verifiedAt.toISOString() : null,
    verifiedById: a.verifiedById,
    rejectionReason: a.rejectionReason,
  };
}
