import { Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { SupportModule } from './support.module';

/** Tinglovchi: qo'llab-quvvatlash murojaatlari va kontent shikoyatlari. */
@Module({ imports: [SupportModule, ReportsModule] })
export class AccountExtrasModule {}
