import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { PartnerApplicationCrypto } from './partner-application.crypto';

const key = Buffer.alloc(32, 7).toString('base64');
const enc = new FieldEncryptionService({
  get: (k: string) => (k === 'FIELD_ENCRYPTION_KEYS' ? `1:${key}` : 1),
} as never);
const crypto = new PartnerApplicationCrypto(enc);

const payload = {
  kind: 'artist',
  fullName: 'Ali Valiyev',
  birthDate: '1995-04-01',
  phone: '+998901234567',
  pinfl: '12345678901234',
};

describe('PartnerApplicationCrypto', () => {
  it("tekshiradi, shifrlaydi va ochadi; ochiq matn shifrda yo'q", () => {
    const sealed = crypto.seal('app-1', payload);
    expect(sealed).not.toContain('Valiyev');
    expect(sealed).not.toContain('12345678901234');
    expect(crypto.open('app-1', sealed)).toEqual(payload);
  });

  it("boshqa arizaga ko'chirilgan shifr ochilmaydi (AAD)", () => {
    const sealed = crypto.seal('app-1', payload);
    expect(() => crypto.open('app-2', sealed)).toThrow();
  });

  it('sxemaga mos kelmasa 400', () => {
    expect(() => crypto.seal('app-1', { ...payload, pinfl: '123' })).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
    expect(() => crypto.seal('app-1', { kind: 'label', legalName: 'X' })).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });
});
