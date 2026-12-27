import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  studioUploadCompleteSchema,
  studioUploadCreateSchema,
  studioUploadStateSchema,
  studioUploadTicketSchema,
  type StudioUploadComplete,
  type StudioUploadCreate,
} from '@zornavo/shared';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { StudioMfaGuard } from '../common/studio-mfa.guard';
import { StudioUploadsService } from './studio-uploads.service';

@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio/uploads')
export class StudioUploadsController {
  constructor(private readonly uploads: StudioUploadsService) {}

  /** Imzolangan yuklash havolasi: kichik fayl — bitta PUT, katta audio — multipart (har qism uchun havola). */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post()
  @HttpCode(201)
  @ApiZodBody(studioUploadCreateSchema)
  @ApiZodResponse(studioUploadTicketSchema)
  create(
    @CurrentUser() user: AuthUser,
    @ZodBody(studioUploadCreateSchema) body: StudioUploadCreate,
  ) {
    return this.uploads.create(user, body);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post(':id/complete')
  @HttpCode(200)
  @ApiZodBody(studioUploadCompleteSchema)
  @ApiZodResponse(studioUploadStateSchema)
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(studioUploadCompleteSchema) body: StudioUploadComplete,
  ) {
    return this.uploads.complete(user, id, body);
  }

  @Get(':id')
  @ApiZodResponse(studioUploadStateSchema)
  get(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.uploads.get(user, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async abort(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.uploads.abort(user, id);
  }
}
