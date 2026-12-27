import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  contractConfirmSchema,
  contractDetailSchema,
  contractSignatureSchema,
  contractSignRequestSchema,
  contractSignStartResultSchema,
  signedUrlSchema,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioMfaGuard } from '../common/studio-mfa.guard';
import { StudioScopeService } from '../common/studio-scope.service';
import { StudioContractsService, type ContractParty } from './studio-contracts.service';

const partyQuery = z.object({
  mode: z.enum(['artist', 'label']).optional(),
  artistId: z.string().uuid().optional(),
  labelId: z.string().uuid().optional(),
  locale: z.enum(['uz-Latn', 'uz-Cyrl', 'ru', 'en']).optional(),
});
type PartyQuery = z.infer<typeof partyQuery>;
const uuidPipe = () => new ParseUUIDPipe();

/**
 * Shartnomalar. Ko'rish — artist/leybl a'zolari; imzolash — faqat artist egasi (manage_members) yoki leybl egasi.
 */
@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio/contracts')
export class StudioContractsController {
  constructor(
    private readonly contracts: StudioContractsService,
    private readonly scope: StudioScopeService,
    private readonly prisma: PrismaService,
  ) {}

  private async party(user: AuthUser, q: PartyQuery, sign: boolean): Promise<ContractParty> {
    let mode = q.mode ?? (q.labelId ? 'label' : q.artistId ? 'artist' : undefined);
    if (!mode)
      mode = (await this.prisma.artistMember.count({ where: { userId: user.id } }))
        ? 'artist'
        : 'label';
    if (mode === 'artist') {
      return {
        audience: 'artist',
        artistId: await this.scope.artistId(user, q.artistId, sign ? 'manage_members' : 'view'),
        labelId: null,
      };
    }
    return {
      audience: 'label',
      artistId: null,
      labelId: await this.scope.labelId(user, q.labelId, sign ? 'owner' : 'viewer'),
    };
  }

  @Get()
  @ApiZodResponse(z.array(contractDetailSchema))
  async list(@CurrentUser() user: AuthUser, @ZodQuery(partyQuery) q: PartyQuery) {
    return this.contracts.list(user, await this.party(user, q, false), q.locale);
  }

  @Get('signatures')
  @ApiZodResponse(z.array(contractSignatureSchema))
  async signatures(@CurrentUser() user: AuthUser, @ZodQuery(partyQuery) q: PartyQuery) {
    return this.contracts.signatures(await this.party(user, q, false));
  }

  @Get('signatures/:id/pdf')
  @ApiZodResponse(signedUrlSchema)
  async pdf(
    @CurrentUser() user: AuthUser,
    @ZodQuery(partyQuery) q: PartyQuery,
    @Param('id', uuidPipe()) id: string,
  ) {
    return this.contracts.pdfUrl(await this.party(user, q, false), id);
  }

  @Get(':id')
  @ApiZodResponse(contractDetailSchema)
  async get(
    @CurrentUser() user: AuthUser,
    @ZodQuery(partyQuery) q: PartyQuery,
    @Param('id', uuidPipe()) id: string,
  ) {
    return this.contracts.get(user, id, await this.party(user, q, false));
  }

  /** 1-qadam: "roziman" → SMS kod (contract_sign). */
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @Post(':id/sign')
  @HttpCode(200)
  @ApiZodBody(contractSignRequestSchema)
  @ApiZodResponse(contractSignStartResultSchema)
  async sign(
    @CurrentUser() user: AuthUser,
    @ZodQuery(partyQuery) q: PartyQuery,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(contractSignRequestSchema) body: z.infer<typeof contractSignRequestSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.contracts.startSign(
      user,
      id,
      await this.party(user, q, true),
      body.locale ?? q.locale,
      req,
    );
  }

  /** 2-qadam: SMS kod → imzo yozuvi + PDF vazifasi. */
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post(':id/confirm')
  @HttpCode(200)
  @ApiZodBody(contractConfirmSchema)
  @ApiZodResponse(contractDetailSchema)
  async confirm(
    @CurrentUser() user: AuthUser,
    @ZodQuery(partyQuery) q: PartyQuery,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(contractConfirmSchema) body: z.infer<typeof contractConfirmSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.contracts.confirmSign(user, id, await this.party(user, q, true), body.code, req);
  }
}
