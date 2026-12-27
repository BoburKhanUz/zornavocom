import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { GuestAllowed, Public } from '../common/decorators/auth.decorators';
import { SettingsService } from './settings.service';

@ApiTags('settings')
@GuestAllowed()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** Klientlarga ochiq sozlamalar (skip limiti, hamma bepul rejimi, texnik ishlar ...). */
  @Public()
  @Get('public')
  getPublic() {
    return this.settings.getAll(true);
  }
}
