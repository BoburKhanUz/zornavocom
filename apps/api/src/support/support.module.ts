import { Module } from '@nestjs/common';
import { PrivateFilesService } from '../admin/common/private-files.service';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

/** Tinglovchi qo'llab-quvvatlash murojaatlari (admin tomoni — `admin/support/*`, bir xil jadvallar). */
@Module({ controllers: [SupportController], providers: [SupportService, PrivateFilesService] })
export class SupportModule {}
