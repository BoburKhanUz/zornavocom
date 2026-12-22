import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  authResultSchema,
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
import { CurrentUser, Public, StepUp } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { AuthService } from './auth.service';

/** Kirish endpointlari uchun qattiqroq IP cheklovi (global cheklovdan tashqari). */
const AUTH_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

const transportHeader = ApiHeader({
  name: 'X-Auth-Transport',
  required: false,
  description: '`cookie` — web: tokenlar httpOnly cookie\'da (CSRF bilan). Bo\'lmasa — Bearer tokenlar javobda (mobil).',
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // ---------- Telefon + SMS ----------

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('phone/request')
  @HttpCode(200)
  @ApiZodBody(phoneOtpRequestSchema)
  @ApiZodResponse(otpRequestResultSchema)
  async phoneRequest(@ZodBody(phoneOtpRequestSchema) body: PhoneOtpRequest, @Req() req: FastifyRequest) {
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
  phoneVerify(@ZodBody(phoneOtpVerifySchema) body: PhoneOtpVerify, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    return this.auth.verifyPhoneOtp(body, { req, reply });
  }

  // ---------- Email ----------

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('email/register')
  @transportHeader
  @ApiZodBody(emailRegisterSchema)
  @ApiZodResponse(authResultSchema)
  register(@ZodBody(emailRegisterSchema) body: EmailRegister, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    return this.auth.registerEmail(body, { req, reply });
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('email/login')
  @HttpCode(200)
  @transportHeader
  @ApiZodBody(emailLoginSchema)
  @ApiZodResponse(authResultSchema)
  login(@ZodBody(emailLoginSchema) body: EmailLogin, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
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
  google(@ZodBody(googleLoginSchema) body: GoogleLogin, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    return this.auth.loginGoogle(body.idToken, { req, reply });
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('telegram')
  @HttpCode(200)
  @transportHeader
  @ApiZodBody(telegramLoginSchema)
  @ApiZodResponse(authResultSchema)
  telegram(@ZodBody(telegramLoginSchema) body: TelegramLogin, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    return this.auth.loginTelegram(body, { req, reply });
  }

  // ---------- Tokenlar va sessiyalar ----------

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  @ApiZodBody(refreshRequestSchema)
  @ApiZodResponse(authResultSchema)
  refresh(@ZodBody(refreshRequestSchema) body: RefreshRequest, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    return this.auth.refresh(body.refreshToken, { req, reply });
  }

  @Public()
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

  @ApiBearerAuth()
  @Delete('sessions')
  async revokeOthers(@CurrentUser() user: AuthUser) {
    return { revoked: await this.auth.revokeOtherSessions(user) };
  }

  // ---------- Kirish usullarini bog'lash ----------

  @ApiBearerAuth()
  @Get('identities')
  @ApiZodResponse(z.array(identitySchema))
  identities(@CurrentUser() user: AuthUser) {
    return this.auth.listIdentities(user.id);
  }

  @ApiBearerAuth()
  @Throttle(AUTH_THROTTLE)
  @Post('link/phone/request')
  @HttpCode(200)
  @ApiZodBody(phoneOtpRequestSchema)
  async linkPhoneRequest(@CurrentUser() user: AuthUser, @ZodBody(phoneOtpRequestSchema) body: PhoneOtpRequest, @Req() req: FastifyRequest) {
    return { sent: true as const, ...(await this.auth.requestLinkPhoneOtp(user, body.phone, req)) };
  }

  @ApiBearerAuth()
  @Post('link/phone/verify')
  @HttpCode(200)
  @ApiZodBody(linkPhoneVerifySchema)
  linkPhone(@CurrentUser() user: AuthUser, @ZodBody(linkPhoneVerifySchema) body: z.infer<typeof linkPhoneVerifySchema>) {
    return this.auth.linkPhone(user, body.phone, body.code);
  }

  @ApiBearerAuth()
  @StepUp()
  @Post('link/email')
  @HttpCode(200)
  @ApiZodBody(linkEmailSchema)
  linkEmail(@CurrentUser() user: AuthUser, @ZodBody(linkEmailSchema) body: z.infer<typeof linkEmailSchema>) {
    return this.auth.linkEmail(user, body.email, body.password);
  }

  @ApiBearerAuth()
  @Post('link/google')
  @HttpCode(200)
  @ApiZodBody(googleLoginSchema)
  linkGoogle(@CurrentUser() user: AuthUser, @ZodBody(googleLoginSchema) body: GoogleLogin) {
    return this.auth.linkGoogle(user, body.idToken);
  }

  @ApiBearerAuth()
  @Post('link/telegram')
  @HttpCode(200)
  @ApiZodBody(telegramLoginSchema)
  linkTelegram(@CurrentUser() user: AuthUser, @ZodBody(telegramLoginSchema) body: TelegramLogin) {
    return this.auth.linkTelegram(user, body);
  }

  @ApiBearerAuth()
  @StepUp()
  @Delete('identities/:id')
  unlink(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Req() req: FastifyRequest) {
    return this.auth.unlinkIdentity(user, id, requestMeta(req));
  }

  // ---------- 2FA (TOTP) ----------

  @ApiBearerAuth()
  @Post('mfa/totp/setup')
  @HttpCode(200)
  @ApiZodResponse(totpSetupResultSchema)
  totpSetup(@CurrentUser() user: AuthUser) {
    return this.auth.startTotpSetup(user);
  }

  @ApiBearerAuth()
  @Post('mfa/totp/confirm')
  @HttpCode(200)
  @ApiZodBody(totpCodeSchema)
  totpConfirm(
    @CurrentUser() user: AuthUser,
    @ZodBody(totpCodeSchema) body: { code: string },
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.confirmTotpSetup(user, body.code, { req, reply });
  }

  @ApiBearerAuth()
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

  @ApiBearerAuth()
  @StepUp()
  @Post('mfa/recovery-codes')
  @HttpCode(200)
  @ApiZodResponse(recoveryCodesSchema)
  async recoveryCodes(@CurrentUser() user: AuthUser) {
    return { recoveryCodes: await this.auth.regenerateRecoveryCodes(user) };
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
  @Post('step-up')
  @HttpCode(200)
  @ApiZodBody(stepUpSchema)
  stepUp(@CurrentUser() user: AuthUser, @ZodBody(stepUpSchema) body: StepUpRequest, @Req() req: FastifyRequest) {
    return this.auth.stepUp(user, body, req);
  }
}
