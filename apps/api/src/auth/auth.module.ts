import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { SmsModule } from '../sms/sms.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CsrfGuard } from './guards/csrf.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { MaintenanceGuard } from './guards/maintenance.guard';
import { RolesGuard } from './guards/roles.guard';
import { MfaEnrolmentService } from './mfa-enrolment.service';
import { MfaService } from './mfa.service';
import { OtpService } from './otp.service';
import { PasswordService } from './password.service';
import { RateLimiterService } from './rate-limiter.service';
import { SecurityNotifier } from './security-notifier.service';
import { SessionService } from './session.service';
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
    PasswordService,
    MfaService,
    MfaEnrolmentService,
    SecurityNotifier,
    RateLimiterService,
    TurnstileService,
    GoogleVerifier,
    JwtAuthGuard,
    CsrfGuard,
    RolesGuard,
    MaintenanceGuard,
  ],
  exports: [AuthService, SecurityNotifier, TurnstileService, TokenService, SessionService, RateLimiterService, JwtAuthGuard, CsrfGuard, RolesGuard, MaintenanceGuard, OtpService],
})
export class AuthModule {}
