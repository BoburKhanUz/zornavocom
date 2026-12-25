import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  presaleCancelSchema,
  presaleLabelDecisionSchema,
  presaleSalesDashboardSchema,
  presaleStudioViewSchema,
  presaleUpdateSchema,
  presaleUpsertSchema,
  studioScopeQuerySchema,
  type PresaleLabelDecision,
  type PresaleUpdate,
  type PresaleUpsert,
} from '@zornavo/shared';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { PolicyService } from '../policy/policy.service';
import { StudioMfaGuard } from '../studio/common/studio-mfa.guard';
import { StudioScopeService } from '../studio/common/studio-scope.service';
import { PresaleJobsService } from './presale-jobs.service';
import { PresaleService } from './presale.service';

type Scope = z.infer<typeof studioScopeQuerySchema>;
const uuidPipe = () => new ParseUUIDPipe();

/** Artist va leybl kabinetlari: erta tinglash muharriri, holat, sotuvlar dashboardi, leybl tasdig'i. */
@ApiTags('studio-presale')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio')
export class PresaleStudioController {
  constructor(
    private readonly presales: PresaleService,
    private readonly jobs: PresaleJobsService,
    private readonly scope: StudioScopeService,
    private readonly policy: PolicyService,
  ) {}

  @Get('artist/presales')
  @ApiZodResponse(z.array(presaleStudioViewSchema))
  async artistList(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.presales.listForArtist(await this.scope.artistId(user, q.artistId, 'view_revenue'));
  }

  @Get('releases/:albumId/presale')
  @ApiZodResponse(z.object({ presale: presaleStudioViewSchema.nullable() }))
  async byAlbum(@CurrentUser() user: AuthUser, @Param('albumId', uuidPipe()) albumId: string) {
    return { presale: await this.presales.byAlbum(user, albumId) };
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('presales')
  @HttpCode(201)
  @ApiZodBody(presaleUpsertSchema)
  @ApiZodResponse(presaleStudioViewSchema)
  create(@CurrentUser() user: AuthUser, @ZodBody(presaleUpsertSchema) body: PresaleUpsert) {
    return this.presales.create(user, body);
  }

  @Get('presales/:id')
  @ApiZodResponse(presaleStudioViewSchema)
  detail(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.presales.detail(user, id);
  }

  @Patch('presales/:id')
  @ApiZodBody(presaleUpdateSchema)
  @ApiZodResponse(presaleStudioViewSchema)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(presaleUpdateSchema) body: PresaleUpdate,
  ) {
    return this.presales.update(user, id, body);
  }

  @Post('presales/:id/submit')
  @HttpCode(200)
  @ApiZodResponse(presaleStudioViewSchema)
  submit(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.presales.submit(user, id);
  }

  /** Artist: sotuv boshlanmagan bo'lsa bekor qilish (boshlangan bo'lsa — admin orqali, xaridlar qaytariladi). */
  @Post('presales/:id/cancel')
  @HttpCode(200)
  @ApiZodBody(presaleCancelSchema)
  @ApiZodResponse(presaleStudioViewSchema)
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(presaleCancelSchema) body: z.infer<typeof presaleCancelSchema>,
  ) {
    const p = await this.presales.detail(user, id);
    await this.policy.assertContent(user, 'album', p.albumId, 'edit');
    await this.jobs.cancel(user, id, body.reason, { asArtist: true });
    return this.presales.detail(user, id);
  }

  @Get('presales/:id/dashboard')
  @ApiZodResponse(presaleSalesDashboardSchema)
  dashboard(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.presales.dashboard(user, id);
  }

  // ---------------------------------------------------------------- leybl
  @Get('label/presales')
  @ApiZodResponse(z.array(presaleStudioViewSchema))
  async labelList(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.presales.listForLabel(await this.scope.labelId(user, q.labelId, 'viewer'));
  }

  @Post('label/presales/:id/decision')
  @HttpCode(200)
  @ApiZodBody(presaleLabelDecisionSchema)
  @ApiZodResponse(presaleStudioViewSchema)
  async labelDecide(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodQuery(studioScopeQuerySchema) q: Scope,
    @ZodBody(presaleLabelDecisionSchema) body: PresaleLabelDecision,
  ) {
    return this.presales.labelDecide(
      user,
      await this.scope.labelId(user, q.labelId, 'manager'),
      id,
      body,
    );
  }
}
