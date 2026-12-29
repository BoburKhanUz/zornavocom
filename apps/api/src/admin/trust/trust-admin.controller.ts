import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminListQuerySchema,
  fraudDecisionSchema,
  reportDecisionSchema,
  reportsQuerySchema,
  takedownActionSchema,
  takedownCreateSchema,
} from '@zornavo/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  CurrentUser,
  RequirePermission,
  RoutineStepUp,
  StepUp,
} from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { TrustAdminService } from './trust-admin.service';

const fraudQuery = adminListQuerySchema.extend({
  status: z.enum(['open', 'confirmed', 'dismissed']).optional(),
});
type B<T extends z.ZodTypeAny> = z.infer<T>;
const Uuid = (name: string) => Param(name, new ParseUUIDPipe());

/** Firibgarlik (`fraud.review`), takedown (`copyright.manage`), izoh shikoyatlari (`moderation.review`). */
@ApiTags('admin/trust')
@ApiBearerAuth()
@Controller('admin/trust')
export class TrustAdminController {
  constructor(private readonly trust: TrustAdminService) {}

  @RequirePermission('fraud.review')
  @Get('fraud-flags')
  @ApiZodQuery(fraudQuery)
  fraud(@ZodQuery(fraudQuery) q: B<typeof fraudQuery>) {
    return this.trust.fraudFlags(q);
  }

  /** Tasdiqlash royalti hisobiga ta'sir qiladi — step-up. */
  @RequirePermission('fraud.review')
  @StepUp(1800)
  @Post('fraud-flags/:id/decision')
  @HttpCode(200)
  @ApiZodBody(fraudDecisionSchema)
  decideFraud(
    @Uuid('id') id: string,
    @ZodBody(fraudDecisionSchema) body: B<typeof fraudDecisionSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trust.decideFraud(id, body, user);
  }

  @RequirePermission('copyright.manage')
  @Get('takedowns')
  @ApiZodQuery(adminListQuerySchema)
  takedowns(@ZodQuery(adminListQuerySchema) q: B<typeof adminListQuerySchema>) {
    return this.trust.takedowns(q);
  }

  @RequirePermission('copyright.manage')
  @RoutineStepUp(1800)
  @Post('takedowns')
  @ApiZodBody(takedownCreateSchema)
  createTakedown(
    @ZodBody(takedownCreateSchema) body: B<typeof takedownCreateSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trust.createTakedown(body, user);
  }

  /** hide | counter_notice | uphold | reject | restore. Yashirilgan kontentni qaytarish — 202 + to'rt ko'z so'rovi. */
  @RequirePermission('copyright.manage')
  @RoutineStepUp(1800)
  @Post('takedowns/:id/actions')
  @ApiZodBody(takedownActionSchema)
  async takedownAction(
    @Uuid('id') id: string,
    @ZodBody(takedownActionSchema) body: B<typeof takedownActionSchema>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const r = await this.trust.takedownAction(id, body, user);
    void reply.status(r.status);
    return r.body;
  }

  @RequirePermission('moderation.review')
  @Get('reports')
  @ApiZodQuery(reportsQuerySchema)
  reports(@ZodQuery(reportsQuerySchema) q: B<typeof reportsQuerySchema>) {
    return this.trust.reports(q);
  }

  @RequirePermission('moderation.review')
  @Post('reports/:id/decision')
  @HttpCode(200)
  @ApiZodBody(reportDecisionSchema)
  decideReport(
    @Uuid('id') id: string,
    @ZodBody(reportDecisionSchema) body: B<typeof reportDecisionSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trust.decideReport(id, body, user);
  }
}
