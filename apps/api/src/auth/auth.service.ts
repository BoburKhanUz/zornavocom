import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type AuthProvider, type Session } from '@prisma/client';
import type {
  AppleLogin,
  AuthResult,
  EmailLogin,
  EmailRegister,
  IdentityInfo,
  PhoneOtpVerify,
  SessionInfo,
  StepUpRequest,
  TelegramLogin,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import Redis from 'ioredis';
import { IntegrationConfigService } from '../integrations/integration-config.service';
import { AppConfig } from '../config/app-config.service';
import { AppException, Errors } from '../common/errors/app-exception';
import { isStaff, type AuthUser } from '../common/security/auth-user';
import { maskEmail, maskPhone } from '../common/security/mask.util';
import { sha256Hex } from '../common/security/crypto.util';
import { deviceLabel } from '../common/http/device-label';
import { requestMeta, type RequestMeta } from '../common/http/request-meta';
import { AuditService } from '../audit/audit.service';
import { LegalAcceptanceService } from '../legal/legal-acceptance.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { UsersService } from '../users/users.service';
import {
  assertCsrf,
  clearAuthCookies,
  readRefreshCookie,
  setAuthCookies,
  wantsCookieTransport,
} from './auth-cookies';
import { EmailAuthService, pickLocale } from './email-auth.service';
import { MfaEnrolmentService } from './mfa-enrolment.service';
import { MfaService } from './mfa.service';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { RateLimiterService } from './rate-limiter.service';
import { SecurityNotifier } from './security-notifier.service';
import { SessionService } from './session.service';
import { AppleVerifier } from './strategies/apple.verifier';
import { GoogleVerifier } from './strategies/google.verifier';
import { TELEGRAM_MAX_AGE_SEC, verifyTelegramLogin } from './strategies/telegram.verifier';
import { TokenService } from './token.service';

/** Xodimlar uchun 2FA tasdig'i shuncha vaqt amal qiladi. */
const MFA_VALIDITY_MS = 12 * 3600 * 1000;
/** 2FA omilini almashtirish/qo'shish uchun step-up shu soniyadan eski bo'lmasligi kerak. */
const MFA_CHANGE_STEP_UP_SEC = 300;
/** Email kirish: (email, IP) juftligi bo'yicha bloklash oynasi. */
const LOGIN_FAIL_WINDOW_SEC = 3600;
/** Akkaunt bo'yicha (taqsimlangan hujum) bloklash chegarasi = password_max_failed_attempts × shu koeffitsient. */
const ACCOUNT_LOCK_FACTOR = 4;

/** Email ro'yxatdan o'tish javobi: email mavjudmi-yo'qmi — bir xil (enumeration yo'q). */
export interface RegisterAccepted {
  status: 'accepted';
}

interface HttpCtx {
  req: FastifyRequest;
  reply: FastifyReply;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly otp: OtpService,
    private readonly passwords: PasswordService,
    private readonly mfa: MfaService,
    private readonly google: GoogleVerifier,
    private readonly limiter: RateLimiterService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    private readonly notifier: SecurityNotifier,
    private readonly enrolment: MfaEnrolmentService,
    private readonly apple: AppleVerifier,
    private readonly emailAuth: EmailAuthService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly integrations: IntegrationConfigService,
    private readonly legal: LegalAcceptanceService,
  ) {}

  // ------------------------------------------------------------------ Telefon

  requestPhoneOtp(phone: string, captchaToken: string | undefined, req: FastifyRequest) {
    return this.otp.request(phone, 'login', requestMeta(req), { captchaToken });
  }

  async verifyPhoneOtp(body: PhoneOtpVerify, ctx: HttpCtx): Promise<AuthResult> {
    await this.otp.verify(body.phone, 'login', body.code);
    const { userId, isNew } = await this.findOrCreateByIdentity('phone', body.phone, {
      displayName: body.displayName ?? 'Tinglovchi',
      phone: body.phone,
      verified: true,
    });
    if (!isNew)
      await this.legal.recordFirstLogin(userId, requestMeta(ctx.req), pickLocale(ctx.req));
    return this.startSession(userId, ctx, isNew);
  }

  /**
   * Admin artist sahifasini biriktirayotgan raqam egasi (kod tekshirilgandan KEYIN chaqiriladi). Akkaunt bo'lmasa
   * ochiladi — egasi keyin shu raqam bilan kirganda aynan shu akkauntga tushadi. Sessiya ochilmaydi.
   */
  async accountForVerifiedPhone(phone: string, displayName: string) {
    const { userId, isNew } = await this.findOrCreateByIdentity('phone', phone, {
      displayName,
      phone,
      verified: true,
    });
    await this.users.assertCanLogin(await this.users.findActiveById(userId));
    return { userId, isNew };
  }

  // ------------------------------------------------------------------ Email

  /**
   * Ro'yxatdan o'tish. Javob har doim bir xil (`202 {status:'accepted'}`), sessiya ochilmaydi: klient keyin
   * `/auth/email/login` chaqiradi. Email band bo'lsa yangi akkaunt yaratilmaydi, egasiga xavfsizlik xabari yuboriladi.
   * Vaqt farqini kamaytirish uchun ikkala holatda ham argon2 xesh hisoblanadi.
   */
  async registerEmail(body: EmailRegister, req?: FastifyRequest): Promise<RegisterAccepted> {
    const email = body.email.toLowerCase();
    const passwordHash = await this.passwords.hash(body.password);
    const exists = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
      select: { userId: true },
    });
    if (exists) {
      await this.notifier.notify(exists.userId, 'register_attempt_existing_email', {});
      return { status: 'accepted' };
    }
    const emailFree = !(await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true },
    }));
    const locale = pickLocale(req);
    try {
      const user = await this.prisma.user.create({
        data: {
          displayName: body.displayName,
          email: emailFree ? email : null,
          locale,
          roles: { create: { role: 'listener' } },
          identities: {
            create: {
              provider: 'email',
              providerUserId: email,
              email,
              passwordHash,
              passwordUpdatedAt: new Date(),
            },
          },
        },
        include: { identities: true },
      });
      // Ro'yxatdan o'tish shakli: "davom etish orqali shartlarga rozilik bildirasiz" — joriy versiyalar qayd etiladi.
      await this.legal.recordRegistration(user.id, req ? requestMeta(req) : {}, locale);
      // Kirish email tasdiqlangandan keyin ochiladi (EMAIL_NOT_VERIFIED).
      await this.emailAuth.sendVerification(user.identities[0], locale);
    } catch (e) {
      // Parallel ro'yxatdan o'tish — natija baribir bir xil.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
    return { status: 'accepted' };
  }

  /**
   * Email + parol. Noma'lum email, noto'g'ri parol va bloklangan holat — bir xil javob (`401 INVALID_CREDENTIALS`).
   * Bloklash asosan (email, IP) juftligi bo'yicha (begona IP'dan urinishlar egasini bloklay olmaydi);
   * akkaunt bo'yicha umumiy blok faqat ancha yuqori chegarada (taqsimlangan hujum).
   */
  async loginEmail(body: EmailLogin, ctx: HttpCtx): Promise<AuthResult> {
    const email = body.email.toLowerCase();
    const ip = requestMeta(ctx.req).ip ?? 'unknown';
    const pairKey = `login:${email}:${ip}`;
    const invalid = () => Errors.unauthorized("Email yoki parol noto'g'ri", 'INVALID_CREDENTIALS');
    const identity = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
      include: { user: true },
    });
    const user = identity?.user;
    const pairLocked = (await this.limiter.lockTtl(pairKey)) > 0;
    const accountLocked = Boolean(user?.lockedUntil && user.lockedUntil > new Date());
    if (pairLocked || accountLocked) {
      // Parolni tekshirmasdan ham bir xil vaqt sarflaymiz va bir xil javob qaytaramiz.
      await this.passwords.verify(null, body.password);
      throw invalid();
    }
    const ok = await this.passwords.verify(identity?.passwordHash, body.password);
    if (!ok || !identity || !user) {
      await this.registerFailedLogin(
        pairKey,
        user ? { id: user.id, failed: user.failedLoginCount + 1 } : null,
      );
      throw invalid();
    }
    if (identity.passwordHash && this.passwords.needsRehash(identity.passwordHash)) {
      await this.prisma.authIdentity.update({
        where: { id: identity.id },
        data: { passwordHash: await this.passwords.hash(body.password) },
      });
    }
    await this.limiter.reset(pairKey, LOGIN_FAIL_WINDOW_SEC);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
    if (!identity.verifiedAt) {
      // Parol to'g'ri (egasi) — holatni aytish xavfsiz. Tasdiqlash xati qayta yuboriladi (cooldown bilan).
      await this.emailAuth.sendVerification(identity, pickLocale(ctx.req, user.locale));
      throw Errors.forbidden(
        'Email manzil tasdiqlanmagan. Pochtangizdagi havolani oching',
        'EMAIL_NOT_VERIFIED',
      );
    }
    await this.prisma.authIdentity.update({
      where: { id: identity.id },
      data: { lastLoginAt: new Date() },
    });
    return this.startSession(user.id, ctx, false);
  }

  private async registerFailedLogin(
    pairKey: string,
    account: { id: string; failed: number } | null,
  ) {
    const max = await this.settings.get('password_max_failed_attempts');
    const { count } = await this.limiter.hit(
      pairKey,
      Number.MAX_SAFE_INTEGER,
      LOGIN_FAIL_WINDOW_SEC,
    );
    if (count >= max)
      await this.limiter.setLock(pairKey, Math.min(60 * 2 ** (count - max), 86_400));
    if (!account) return;
    const accountMax = max * ACCOUNT_LOCK_FACTOR;
    const lockedUntil =
      account.failed >= accountMax
        ? new Date(Date.now() + Math.min(60_000 * 2 ** (account.failed - accountMax), 86_400_000))
        : null;
    await this.prisma.user.update({
      where: { id: account.id },
      data: { failedLoginCount: account.failed, lockedUntil },
    });
  }

  // ------------------------------------------------------------------ Google / Telegram

  async loginGoogle(idToken: string, ctx: HttpCtx): Promise<AuthResult> {
    const profile = await this.google.verify(idToken);
    await this.assertNoAccountWithEmail(
      'google',
      profile.sub,
      profile.emailVerified ? profile.email : null,
    );
    const { userId, isNew } = await this.findOrCreateByIdentity('google', profile.sub, {
      displayName: profile.name ?? 'Tinglovchi',
      // Email faqat Google tasdiqlagan bo'lsa saqlanadi. Mavjud akkauntga email orqali avtomatik bog'lanmaydi
      // (akkauntni egallab olishga qarshi) — bog'lash faqat kirgan foydalanuvchi tomonidan /auth/link/google orqali.
      email: profile.emailVerified ? profile.email : null,
      profile: { name: profile.name, picture: profile.picture, email: profile.email },
      verified: true,
    });
    return this.startSession(userId, ctx, isNew);
  }

  /**
   * Sign in with Apple. Ism faqat birinchi kirishda keladi (`fullName`). Email (Apple tasdiqlagan, relay bo'lishi
   * mumkin) faqat yangi akkauntda saqlanadi; mavjud akkauntga avtomatik bog'lanmaydi (Google bilan bir xil qoida).
   */
  async loginApple(body: AppleLogin, ctx: HttpCtx): Promise<AuthResult> {
    const p = await this.apple.verify(body.identityToken, body.nonce);
    const email = p.emailVerified ? p.email : null;
    await this.assertNoAccountWithEmail('apple', p.sub, email);
    const name = [body.fullName?.givenName, body.fullName?.familyName]
      .filter(Boolean)
      .join(' ')
      .trim();
    const { userId, isNew } = await this.findOrCreateByIdentity('apple', p.sub, {
      displayName: (name || 'Tinglovchi').slice(0, 80),
      email,
      profile: { privateEmail: p.isPrivateEmail, ...(name ? { name } : {}) },
      verified: true,
    });
    return this.startSession(userId, ctx, isNew);
  }

  async linkApple(user: AuthUser, body: AppleLogin, req: FastifyRequest): Promise<IdentityInfo[]> {
    const p = await this.apple.verify(body.identityToken, body.nonce);
    const identity = await this.linkIdentity(user.id, 'apple', p.sub, {
      email: p.emailVerified ? p.email : null,
      verified: true,
      profile: { privateEmail: p.isPrivateEmail },
    });
    await this.onLinked(user, identity, req);
    return this.listIdentities(user.id);
  }

  /**
   * Akkaunt bog'lash qoidasi: provayder (Google/Apple) tasdiqlagan email mavjud akkauntda tasdiqlangan bo'lsa,
   * yangi akkaunt yaratilmaydi va avtomatik bog'lanmaydi — `409 ACCOUNT_EXISTS` (details.methods — mavjud usullar).
   * Foydalanuvchi eski usul bilan kirib, Sozlamalarda bog'laydi. Provayder identifikatori allaqachon bor bo'lsa — oddiy kirish.
   */
  private async assertNoAccountWithEmail(
    provider: AuthProvider,
    providerUserId: string,
    email: string | null,
  ): Promise<void> {
    if (!email) return;
    const known = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider, providerUserId } },
      select: { id: true },
    });
    if (known) return;
    const owner =
      (await this.prisma.user.findFirst({
        where: { email, emailVerifiedAt: { not: null }, deletedAt: null },
        select: { id: true },
      })) ??
      (await this.prisma.authIdentity
        .findFirst({
          where: { email, verifiedAt: { not: null }, user: { deletedAt: null } },
          select: { userId: true },
        })
        .then((i) => (i ? { id: i.userId } : null)));
    if (!owner) return;
    const methods = await this.prisma.authIdentity.findMany({
      where: { userId: owner.id },
      select: { provider: true },
      distinct: ['provider'],
    });
    throw new AppException(
      HttpStatus.CONFLICT,
      'ACCOUNT_EXISTS',
      "Bu email bilan akkaunt mavjud. Avval o'sha usul bilan kiring va Sozlamalarda bog'lang",
      {
        methods: methods.map((m) => m.provider),
      },
    );
  }

  async loginTelegram(data: TelegramLogin, ctx: HttpCtx): Promise<AuthResult> {
    await this.assertTelegram(data);
    const name =
      [data.first_name, data.last_name].filter(Boolean).join(' ') || data.username || 'Tinglovchi';
    const { userId, isNew } = await this.findOrCreateByIdentity('telegram', String(data.id), {
      displayName: name.slice(0, 80),
      profile: {
        username: data.username,
        firstName: data.first_name,
        lastName: data.last_name,
        photoUrl: data.photo_url,
      },
      verified: true,
    });
    return this.startSession(userId, ctx, isNew);
  }

  /**
   * Telegram bot orqali kirish: raqam Telegram tomonidan tasdiqlangan (odam o'z kontaktini yuborgan). Tartib:
   * 1) shu Telegram allaqachon biror akkauntga bog'langan bo'lsa — o'sha; 2) raqam bo'yicha akkaunt (SMS bilan
   * ochilgan bo'lsa ham) — Telegram unga bog'lanadi; 3) yangi akkaunt. Chet el raqami faqat Telegram usuli bilan
   * saqlanadi (telefon usuli `otp_allowed_phone_prefixes` bilan cheklangan).
   */
  async loginTelegramBot(
    p: { telegramId: string; phone: string; name: string; username: string | null },
    ctx: HttpCtx,
  ): Promise<AuthResult> {
    const profile = { username: p.username, firstName: p.name };
    const displayName = p.name.slice(0, 80) || 'Tinglovchi';
    const byTelegram = await this.prisma.authIdentity.findUnique({
      where: {
        provider_providerUserId: { provider: 'telegram', providerUserId: p.telegramId },
      },
      select: { id: true },
    });
    const prefixes = await this.settings.get('otp_allowed_phone_prefixes');
    if (byTelegram || !prefixes.some((x) => p.phone.startsWith(x))) {
      const r = await this.findOrCreateByIdentity('telegram', p.telegramId, {
        displayName,
        profile,
        verified: true,
      });
      return this.startSession(r.userId, ctx, r.isNew);
    }
    const r = await this.findOrCreateByIdentity('phone', p.phone, {
      displayName,
      phone: p.phone,
      verified: true,
    });
    // Akkauntda boshqa Telegram bog'langan bo'lsa tegilmaydi — egasi Sozlamalarda o'zi almashtiradi.
    const other = await this.prisma.authIdentity.count({
      where: { userId: r.userId, provider: 'telegram' },
    });
    if (!other) {
      await this.prisma.authIdentity.createMany({
        data: [
          {
            userId: r.userId,
            provider: 'telegram',
            providerUserId: p.telegramId,
            verifiedAt: new Date(),
            profile,
            lastLoginAt: new Date(),
          },
        ],
        skipDuplicates: true,
      });
      if (!r.isNew)
        await this.notifier.notify(r.userId, 'login_method_linked', { provider: 'telegram' });
    }
    return this.startSession(r.userId, ctx, r.isNew);
  }

  /** Imzo, `auth_date` (maks. 10 daqiqa) va qayta ishlatish (Redis'da ishlatilgan hash'lar) tekshiruvi. */
  private async assertTelegram(data: TelegramLogin) {
    // Bot tokeni: seyf (`messaging.telegram`) > env (TELEGRAM_BOT_TOKEN).
    const botToken = (await this.integrations.get('messaging.telegram')).botToken ?? '';
    const res = verifyTelegramLogin(data, botToken);
    if (!res.ok) {
      if (res.reason === 'not_configured')
        throw Errors.serviceUnavailable(
          'TELEGRAM_NOT_CONFIGURED',
          'Telegram orqali kirish sozlanmagan',
        );
      if (res.reason === 'expired')
        throw Errors.unauthorized("Telegram ma'lumoti eskirgan", 'TELEGRAM_AUTH_EXPIRED');
      throw Errors.unauthorized("Telegram imzosi noto'g'ri", 'INVALID_TELEGRAM_HASH');
    }
    let fresh: string | null;
    try {
      fresh = await this.redis.set(
        `tg:used:${data.hash.toLowerCase()}`,
        '1',
        'EX',
        TELEGRAM_MAX_AGE_SEC + 600,
        'NX',
      );
    } catch {
      throw Errors.serviceUnavailable(
        'TELEGRAM_UNAVAILABLE',
        'Telegram orqali kirish vaqtincha mavjud emas',
      );
    }
    if (fresh !== 'OK')
      throw Errors.unauthorized(
        "Telegram ma'lumoti allaqachon ishlatilgan",
        'TELEGRAM_AUTH_REPLAYED',
      );
  }

  // ------------------------------------------------------------------ Tokenlar

  async refresh(bodyToken: string | undefined, ctx: HttpCtx): Promise<AuthResult> {
    let token = bodyToken;
    let viaCookie = false;
    if (!token) {
      token = readRefreshCookie(ctx.req, this.config);
      viaCookie = Boolean(token);
      if (token) assertCsrf(ctx.req, this.config, this.tokens.parseRefresh(token)?.sessionId);
    }
    if (!token) throw Errors.unauthorized("Refresh token yo'q", 'INVALID_REFRESH_TOKEN');
    const { session, refreshToken } = await this.sessions.rotate(token, requestMeta(ctx.req));
    const user = await this.users.findActiveById(session.userId);
    try {
      await this.users.assertCanLogin(user);
    } catch (e) {
      await this.sessions.revoke(session.id, 'account_blocked');
      throw e;
    }
    return this.buildResult(session, refreshToken, viaCookie ? 'cookie' : 'bearer', ctx);
  }

  async logout(
    user: AuthUser | undefined,
    bodyToken: string | undefined,
    ctx: HttpCtx,
  ): Promise<void> {
    let sessionId = user?.sessionId;
    if (!sessionId) {
      const token = bodyToken ?? readRefreshCookie(ctx.req, this.config);
      const parsedId = token ? this.tokens.parseRefresh(token)?.sessionId : undefined;
      if (!bodyToken && token) assertCsrf(ctx.req, this.config, parsedId);
      // Kirmagan holda faqat haqiqiy refresh token egasi sessiyani yopadi: tokendagi sessiya ID'si yetarli emas
      // (aks holda ID'ni bilgan har kim boshqaning sessiyasini bekor qila olardi).
      sessionId = token && (await this.sessions.matchesRefresh(token)) ? parsedId : undefined;
    }
    if (sessionId) await this.sessions.revoke(sessionId, 'logout');
    clearAuthCookies(ctx.req, ctx.reply, this.config);
  }

  /** Hamma qurilmalardan chiqish: joriy sessiya ham bekor qilinadi, cookie'lar tozalanadi. */
  async logoutAll(user: AuthUser, ctx: HttpCtx): Promise<number> {
    const revoked = await this.sessions.revokeAllForUser(user.id, 'logout');
    clearAuthCookies(ctx.req, ctx.reply, this.config);
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.logout_all',
      entityType: 'user',
      entityId: user.id,
      meta: { revoked },
      ...this.auditMeta(ctx.req),
    });
    return revoked;
  }

  async listSessions(user: AuthUser): Promise<SessionInfo[]> {
    const rows = await this.prisma.session.findMany({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
    });
    return rows.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      platform: s.platform,
      ip: s.ip,
      city: s.city,
      countryCode: s.countryCode,
      userAgent: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt.toISOString(),
      current: s.id === user.sessionId,
    }));
  }

  /** Faqat o'z sessiyasi. Boshqaning sessiyasi — 404 (IDOR'ga qarshi, mavjudligini ham oshkor qilmaydi). */
  async revokeSession(user: AuthUser, sessionId: string): Promise<void> {
    const s = await this.prisma.session.findFirst({
      where: { id: sessionId, userId: user.id, revokedAt: null },
      select: { id: true },
    });
    if (!s) throw Errors.notFound('Sessiya topilmadi');
    await this.sessions.revoke(s.id, 'user_revoked');
  }

  async revokeOtherSessions(user: AuthUser): Promise<number> {
    return this.sessions.revokeAllForUser(user.id, 'user_revoked', user.sessionId);
  }

  // ------------------------------------------------------------------ Identifikatorlar

  async listIdentities(userId: string): Promise<IdentityInfo[]> {
    const rows = await this.prisma.authIdentity.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((i) => ({
      id: i.id,
      provider: i.provider,
      label:
        i.provider === 'phone'
          ? maskPhone(i.providerUserId)
          : i.provider === 'email'
            ? maskEmail(i.providerUserId)
            : i.provider === 'telegram'
              ? `Telegram${(i.profile as { username?: string } | null)?.username ? ` @${(i.profile as { username: string }).username}` : ''}`
              : i.provider === 'google'
                ? `Google${i.email ? ` (${maskEmail(i.email)})` : ''}`
                : 'Apple',
      createdAt: i.createdAt.toISOString(),
      lastLoginAt: i.lastLoginAt?.toISOString() ?? null,
      verified: Boolean(i.verifiedAt),
      detail: identityDetail(i.provider, i.providerUserId, i.email, i.profile),
      ...(i.provider === 'apple'
        ? { privateRelay: Boolean((i.profile as { privateEmail?: boolean } | null)?.privateEmail) }
        : {}),
    }));
  }

  requestLinkPhoneOtp(user: AuthUser, phone: string, req: FastifyRequest) {
    return this.otp.request(phone, 'link_phone', requestMeta(req), { userId: user.id });
  }

  /** Kod aynan shu foydalanuvchi so'ragan bo'lishi shart (otp.userId === user.id). */
  async linkPhone(
    user: AuthUser,
    phone: string,
    code: string,
    req: FastifyRequest,
  ): Promise<IdentityInfo[]> {
    await this.otp.verify(phone, 'link_phone', code, { userId: user.id });
    const identity = await this.linkIdentity(user.id, 'phone', phone, { verified: true });
    const taken = await this.prisma.user.findFirst({
      where: { phone, deletedAt: null },
      select: { id: true },
    });
    if (!taken)
      await this.prisma.user.update({
        where: { id: user.id },
        data: { phone, phoneVerifiedAt: new Date() },
      });
    await this.onLinked(user, identity, req);
    return this.listIdentities(user.id);
  }

  async linkEmail(
    user: AuthUser,
    emailRaw: string,
    password: string,
    req: FastifyRequest,
  ): Promise<IdentityInfo[]> {
    const email = emailRaw.toLowerCase();
    const identity = await this.linkIdentity(user.id, 'email', email, {
      email,
      passwordHash: await this.passwords.hash(password),
    });
    await this.onLinked(user, identity, req);
    // Bog'langan email tasdiqlanmaguncha u bilan kirib bo'lmaydi va u akkauntning asosiy emaili bo'lmaydi
    // (havola ochilganda `adoptPrimaryEmail` qabul qiladi) — begona manzilni "egallab" bo'lmaydi.
    if (identity.created) {
      const u = await this.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { locale: true },
      });
      await this.emailAuth.sendVerification(
        { id: identity.id, userId: user.id, providerUserId: email },
        pickLocale(req, u.locale),
      );
    }
    return this.listIdentities(user.id);
  }

  async linkGoogle(user: AuthUser, idToken: string, req: FastifyRequest): Promise<IdentityInfo[]> {
    const p = await this.google.verify(idToken);
    // Email faqat Google tasdiqlagan bo'lsa saqlanadi (login bilan bir xil qoida).
    const identity = await this.linkIdentity(user.id, 'google', p.sub, {
      email: p.emailVerified ? p.email : null,
      verified: true,
      profile: { name: p.name, picture: p.picture },
    });
    await this.onLinked(user, identity, req);
    return this.listIdentities(user.id);
  }

  async linkTelegram(
    user: AuthUser,
    data: TelegramLogin,
    req: FastifyRequest,
  ): Promise<IdentityInfo[]> {
    await this.assertTelegram(data);
    const identity = await this.linkIdentity(user.id, 'telegram', String(data.id), {
      verified: true,
      profile: { username: data.username, firstName: data.first_name, lastName: data.last_name },
    });
    await this.onLinked(user, identity, req);
    return this.listIdentities(user.id);
  }

  /** Yangi kirish usuli: audit + foydalanuvchiga xavfsizlik bildirishnomasi. */
  private async onLinked(
    user: AuthUser,
    identity: { id: string; provider: AuthProvider; created: boolean },
    req: FastifyRequest,
  ) {
    if (!identity.created) return;
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.identity.link',
      entityType: 'auth_identity',
      entityId: identity.id,
      meta: { provider: identity.provider },
      ...this.auditMeta(req),
    });
    await this.notifier.notify(user.id, 'login_method_linked', { provider: identity.provider });
  }

  /**
   * Kirish usulini uzish. Qolgan usullar orasida kamida bittasi TASDIQLANGAN bo'lishi shart (tasdiqlanmagan email
   * bilan kirib bo'lmaydi — akkaunt qulflanib qolmasin). Parallel so'rovlar foydalanuvchi qatori qulfi bilan ketma-ket.
   * Telefon/email uzilsa, u akkauntning asosiy telefoni/emaili bo'lsa — tozalanadi (SMS step-up eski raqamga ketmasin).
   */
  async unlinkIdentity(
    user: AuthUser,
    identityId: string,
    meta: RequestMeta,
  ): Promise<IdentityInfo[]> {
    const target = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      const identities = await tx.authIdentity.findMany({ where: { userId: user.id } });
      const found = identities.find((i) => i.id === identityId);
      if (!found) throw Errors.notFound('Kirish usuli topilmadi');
      if (!identities.some((i) => i.id !== found.id && i.verifiedAt)) {
        throw Errors.badRequest('LAST_IDENTITY', "Oxirgi kirish usulini o'chirib bo'lmaydi");
      }
      await tx.authIdentity.delete({ where: { id: found.id } });
      if (found.provider === 'phone') {
        await tx.user.updateMany({
          where: { id: user.id, phone: found.providerUserId },
          data: { phone: null, phoneVerifiedAt: null },
        });
      } else if (found.provider === 'email') {
        await tx.user.updateMany({
          where: { id: user.id, email: found.providerUserId },
          data: { email: null, emailVerifiedAt: null },
        });
      }
      return found;
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.identity.unlink',
      entityType: 'auth_identity',
      entityId: target.id,
      meta: { provider: target.provider },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    await this.notifier.notify(user.id, 'login_method_unlinked', { provider: target.provider });
    return this.listIdentities(user.id);
  }

  private async linkIdentity(
    userId: string,
    provider: AuthProvider,
    providerUserId: string,
    extra: {
      email?: string | null;
      passwordHash?: string;
      verified?: boolean;
      profile?: Record<string, unknown>;
    },
  ) {
    const existing = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider, providerUserId } },
    });
    if (existing && existing.userId !== userId)
      throw Errors.conflict('IDENTITY_IN_USE', "Bu kirish usuli boshqa akkauntga bog'langan");
    if (existing) return { id: existing.id, provider, created: false };
    const sameProvider = await this.prisma.authIdentity.count({ where: { userId, provider } });
    if (sameProvider > 0)
      throw Errors.conflict(
        'PROVIDER_ALREADY_LINKED',
        "Bu turdagi kirish usuli allaqachon bog'langan",
      );
    const created = await this.prisma.authIdentity.create({
      data: {
        userId,
        provider,
        providerUserId,
        email: extra.email ?? null,
        passwordHash: extra.passwordHash,
        passwordUpdatedAt: extra.passwordHash ? new Date() : null,
        verifiedAt: extra.verified ? new Date() : null,
        profile: (extra.profile as Prisma.InputJsonValue | undefined) ?? undefined,
      },
    });
    return { id: created.id, provider, created: true };
  }

  // ------------------------------------------------------------------ 2FA va step-up

  /**
   * 2FA omilini qo'shish/almashtirish huquqi (C1: qayta ro'yxatdan o'tkazish orqali 2FA'ni chetlab o'tishga qarshi):
   * - Tasdiqlangan omil BOR: sessiya 2FA bilan tasdiqlangan (`mfa=true`) + so'nggi 5 daqiqada step-up.
   * - Omil YO'Q, xodim: admin bergan bir martalik enrolment tokeni; tizimda hali birorta xodimda 2FA bo'lmasa
   *   (bootstrap — birinchi super admin) birinchi omil bilan step-up yetarli.
   * - Omil yo'q, oddiy foydalanuvchi: qo'shimcha shart yo'q (ixtiyoriy 2FA).
   */
  private async assertMayEnrol(
    user: AuthUser,
    enrolmentToken: string | undefined,
  ): Promise<{ replacing: boolean; viaToken: boolean }> {
    if (await this.mfa.hasVerifiedFactor(user.id)) {
      await this.assertRecentStepUp(user, MFA_CHANGE_STEP_UP_SEC, { requireMfa: true });
      return { replacing: true, viaToken: false };
    }
    if (isStaff(await this.users.rolesOf(user.id))) {
      if (enrolmentToken) {
        if (!(await this.enrolment.check(user.id, enrolmentToken))) {
          throw Errors.forbidden(
            "Enrolment tokeni noto'g'ri yoki muddati tugagan",
            'MFA_ENROLMENT_TOKEN_INVALID',
          );
        }
        return { replacing: false, viaToken: true };
      }
      const anyStaffMfa = await this.prisma.mfaFactor.count({
        where: {
          verifiedAt: { not: null },
          user: { deletedAt: null, roles: { some: { role: 'staff' } } },
        },
      });
      if (anyStaffMfa > 0) {
        throw Errors.forbidden(
          "Xodim 2FA'ni faqat admin bergan enrolment tokeni bilan yoqadi",
          'MFA_ENROLMENT_TOKEN_REQUIRED',
        );
      }
      await this.assertRecentStepUp(user, MFA_CHANGE_STEP_UP_SEC);
    }
    return { replacing: false, viaToken: false };
  }

  /** Sessiya holati DB'dan (JWT'dagi `mfa` belgisi step-up'dan keyin eskirgan bo'lishi mumkin). */
  private async assertRecentStepUp(
    user: AuthUser,
    maxAgeSec: number,
    opts: { requireMfa?: boolean } = {},
  ) {
    const session = await this.prisma.session.findUnique({
      where: { id: user.sessionId },
      select: { reauthenticatedAt: true, mfaVerifiedAt: true },
    });
    if (
      opts.requireMfa &&
      !(session?.mfaVerifiedAt && Date.now() - session.mfaVerifiedAt.getTime() < MFA_VALIDITY_MS)
    ) {
      throw Errors.forbidden('2FA tasdiqlash talab qilinadi', 'MFA_REQUIRED');
    }
    const at = session?.reauthenticatedAt?.getTime() ?? 0;
    if (Date.now() - at > maxAgeSec * 1000)
      throw Errors.forbidden('Bu amal uchun qayta tasdiqlash kerak', 'STEP_UP_REQUIRED');
  }

  async startTotpSetup(user: AuthUser, enrolmentToken?: string) {
    await this.assertMayEnrol(user, enrolmentToken);
    const u = await this.users.findActiveById(user.id);
    return this.mfa.startTotpSetup(user.id, u.email ?? u.phone ?? u.displayName);
  }

  /**
   * Omilni tasdiqlash. Sessiyaning 2FA/step-up holatini O'ZGARTIRMAYDI: birinchi marta yoqilganda klient
   * keyingi kod bilan `/auth/mfa/verify` chaqiradi. Almashtirilganda boshqa sessiyalar bekor qilinadi.
   */
  async confirmTotpSetup(
    user: AuthUser,
    code: string,
    enrolmentToken: string | undefined,
    ctx: HttpCtx,
  ) {
    const { replacing, viaToken } = await this.assertMayEnrol(user, enrolmentToken);
    await this.throttleMfa(user.id);
    const recoveryCodes = await this.mfa.confirmTotpSetup(user.id, code, {
      replaceExisting: replacing,
    });
    if (viaToken) await this.enrolment.consume(user.id);
    if (replacing) await this.sessions.revokeAllForUser(user.id, 'user_revoked', user.sessionId);
    const action = replacing ? 'auth.mfa.replace' : 'auth.mfa.enable';
    await this.audit.log({
      actorUserId: user.id,
      action,
      entityType: 'user',
      entityId: user.id,
      meta: { viaEnrolmentToken: viaToken },
      ...this.auditMeta(ctx.req),
    });
    await this.notifier.notify(user.id, replacing ? 'mfa_replaced' : 'mfa_enabled');
    return { recoveryCodes, auth: await this.reissue(user, ctx) };
  }

  /** Admin: xodimga birinchi 2FA omili uchun bir martalik token (o'ziga berib bo'lmaydi). */
  async issueMfaEnrolmentToken(actor: AuthUser, targetUserId: string, req: FastifyRequest) {
    if (actor.id === targetUserId)
      throw Errors.forbidden("O'zingizga token berib bo'lmaydi", 'FOUR_EYES_SELF');
    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null },
      select: { id: true },
    });
    if (!target || !isStaff(await this.users.rolesOf(targetUserId)))
      throw Errors.notFound('Xodim topilmadi');
    if (await this.mfa.hasVerifiedFactor(targetUserId))
      throw Errors.conflict('MFA_ALREADY_ENABLED', 'Xodimda 2FA allaqachon yoqilgan');
    const issued = await this.enrolment.issue(targetUserId);
    await this.audit.log({
      actorUserId: actor.id,
      action: 'auth.mfa.enrolment_token.issue',
      entityType: 'user',
      entityId: targetUserId,
      ...this.auditMeta(req),
    });
    await this.notifier.notify(targetUserId, 'mfa_enrolment_token_issued');
    return issued;
  }

  async verifyMfa(user: AuthUser, code: string, ctx: HttpCtx): Promise<AuthResult> {
    await this.throttleMfa(user.id);
    // Klient omil qo'shish (enrolment) ekraniga yo'naltirishi uchun alohida kod.
    if (!(await this.mfa.hasVerifiedFactor(user.id)))
      throw Errors.forbidden('2FA omili sozlanmagan', 'MFA_NOT_ENROLLED');
    await this.verifyMfaCode(user, code, ctx.req, 'login');
    const now = new Date();
    await this.sessions.touch(user.sessionId, { mfaVerifiedAt: now, reauthenticatedAt: now });
    return this.reissue(user, ctx);
  }

  async disableMfa(user: AuthUser, req: FastifyRequest): Promise<void> {
    if (isStaff(user.roles))
      throw Errors.forbidden('Xodimlar uchun 2FA majburiy', 'MFA_REQUIRED_FOR_STAFF');
    await this.mfa.disable(user.id);
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.mfa.disable',
      entityType: 'user',
      entityId: user.id,
      ...this.auditMeta(req),
    });
    await this.notifier.notify(user.id, 'mfa_disabled');
  }

  /**
   * TOTP yoki zaxira kod. Zaxira kod ishlatilsa — audit (`auth.mfa.recovery_used`, qolgan soni) va
   * xavfsizlik xabari (ilova + email/push): egasi bilmagan holda kod ishlatilganini darhol ko'radi.
   */
  private async verifyMfaCode(
    user: AuthUser,
    code: string,
    req: FastifyRequest,
    context: 'login' | 'step_up',
  ): Promise<void> {
    const method = await this.mfa.verify(user.id, code);
    if (method !== 'recovery') return;
    const { remaining } = await this.mfa.recoveryStatus(user.id);
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.mfa.recovery_used',
      entityType: 'user',
      entityId: user.id,
      meta: { context, remaining },
      ...this.auditMeta(req),
    });
    await this.notifier.notify(user.id, 'mfa_recovery_code_used', { remaining });
  }

  async recoveryStatus(user: AuthUser) {
    const [s, lowThreshold] = await Promise.all([
      this.mfa.recoveryStatus(user.id),
      this.settings.get('mfa_recovery_low_threshold'),
    ]);
    return { ...s, generatedAt: s.generatedAt?.toISOString() ?? null, lowThreshold };
  }

  async regenerateRecoveryCodes(user: AuthUser, req: FastifyRequest): Promise<string[]> {
    if (!(await this.mfa.hasVerifiedFactor(user.id)))
      throw Errors.badRequest('MFA_NOT_ENABLED', '2FA yoqilmagan');
    const codes = await this.mfa.regenerateRecoveryCodes(user.id);
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.mfa.recovery_codes',
      entityType: 'user',
      entityId: user.id,
      ...this.auditMeta(req),
    });
    await this.notifier.notify(user.id, 'mfa_recovery_codes_regenerated');
    return codes;
  }

  async requestStepUpSms(user: AuthUser, req: FastifyRequest) {
    const u = await this.users.findActiveById(user.id);
    if (!u.phone) throw Errors.badRequest('NO_PHONE', "Akkauntga telefon raqam bog'lanmagan");
    return this.otp.request(u.phone, 'step_up', requestMeta(req), { userId: user.id });
  }

  /** Qayta tasdiqlash: parol, TOTP yoki SMS kod. Muvaffaqiyatli bo'lsa sessiyada reauthenticatedAt yangilanadi. */
  async stepUp(
    user: AuthUser,
    body: StepUpRequest,
    req: FastifyRequest,
  ): Promise<{ reauthenticatedAt: string }> {
    await this.throttleMfa(user.id);
    // Xodim 2FA yoqgan bo'lsa, step-up faqat TOTP bilan.
    if (
      body.method !== 'totp' &&
      (isStaff(user.roles) || user.mfaEnabled) &&
      (await this.mfa.hasVerifiedFactor(user.id))
    ) {
      throw Errors.forbidden('Qayta tasdiqlash uchun 2FA kodi kerak', 'STEP_UP_REQUIRES_TOTP');
    }
    if (body.method === 'password') {
      const identity = await this.prisma.authIdentity.findFirst({
        where: { userId: user.id, provider: 'email' },
      });
      if (!(await this.passwords.verify(identity?.passwordHash, body.password))) {
        throw Errors.unauthorized("Parol noto'g'ri", 'INVALID_CREDENTIALS');
      }
    } else if (body.method === 'totp') {
      await this.verifyMfaCode(user, body.code, req, 'step_up');
    } else if (body.method === 'sms') {
      const u = await this.users.findActiveById(user.id);
      if (!u.phone) throw Errors.badRequest('NO_PHONE', "Akkauntga telefon raqam bog'lanmagan");
      await this.otp.verify(u.phone, 'step_up', body.code, { userId: user.id });
    } else if (body.method === 'google') {
      // Faqat Google/Apple/Telegram bilan kirgan foydalanuvchida parol ham, telefon ham yo'q — u o'zi BOG'LAGAN
      // provayder orqali qayta kiradi (login bilan bir xil tekshiruv: imzo, aud, iss, muddat) + tokenni qayta ishlatishga qarshi.
      const p = await this.google.verify(body.idToken);
      await this.assertOwnIdentity(user.id, 'google', p.sub);
      await this.assertFreshProviderToken(body.idToken);
    } else if (body.method === 'apple') {
      const p = await this.apple.verify(body.identityToken, body.nonce);
      await this.assertOwnIdentity(user.id, 'apple', p.sub);
      await this.assertFreshProviderToken(body.identityToken);
    } else {
      await this.assertTelegram(body.data);
      await this.assertOwnIdentity(user.id, 'telegram', String(body.data.id));
    }
    const now = new Date();
    await this.sessions.touch(
      user.sessionId,
      body.method === 'totp'
        ? { reauthenticatedAt: now, mfaVerifiedAt: now }
        : { reauthenticatedAt: now },
    );
    await this.audit.log({
      actorUserId: user.id,
      action: 'auth.step_up',
      entityType: 'session',
      entityId: user.sessionId,
      meta: { method: body.method },
      ...this.auditMeta(req),
    });
    return { reauthenticatedAt: now.toISOString() };
  }

  /** Provayder identifikatori aynan shu foydalanuvchiga bog'langan bo'lishi shart (aks holda — oddiy "noto'g'ri" javob). */
  private async assertOwnIdentity(userId: string, provider: AuthProvider, providerUserId: string) {
    const identity = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider, providerUserId } },
      select: { userId: true, verifiedAt: true },
    });
    if (!identity || identity.userId !== userId || !identity.verifiedAt)
      throw Errors.unauthorized("Qayta tasdiqlab bo'lmadi", 'INVALID_CREDENTIALS');
  }

  /** Google/Apple ID tokeni step-up uchun bir marta ishlatiladi (muddati ichida qayta yuborilsa — rad). */
  private async assertFreshProviderToken(token: string) {
    let fresh: string | null;
    try {
      fresh = await this.redis.set(`stepup:idt:${sha256Hex(token)}`, '1', 'EX', 3600, 'NX');
    } catch {
      throw Errors.serviceUnavailable(
        'STEP_UP_UNAVAILABLE',
        'Qayta tasdiqlash vaqtincha mavjud emas',
      );
    }
    if (fresh !== 'OK')
      throw Errors.unauthorized('Token allaqachon ishlatilgan', 'INVALID_CREDENTIALS');
  }

  private async throttleMfa(userId: string) {
    const r = await this.limiter.hit(`mfa:${userId}`, 10, 900);
    if (!r.allowed) throw Errors.tooManyRequests(r.retryAfterSec);
  }

  // ------------------------------------------------------------------ Ichki yordamchilar

  private async findOrCreateByIdentity(
    provider: AuthProvider,
    providerUserId: string,
    data: {
      displayName: string;
      phone?: string;
      email?: string | null;
      profile?: Record<string, unknown>;
      verified?: boolean;
    },
  ): Promise<{ userId: string; isNew: boolean }> {
    const existing = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider, providerUserId } },
      select: { id: true, userId: true },
    });
    if (existing) {
      await this.prisma.authIdentity.update({
        where: { id: existing.id },
        data: {
          lastLoginAt: new Date(),
          ...(data.profile ? { profile: data.profile as Prisma.InputJsonValue } : {}),
        },
      });
      return { userId: existing.userId, isNew: false };
    }
    const [phoneTaken, emailTaken] = await Promise.all([
      data.phone
        ? this.prisma.user.findFirst({
            where: { phone: data.phone, deletedAt: null },
            select: { id: true },
          })
        : null,
      data.email
        ? this.prisma.user.findFirst({
            where: { email: data.email, deletedAt: null },
            select: { id: true },
          })
        : null,
    ]);
    try {
      const user = await this.prisma.user.create({
        data: {
          displayName: data.displayName,
          phone: data.phone && !phoneTaken ? data.phone : null,
          phoneVerifiedAt: data.phone && !phoneTaken ? new Date() : null,
          email: data.email && !emailTaken ? data.email : null,
          emailVerifiedAt: data.email && !emailTaken && data.verified ? new Date() : null,
          roles: { create: { role: 'listener' } },
          identities: {
            create: {
              provider,
              providerUserId,
              email: data.email ?? null,
              verifiedAt: data.verified ? new Date() : null,
              profile: (data.profile as Prisma.InputJsonValue | undefined) ?? undefined,
              lastLoginAt: new Date(),
            },
          },
        },
      });
      return { userId: user.id, isNew: true };
    } catch (e) {
      // Parallel ro'yxatdan o'tish: identifikator boshqa so'rov tomonidan yaratilgan.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.prisma.authIdentity.findUnique({
          where: { provider_providerUserId: { provider, providerUserId } },
        });
        if (again) return { userId: again.userId, isNew: false };
      }
      throw e;
    }
  }

  private async startSession(
    userId: string,
    ctx: HttpCtx,
    isNewUser: boolean,
  ): Promise<AuthResult> {
    const user = await this.users.findActiveById(userId);
    await this.users.assertCanLogin(user);
    const transport = wantsCookieTransport(ctx.req) ? 'cookie' : 'bearer';
    // Yangi akkaunt (telefon/Google/Telegram/Apple): joriy oferta va maxfiylik versiyalarini qabul qilish yozuvi.
    if (isNewUser)
      await this.legal.recordRegistration(userId, requestMeta(ctx.req), pickLocale(ctx.req));
    const unknownDevice = !isNewUser && (await this.isUnknownDevice(userId, requestMeta(ctx.req)));
    const { session, refreshToken } = await this.sessions.create(
      userId,
      requestMeta(ctx.req),
      transport,
    );
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    if (unknownDevice)
      await this.notifier.notify(userId, 'new_login', {
        device: deviceLabel(session.userAgent) ?? '—',
      });
    return this.buildResult(session, refreshToken, transport, ctx, isNewUser);
  }

  /** Akkauntga ilgari kirilgan, lekin shu qurilma/brauzerdan emas (ogohlantirish uchun; kirishni to'smaydi). */
  private async isUnknownDevice(userId: string, meta: RequestMeta): Promise<boolean> {
    const before = await this.prisma.session.count({ where: { userId } });
    if (!before) return false;
    const same = await this.prisma.session.count({
      where: {
        userId,
        OR: [
          { userAgent: meta.userAgent },
          ...(meta.deviceInstallId ? [{ device: { installId: meta.deviceInstallId } }] : []),
        ],
      },
    });
    return same === 0;
  }

  /** Joriy sessiya uchun yangi tokenlar (2FA tasdiqlangandan keyin). */
  private async reissue(user: AuthUser, ctx: HttpCtx): Promise<AuthResult> {
    const session = await this.prisma.session.findUniqueOrThrow({ where: { id: user.sessionId } });
    const { secret, hash } = this.tokens.newRefreshSecret();
    const updated = await this.prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: hash, generation: { increment: 1 } },
    });
    return this.buildResult(updated, this.tokens.formatRefresh(session.id, secret), user.via, ctx);
  }

  private async buildResult(
    session: Session,
    refreshToken: string,
    transport: 'bearer' | 'cookie',
    ctx: HttpCtx,
    isNewUser?: boolean,
  ): Promise<AuthResult> {
    const user = await this.users.findActiveById(session.userId);
    const me = this.users.toMe(user);
    const mfaVerified = Boolean(
      session.mfaVerifiedAt && Date.now() - session.mfaVerifiedAt.getTime() < MFA_VALIDITY_MS,
    );
    const mfaRelevant = user.mfaEnabled || isStaff(me.roles);
    const accessToken = this.tokens.signAccess({
      sub: user.id,
      sid: session.id,
      roles: me.roles,
      mfa: mfaVerified,
      mfae: user.mfaEnabled,
      tv: user.tokenVersion,
    });
    const result: AuthResult = {
      user: me,
      tokens: null,
      transport,
      mfaRequired: mfaRelevant && !mfaVerified,
      ...(isNewUser !== undefined ? { isNewUser } : {}),
    };
    if (transport === 'cookie') {
      result.csrfToken = setAuthCookies(ctx.req, ctx.reply, this.config, {
        sessionId: session.id,
        accessToken,
        refreshToken,
        accessTtl: this.tokens.accessTtl,
        refreshTtl: this.tokens.refreshTtl,
      });
    } else {
      result.tokens = { accessToken, refreshToken, expiresIn: this.tokens.accessTtl };
    }
    return result;
  }

  private auditMeta(req: FastifyRequest) {
    const m = requestMeta(req);
    return { ip: m.ip, userAgent: m.userAgent, requestId: m.requestId };
  }
}

/** Kirish usuli uchun ko'rsatiladigan qiymat (maskalangan; tarjima talab qilmaydi). */
function identityDetail(
  provider: AuthProvider,
  providerUserId: string,
  email: string | null,
  profile: Prisma.JsonValue | null,
): string | null {
  const p = (profile ?? {}) as { username?: string };
  switch (provider) {
    case 'phone':
      return maskPhone(providerUserId);
    case 'email':
      return maskEmail(providerUserId);
    case 'telegram':
      return p.username ? `@${p.username}` : null;
    case 'google':
    case 'apple':
      return email ? maskEmail(email) : null;
    default:
      return null;
  }
}
