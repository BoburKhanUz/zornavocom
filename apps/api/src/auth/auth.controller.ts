import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  acceptedResultSchema,
  appleLoginSchema,
  authResultSchema,
  emailChangeConfirmSchema,
  emailChangeSchema,
  emailResendSchema,
  emailVerifyResultSchema,
  emailVerifySchema,
  passwordChangeSchema,
  passwordForgotSchema,
  passwordResetSchema,
  revokeSessionsResultSchema,
  type AppleLogin,
  type EmailChange,
  type EmailResend,
  type EmailVerify,
  type PasswordChange,
  type PasswordForgot,
  type PasswordReset,
  emailLoginSchema,
  emailRegisterSchema,
  googleLoginSchema,
  identitySchema,
  linkEmailSchema,
  linkPhoneVerifySchema,
  mfaVerifySchema,
  otpRequestResultSchema,
  phoneOtpRequestSchema,
  phoneOtpVerifySchema,
  recoveryCodesSchema,
  mfaRecoveryStatusSchema,
  refreshRequestSchema,
  sessionSchema,
  stepUpSchema,
  telegramLoginSchema,
  totpCodeSchema,
  totpSetupResultSchema,
  type EmailLogin,
  type EmailRegister,
  type GoogleLogin,
  type PhoneOtpRequest,
  type PhoneOtpVerify,
  type RefreshRequest,
  type StepUpRequest,
  type TelegramLogin,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AllowMfaPending,
  CurrentUser,
  GuestAllowed,
  Public,
  StepUp,
} from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { AuthService } from './auth.service';
import { EmailAuthService } from './email-auth.service';

/** 2FA omilini sozlash: ixtiyoriy admin bergan enrolment tokeni (xodimning birinchi omili uchun). */
const enrolmentTokenField = z.string().min(20).max(128).optional();
const totpSetupBodySchema = z
  .object({ enrolmentToken: enrolmentTokenField })
  .nullish()
  .transform((v) => ({ enrolmentToken: v?.enrolmentToken }));
const totpConfirmBodySchema = totpCodeSchema.extend({ enrolmentToken: enrolmentTokenField });

/** Ro'yxatdan o'tish javobi — email band bo'lsa ham bir xil. */
const registerAcceptedSchema = z.object({ status: z.literal('accepted') });

/** Kirish endpointlari uchun qattiqroq IP cheklovi (global cheklovdan tashqari). */
const AUTH_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

const transportHeader = ApiHeader({
  name: 'X-Auth-Transport',
  required: false,
  description:
    "`cookie` — web: tokenlar httpOnly cookie'da (CSRF bilan). Bo'lmasa — Bearer tokenlar javobda (mobil).",
});

@ApiTags('auth')
@GuestAllowed()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly email: EmailAuthService,
  ) {}

  // ---------- Telefon + SMS ----------

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('phone/request')
  @HttpCode(200)
  @ApiZodBody(phoneOtpRequestSchema)
  @ApiZodResponse(otpRequestResultSchema)
  async phoneRequest(
    @ZodBody(phoneOtpRequestSchema) body: PhoneOtpRequest,
    @Req() req: FastifyRequest,
  ) {
    const r = await this.auth.requestPhoneOtp(body.phone, body.captchaToken, req);
    return { sent: true as const, ...r };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('phone/verify')
  @HttpCode(200)
  @transportHeader
  @ApiZodBody(phoneOtpVerifySchema)
  @ApiZodResponse(authResultSchema)
  phoneVerify(
    @ZodBody(phoneOtpVerifySchema) body: PhoneOtpVerify,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.verifyPhoneOtp(body, { req, reply });
  }

  // ---------- Email ----------

  /** Javob doim `202 {status:'accepted'}` (email band bo'lsa ham); keyin klient `/auth/email/login` chaqiradi. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('email/register')
  @HttpCode(202)
  @ApiZodBody(emailRegisterSchema)
  @ApiZodResponse(registerAcceptedSchema, 'Qabul qilindi')
  register(@ZodBody(emailRegisterSchema) body: EmailRegister, @Req() req: FastifyRequest) {
    return this.auth.registerEmail(body, req);
  }

  /** Emaildagi havola tokeni bilan tasdiqlash (bir martalik). Keyin klient `/auth/email/login` chaqiradi. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('email/verify')
  @HttpCode(200)
  @ApiZodBody(emailVerifySchema)
  @ApiZodResponse(emailVerifyResultSchema)
  verifyEmail(@ZodBody(emailVerifySchema) body: EmailVerify, @Req() req: FastifyRequest) {
    return this.email.verifyEmail(body.token, req);
  }

  /** Tasdiqlash xatini qayta yuborish. Javob doim `202 {status:'accepted'}`. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('email/verify/resend')
  @HttpCode(202)
  @ApiZodBody(emailResendSchema)
  @ApiZodResponse(acceptedResultSchema, 'Qabul qilindi')
  resendVerification(@ZodBody(emailResendSchema) body: EmailResend, @Req() req: FastifyRequest) {
    return this.email.resendVerification(body.email, body.captchaToken, req);
  }

  /** Yangi emailga tasdiqlash havolasi (step-up). Javob doim `202 {status:'accepted'}`. */
  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Post('email/change')
  @HttpCode(202)
  @ApiZodBody(emailChangeSchema)
  @ApiZodResponse(acceptedResultSchema, 'Qabul qilindi')
  requestEmailChange(
    @CurrentUser() user: AuthUser,
    @ZodBody(emailChangeSchema) body: EmailChange,
    @Req() req: FastifyRequest,
  ) {
    return this.email.requestEmailChange(user, body.newEmail, req);
  }

  /** Yangi manzildagi havola (token akkauntga bog'langan — kirish shart emas, boshqa qurilmada ochilishi mumkin). */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('email/change/confirm')
  @HttpCode(200)
  @ApiZodBody(emailChangeConfirmSchema)
  @ApiZodResponse(emailVerifyResultSchema)
  confirmEmailChange(
    @ZodBody(emailChangeConfirmSchema) body: EmailVerify,
    @Req() req: FastifyRequest,
  ) {
    return this.email.confirmEmailChange(body.token, req);
  }

  // ---------- Parol ----------

  /** Javob doim `202 {status:'accepted'}` (email mavjudligi oshkor qilinmaydi). */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password/forgot')
  @HttpCode(202)
  @ApiZodBody(passwordForgotSchema)
  @ApiZodResponse(acceptedResultSchema, 'Qabul qilindi')
  forgotPassword(@ZodBody(passwordForgotSchema) body: PasswordForgot, @Req() req: FastifyRequest) {
    return this.email.forgotPassword(body.email, body.captchaToken, req);
  }

  /** Token bir martalik (30 daq.). Muvaffaqiyatli bo'lsa barcha sessiyalar bekor qilinadi. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('password/reset')
  @HttpCode(204)
  @ApiZodBody(passwordResetSchema)
  async resetPassword(
    @ZodBody(passwordResetSchema) body: PasswordReset,
    @Req() req: FastifyRequest,
  ) {
    await this.email.resetPassword(body.token, body.password, req);
  }

  @ApiBearerAuth()
  @Throttle(AUTH_THROTTLE)
  @Post('password/change')
  @HttpCode(200)
  @ApiZodBody(passwordChangeSchema)
  @ApiZodResponse(revokeSessionsResultSchema)
  changePassword(
    @CurrentUser() user: AuthUser,
    @ZodBody(passwordChangeSchema) body: PasswordChange,
    @Req() req: FastifyRequest,
  ) {
    return this.email.changePassword(user, body.currentPassword, body.newPassword, req);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('email/login')
  @HttpCode(200)
  @transportHeader
  @ApiZodBody(emailLoginSchema)
  @ApiZodResponse(authResultSchema)
  login(
    @ZodBody(emailLoginSchema) body: EmailLogin,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.loginEmail(body, { req, reply });
  }

  // ---------- Google / Telegram ----------

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('google')
  @HttpCode(200)
  @transportHeader
  @ApiZodBody(googleLoginSchema)
  @ApiZodResponse(authResultSchema)
  google(
    @ZodBody(googleLoginSchema) body: GoogleLogin,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.loginGoogle(body.idToken, { req, reply });
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('telegram')
  @HttpCode(200)
  @transportHeader
  @ApiZodBody(telegramLoginSchema)
  @ApiZodResponse(authResultSchema)
  telegram(
    @ZodBody(telegramLoginSchema) body: TelegramLogin,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.loginTelegram(body, { req, reply });
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('apple')
  @HttpCode(200)
  @transportHeader
  @ApiZodBody(appleLoginSchema)
  @ApiZodResponse(authResultSchema)
  appleLogin(
    @ZodBody(appleLoginSchema) body: AppleLogin,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.loginApple(body, { req, reply });
  }

  // ---------- Tokenlar va sessiyalar ----------

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  @ApiZodBody(refreshRequestSchema)
  @ApiZodResponse(authResultSchema)
  refresh(
    @ZodBody(refreshRequestSchema) body: RefreshRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.refresh(body.refreshToken, { req, reply });
  }

  @Public()
  @AllowMfaPending()
  @Post('logout')
  @HttpCode(204)
  @ApiZodBody(refreshRequestSchema)
  async logout(
    @CurrentUser() user: AuthUser | undefined,
    @ZodBody(refreshRequestSchema) body: RefreshRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.auth.logout(user, body.refreshToken, { req, reply });
  }

  @ApiBearerAuth()
  @Get('sessions')
  @ApiZodResponse(z.array(sessionSchema))
  sessions(@CurrentUser() user: AuthUser) {
    return this.auth.listSessions(user);
  }

  @ApiBearerAuth()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeSession(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.auth.revokeSession(user, id);
  }

  /** Joriy sessiyadan boshqa barcha sessiyalarni bekor qilish. */
  @ApiBearerAuth()
  @Delete('sessions')
  @ApiZodResponse(revokeSessionsResultSchema)
  async revokeOthers(@CurrentUser() user: AuthUser) {
    return { revoked: await this.auth.revokeOtherSessions(user) };
  }

  /** Hamma qurilmalardan chiqish (joriy sessiya ham). */
  @ApiBearerAuth()
  @Post('logout/all')
  @HttpCode(200)
  @ApiZodResponse(revokeSessionsResultSchema)
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return { revoked: await this.auth.logoutAll(user, { req, reply }) };
  }

  // ---------- Kirish usullarini bog'lash ----------

  @ApiBearerAuth()
  @Get('identities')
  @ApiZodResponse(z.array(identitySchema))
  identities(@CurrentUser() user: AuthUser) {
    return this.auth.listIdentities(user.id);
  }

  // Yangi kirish usulini bog'lash = akkauntga doimiy kirish yo'li: step-up (+ 2FA yoqilgan bo'lsa 2FA sessiya).
  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Post('link/phone/request')
  @HttpCode(200)
  @ApiZodBody(phoneOtpRequestSchema)
  @ApiZodResponse(otpRequestResultSchema)
  async linkPhoneRequest(
    @CurrentUser() user: AuthUser,
    @ZodBody(phoneOtpRequestSchema) body: PhoneOtpRequest,
    @Req() req: FastifyRequest,
  ) {
    return { sent: true as const, ...(await this.auth.requestLinkPhoneOtp(user, body.phone, req)) };
  }

  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Post('link/phone/verify')
  @HttpCode(200)
  @ApiZodResponse(z.array(identitySchema))
  @ApiZodBody(linkPhoneVerifySchema)
  linkPhone(
    @CurrentUser() user: AuthUser,
    @ZodBody(linkPhoneVerifySchema) body: z.infer<typeof linkPhoneVerifySchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.linkPhone(user, body.phone, body.code, req);
  }

  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Post('link/email')
  @HttpCode(200)
  @ApiZodResponse(z.array(identitySchema))
  @ApiZodBody(linkEmailSchema)
  linkEmail(
    @CurrentUser() user: AuthUser,
    @ZodBody(linkEmailSchema) body: z.infer<typeof linkEmailSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.linkEmail(user, body.email, body.password, req);
  }

  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Post('link/google')
  @HttpCode(200)
  @ApiZodResponse(z.array(identitySchema))
  @ApiZodBody(googleLoginSchema)
  linkGoogle(
    @CurrentUser() user: AuthUser,
    @ZodBody(googleLoginSchema) body: GoogleLogin,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.linkGoogle(user, body.idToken, req);
  }

  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Post('link/telegram')
  @HttpCode(200)
  @ApiZodResponse(z.array(identitySchema))
  @ApiZodBody(telegramLoginSchema)
  linkTelegram(
    @CurrentUser() user: AuthUser,
    @ZodBody(telegramLoginSchema) body: TelegramLogin,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.linkTelegram(user, body, req);
  }

  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Post('link/apple')
  @HttpCode(200)
  @ApiZodResponse(z.array(identitySchema))
  @ApiZodBody(appleLoginSchema)
  linkApple(
    @CurrentUser() user: AuthUser,
    @ZodBody(appleLoginSchema) body: AppleLogin,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.linkApple(user, body, req);
  }

  @ApiBearerAuth()
  @StepUp()
  @Throttle(AUTH_THROTTLE)
  @Delete('identities/:id')
  @ApiZodResponse(z.array(identitySchema))
  unlink(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.unlinkIdentity(user, id, requestMeta(req));
  }

  // ---------- 2FA (TOTP) ----------

  /**
   * 2FA omilini qo'shish/almashtirish. Omil bor bo'lsa: 2FA sessiya + step-up (5 daq.). Xodimning birinchi omili:
   * `enrolmentToken` (admin beradi). Tasdiqlash sessiyani 2FA bilan tasdiqlangan deb belgilamaydi.
   */
  @ApiBearerAuth()
  @Throttle(AUTH_THROTTLE)
  @AllowMfaPending()
  @Post('mfa/totp/setup')
  @HttpCode(200)
  @ApiZodBody(totpSetupBodySchema)
  @ApiZodResponse(totpSetupResultSchema)
  totpSetup(
    @CurrentUser() user: AuthUser,
    @ZodBody(totpSetupBodySchema) body: z.infer<typeof totpSetupBodySchema>,
  ) {
    return this.auth.startTotpSetup(user, body.enrolmentToken);
  }

  @ApiBearerAuth()
  @Throttle(AUTH_THROTTLE)
  @AllowMfaPending()
  @Post('mfa/totp/confirm')
  @HttpCode(200)
  @ApiZodBody(totpConfirmBodySchema)
  totpConfirm(
    @CurrentUser() user: AuthUser,
    @ZodBody(totpConfirmBodySchema) body: z.infer<typeof totpConfirmBodySchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.confirmTotpSetup(user, body.code, body.enrolmentToken, { req, reply });
  }

  @ApiBearerAuth()
  @AllowMfaPending()
  @Post('mfa/verify')
  @HttpCode(200)
  @ApiZodBody(mfaVerifySchema)
  @ApiZodResponse(authResultSchema)
  mfaVerify(
    @CurrentUser() user: AuthUser,
    @ZodBody(mfaVerifySchema) body: { code: string },
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.verifyMfa(user, body.code, { req, reply });
  }

  /** Qolgan zaxira kodlar soni (kodlarning o'zi qaytarilmaydi). */
  @ApiBearerAuth()
  @Get('mfa/recovery-codes')
  @ApiZodResponse(mfaRecoveryStatusSchema)
  recoveryStatus(@CurrentUser() user: AuthUser) {
    return this.auth.recoveryStatus(user);
  }

  @ApiBearerAuth()
  @StepUp()
  @Post('mfa/recovery-codes')
  @HttpCode(200)
  @ApiZodResponse(recoveryCodesSchema)
  async recoveryCodes(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    return { recoveryCodes: await this.auth.regenerateRecoveryCodes(user, req) };
  }

  @ApiBearerAuth()
  @StepUp()
  @Delete('mfa')
  @HttpCode(204)
  async disableMfa(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    await this.auth.disableMfa(user, req);
  }

  // ---------- Qayta tasdiqlash (step-up) ----------

  @ApiBearerAuth()
  @Throttle(AUTH_THROTTLE)
  @Post('step-up/sms')
  @HttpCode(200)
  async stepUpSms(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    return { sent: true as const, ...(await this.auth.requestStepUpSms(user, req)) };
  }

  @ApiBearerAuth()
  @Throttle(AUTH_THROTTLE)
  @Post('step-up')
  @HttpCode(200)
  @ApiZodBody(stepUpSchema)
  stepUp(
    @CurrentUser() user: AuthUser,
    @ZodBody(stepUpSchema) body: StepUpRequest,
    @Req() req: FastifyRequest,
  ) {
    return this.auth.stepUp(user, body, req);
  }
}
