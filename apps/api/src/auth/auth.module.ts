import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { SmsModule } from '../sms/sms.module';
import { TelegramOtpSender } from '../telegram/telegram-otp-sender.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailAuthService } from './email-auth.service';
import { EmailTokenService } from './email-token.service';
import { CsrfGuard } from './guards/csrf.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { GuestAccessGuard } from './guards/guest-access.guard';
import { MaintenanceGuard } from './guards/maintenance.guard';
import { RolesGuard } from './guards/roles.guard';
import { MailerService } from './mail/mailer.service';
import { MfaEnrolmentService } from './mfa-enrolment.service';
import { MfaService } from './mfa.service';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { RateLimiterService } from './rate-limiter.service';
import { SecurityNotifier } from './security-notifier.service';
import { SessionService } from './session.service';
import { AppleVerifier } from './strategies/apple.verifier';
import { GoogleVerifier } from './strategies/google.verifier';
import { TokenService } from './token.service';
import { TurnstileService } from './turnstile.service';

@Module({
  imports: [JwtModule.register({}), SmsModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    SessionService,
    OtpService,
    TelegramOtpSender,
    PasswordService,
    MfaService,
    MfaEnrolmentService,
    SecurityNotifier,
    RateLimiterService,
    TurnstileService,
    GoogleVerifier,
    AppleVerifier,
    EmailTokenService,
    EmailAuthService,
    MailerService,
    JwtAuthGuard,
    CsrfGuard,
    RolesGuard,
    MaintenanceGuard,
    GuestAccessGuard,
  ],
  exports: [
    AuthService,
    MailerService,
    SecurityNotifier,
    TurnstileService,
    TokenService,
    SessionService,
    RateLimiterService,
    JwtAuthGuard,
    CsrfGuard,
    RolesGuard,
    MaintenanceGuard,
    GuestAccessGuard,
    OtpService,
  ],
})
export class AuthModule {}
