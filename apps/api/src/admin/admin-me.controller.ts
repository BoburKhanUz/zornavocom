import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ADMIN_PERMISSIONS, type AdminMe } from '@zornavo/shared';
import { CurrentUser, Roles } from '../common/decorators/auth.decorators';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionService } from '../rbac/permission.service';

/** Admin panel sessiyasi: kim kirgan, qaysi rollar va ruxsatlar (UI menyusi uchun; haqiqiy tekshiruv har endpointda). */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminMeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
  ) {}

  @Roles('staff')
  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<AdminMe> {
    const u = await this.prisma.user.findFirst({
      where: { id: user.id, deletedAt: null },
      select: {
        id: true,
        displayName: true,
        email: true,
        mfaEnabled: true,
        adminRoleAssignments: { select: { adminRole: { select: { code: true } } } },
      },
    });
    if (!u) throw Errors.unauthorized();
    const set = await this.permissions.load(user.id);
    return {
      id: u.id,
      displayName: u.displayName,
      email: u.email ?? '',
      roleIds: u.adminRoleAssignments.map((a) => a.adminRole.code),
      permissions: ADMIN_PERMISSIONS.filter((p) => set.all || set.codes.has(p)),
      totpEnabled: u.mfaEnabled,
    };
  }
}
