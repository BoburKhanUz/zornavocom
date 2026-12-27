import { Controller, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { BillingProvider } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { GuestAllowed, Public, SkipCsrf } from '../../common/decorators/auth.decorators';
import { clientIp } from '../../common/http/request-meta';
import { BillingConfig, type WebhookProvider } from '../billing.config';
import { PaymentMethodsService } from '../payment-methods.service';
import { ClickShopService, type ClickParams } from '../providers/click/click-shop.service';
import { OctoWebhookService } from '../providers/octo/octo-webhook.service';
import { PaymeMerchantService } from '../providers/payme/payme-merchant.service';
import { PAYME_ERRORS, PaymeError } from '../providers/payme/payme.errors';
import { UzumMerchantService, type UzumMethod } from '../providers/uzum/uzum-merchant.service';
import { INVALID_JSON, rawBodyOf } from './raw-body';
import { PaymentEventStore } from './payment-event.store';

const UZUM_METHODS: readonly UzumMethod[] = ['check', 'create', 'confirm', 'reverse', 'status'];

/**
 * To'lov provayderlari callback'lari. Har biri: IP allowlist (provayder bo'yicha, env) → imzo/auth → xom payload
 * `payment_events` ga → holat mashinasi (idempotent, replay-safe). Global JWT/CSRF/throttle chetlab o'tiladi —
 * himoya provayder imzosi va IP ro'yxati bilan.
 */
@ApiExcludeController()
@Public()
@SkipCsrf()
@SkipThrottle()
@GuestAllowed()
@Controller('billing/webhooks')
export class BillingWebhooksController {
  constructor(
    private readonly config: BillingConfig,
    private readonly events: PaymentEventStore,
    private readonly payme: PaymeMerchantService,
    private readonly click: ClickShopService,
    private readonly uzum: UzumMerchantService,
    private readonly octo: OctoWebhookService,
    private readonly methods: PaymentMethodsService,
  ) {}

  private async record(
    provider: BillingProvider,
    eventType: string,
    req: FastifyRequest,
    signatureValid: boolean,
  ) {
    const body = req.body === INVALID_JSON ? null : req.body;
    return this.events.record({
      provider,
      eventType,
      raw: rawBodyOf(req) ?? JSON.stringify(body ?? null),
      payload: body ?? { invalid: true },
      ip: clientIp(req),
      signatureValid,
    });
  }

  private ipOk(p: WebhookProvider, req: FastifyRequest): boolean {
    return this.config.ipAllowed(p, clientIp(req));
  }

  /** Payme Merchant API — HTTP javob doim 200 (JSON-RPC xatolari tanada). */
  @Post('payme')
  @HttpCode(200)
  async paymeRpc(@Req() req: FastifyRequest) {
    const parsed = req.body === INVALID_JSON || req.body === undefined ? null : req.body;
    const method =
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { method?: unknown }).method === 'string'
        ? String((parsed as { method: string }).method)
        : 'invalid';
    const ipOk = this.ipOk('payme', req);
    const auth = ipOk && this.payme.authorized(req.headers.authorization);
    const ev = await this.record('payme', `payme.${method}`.slice(0, 64), req, auth);
    if (!ipOk) {
      await this.events.finish(ev.id, { error: 'ip_denied' });
      return {
        id: (parsed as { id?: unknown } | null)?.id ?? null,
        error: new PaymeError(PAYME_ERRORS.INSUFFICIENT_PRIVILEGE).toJSON(),
      };
    }
    const out = await this.payme.handle(parsed, auth);
    await this.events.finish(ev.id, { error: out.error ? String(out.error.code) : null });
    return out;
  }

  @Post('click/prepare')
  @HttpCode(200)
  clickPrepare(@Req() req: FastifyRequest) {
    return this.clickStep(req, 0);
  }

  @Post('click/complete')
  @HttpCode(200)
  clickComplete(@Req() req: FastifyRequest) {
    return this.clickStep(req, 1);
  }

  private async clickStep(req: FastifyRequest, action: 0 | 1) {
    const p = normalizeClick(req.body);
    const ipOk = this.ipOk('click', req);
    const signOk = ipOk && this.click.verifySign(p, action);
    const ev = await this.record(
      'click',
      action === 0 ? 'click.prepare' : 'click.complete',
      req,
      signOk,
    );
    if (!ipOk) {
      await this.events.finish(ev.id, { error: 'ip_denied' });
      return {
        click_trans_id: p.click_trans_id ?? null,
        merchant_trans_id: p.merchant_trans_id ?? null,
        error: -8,
        error_note: 'Error in request from click',
      };
    }
    const out = action === 0 ? await this.click.prepare(p) : await this.click.complete(p);
    await this.events.finish(ev.id, { error: out.error === 0 ? null : String(out.error) });
    return out;
  }

  @Post('uzum/:method')
  async uzumHook(
    @Param('method') method: string,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const m = (UZUM_METHODS as readonly string[]).includes(method) ? (method as UzumMethod) : null;
    const body = req.body === INVALID_JSON ? null : (req.body ?? null);
    const ipOk = this.ipOk('uzum', req);
    const auth =
      ipOk &&
      this.uzum.authorized(req.headers.authorization) &&
      this.uzum.signatureValid(rawBodyOf(req) ?? '', header(req, 'x-signature'));
    const ev = await this.record('uzum', `uzum.${m ?? 'unknown'}`, req, auth);
    let out;
    if (!m) out = { status: 404, body: { status: 'FAILED', errorCode: 10003 } };
    else if (!auth) out = this.uzum.authError(body);
    else out = await this.uzum.handle(m, body);
    await this.events.finish(ev.id, {
      error:
        out.status === 200
          ? null
          : String((out.body as { errorCode?: number }).errorCode ?? out.status),
    });
    void reply.status(out.status);
    return out.body;
  }

  @Post('octo')
  async octoHook(@Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const body = req.body === INVALID_JSON ? null : req.body;
    const ipOk = this.ipOk('card', req);
    const sigOk = ipOk && this.octo.signatureValid(body);
    const ev = await this.record(
      'card',
      `octo.${String((body as { status?: unknown } | null)?.status ?? 'unknown').slice(0, 40)}`,
      req,
      sigOk,
    );
    if (!sigOk) {
      await this.events.finish(ev.id, { error: ipOk ? 'bad_signature' : 'ip_denied' });
      void reply.status(403);
      return { error: 'forbidden' };
    }
    const out = await this.octo.handle(body);
    await this.events.finish(ev.id, { paymentId: out.paymentId, error: out.error ?? null });
    void reply.status(out.status);
    return out.body;
  }

  /**
   * Octo `bind_card` natijasi. Himoya: Octo IP allowlist + manzildagi bir martalik 192-bit `bindId`
   * (faqat Octo'ga server-server yuborilgan, 1 soat). Xom payload'dan karta/token maydonlari tozalanadi.
   */
  @Post('octo/bind/:bindId')
  async octoBindHook(
    @Req() req: FastifyRequest,
    @Param('bindId') bindId: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const body = req.body === INVALID_JSON ? null : req.body;
    const ipOk = this.ipOk('card', req);
    const ev = await this.record(
      'card',
      `octo.bind.${String((body as { status?: unknown } | null)?.status ?? 'unknown').slice(0, 30)}`,
      req,
      ipOk,
    );
    if (!ipOk) {
      await this.events.finish(ev.id, { error: 'ip_denied' });
      void reply.status(403);
      return { error: 'forbidden' };
    }
    const out = await this.methods.octoBindCallback(bindId, body);
    await this.events.finish(ev.id, { error: out.error ?? null });
    void reply.status(out.status);
    return out.body;
  }
}

function header(req: FastifyRequest, name: string): string | undefined {
  const v = req.headers[name];
  return typeof v === 'string' ? v : undefined;
}

/** Click form yoki JSON tanasini satrlar xaritasiga keltirish (imzo satr qiymatlardan hisoblanadi). */
function normalizeClick(body: unknown): ClickParams {
  if (!body || typeof body !== 'object') return {};
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (typeof v === 'string') out.push([k, v]);
    else if (typeof v === 'number' || typeof v === 'boolean') out.push([k, String(v)]);
    else if (Array.isArray(v) && typeof v[0] === 'string') out.push([k, v[0]]);
  }
  return Object.fromEntries(out);
}
