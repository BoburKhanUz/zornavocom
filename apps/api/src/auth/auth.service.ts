import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type AuthProvider, type Session } from '@prisma/client';
import type {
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
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { isStaff, type AuthUser } from '../common/security/auth-user';
import { maskEmail, maskPhone } from '../common/security/mask.util';
import { requestMeta, type RequestMeta } from '../common/http/request-meta';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { UsersService } from '../users/users.service';
import { assertCsrf, clearAuthCookies, REFRESH_COOKIE, setAuthCookies, wantsCookieTransport } from './auth-cookies';
import { MfaService } from './mfa.service';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { RateLimiterService } from './rate-limiter.service';
import { SessionService } from './session.service';
import { GoogleVerifier } from './strategies/google.verifier';
import { verifyTelegramLogin } from './strategies/telegram.verifier';
import { TokenService } from './token.service';

/** Xodimlar uchun 2FA tasdig'i shuncha vaqt amal qiladi. */
const MFA_VALIDITY_MS = 12 * 3600 * 1000;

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
    return this.startSession(userId, ctx, isNew);
  }

  // ------------------------------------------------------------------ Email

  async registerEmail(body: EmailRegister, ctx: HttpCtx): Promise<AuthResult> {
    const email = body.email.toLowerCase();
    const exists = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
    });
    if (exists) throw Errors.conflict('EMAIL_TAKEN', 'Bu email bilan akkaunt mavjud');
    const passwordHash = await this.passwords.hash(body.password);
    const emailFree = !(await this.prisma.user.findFirst({ where: { email, deletedAt: null }, select: { id: true } }));
    const user = await this.prisma.user.create({
      data: {
        displayName: body.displayName,
        email: emailFree ? email : null,
        roles: { create: { role: 'listener' } },
        identities: { create: { provider: 'email', providerUserId: email, email, passwordHash, passwordUpdatedAt: new Date() } },
      },
    });
    return this.startSession(user.id, ctx, true);
  }

  async loginEmail(body: EmailLogin, ctx: HttpCtx): Promise<AuthResult> {
    const email = body.email.toLowerCase();
    const identity = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
      include: { user: true },
    });
    const user = identity?.user;
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      // Parolni tekshirmasdan ham bir xil vaqt sarflaymiz.
      await this.passwords.verify(null, body.password);
      throw Errors.tooManyRequests(Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000), 'ACCOUNT_LOCKED', 'Juda ko\'p noto\'g\'ri urinish. Keyinroq urinib ko\'ring');
    }
    const ok = await this.passwords.verify(identity?.passwordHash, body.password);
    if (!ok || !identity || !user) {
      if (user) await this.registerFailedLogin(user.id, user.failedLoginCount + 1);
      throw Errors.unauthorized('Email yoki parol noto\'g\'ri', 'INVALID_CREDENTIALS');
    }
    if (identity.passwordHash && this.passwords.needsRehash(identity.passwordHash)) {
      await this.prisma.authIdentity.update({ where: { id: identity.id }, data: { passwordHash: await this.passwords.hash(body.password) } });
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    await this.prisma.authIdentity.update({ where: { id: identity.id }, data: { lastLoginAt: new Date() } });
    return this.startSession(user.id, ctx, false);
  }

  private async registerFailedLogin(userId: string, failed: number) {
    const max = await this.settings.get('password_max_failed_attempts');
    const lockedUntil = failed >= max ? new Date(Date.now() + Math.min(60_000 * 2 ** (failed - max), 86_400_000)) : null;
    await this.prisma.user.update({ where: { id: userId }, data: { failedLoginCount: failed, lockedUntil } });
  }

  // ------------------------------------------------------------------ Google / Telegram

  async loginGoogle(idToken: string, ctx: HttpCtx): Promise<AuthResult> {
    const profile = await this.google.verify(idToken);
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

  async loginTelegram(data: TelegramLogin, ctx: HttpCtx): Promise<AuthResult> {
    this.assertTelegram(data);
    const name = [data.first_name, data.last_name].filter(Boolean).join(' ') || data.username || 'Tinglovchi';
    const { userId, isNew } = await this.findOrCreateByIdentity('telegram', String(data.id), {
      displayName: name.slice(0, 80),
      profile: { username: data.username, firstName: data.first_name, lastName: data.last_name, photoUrl: data.photo_url },
      verified: true,
    });
    return this.startSession(userId, ctx, isNew);
  }

  private assertTelegram(data: TelegramLogin) {
    const res = verifyTelegramLogin(data, this.config.get('TELEGRAM_BOT_TOKEN'));
    if (!res.ok) {
      if (res.reason === 'not_configured') throw Errors.serviceUnavailable('TELEGRAM_NOT_CONFIGURED', 'Telegram orqali kirish sozlanmagan');
      if (res.reason === 'expired') throw Errors.unauthorized('Telegram ma\'lumoti eskirgan', 'TELEGRAM_AUTH_EXPIRED');
      throw Errors.unauthorized('Telegram imzosi noto\'g\'ri', 'INVALID_TELEGRAM_HASH');
    }
  }

  // ------------------------------------------------------------------ Tokenlar

  async refresh(bodyToken: string | undefined, ctx: HttpCtx): Promise<AuthResult> {
    let token = bodyToken;
    let viaCookie = false;
    if (!token) {
      token = ctx.req.cookies?.[REFRESH_COOKIE];
      viaCookie = Boolean(token);
      if (viaCookie) assertCsrf(ctx.req);
    }
    if (!token) throw Errors.unauthorized('Refresh token yo\'q', 'INVALID_REFRESH_TOKEN');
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

  async logout(user: AuthUser | undefined, bodyToken: string | undefined, ctx: HttpCtx): Promise<void> {
    let sessionId = user?.sessionId;
    if (!sessionId) {
      const token = bodyToken ?? ctx.req.cookies?.[REFRESH_COOKIE];
      if (!bodyToken && token) assertCsrf(ctx.req);
      sessionId = token ? this.tokens.parseRefresh(token)?.sessionId : undefined;
    }
    if (sessionId) await this.sessions.revoke(sessionId, 'logout');
    clearAuthCookies(ctx.reply, this.config);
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
    const s = await this.prisma.session.findFirst({ where: { id: sessionId, userId: user.id, revokedAt: null }, select: { id: true } });
    if (!s) throw Errors.notFound('Sessiya topilmadi');
    await this.sessions.revoke(s.id, 'user_revoked');
  }

  async revokeOtherSessions(user: AuthUser): Promise<number> {
    return this.sessions.revokeAllForUser(user.id, 'user_revoked', user.sessionId);
  }

  // ------------------------------------------------------------------ Identifikatorlar

  async listIdentities(userId: string): Promise<IdentityInfo[]> {
    const rows = await this.prisma.authIdentity.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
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
    }));
  }

  requestLinkPhoneOtp(user: AuthUser, phone: string, req: FastifyRequest) {
    return this.otp.request(phone, 'link_phone', requestMeta(req), { userId: user.id });
  }

  async linkPhone(user: AuthUser, phone: string, code: string): Promise<IdentityInfo[]> {
    await this.otp.verify(phone, 'link_phone', code);
    await this.linkIdentity(user.id, 'phone', phone, { verified: true });
    const taken = await this.prisma.user.findFirst({ where: { phone, deletedAt: null }, select: { id: true } });
    if (!taken) await this.prisma.user.update({ where: { id: user.id }, data: { phone, phoneVerifiedAt: new Date() } });
    return this.listIdentities(user.id);
  }

  async linkEmail(user: AuthUser, emailRaw: string, password: string): Promise<IdentityInfo[]> {
    const email = emailRaw.toLowerCase();
    await this.linkIdentity(user.id, 'email', email, { email, passwordHash: await this.passwords.hash(password) });
    const taken = await this.prisma.user.findFirst({ where: { email, deletedAt: null }, select: { id: true } });
    if (!taken) await this.prisma.user.update({ where: { id: user.id }, data: { email } });
    return this.listIdentities(user.id);
  }

  async linkGoogle(user: AuthUser, idToken: string): Promise<IdentityInfo[]> {
    const p = await this.google.verify(idToken);
    await this.linkIdentity(user.id, 'google', p.sub, { email: p.email, verified: true, profile: { name: p.name, picture: p.picture } });
    return this.listIdentities(user.id);
  }

  async linkTelegram(user: AuthUser, data: TelegramLogin): Promise<IdentityInfo[]> {
    this.assertTelegram(data);
    await this.linkIdentity(user.id, 'telegram', String(data.id), {
      verified: true,
      profile: { username: data.username, firstName: data.first_name, lastName: data.last_name },
    });
    return this.listIdentities(user.id);
  }

  async unlinkIdentity(user: AuthUser, identityId: string, meta: RequestMeta): Promise<IdentityInfo[]> {
    const identities = await this.prisma.authIdentity.findMany({ where: { userId: user.id } });
    const target = identities.find((i) => i.id === identityId);
    if (!target) throw Errors.notFound('Kirish usuli topilmadi');
    if (identities.length <= 1) throw Errors.badRequest('LAST_IDENTITY', 'Oxirgi kirish usulini o\'chirib bo\'lmaydi');
    await this.prisma.authIdentity.delete({ where: { id: target.id } });
    await this.audit.log({ actorUserId: user.id, action: 'auth.identity.unlink', entityType: 'auth_identity', entityId: target.id, meta: { provider: target.provider }, ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId });
    return this.listIdentities(user.id);
  }

  private async linkIdentity(
    userId: string,
    provider: AuthProvider,
    providerUserId: string,
    extra: { email?: string | null; passwordHash?: string; verified?: boolean; profile?: Record<string, unknown> },
  ) {
    const existing = await this.prisma.authIdentity.findUnique({ where: { provider_providerUserId: { provider, providerUserId } } });
    if (existing && existing.userId !== userId) throw Errors.conflict('IDENTITY_IN_USE', 'Bu kirish usuli boshqa akkauntga bog\'langan');
    if (existing) return existing;
    const sameProvider = await this.prisma.authIdentity.count({ where: { userId, provider } });
    if (sameProvider > 0) throw Errors.conflict('PROVIDER_ALREADY_LINKED', 'Bu turdagi kirish usuli allaqachon bog\'langan');
    return this.prisma.authIdentity.create({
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
  }

  // ------------------------------------------------------------------ 2FA va step-up

  async startTotpSetup(user: AuthUser) {
    const u = await this.users.findActiveById(user.id);
    return this.mfa.startTotpSetup(user.id, u.email ?? u.phone ?? u.displayName);
  }

  async confirmTotpSetup(user: AuthUser, code: string, ctx: HttpCtx) {
    const recoveryCodes = await this.mfa.confirmTotpSetup(user.id, code);
    const now = new Date();
    await this.sessions.touch(user.sessionId, { mfaVerifiedAt: now, reauthenticatedAt: now });
    await this.audit.log({ actorUserId: user.id, action: 'auth.mfa.enable', entityType: 'user', entityId: user.id, ...this.auditMeta(ctx.req) });
    return { recoveryCodes, auth: await this.reissue(user, ctx) };
  }

  async verifyMfa(user: AuthUser, code: string, ctx: HttpCtx): Promise<AuthResult> {
    await this.throttleMfa(user.id);
    await this.mfa.verify(user.id, code);
    const now = new Date();
    await this.sessions.touch(user.sessionId, { mfaVerifiedAt: now, reauthenticatedAt: now });
    return this.reissue(user, ctx);
  }

  async disableMfa(user: AuthUser, req: FastifyRequest): Promise<void> {
    if (isStaff(user.roles)) throw Errors.forbidden('Xodimlar uchun 2FA majburiy', 'MFA_REQUIRED_FOR_STAFF');
    await this.mfa.disable(user.id);
    await this.audit.log({ actorUserId: user.id, action: 'auth.mfa.disable', entityType: 'user', entityId: user.id, ...this.auditMeta(req) });
  }

  async regenerateRecoveryCodes(user: AuthUser): Promise<string[]> {
    if (!(await this.mfa.hasVerifiedFactor(user.id))) throw Errors.badRequest('MFA_NOT_ENABLED', '2FA yoqilmagan');
    return this.mfa.regenerateRecoveryCodes(user.id);
  }

  async requestStepUpSms(user: AuthUser, req: FastifyRequest) {
    const u = await this.users.findActiveById(user.id);
    if (!u.phone) throw Errors.badRequest('NO_PHONE', 'Akkauntga telefon raqam bog\'lanmagan');
    return this.otp.request(u.phone, 'step_up', requestMeta(req), { userId: user.id });
  }

  /** Qayta tasdiqlash: parol, TOTP yoki SMS kod. Muvaffaqiyatli bo'lsa sessiyada reauthenticatedAt yangilanadi. */
  async stepUp(user: AuthUser, body: StepUpRequest, req: FastifyRequest): Promise<{ reauthenticatedAt: string }> {
    await this.throttleMfa(user.id);
    // Xodim 2FA yoqgan bo'lsa, step-up faqat TOTP bilan.
    if (body.method !== 'totp' && (isStaff(user.roles) || user.mfaEnabled) && (await this.mfa.hasVerifiedFactor(user.id))) {
      throw Errors.forbidden('Qayta tasdiqlash uchun 2FA kodi kerak', 'STEP_UP_REQUIRES_TOTP');
    }
    if (body.method === 'password') {
      const identity = await this.prisma.authIdentity.findFirst({ where: { userId: user.id, provider: 'email' } });
      if (!(await this.passwords.verify(identity?.passwordHash, body.password))) {
        throw Errors.unauthorized('Parol noto\'g\'ri', 'INVALID_CREDENTIALS');
      }
    } else if (body.method === 'totp') {
      await this.mfa.verify(user.id, body.code);
    } else {
      const u = await this.users.findActiveById(user.id);
      if (!u.phone) throw Errors.badRequest('NO_PHONE', 'Akkauntga telefon raqam bog\'lanmagan');
      await this.otp.verify(u.phone, 'step_up', body.code);
    }
    const now = new Date();
    await this.sessions.touch(user.sessionId, body.method === 'totp' ? { reauthenticatedAt: now, mfaVerifiedAt: now } : { reauthenticatedAt: now });
    await this.audit.log({ actorUserId: user.id, action: 'auth.step_up', entityType: 'session', entityId: user.sessionId, meta: { method: body.method }, ...this.auditMeta(req) });
    return { reauthenticatedAt: now.toISOString() };
  }

  private async throttleMfa(userId: string) {
    const r = await this.limiter.hit(`mfa:${userId}`, 10, 900);
    if (!r.allowed) throw Errors.tooManyRequests(r.retryAfterSec);
  }

  // ------------------------------------------------------------------ Ichki yordamchilar

  private async findOrCreateByIdentity(
    provider: AuthProvider,
    providerUserId: string,
    data: { displayName: string; phone?: string; email?: string | null; profile?: Record<string, unknown>; verified?: boolean },
  ): Promise<{ userId: string; isNew: boolean }> {
    const existing = await this.prisma.authIdentity.findUnique({
      where: { provider_providerUserId: { provider, providerUserId } },
      select: { id: true, userId: true },
    });
    if (existing) {
      await this.prisma.authIdentity.update({
        where: { id: existing.id },
        data: { lastLoginAt: new Date(), ...(data.profile ? { profile: data.profile as Prisma.InputJsonValue } : {}) },
      });
      return { userId: existing.userId, isNew: false };
    }
    const [phoneTaken, emailTaken] = await Promise.all([
      data.phone ? this.prisma.user.findFirst({ where: { phone: data.phone, deletedAt: null }, select: { id: true } }) : null,
      data.email ? this.prisma.user.findFirst({ where: { email: data.email, deletedAt: null }, select: { id: true } }) : null,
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
        const again = await this.prisma.authIdentity.findUnique({ where: { provider_providerUserId: { provider, providerUserId } } });
        if (again) return { userId: again.userId, isNew: false };
      }
      throw e;
    }
  }

  private async startSession(userId: string, ctx: HttpCtx, isNewUser: boolean): Promise<AuthResult> {
    const user = await this.users.findActiveById(userId);
    await this.users.assertCanLogin(user);
    const transport = wantsCookieTransport(ctx.req) ? 'cookie' : 'bearer';
    const { session, refreshToken } = await this.sessions.create(userId, requestMeta(ctx.req), transport);
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    return this.buildResult(session, refreshToken, transport, ctx, isNewUser);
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
    const mfaVerified = Boolean(session.mfaVerifiedAt && Date.now() - session.mfaVerifiedAt.getTime() < MFA_VALIDITY_MS);
    const mfaRelevant = user.mfaEnabled || isStaff(me.roles);
    const accessToken = this.tokens.signAccess({
      sub: user.id,
      sid: session.id,
      roles: me.roles,
      mfa: mfaVerified,
      mfae: user.mfaEnabled,
    });
    const result: AuthResult = {
      user: me,
      tokens: null,
      transport,
      mfaRequired: mfaRelevant && !mfaVerified,
      ...(isNewUser !== undefined ? { isNewUser } : {}),
    };
    if (transport === 'cookie') {
      result.csrfToken = setAuthCookies(ctx.reply, this.config, {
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
