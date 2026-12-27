import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Errors } from '../../common/errors/app-exception';
import { isStaff, type AuthUser } from '../../common/security/auth-user';
import { SettingsService } from '../../settings/settings.service';

const ALWAYS_OPEN = [/^\/health/, /^\/auth\//, /^\/settings\/public/, /^\/docs/, /^\/webhooks\//];

/** `maintenance_mode` yoqilganda xodimlardan boshqalarga 503 qaytaradi. */
@Injectable()
export class MaintenanceGuard implements CanActivate {
  constructor(private readonly settings: SettingsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthUser }>();
    const path = req.url.split('?')[0];
    if (ALWAYS_OPEN.some((re) => re.test(path))) return true;
    const mode = await this.settings.get('maintenance_mode');
    if (!mode.enabled) return true;
    if (req.user && isStaff(req.user.roles)) return true;
    throw Errors.serviceUnavailable(
      'MAINTENANCE',
      mode.message?.['uz-Latn'] ?? 'Texnik ishlar olib borilmoqda. Tez orada qaytamiz',
    );
  }
}
