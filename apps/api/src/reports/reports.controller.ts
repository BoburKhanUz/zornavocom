import { Controller, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createReportSchema, reportResultSchema, type CreateReport } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { CurrentUser } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { ReportsService } from './reports.service';

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Kontent ustidan shikoyat (kirgan foydalanuvchi). IP chegarasi + foydalanuvchi bo'yicha `reports_per_hour`. */
  @Throttle({ default: { limit: 30, ttl: 3600_000 } })
  @Post()
  @ApiZodBody(createReportSchema)
  @ApiZodResponse(reportResultSchema)
  create(
    @CurrentUser() user: AuthUser,
    @ZodBody(createReportSchema) body: CreateReport,
    @Req() req: FastifyRequest,
  ) {
    return this.reports.create(user.id, body, requestMeta(req));
  }
}
