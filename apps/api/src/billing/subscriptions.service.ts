import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  BILLING_ERROR_CODES,
  type BillingMe,
  type InviteMemberResponse,
  type InvitePreview,
  type PlanCode,
  type SubscriptionView,
} from '@zornavo/shared';
import { createHash, randomBytes } from 'node:crypto';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { BillingConfig } from './billing.config';
import { readSubMeta, toJson } from './core/payment-meta';
import { addHours } from './core/periods';
import { CheckoutService } from './checkout.service';
import { BillingEntitlementService, LIVE_SUBSCRIPTION_STATUSES } from './entitlement.service';
import { isUniqueViolation, SubscriptionLifecycle } from './subscription-lifecycle.service';
import { paymentMethodView, subscriptionView } from './views';
import { restoreWelcomeTrialPremium, WelcomeTrialService } from './welcome-trial.service';

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
const LIVE = [...LIVE_SUBSCRIPTION_STATUSES];

/** Obuna ko'rinishi, bekor qilish/tiklash, Duo/Oila a'zolari (taklif havolasi orqali). */
@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: BillingConfig,
    private readonly lifecycle: SubscriptionLifecycle,
    private readonly entitlements: BillingEntitlementService,
    private readonly checkout: CheckoutService,
    private readonly welcomeTrial: WelcomeTrialService,
  ) {}

  async me(userId: string): Promise<BillingMe> {
    await this.welcomeTrial.ensure(userId);
    const [entitlement, subscription, methods, trialAvailable, allFreeMode] = await Promise.all([
      this.entitlements.getEntitlement(userId),
      this.currentView(userId),
      this.prisma.paymentMethod.findMany({
        where: { userId, status: 'active' },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      }),
      this.checkout.trialAvailable(userId),
      this.settings.get('all_free_mode'),
    ]);
    return {
      entitlement,
      subscription,
      paymentMethods: methods.map(paymentMethodView),
      trialAvailable,
      allFreeMode,
    };
  }

  /** Joriy foydalanuvchi uchun obuna: o'zi egasi bo'lgan jonli obuna yoki faol a'zolik. */
  async currentView(userId: string): Promise<SubscriptionView | null> {
    const member = await this.prisma.subscriptionMember.findFirst({
      where: { userId, status: 'active', subscription: { status: { in: LIVE } } },
    });
    const subId =
      member?.subscriptionId ??
      (
        await this.prisma.subscription.findFirst({
          where: { userId, status: { in: LIVE } },
          select: { id: true },
        })
      )?.id;
    if (!subId) return null;
    const s = await this.prisma.subscription.findUniqueOrThrow({
      where: { id: subId },
      include: {
        plan: true,
        planPrice: true,
        paymentMethod: true,
        members: {
          include: { user: { select: { displayName: true } } },
          orderBy: { invitedAt: 'asc' },
        },
      },
    });
    const role = s.userId === userId ? 'owner' : 'member';
    const meta = readSubMeta(s.metadata);
    const pending = meta.pendingChange
      ? await this.prisma.planPrice.findUnique({
          where: { id: meta.pendingChange.planPriceId },
          include: { plan: true },
        })
      : null;
    return subscriptionView(
      s,
      role,
      s.members,
      (pending?.plan.code as PlanCode | undefined) ?? null,
    );
  }

  async cancel(userId: string, reason?: string): Promise<SubscriptionView | null> {
    const sub = await this.checkout.ownedLive(userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          cancelAtPeriodEnd: true,
          autoRenew: false,
          canceledAt: new Date(),
          cancelReason: reason?.slice(0, 255) ?? null,
        },
      });
      await this.lifecycle.recordEvent(tx, sub.id, sub.status, sub.status, 'cancel_at_period_end', {
        actorUserId: userId,
        data: { reason },
      });
    });
    return this.currentView(userId);
  }

  async resume(userId: string): Promise<SubscriptionView | null> {
    const sub = await this.checkout.ownedLive(userId);
    const meta = readSubMeta(sub.metadata);
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          cancelAtPeriodEnd: false,
          autoRenew: Boolean(sub.paymentMethodId),
          canceledAt: null,
          cancelReason: null,
          metadata: toJson(meta) as Prisma.InputJsonValue,
        },
      });
      await this.lifecycle.recordEvent(tx, sub.id, sub.status, sub.status, 'resumed', {
        actorUserId: userId,
      });
    });
    return this.currentView(userId);
  }

  /** Rejalashtirilgan downgrade'ni bekor qilish. */
  async cancelPendingChange(userId: string): Promise<SubscriptionView | null> {
    const sub = await this.checkout.ownedLive(userId);
    const meta = readSubMeta(sub.metadata);
    delete meta.pendingChange;
    await this.prisma.subscription.update({
      where: { id: sub.id },
      data: { metadata: toJson(meta) as Prisma.InputJsonValue },
    });
    return this.currentView(userId);
  }

  // ---------- A'zolar ----------
  async invite(userId: string, phone?: string): Promise<InviteMemberResponse> {
    const sub = await this.checkout.ownedLive(userId);
    if (sub.plan.maxMembers <= 1)
      throw Errors.badRequest(
        BILLING_ERROR_CODES.membersLimit,
        "Bu tarifda a'zo qo'shib bo'lmaydi",
      );
    const ttl = await this.settings.get('billing_invite_ttl_hours');
    const token = randomBytes(32).toString('base64url');
    const expiresAt = addHours(new Date(), ttl);
    const member = await this.prisma.$transaction(async (tx) => {
      await this.lifecycle.lockSubscription(tx, sub.id);
      const now = new Date();
      // Muddati o'tgan takliflar joy egallamaydi.
      await tx.subscriptionMember.updateMany({
        where: { subscriptionId: sub.id, status: 'invited', inviteExpiresAt: { lt: now } },
        data: { status: 'removed', removedAt: now, inviteTokenHash: null },
      });
      const used = await tx.subscriptionMember.count({
        where: { subscriptionId: sub.id, status: { in: ['active', 'invited'] } },
      });
      if (used >= sub.plan.maxMembers)
        throw Errors.conflict(BILLING_ERROR_CODES.membersLimit, "A'zolar soni chegarasiga yetdi");
      const m = await tx.subscriptionMember.create({
        data: {
          subscriptionId: sub.id,
          role: 'member',
          status: 'invited',
          invitePhone: phone ?? null,
          inviteTokenHash: hashToken(token),
          inviteExpiresAt: expiresAt,
        },
      });
      if (phone) {
        const invited = await tx.user.findFirst({
          where: { phone, deletedAt: null },
          select: { id: true },
        });
        if (invited)
          await this.lifecycle.notify(
            tx,
            invited.id,
            'subscription',
            'notifications.billing.family_invite',
            { planCode: sub.plan.code },
          );
      }
      return m;
    });
    const url = new URL(this.config.env.BILLING_INVITE_URL);
    url.searchParams.set('token', token);
    return {
      memberId: member.id,
      inviteToken: token,
      inviteUrl: url.toString(),
      expiresAt: expiresAt.toISOString(),
    };
  }

  private async findInvite(token: string) {
    const m = await this.prisma.subscriptionMember.findUnique({
      where: { inviteTokenHash: hashToken(token) },
      include: {
        subscription: { include: { plan: true, user: { select: { displayName: true } } } },
      },
    });
    if (
      !m ||
      m.status !== 'invited' ||
      !m.inviteExpiresAt ||
      m.inviteExpiresAt < new Date() ||
      !(LIVE as string[]).includes(m.subscription.status)
    )
      throw Errors.notFound(
        "Taklif yaroqsiz yoki muddati o'tgan",
        BILLING_ERROR_CODES.inviteInvalid,
      );
    return m;
  }

  async previewInvite(token: string): Promise<InvitePreview> {
    const m = await this.findInvite(token);
    return {
      planCode: m.subscription.plan.code as PlanCode,
      planName: m.subscription.plan.nameI18n as Record<string, string>,
      ownerName: m.subscription.user.displayName ?? null,
      expiresAt: m.inviteExpiresAt!.toISOString(),
    };
  }

  async acceptInvite(userId: string, token: string): Promise<SubscriptionView | null> {
    const invite = await this.findInvite(token);
    if (invite.subscription.userId === userId)
      throw Errors.conflict(BILLING_ERROR_CODES.alreadyPremium, 'Siz bu obunaning egasisiz');
    const users = await this.prisma.$transaction(async (tx) => {
      await this.lifecycle.lockSubscription(tx, invite.subscriptionId);
      await this.lifecycle.lockUser(tx, userId);
      const fresh = await tx.subscriptionMember.findUnique({ where: { id: invite.id } });
      if (!fresh || fresh.status !== 'invited' || fresh.inviteTokenHash !== hashToken(token))
        throw Errors.notFound('Taklif yaroqsiz', BILLING_ERROR_CODES.inviteInvalid);
      if (fresh.invitePhone) {
        const u = await tx.user.findUnique({ where: { id: userId }, select: { phone: true } });
        if (u?.phone !== fresh.invitePhone)
          throw Errors.notFound('Taklif boshqa raqam uchun', BILLING_ERROR_CODES.inviteInvalid);
      }
      if (await this.lifecycle.otherLivePremium(tx, userId))
        throw Errors.conflict(
          BILLING_ERROR_CODES.alreadyPremium,
          'Sizda allaqachon faol Premium bor',
        );
      const now = new Date();
      const prior = await tx.subscriptionMember.findUnique({
        where: { subscriptionId_userId: { subscriptionId: invite.subscriptionId, userId } },
      });
      try {
        if (prior) {
          // Avval chiqarilgan a'zo qayta qo'shilmoqda: eski qatorni tiklaymiz, taklif qatorini yopamiz.
          await tx.subscriptionMember.update({
            where: { id: fresh.id },
            data: { status: 'removed', removedAt: now, inviteTokenHash: null },
          });
          await tx.subscriptionMember.update({
            where: { id: prior.id },
            data: { status: 'active', joinedAt: now, removedAt: null, role: 'member' },
          });
        } else {
          await tx.subscriptionMember.update({
            where: { id: fresh.id },
            data: { userId, status: 'active', joinedAt: now, inviteTokenHash: null },
          });
        }
      } catch (err) {
        if (isUniqueViolation(err))
          throw Errors.conflict(
            BILLING_ERROR_CODES.alreadyPremium,
            'Sizda allaqachon faol Premium bor',
          );
        throw err;
      }
      await this.lifecycle.notify(
        tx,
        invite.subscription.userId,
        'subscription',
        'notifications.billing.member_joined',
        { memberId: fresh.id },
      );
      return this.lifecycle.syncPremiumUntil(tx, invite.subscriptionId);
    });
    await this.entitlements.invalidate([...users, userId]);
    return this.currentView(userId);
  }

  async removeMember(ownerId: string, memberId: string): Promise<SubscriptionView | null> {
    const sub = await this.checkout.ownedLive(ownerId);
    const m = await this.prisma.subscriptionMember.findFirst({
      where: { id: memberId, subscriptionId: sub.id },
    });
    // Boshqa obuna a'zosi — 404 (IDOR: mavjudligi oshkor qilinmaydi).
    if (!m || m.role === 'owner' || (m.status !== 'active' && m.status !== 'invited'))
      throw Errors.notFound("A'zo topilmadi");
    await this.prisma.$transaction(async (tx) => {
      await tx.subscriptionMember.update({
        where: { id: m.id },
        data: { status: 'removed', removedAt: new Date(), inviteTokenHash: null },
      });
      if (m.userId) {
        await tx.user.update({ where: { id: m.userId }, data: { premiumUntil: null } });
        await restoreWelcomeTrialPremium(tx, [m.userId]);
      }
      await this.lifecycle.recordEvent(tx, sub.id, sub.status, sub.status, 'member_removed', {
        actorUserId: ownerId,
        data: { memberId },
      });
    });
    await this.entitlements.invalidate([m.userId]);
    return this.currentView(ownerId);
  }

  async leave(userId: string): Promise<void> {
    const m = await this.prisma.subscriptionMember.findFirst({
      where: { userId, status: 'active', role: 'member' },
    });
    if (!m) throw Errors.notFound("A'zolik topilmadi", BILLING_ERROR_CODES.noSubscription);
    await this.prisma.$transaction(async (tx) => {
      await tx.subscriptionMember.update({
        where: { id: m.id },
        data: { status: 'left', removedAt: new Date() },
      });
      await tx.user.update({ where: { id: userId }, data: { premiumUntil: null } });
      await restoreWelcomeTrialPremium(tx, [userId]);
      const sub = await tx.subscription.findUniqueOrThrow({ where: { id: m.subscriptionId } });
      await this.lifecycle.recordEvent(tx, sub.id, sub.status, sub.status, 'member_left', {
        actorUserId: userId,
      });
    });
    await this.entitlements.invalidate([userId]);
  }
}
