import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { GuestAllowed, Public } from '../common/decorators/auth.decorators';
import { IntegrationConfigService } from '../integrations/integration-config.service';
import { SettingsService } from './settings.service';

@ApiTags('settings')
@GuestAllowed()
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly integrations: IntegrationConfigService,
  ) {}

  /** Klientlarga ochiq sozlamalar (skip limiti, hamma bepul rejimi, texnik ishlar ...). */
  @Public()
  @Get('public')
  async getPublic() {
    const [settings, tg] = await Promise.all([
      this.settings.getAll(true),
      this.integrations.get('messaging.telegram'),
    ]);
    return {
      ...settings,
      telegram_bot: tg.botName && tg.botToken ? tg.botName.replace(/^@/, '') : null,
    };
  }
}
