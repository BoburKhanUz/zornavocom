import { Module } from '@nestjs/common';
import { PartnerApplicationCrypto } from './partner-application.crypto';

@Module({ providers: [PartnerApplicationCrypto], exports: [PartnerApplicationCrypto] })
export class PartnersModule {}
