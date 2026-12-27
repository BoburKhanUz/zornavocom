import { Controller, Get, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { integrationUpdateSchema } from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser, RequirePermission, StepUp } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { IntegrationVaultService, type ActorContext } from './integration-vault.service';

const historyQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) });

/**
 * Integratsiyalar seyfi — faqat super admin (`integrations.manage`, SUPER_ADMIN_ONLY) + 2FA sessiya.
 * Yozish va tekshirish: step-up + rate limit; to'lov provayderlari — to'rt ko'z (202 + tasdiq so'rovi).
 * Javoblarda sir qiymatlari hech qachon yo'q. Audit qo'lda yoziladi (faqat maydon nomlari) — `@Audit` dekoratori
 * so'rov tanasini yozgani uchun bu yerda ATAYLAB ishlatilmaydi.
 * `ip_allowlist` (scope = `integrations`) to'ldirilgan bo'lsa — faqat shu IP'lardan.
 */
@ApiTags('admin-integrations')
@ApiBearerAuth()
@RequirePermission('integrations.manage')
@Controller('admin/integrations')
export class IntegrationsController {
  constructor(private readonly vault: IntegrationVaultService) {}

  @Get()
  async list(@Req() req: FastifyRequest) {
    await this.vault.assertIpAllowed(requestMeta(req).ip);
    return this.vault.list();
  }

  @Get(':id')
  async get(@Param('id') rawId: string, @Req() req: FastifyRequest) {
    const id = this.vault.parseId(rawId);
    await this.vault.assertIpAllowed(requestMeta(req).ip);
    return this.vault.status(id);
  }

  @Get(':id/history')
  @ApiZodQuery(historyQuery)
  async history(
    @Param('id') rawId: string,
    @ZodQuery(historyQuery) q: z.infer<typeof historyQuery>,
    @Req() req: FastifyRequest,
  ) {
    const id = this.vault.parseId(rawId);
    await this.vault.assertIpAllowed(requestMeta(req).ip);
    return this.vault.history(id, q.limit);
  }

  /** 200 `{ applied: true, integration }` yoki to'lov provayderlari uchun 202 `{ approvalRequired: true, approvalRequest }`. */
  @Put(':id')
  @StepUp(300)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiZodBody(integrationUpdateSchema)
  async update(
    @Param('id') rawId: string,
    @ZodBody(integrationUpdateSchema) body: z.output<typeof integrationUpdateSchema>,
    @CurrentUser() user: AuthUser,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const id = this.vault.parseId(rawId);
    await this.vault.assertIpAllowed(requestMeta(req).ip);
    const result = await this.vault.update(id, body, actor(user, req));
    if ('approvalRequired' in result) void reply.status(202);
    return result;
  }

  @Post(':id/test')
  @HttpCode(200)
  @StepUp(900)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async test(
    @Param('id') rawId: string,
    @CurrentUser() user: AuthUser,
    @Req() req: FastifyRequest,
  ) {
    const id = this.vault.parseId(rawId);
    await this.vault.assertIpAllowed(requestMeta(req).ip);
    return this.vault.runTest(id, actor(user, req));
  }
}

function actor(user: AuthUser, req: FastifyRequest): ActorContext {
  const meta = requestMeta(req);
  return { userId: user.id, ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId };
}
