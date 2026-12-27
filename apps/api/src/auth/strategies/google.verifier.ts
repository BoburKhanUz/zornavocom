import { Injectable, Optional } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { AppConfig } from '../../config/app-config.service';
import { IntegrationConfigService } from '../../integrations/integration-config.service';
import { Errors } from '../../common/errors/app-exception';

export interface GoogleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

/** Google ID tokenini tekshirish (imzo, muddat, `aud` ∈ seyf `auth.google` client ID'lari ∪ GOOGLE_CLIENT_IDS, `iss`). */
@Injectable()
export class GoogleVerifier {
  private readonly client = new OAuth2Client();

  constructor(
    private readonly config: AppConfig,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {}

  /** Ruxsat etilgan `aud`: seyf (`auth.google` web/iOS/Android client ID; seyfda bo'lmasa env) ∪ GOOGLE_CLIENT_IDS. */
  async audiences(): Promise<string[]> {
    const c = this.integrations ? await this.integrations.get('auth.google') : {};
    return [
      ...new Set(
        [
          ...this.config.get('GOOGLE_CLIENT_IDS'),
          c.webClientId,
          c.iosClientId,
          c.androidClientId,
        ].filter((x): x is string => Boolean(x)),
      ),
    ];
  }

  async verify(idToken: string): Promise<GoogleProfile> {
    const audiences = await this.audiences();
    if (!audiences.length)
      throw Errors.serviceUnavailable('GOOGLE_NOT_CONFIGURED', 'Google orqali kirish sozlanmagan');
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: audiences });
      const p = ticket.getPayload();
      if (!p?.sub || !['accounts.google.com', 'https://accounts.google.com'].includes(p.iss))
        throw new Error('payload');
      return {
        sub: p.sub,
        email: p.email?.toLowerCase() ?? null,
        emailVerified: p.email_verified === true,
        name: p.name ?? null,
        picture: p.picture ?? null,
      };
    } catch {
      throw Errors.unauthorized("Google tokeni noto'g'ri", 'INVALID_GOOGLE_TOKEN');
    }
  }
}
