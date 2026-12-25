import { Injectable } from '@nestjs/common';
import type { BillingPlansResponse, PaymentList, PaymentView, PlanCode } from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ProviderRegistry } from './providers/provider.registry';
import { paymentView, priceView } from './views';

const paymentInclude = {
  subscription: { select: { plan: { select: { code: true } } } },
  fiscalReceipts: true,
} as const;

@Injectable()
export class BillingQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly providers: ProviderRegistry,
  ) {}

  /** Ommaviy tariflar (faqat faol narxlar, amal qilish oynasi ichida). */
  async plans(): Promise<BillingPlansResponse> {
    const now = new Date();
    const plans = await this.prisma.plan.findMany({
      where: { isActive: true, isPublic: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        prices: {
          where: {
            isActive: true,
            AND: [
              { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
              { OR: [{ validTo: null }, { validTo: { gt: now } }] },
            ],
          },
          orderBy: [{ period: 'asc' }, { amountMinor: 'asc' }],
        },
      },
    });
    return {
      allFreeMode: await this.settings.get('all_free_mode'),
      providers: await this.providers.enabled(),
      plans: plans
        .filter((p) => p.prices.length)
        .map((p) => ({
          id: p.id,
          code: p.code as PlanCode,
          name: p.nameI18n as Record<string, string>,
          description: (p.descriptionI18n as Record<string, string> | null) ?? null,
          maxMembers: p.maxMembers,
          features: (p.features ?? {}) as Record<string, never>,
          prices: p.prices.map(priceView),
        })),
    };
  }

  async listPayments(userId: string, limit: number, cursor?: string): Promise<PaymentList> {
    const rows = await this.prisma.payment.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: paymentInclude,
    });
    const items = rows.slice(0, limit).map(paymentView);
    return { items, nextCursor: rows.length > limit ? rows[limit - 1].id : null };
  }

  async getPayment(userId: string, id: string): Promise<PaymentView> {
    const p = await this.prisma.payment.findFirst({
      where: { id, userId },
      include: paymentInclude,
    });
    if (!p) throw Errors.notFound("To'lov topilmadi");
    return paymentView(p);
  }
}
