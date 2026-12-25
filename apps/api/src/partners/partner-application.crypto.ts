import { Injectable } from '@nestjs/common';
import { partnerApplicationPayloadSchema, type PartnerApplicationPayload } from '@zornavo/shared';
import { z } from 'zod';
import { Errors } from '../common/errors/app-exception';
import { FieldEncryptionService } from '../common/security/field-encryption.service';

/**
 * Hamkorlik arizasining shaxsiy maydonlari: zod bilan tekshiriladi va AES-256-GCM bilan shifrlanadi.
 * AAD = `partner_application:<id>` — shifrlangan matnni boshqa arizaga ko'chirib bo'lmaydi.
 * Shuning uchun ariza ID'si INSERT'dan oldin ilovada yaratiladi (uuidv7).
 */
@Injectable()
export class PartnerApplicationCrypto {
  constructor(private readonly enc: FieldEncryptionService) {}

  private aad(id: string) {
    return `partner_application:${id}`;
  }

  seal(applicationId: string, input: unknown): string {
    const parsed = partnerApplicationPayloadSchema.safeParse(input);
    if (!parsed.success)
      throw Errors.badRequest(
        'VALIDATION_ERROR',
        "Ariza ma'lumotlari noto'g'ri",
        z.flattenError(parsed.error),
      );
    return this.enc.encryptJson(parsed.data, this.aad(applicationId));
  }

  open(applicationId: string, payloadEnc: string): PartnerApplicationPayload {
    // Shifrdan chiqqandan keyin ham sxema tekshiriladi (eski versiya/buzilgan yozuv aniqlanadi).
    return partnerApplicationPayloadSchema.parse(
      this.enc.decryptJson(payloadEnc, this.aad(applicationId)),
    );
  }
}
