import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminListQuerySchema,
  applicationDecisionSchema,
  artistAccountCodeSchema,
  artistAccountLinkSchema,
  artistAccountUnlinkSchema,
  claimDecisionSchema,
  contractPublishSchema,
  contractTemplateCreateSchema,
  contractVersionDraftSchema,
  countersignSchema,
  labelArtistLinkSchema,
  labelArtistUnlinkSchema,
  labelPatchSchema,
} from '@zornavo/shared';
import { Throttle } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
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
import { requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { PartnersAdminService } from './partners-admin.service';

const appsQuery = adminListQuerySchema.extend({ status: z.enum(['open', 'all']).default('all') });
const linksQuery = z.object({ labelId: z.string().uuid().optional() });
type B<T extends z.ZodTypeAny> = z.infer<T>;
const Uuid = (name: string) => Param(name, new ParseUUIDPipe());

/** Hamkorlar (`partners.manage`) va shartnomalar (`contracts.manage`). */
@ApiTags('admin/partners')
@ApiBearerAuth()
@Controller('admin')
export class PartnersAdminController {
  constructor(private readonly partners: PartnersAdminService) {}

  @RequirePermission('partners.manage')
  @Get('partners/applications')
  @ApiZodQuery(appsQuery)
  applications(@ZodQuery(appsQuery) q: B<typeof appsQuery>) {
    return this.partners.applications(q);
  }

  /** Shifrlangan shaxsiy ma'lumotlar: step-up + har ochilish auditda. */
  @RequirePermission('partners.manage')
  @StepUp(600)
  @Post('partners/applications/:id/decrypt')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  decrypt(@Uuid('id') id: string, @CurrentUser() user: AuthUser, @Req() req: FastifyRequest) {
    const m = requestMeta(req);
    return this.partners.decrypt(id, user, { ip: m.ip, userAgent: m.userAgent });
  }

  @RequirePermission('partners.manage')
  @StepUp(600)
  @Get('partners/applications/:id/documents/:assetId')
  @Header('Cache-Control', 'no-store')
  document(
    @Uuid('id') id: string,
    @Uuid('assetId') assetId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.documentUrl(id, assetId, user);
  }

  @RequirePermission('partners.manage')
  @RoutineStepUp(1800)
  @Post('partners/applications/:id/decision')
  @HttpCode(200)
  @ApiZodBody(applicationDecisionSchema)
  decideApplication(
    @Uuid('id') id: string,
    @ZodBody(applicationDecisionSchema) body: B<typeof applicationDecisionSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.decideApplication(id, body, user);
  }

  @RequirePermission('partners.manage')
  @Get('partners/claims')
  @ApiZodQuery(adminListQuerySchema)
  claims(@ZodQuery(adminListQuerySchema) q: B<typeof adminListQuerySchema>) {
    return this.partners.claims(q);
  }

  @RequirePermission('partners.manage')
  @StepUp(1800)
  @Post('partners/claims/:id/decision')
  @HttpCode(200)
  @ApiZodBody(claimDecisionSchema)
  decideClaim(
    @Uuid('id') id: string,
    @ZodBody(claimDecisionSchema) body: B<typeof claimDecisionSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.decideClaim(id, body, user);
  }

  /** Artist sahifasini akkauntga biriktirish, 1-qadam: telefonga kod. */
  @RequirePermission('partners.manage')
  @StepUp(1800)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('partners/artists/:id/account/code')
  @HttpCode(200)
  @ApiZodBody(artistAccountCodeSchema)
  artistAccountCode(
    @Uuid('id') id: string,
    @ZodBody(artistAccountCodeSchema) body: B<typeof artistAccountCodeSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.sendAccountCode(id, body.phone, user);
  }

  /** 2-qadam: kod bilan biriktirish. */
  @RequirePermission('partners.manage')
  @StepUp(1800)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('partners/artists/:id/account')
  @HttpCode(200)
  @ApiZodBody(artistAccountLinkSchema)
  linkArtistAccount(
    @Uuid('id') id: string,
    @ZodBody(artistAccountLinkSchema) body: B<typeof artistAccountLinkSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.linkAccount(id, body, user);
  }

  /** Biriktirishni bekor qilish: odam kabinetga kira olmaydi, sahifa, qo'shiqlar va balans artistda qoladi. */
  @RequirePermission('partners.manage')
  @StepUp(1800)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Delete('partners/artists/:id/account')
  @HttpCode(200)
  @ApiZodBody(artistAccountUnlinkSchema)
  unlinkArtistAccount(
    @Uuid('id') id: string,
    @ZodBody(artistAccountUnlinkSchema) body: B<typeof artistAccountUnlinkSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.unlinkAccount(id, body, user);
  }

  @RequirePermission('partners.manage')
  @Get('partners/labels')
  @ApiZodQuery(adminListQuerySchema)
  labels(@ZodQuery(adminListQuerySchema) q: B<typeof adminListQuerySchema>) {
    return this.partners.labels(q);
  }

  @RequirePermission('partners.manage')
  @StepUp(1800)
  @Patch('partners/labels/:id')
  @ApiZodBody(labelPatchSchema)
  patchLabel(
    @Uuid('id') id: string,
    @ZodBody(labelPatchSchema) body: B<typeof labelPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.patchLabel(id, body, user);
  }

  @RequirePermission('partners.manage')
  @Get('partners/label-artists')
  @ApiZodQuery(linksQuery)
  labelArtists(@ZodQuery(linksQuery) q: B<typeof linksQuery>) {
    return this.partners.labelArtists(q.labelId);
  }

  @RequirePermission('partners.manage')
  @RoutineStepUp(1800)
  @Post('partners/label-artists')
  @ApiZodBody(labelArtistLinkSchema)
  link(
    @ZodBody(labelArtistLinkSchema) body: B<typeof labelArtistLinkSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.link(body, user);
  }

  @RequirePermission('partners.manage')
  @RoutineStepUp(1800)
  @Delete('partners/label-artists/:id')
  @HttpCode(204)
  @ApiZodBody(labelArtistUnlinkSchema)
  unlink(
    @Uuid('id') id: string,
    @ZodBody(labelArtistUnlinkSchema) body: B<typeof labelArtistUnlinkSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.unlink(id, body.reason, user);
  }

  // ---------------- shartnomalar

  @RequirePermission('contracts.manage')
  @Get('contracts/templates')
  templates() {
    return this.partners.templates();
  }

  @RequirePermission('contracts.manage')
  @StepUp(1800)
  @Post('contracts/templates')
  @ApiZodBody(contractTemplateCreateSchema)
  createTemplate(
    @ZodBody(contractTemplateCreateSchema) body: B<typeof contractTemplateCreateSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.createTemplate(body, user);
  }

  /** Qoralamani saqlash (yo'q bo'lsa yangi versiya raqami bilan yaratiladi). */
  @RequirePermission('contracts.manage')
  @Audit('contract.version.draft', { entityType: 'contract_template', entityIdParam: 'id' })
  @Post('contracts/templates/:id/draft')
  @HttpCode(200)
  @ApiZodBody(contractVersionDraftSchema)
  saveDraft(
    @Uuid('id') id: string,
    @ZodBody(contractVersionDraftSchema) body: B<typeof contractVersionDraftSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.saveDraft(id, body, user);
  }

  /** Chop etish — keyin versiya o'zgarmaydi; avvalgi chop etilgan versiya `retired`. */
  @RequirePermission('contracts.manage')
  @StepUp(600)
  @Post('contracts/versions/:id/publish')
  @HttpCode(200)
  @ApiZodBody(contractPublishSchema)
  publish(
    @Uuid('id') id: string,
    @ZodBody(contractPublishSchema) body: B<typeof contractPublishSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.publishVersion(id, body.effectiveAt, user);
  }

  @RequirePermission('contracts.manage')
  @Get('contracts/signatures')
  @ApiZodQuery(adminListQuerySchema)
  signatures(@ZodQuery(adminListQuerySchema) q: B<typeof adminListQuerySchema>) {
    return this.partners.signatures(q);
  }

  @RequirePermission('contracts.manage')
  @StepUp(600)
  @Post('contracts/signatures/:id/countersign')
  @HttpCode(200)
  @ApiZodBody(countersignSchema)
  countersign(
    @Uuid('id') id: string,
    @ZodBody(countersignSchema) body: B<typeof countersignSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.partners.countersign(id, body.note, user);
  }
}
