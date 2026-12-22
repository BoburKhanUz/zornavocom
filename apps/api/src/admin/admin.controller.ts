import { Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { CurrentUser, RequirePermission, StepUp } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodQuery, ZodBody, ZodQuery } from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

const settingBody = z.object({ value: z.unknown() });
const auditQuery = z.object({
  entityType: z.string().max(64).optional(),
  entityId: z.string().max(128).optional(),
  actorUserId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.string().datetime().optional(),
});

/**
 * Admin panel uchun boshlang'ich endpointlar. Hammasi: staff + 2FA + admin ruxsati (RolesGuard), o'zgartirishlar — step-up + audit.
 * Audit jurnali faqat o'qiladi: o'zgartirish/o'chirish endpointi yo'q (DB triggeri ham taqiqlaydi).
 */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
  ) {}

  @RequirePermission('settings.manage')
  @Get('settings')
  allSettings() {
    return this.settings.getAll(false);
  }

  @RequirePermission('settings.manage')
  @StepUp(600)
  @Audit('settings.update', { entityType: 'setting', entityIdParam: 'key' })
  @Put('settings/:key')
  @ApiZodBody(settingBody)
  async updateSetting(@Param('key') key: string, @ZodBody(settingBody) body: z.infer<typeof settingBody>, @CurrentUser() user: AuthUser) {
    if (!this.settings.isKnownKey(key)) throw Errors.notFound('Sozlama topilmadi');
    return { key, value: await this.settings.set(key, body.value, user.id) };
  }

  @RequirePermission('audit.read')
  @Get('audit-logs')
  @ApiZodQuery(auditQuery)
  auditLogs(@ZodQuery(auditQuery) q: z.infer<typeof auditQuery>) {
    return this.prisma.auditLog.findMany({
      where: {
        entityType: q.entityType,
        entityId: q.entityId,
        actorUserId: q.actorUserId,
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
    });
  }
}
