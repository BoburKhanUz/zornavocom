import { Injectable } from '@nestjs/common';
import { oqimCapabilities, type OqimCapabilities } from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { EntitlementService } from '../../media/entitlement.service';
import { SettingsService } from '../../settings/settings.service';

/**
 * Oqim huquqlari: `oqim_access` sozlamasi + Premium (`EntitlementService.isPremium` — `all_free_mode` da hammaga
 * true, shuning uchun "hamma bepul" rejimi avtomatik `all` ga teng). Server tomonda majburiy; klient
 * `GET /player/entitlements` dagi `oqimCanPlay/oqimCanTune` bo'yicha qulf holatini ko'rsatadi.
 */
@Injectable()
export class OqimAccessService {
  constructor(
    private readonly entitlements: EntitlementService,
    private readonly settings: SettingsService,
  ) {}

  async capabilities(userId: string): Promise<OqimCapabilities> {
    const [mode, premium] = await Promise.all([
      this.settings.get('oqim_access'),
      this.entitlements.isPremium(userId),
    ]);
    return oqimCapabilities(mode, premium);
  }

  async requirePlay(userId: string): Promise<OqimCapabilities> {
    const caps = await this.capabilities(userId);
    if (!caps.oqimCanPlay) throw Errors.forbidden('Bu imkoniyat Premium uchun', 'PREMIUM_REQUIRED');
    return caps;
  }

  async requireTune(userId: string): Promise<void> {
    if (!(await this.capabilities(userId)).oqimCanTune)
      throw Errors.forbidden('Oqimni sozlash Premium uchun', 'PREMIUM_REQUIRED');
  }
}
