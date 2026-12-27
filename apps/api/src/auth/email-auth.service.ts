import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  LOCALES,
  type AcceptedResult,
  type EmailVerifyResult,
  type Locale,
  type MailTemplate,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { maskEmail } from '../common/security/mask.util';
import { AppConfig } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { EmailTokenService, type EmailTokenPurpose } from './email-token.service';
import { MailerService } from './mail/mailer.service';
import { PasswordService } from './password.service';
import { RateLimiterService } from './rate-limiter.service';
import { SecurityNotifier } from './security-notifier.service';
import { SessionService } from './session.service';
import { TurnstileService } from './turnstile.service';

const ACCEPTED: AcceptedResult = { status: 'accepted' };

/** `Accept-Language` → qo'llab-quvvatlanadigan til (xat shabloni uchun). */
export function pickLocale(req: FastifyRequest | undefined, fallback?: string | null): Locale {
  if (fallback && (LOCALES as readonly string[]).includes(fallback)) return fallback as Locale;
  const header = String(req?.headers['accept-language'] ?? '');
  for (const part of header.split(',')) {
    const tag = part.split(';')[0].trim();
    const exact = LOCALES.find((l) => l.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    if (/^ru/i.test(tag)) return 'ru';
    if (/^en/i.test(tag)) return 'en';
    if (/^uz-cyrl/i.test(tag)) return 'uz-Cyrl';
    if (/^uz/i.test(tag)) return 'uz-Latn';
  }
  return 'uz-Latn';
}

/**
 * Email bilan bog'liq oqimlar: tasdiqlash, parolni tiklash/almashtirish, email almashtirish.
 * Enumeration'ga qarshi: ochiq endpointlar (resend, forgot) doim `202 {status:'accepted'}` qaytaradi;
 * cheklovlar (IP bo'yicha — 429, email bo'yicha — jimgina o'tkazib yuborish) `auth_email_limits` sozlamasidan.
 */
@Injectable()
export class EmailAuthService {
  private readonly logger = new Logger(EmailAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: EmailTokenService,
    private readonly mailer: MailerService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiterService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifier: SecurityNotifier,
    private readonly turnstile: TurnstileService,
    private readonly config: AppConfig,
  ) {}

  // ------------------------------------------------------------------ Tasdiqlash

  /**
   * Tasdiqlash xatini yuboradi (email bo'yicha cooldown/soatlik chegara oshsa — jimgina o'tkazib yuboradi).
   * Ro'yxatdan o'tish, email bog'lash va tasdiqlanmagan email bilan kirishda chaqiriladi.
   */
  async sendVerification(
    identity: { id: string; userId: string; providerUserId: string },
    locale: Locale,
  ): Promise<void> {
    const email = identity.providerUserId;
    if (!(await this.allowSend('verify', email))) return;
    const limits = await this.settings.get('auth_email_limits');
    const token = await this.tokens.issue(
      'verify',
      { userId: identity.userId, email, identityId: identity.id },
      limits.verifyTtlHours * 3600,
    );
    await this.mail(email, 'email_verify', locale, {
      link: this.link('/verify-email', token),
      ttlHours: limits.verifyTtlHours,
    });
  }

  async verifyEmail(token: string, req: FastifyRequest): Promise<EmailVerifyResult> {
    const p = await this.tokens.consume('verify', token);
    const identity = await this.prisma.authIdentity.findFirst({
      where: { id: p.identityId, userId: p.userId, provider: 'email', providerUserId: p.email },
      include: { user: { select: { email: true, deletedAt: true } } },
    });
    if (!identity || identity.user.deletedAt)
      throw Errors.badRequest('INVALID_EMAIL_TOKEN', "Havola noto'g'ri yoki muddati tugagan");
    const now = new Date();
    await this.prisma.authIdentity.update({
      where: { id: identity.id },
      data: { verifiedAt: identity.verifiedAt ?? now },
    });
    await this.adoptPrimaryEmail(p.userId, p.email, identity.user.email);
    await this.audit.log({
      actorUserId: p.userId,
      action: 'auth.email.verify',
      entityType: 'auth_identity',
      entityId: identity.id,
      ...this.meta(req),
    });
    return { status: 'verified', email: p.email };
  }

  async resendVerification(
    emailRaw: string,
    captchaToken: string | undefined,
    req: FastifyRequest,
  ): Promise<AcceptedResult> {
    const email = emailRaw.toLowerCase();
    await this.guardPublic(req, captchaToken);
    const identity = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
      include: { user: { select: { locale: true, deletedAt: true } } },
    });
    if (identity && !identity.verifiedAt && !identity.user.deletedAt) {
      await this.sendVerification(identity, pickLocale(req, identity.user.locale));
    }
    return ACCEPTED;
  }

  // ------------------------------------------------------------------ Parol

  async forgotPassword(
    emailRaw: string,
    captchaToken: string | undefined,
    req: FastifyRequest,
  ): Promise<AcceptedResult> {
    const email = emailRaw.toLowerCase();
    await this.guardPublic(req, captchaToken);
    const identity = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
      include: { user: { select: { locale: true, deletedAt: true, status: true } } },
    });
    if (
      identity &&
      !identity.user.deletedAt &&
      identity.user.status === 'active' &&
      (await this.allowSend('reset', email))
    ) {
      const limits = await this.settings.get('auth_email_limits');
      const token = await this.tokens.issue(
        'reset',
        { userId: identity.userId, email, identityId: identity.id },
        limits.resetTtlMinutes * 60,
      );
      await this.mail(email, 'password_reset', pickLocale(req, identity.user.locale), {
        link: this.link('/reset-password', token),
        ttlMinutes: limits.resetTtlMinutes,
      });
      await this.audit.log({
        actorUserId: identity.userId,
        action: 'auth.password.reset_request',
        entityType: 'user',
        entityId: identity.userId,
        ...this.meta(req),
      });
    }
    return ACCEPTED;
  }

  /**
   * Yangi parol (token bir martalik). Havola emailga kelgani — email egaligining isboti: identifikator tasdiqlanadi.
   * Barcha sessiyalar bekor qilinadi, access tokenlar `tokenVersion` orqali rad etiladi, bloklash tozalanadi.
   */
  async resetPassword(token: string, password: string, req: FastifyRequest): Promise<void> {
    const p = await this.tokens.consume('reset', token);
    const identity = await this.prisma.authIdentity.findFirst({
      where: { id: p.identityId, userId: p.userId, provider: 'email', providerUserId: p.email },
      include: { user: { select: { email: true, deletedAt: true } } },
    });
    if (!identity || identity.user.deletedAt)
      throw Errors.badRequest('INVALID_EMAIL_TOKEN', "Havola noto'g'ri yoki muddati tugagan");
    const now = new Date();
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.$transaction([
      this.prisma.authIdentity.update({
        where: { id: identity.id },
        data: { passwordHash, passwordUpdatedAt: now, verifiedAt: identity.verifiedAt ?? now },
      }),
      this.prisma.user.update({
        where: { id: p.userId },
        data: { failedLoginCount: 0, lockedUntil: null, tokenVersion: { increment: 1 } },
      }),
    ]);
    await this.adoptPrimaryEmail(p.userId, p.email, identity.user.email);
    await this.sessions.revokeAllForUser(p.userId, 'password_changed');
    await this.audit.log({
      actorUserId: p.userId,
      action: 'auth.password.reset',
      entityType: 'user',
      entityId: p.userId,
      ...this.meta(req),
    });
    await this.notifier.notify(p.userId, 'password_reset');
  }

  /** Kirgan foydalanuvchi: joriy parol bilan almashtirish. Joriy sessiyadan boshqalari bekor qilinadi. */
  async changePassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string,
    req: FastifyRequest,
  ): Promise<{ revoked: number }> {
    const r = await this.limiter.hit(`pwchange:${user.id}`, 10, 900);
    if (!r.allowed) throw Errors.tooManyRequests(r.retryAfterSec);
    const identity = await this.prisma.authIdentity.findFirst({
      where: { userId: user.id, provider: 'email' },
    });
    if (!identity?.passwordHash) {
      await this.passwords.verify(null, currentPassword);
      throw Errors.badRequest('NO_PASSWORD', "Akkauntda parol o'rnatilmagan");
    }
    if (!(await this.passwords.verify(identity.passwordHash, currentPassword))) {
      throw Errors.unauthorized("Parol noto'g'ri", 'INVALID_CREDENTIALS');
    }
    await this.prisma.authIdentity.update({
      where: { id: identity.id },
      data: { passwordHash: await this.passwords.hash(newPassword), passwordUpdatedAt: new Date() },
    });
    await this.tokens.revokeFor('reset', user.id);
    const revoked = await this.sessions.revokeAllForUser(
      user.id,
      'password_changed',
      user.sessionId,
    );
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.password.change',
      entityType: 'user',
      entityId: user.id,
      meta: { revokedSessions: revoked },
      ...this.meta(req),
    });
    await this.notifier.notify(user.id, 'password_changed');
    return { revoked };
  }

  // ------------------------------------------------------------------ Email almashtirish

  /**
   * Yangi manzilga tasdiqlash havolasi (step-up bilan chaqiriladi). Manzil band bo'lsa ham javob bir xil
   * (xat yuborilmaydi) — boshqa akkauntlar mavjudligi oshkor bo'lmaydi.
   */
  async requestEmailChange(
    user: AuthUser,
    newEmailRaw: string,
    req: FastifyRequest,
  ): Promise<AcceptedResult> {
    const newEmail = newEmailRaw.toLowerCase();
    const r = await this.limiter.hit(`email-change:${user.id}`, 5, 3600);
    if (!r.allowed) throw Errors.tooManyRequests(r.retryAfterSec);
    const identity = await this.prisma.authIdentity.findFirst({
      where: { userId: user.id, provider: 'email' },
    });
    if (!identity)
      throw Errors.badRequest(
        'NO_EMAIL_IDENTITY',
        "Akkauntda email bilan kirish usuli yo'q (avval emailni bog'lang)",
      );
    if (identity.providerUserId === newEmail)
      throw Errors.badRequest('SAME_EMAIL', 'Bu sizning joriy emailingiz');
    if (!(await this.emailTaken(newEmail, user.id)) && (await this.allowSend('change', newEmail))) {
      const limits = await this.settings.get('auth_email_limits');
      const u = await this.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { locale: true },
      });
      const token = await this.tokens.issue(
        'change',
        { userId: user.id, email: newEmail, identityId: identity.id },
        limits.changeTtlMinutes * 60,
      );
      await this.mail(newEmail, 'email_change_verify', pickLocale(req, u.locale), {
        link: this.link('/confirm-email', token),
        ttlMinutes: limits.changeTtlMinutes,
      });
    }
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.email.change_request',
      entityType: 'user',
      entityId: user.id,
      meta: { to: maskEmail(newEmail) },
      ...this.meta(req),
    });
    return ACCEPTED;
  }

  async confirmEmailChange(token: string, req: FastifyRequest): Promise<EmailVerifyResult> {
    const p = await this.tokens.consume('change', token);
    const identity = await this.prisma.authIdentity.findFirst({
      where: { id: p.identityId, userId: p.userId, provider: 'email' },
      include: { user: { select: { email: true, locale: true, deletedAt: true } } },
    });
    if (!identity || identity.user.deletedAt)
      throw Errors.badRequest('INVALID_EMAIL_TOKEN', "Havola noto'g'ri yoki muddati tugagan");
    if (await this.emailTaken(p.email, p.userId))
      throw Errors.conflict('EMAIL_IN_USE', "Bu email boshqa akkauntga bog'langan");
    const oldEmail = identity.providerUserId;
    const now = new Date();
    try {
      await this.prisma.$transaction([
        this.prisma.authIdentity.update({
          where: { id: identity.id },
          data: { providerUserId: p.email, email: p.email, verifiedAt: now },
        }),
        this.prisma.user.update({
          where: { id: p.userId },
          data: { email: p.email, emailVerifiedAt: now },
        }),
      ]);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw Errors.conflict('EMAIL_IN_USE', "Bu email boshqa akkauntga bog'langan");
      throw e;
    }
    await this.tokens.revokeFor('reset', p.userId);
    // Eski manzil egasi xabardor bo'lsin (akkaunt egallab olinganini sezishi uchun).
    await this.mail(oldEmail, 'email_changed_notice', pickLocale(req, identity.user.locale), {
      newEmail: maskEmail(p.email),
    }).catch(() => undefined);
    await this.audit.log({
      actorUserId: p.userId,
      action: 'auth.email.change',
      entityType: 'auth_identity',
      entityId: identity.id,
      meta: { from: maskEmail(oldEmail), to: maskEmail(p.email) },
      ...this.meta(req),
    });
    await this.notifier.notify(p.userId, 'email_changed');
    return { status: 'verified', email: p.email };
  }

  // ------------------------------------------------------------------ Yordamchilar

  /** Email boshqa (o'chirilmagan) foydalanuvchiga tegishlimi. */
  private async emailTaken(email: string, exceptUserId: string): Promise<boolean> {
    const [identity, user] = await Promise.all([
      this.prisma.authIdentity.findUnique({
        where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
        select: { userId: true },
      }),
      this.prisma.user.findFirst({
        where: { email, deletedAt: null, id: { not: exceptUserId } },
        select: { id: true },
      }),
    ]);
    return Boolean((identity && identity.userId !== exceptUserId) || user);
  }

  /** Tasdiqlangan emailni asosiy email sifatida o'rnatadi (bo'sh yoki aynan shu bo'lsa va boshqada band bo'lmasa). */
  private async adoptPrimaryEmail(userId: string, email: string, current: string | null) {
    if (current && current !== email) return;
    if (
      !current &&
      (await this.prisma.user.findFirst({
        where: { email, deletedAt: null, id: { not: userId } },
        select: { id: true },
      }))
    )
      return;
    await this.prisma.user.update({
      where: { id: userId },
      data: { email, emailVerifiedAt: new Date() },
    });
  }

  /** IP bo'yicha soatlik chegara (429) va captcha (`otp_captcha_mode` bo'yicha, IP chegarasidan oshganda). */
  private async guardPublic(req: FastifyRequest, captchaToken: string | undefined) {
    const ip = requestMeta(req).ip ?? 'unknown';
    const limits = await this.settings.get('auth_email_limits');
    const r = await this.limiter.hit(`email-ip:${ip}`, limits.perIpPerHour, 3600);
    if (!r.allowed) throw Errors.tooManyRequests(r.retryAfterSec);
    const mode = await this.settings.get('otp_captcha_mode');
    if (mode !== 'off' && this.turnstile.enabled) {
      const threshold = await this.settings.get('otp_captcha_ip_threshold');
      if (
        (mode === 'always' || r.count > threshold) &&
        !(await this.turnstile.verify(captchaToken, ip))
      ) {
        throw Errors.badRequest('CAPTCHA_REQUIRED', 'Captcha tasdiqlash talab qilinadi');
      }
    }
  }

  /** Email bo'yicha cooldown va soatlik chegara. Oshsa false (javob baribir bir xil). */
  private async allowSend(purpose: EmailTokenPurpose, email: string): Promise<boolean> {
    const limits = await this.settings.get('auth_email_limits');
    const cooldown = await this.limiter.hit(
      `email-send:${purpose}:${email}`,
      1,
      limits.resendCooldownSec,
    );
    if (!cooldown.allowed) return false;
    const hourly = await this.limiter.hit(`email-send-h:${email}`, limits.perEmailPerHour, 3600);
    return hourly.allowed;
  }

  private async mail(
    to: string,
    template: MailTemplate,
    locale: Locale,
    params: Record<string, string | number>,
  ) {
    try {
      await this.mailer.send({ to, template, locale, params });
    } catch (err) {
      this.logger.error(
        { err: (err as Error).message, to: maskEmail(to), template },
        'Xat yuborilmadi',
      );
      throw err;
    }
  }

  /**
   * SEC2-N07: token URL fragmentida (`#token=`) — fragment serverga, proksi/CDN loglariga va `Referer`ga tushmaydi.
   * Web sahifa uni klientda o'qib POST qiladi va tarixdan o'chiradi (eski `?token=` havolalar ham ishlaydi).
   */
  private link(path: string, token: string): string {
    const base = this.config.get('WEB_PUBLIC_URL').replace(/\/$/, '');
    return `${base}${path}#token=${encodeURIComponent(token)}`;
  }

  private meta(req: FastifyRequest) {
    const m = requestMeta(req);
    return { ip: m.ip, userAgent: m.userAgent, requestId: m.requestId };
  }
}
