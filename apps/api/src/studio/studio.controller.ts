import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  artistClaimCreateSchema,
  artistClaimSchema,
  claimableArtistSchema,
  studioApplicationSchema,
  studioArtistApplicationSchema,
  studioContextSchema,
  studioLabelApplicationSchema,
  type StudioArtistApplication,
  type StudioLabelApplication,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../common/security/auth-user';
import { StudioApplicationsService } from './applications/studio-applications.service';
import { StudioMfaGuard } from './common/studio-mfa.guard';
import { StudioContextService } from './studio-context.service';

const APPLY_THROTTLE = { default: { limit: 5, ttl: 3_600_000 } };
const parseOr400 =
  <S extends z.ZodTypeAny>(schema: S) =>
  (v: unknown): z.output<S> => {
    const r = schema.safeParse(v);
    if (!r.success)
      throw Errors.badRequest('VALIDATION_ERROR', "Ma'lumotlar noto'g'ri", z.flattenError(r.error));
    return r.data;
  };

@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio')
export class StudioController {
  constructor(
    private readonly ctx: StudioContextService,
    private readonly applications: StudioApplicationsService,
  ) {}

  @Get('context')
  @ApiZodResponse(studioContextSchema)
  context(@CurrentUser() user: AuthUser) {
    return this.ctx.context(user);
  }

  @Get('genres')
  genres() {
    return this.ctx.genres();
  }

  @Get('moods')
  moods() {
    return this.ctx.moods();
  }

  // ---------- Arizalar ----------

  @Get('applications')
  @ApiZodResponse(z.array(studioApplicationSchema))
  listApplications(@CurrentUser() user: AuthUser) {
    return this.applications.list(user);
  }

  @Throttle(APPLY_THROTTLE)
  @Post('applications/artist')
  @HttpCode(201)
  @ApiZodBody(studioArtistApplicationSchema)
  @ApiZodResponse(studioApplicationSchema)
  applyArtist(
    @CurrentUser() user: AuthUser,
    @ZodBody(studioArtistApplicationSchema) body: StudioArtistApplication,
    @Req() req: FastifyRequest,
  ) {
    return this.applications.submitArtist(user, body, req);
  }

  @Throttle(APPLY_THROTTLE)
  @Post('applications/label')
  @HttpCode(201)
  @ApiZodBody(studioLabelApplicationSchema)
  @ApiZodResponse(studioApplicationSchema)
  applyLabel(
    @CurrentUser() user: AuthUser,
    @ZodBody(studioLabelApplicationSchema) body: StudioLabelApplication,
    @Req() req: FastifyRequest,
  ) {
    return this.applications.submitLabel(user, body, req);
  }

  /** "Tuzatish kerak" holatidagi arizani qayta yuborish (tana — ariza turiga mos sxema). */
  @Throttle(APPLY_THROTTLE)
  @Put('applications/:id')
  @ApiZodResponse(studioApplicationSchema)
  resubmit(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ) {
    return this.applications.resubmit(
      user,
      id,
      body,
      {
        artist: parseOr400(studioArtistApplicationSchema),
        label: parseOr400(studioLabelApplicationSchema),
      },
      req,
    );
  }

  // ---------- Mavjud artist sahifasiga da'vo ----------

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('claimable-artists')
  @ApiZodResponse(z.array(claimableArtistSchema))
  claimable(@Query('q', new ZodValidationPipe(z.string().trim().max(80).optional())) q?: string) {
    return this.applications.claimableArtists(q);
  }

  @Get('claims')
  @ApiZodResponse(z.array(artistClaimSchema))
  claims(@CurrentUser() user: AuthUser) {
    return this.applications.claims(user);
  }

  @Throttle(APPLY_THROTTLE)
  @Post('claims')
  @HttpCode(201)
  @ApiZodBody(artistClaimCreateSchema)
  @ApiZodResponse(artistClaimSchema)
  createClaim(
    @CurrentUser() user: AuthUser,
    @ZodBody(artistClaimCreateSchema) body: z.infer<typeof artistClaimCreateSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.applications.createClaim(user, body, req);
  }
}
