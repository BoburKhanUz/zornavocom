import { Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { updateMeSchema, userMeSchema, type UpdateMe } from '@zornavo/shared';
import { CurrentUser, AllowMfaPending } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @AllowMfaPending()
  @ApiZodResponse(userMeSchema)
  me(@CurrentUser() user: AuthUser) {
    return this.users.getMe(user.id);
  }

  @Patch()
  @ApiZodBody(updateMeSchema)
  @ApiZodResponse(userMeSchema)
  update(@CurrentUser() user: AuthUser, @ZodBody(updateMeSchema) body: UpdateMe) {
    return this.users.updateMe(user.id, body);
  }
}
