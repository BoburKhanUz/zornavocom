import { Controller, Delete, Get, Headers, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  acceptInviteRequestSchema,
  addPaymentMethodRequestSchema,
  billingMeSchema,
  billingPlansResponseSchema,
  cardBindIdSchema,
  cardBindStartRequestSchema,
  cardBindStartResponseSchema,
  cardBindStatusSchema,
  cancelSubscriptionRequestSchema,
  changePlanRequestSchema,
  checkoutRequestSchema,
  checkoutResponseSchema,
  clickCardRequestSchema,
  clickCardVerifyRequestSchema,
  entitlementSchema,
  inviteMemberRequestSchema,
  inviteMemberResponseSchema,
  invitePreviewSchema,
  inviteTokenSchema,
  paymentListQuerySchema,
  paymentListSchema,
  paymentViewSchema,
  promoValidateRequestSchema,
  promoValidateResponseSchema,
  renewRequestSchema,
  paymentMethodViewSchema,
  type CardBindStartRequest,
  type ChangePlanRequest,
  type CheckoutRequest,
} from '@zornavo/shared';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../common/security/auth-user';
import { BillingQueryService } from './billing-query.service';
import { CheckoutService } from './checkout.service';
import { IdempotencyService } from './core/idempotency.service';
import { BillingEntitlementService } from './entitlement.service';
import { PaymentMethodsService } from './payment-methods.service';
import { SubscriptionsService } from './subscriptions.service';

const uuidParam = new ZodValidationPipe(z.string().uuid());
const localeOf = (h?: string) => {
  const v = (h ?? '').toLowerCase();
  if (v.startsWith('uz-cyrl')) return 'uz-Cyrl';
  if (v.startsWith('ru')) return 'ru';
  if (v.startsWith('en')) return 'en';
  return 'uz-Latn';
};
const STRICT = { default: { limit: 10, ttl: 60_000 } };

/** Tinglovchi uchun billing: tariflar, checkout, obuna, a'zolar, kartalar. Egalik — faqat `user.id` bo'yicha (IDOR yo'q). */
@ApiTags('billing')
@ApiBearerAuth()
@Controller('billing')
export class BillingController {
  constructor(
    private readonly query: BillingQueryService,
    private readonly checkoutSvc: CheckoutService,
    private readonly subs: SubscriptionsService,
    private readonly methods: PaymentMethodsService,
    private readonly entitlements: BillingEntitlementService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Public()
  @Get('plans')
  @ApiZodResponse(billingPlansResponseSchema)
  plans() {
    return this.query.plans();
  }

  @Get('me')
  @ApiZodResponse(billingMeSchema)
  me(@CurrentUser() user: AuthUser) {
    return this.subs.me(user.id);
  }

  @Get('entitlement')
  @ApiZodResponse(entitlementSchema)
  entitlement(@CurrentUser() user: AuthUser) {
    return this.entitlements.getEntitlement(user.id);
  }

  @Post('checkout')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiZodBody(checkoutRequestSchema)
  @ApiZodResponse(checkoutResponseSchema)
  checkout(
    @CurrentUser() user: AuthUser,
    @ZodBody(checkoutRequestSchema) body: CheckoutRequest,
    @Headers('idempotency-key') key?: string,
    @Headers('accept-language') lang?: string,
  ) {
    return this.idempotency.run(`user:${user.id}:checkout`, key, body, () =>
      this.checkoutSvc.checkout(user.id, body, localeOf(lang)),
    );
  }

  @Post('promo/validate')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiZodBody(promoValidateRequestSchema)
  @ApiZodResponse(promoValidateResponseSchema)
  validatePromo(
    @CurrentUser() user: AuthUser,
    @ZodBody(promoValidateRequestSchema) body: z.infer<typeof promoValidateRequestSchema>,
  ) {
    return this.checkoutSvc.validatePromo(user.id, body.code, body.planPriceId);
  }

  @Get('payments')
  @ApiZodQuery(paymentListQuerySchema)
  @ApiZodResponse(paymentListSchema)
  payments(
    @CurrentUser() user: AuthUser,
    @ZodQuery(paymentListQuerySchema) q: z.infer<typeof paymentListQuerySchema>,
  ) {
    return this.query.listPayments(user.id, q.limit, q.cursor);
  }

  /** Checkout'dan qaytgandagi holat sahifasi shu endpointni so'raydi. Boshqa foydalanuvchi to'lovi — 404. */
  @Get('payments/:id')
  @ApiZodResponse(paymentViewSchema)
  payment(@CurrentUser() user: AuthUser, @Param('id', uuidParam) id: string) {
    return this.query.getPayment(user.id, id);
  }

  @Post('subscription/cancel')
  @HttpCode(200)
  @ApiZodBody(cancelSubscriptionRequestSchema)
  cancel(
    @CurrentUser() user: AuthUser,
    @ZodBody(cancelSubscriptionRequestSchema) body: z.infer<typeof cancelSubscriptionRequestSchema>,
  ) {
    return this.subs.cancel(user.id, body.reason);
  }

  @Post('subscription/resume')
  @HttpCode(200)
  resume(@CurrentUser() user: AuthUser) {
    return this.subs.resume(user.id);
  }

  @Post('subscription/change')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(changePlanRequestSchema)
  change(
    @CurrentUser() user: AuthUser,
    @ZodBody(changePlanRequestSchema) body: ChangePlanRequest,
    @Headers('accept-language') lang?: string,
  ) {
    return this.checkoutSvc.changePlan(user.id, body, localeOf(lang));
  }

  @Delete('subscription/pending-change')
  cancelPendingChange(@CurrentUser() user: AuthUser) {
    return this.subs.cancelPendingChange(user.id);
  }

  @Post('subscription/renew')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(renewRequestSchema)
  @ApiZodResponse(checkoutResponseSchema)
  renew(
    @CurrentUser() user: AuthUser,
    @ZodBody(renewRequestSchema) body: z.infer<typeof renewRequestSchema>,
    @Headers('accept-language') lang?: string,
  ) {
    return this.checkoutSvc.renew(user.id, body, localeOf(lang));
  }

  @Post('subscription/members')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(inviteMemberRequestSchema)
  @ApiZodResponse(inviteMemberResponseSchema)
  invite(
    @CurrentUser() user: AuthUser,
    @ZodBody(inviteMemberRequestSchema) body: z.infer<typeof inviteMemberRequestSchema>,
  ) {
    return this.subs.invite(user.id, body.phone);
  }

  @Delete('subscription/members/:id')
  removeMember(@CurrentUser() user: AuthUser, @Param('id', uuidParam) id: string) {
    return this.subs.removeMember(user.id, id);
  }

  @Post('subscription/leave')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser) {
    await this.subs.leave(user.id);
  }

  @Get('invites/:token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiZodResponse(invitePreviewSchema)
  previewInvite(@Param('token', new ZodValidationPipe(inviteTokenSchema)) token: string) {
    return this.subs.previewInvite(token);
  }

  @Post('invites/accept')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(acceptInviteRequestSchema)
  acceptInvite(
    @CurrentUser() user: AuthUser,
    @ZodBody(acceptInviteRequestSchema) body: z.infer<typeof acceptInviteRequestSchema>,
  ) {
    return this.subs.acceptInvite(user.id, body.token);
  }

  @Get('payment-methods')
  @ApiZodResponse(z.array(paymentMethodViewSchema))
  paymentMethods(@CurrentUser() user: AuthUser) {
    return this.methods.list(user.id);
  }

  @Post('payment-methods')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(addPaymentMethodRequestSchema)
  addPaymentMethod(
    @CurrentUser() user: AuthUser,
    @ZodBody(addPaymentMethodRequestSchema) body: z.infer<typeof addPaymentMethodRequestSchema>,
  ) {
    return this.methods.addPayme(user.id, body.token, body.makeDefault);
  }

  @Post('payment-methods/click/request')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiZodBody(clickCardRequestSchema)
  clickRequest(@ZodBody(clickCardRequestSchema) body: z.infer<typeof clickCardRequestSchema>) {
    return this.methods.clickRequest(body.cardNumber, body.expireDate);
  }

  @Post('payment-methods/click/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiZodBody(clickCardVerifyRequestSchema)
  clickVerify(
    @CurrentUser() user: AuthUser,
    @ZodBody(clickCardVerifyRequestSchema) body: z.infer<typeof clickCardVerifyRequestSchema>,
  ) {
    return this.methods.clickVerify(user.id, body.cardToken, body.smsCode, body.makeDefault);
  }

  /** Octo hosted sahifasida karta biriktirish (karta raqami bizning serverdan o'tmaydi). */
  @Post('payment-methods/octo/bind')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiZodBody(cardBindStartRequestSchema)
  @ApiZodResponse(cardBindStartResponseSchema)
  octoBind(
    @CurrentUser() user: AuthUser,
    @ZodBody(cardBindStartRequestSchema) body: CardBindStartRequest,
    @Headers('accept-language') lang?: string,
  ) {
    return this.methods.octoBindStart(user.id, body, localeOf(lang));
  }

  @Get('payment-methods/octo/bind/:bindId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiZodResponse(cardBindStatusSchema)
  octoBindStatus(
    @CurrentUser() user: AuthUser,
    @Param('bindId', new ZodValidationPipe(cardBindIdSchema)) bindId: string,
  ) {
    return this.methods.octoBindStatus(user.id, bindId);
  }

  @Post('payment-methods/:id/default')
  @HttpCode(200)
  setDefault(@CurrentUser() user: AuthUser, @Param('id', uuidParam) id: string) {
    return this.methods.setDefault(user.id, id);
  }

  @Delete('payment-methods/:id')
  @HttpCode(204)
  async removeMethod(@CurrentUser() user: AuthUser, @Param('id', uuidParam) id: string) {
    if (!user) throw Errors.unauthorized();
    await this.methods.remove(user.id, id);
  }
}
