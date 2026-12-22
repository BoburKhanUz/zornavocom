import { Injectable } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { AppConfig } from '../../config/app-config.service';
import { Errors } from '../../common/errors/app-exception';

export interface GoogleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

/** Google ID tokenini tekshirish (imzo, muddat, `aud` ∈ GOOGLE_CLIENT_IDS, `iss`). */
@Injectable()
export class GoogleVerifier {
  private readonly client = new OAuth2Client();

  constructor(private readonly config: AppConfig) {}

  async verify(idToken: string): Promise<GoogleProfile> {
    const audiences = this.config.get('GOOGLE_CLIENT_IDS');
    if (!audiences.length) throw Errors.serviceUnavailable('GOOGLE_NOT_CONFIGURED', 'Google orqali kirish sozlanmagan');
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: audiences });
      const p = ticket.getPayload();
      if (!p?.sub || !['accounts.google.com', 'https://accounts.google.com'].includes(p.iss)) throw new Error('payload');
      return {
        sub: p.sub,
        email: p.email?.toLowerCase() ?? null,
        emailVerified: p.email_verified === true,
        name: p.name ?? null,
        picture: p.picture ?? null,
      };
    } catch {
      throw Errors.unauthorized('Google tokeni noto\'g\'ri', 'INVALID_GOOGLE_TOKEN');
    }
  }
}
