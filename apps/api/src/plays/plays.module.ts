import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { MediaModule } from '../media/media.module';
import { PlaysController } from './plays.controller';
import { PlaysService } from './plays.service';

@Module({
  imports: [CatalogModule, MediaModule],
  controllers: [PlaysController],
  providers: [PlaysService],
  exports: [PlaysService],
})
export class PlaysModule {}
