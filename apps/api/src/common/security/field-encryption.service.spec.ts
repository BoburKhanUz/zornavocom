import { FieldEncryptionService } from './field-encryption.service';

const k1 = Buffer.alloc(32, 1).toString('base64');
const k2 = Buffer.alloc(32, 2).toString('base64');
const make = (keys: string, active: number) =>
  new FieldEncryptionService({
    get: (k: string) => (k === 'FIELD_ENCRYPTION_KEYS' ? keys : active),
  } as never);

describe('FieldEncryptionService (AES-256-GCM)', () => {
  it('shifrlaydi va ochadi, har safar boshqa IV', () => {
    const svc = make(`1:${k1}`, 1);
    const a = svc.encrypt('8600 1234 5678 9012');
    const b = svc.encrypt('8600 1234 5678 9012');
    expect(a).not.toEqual(b);
    expect(a.startsWith('v1:')).toBe(true);
    expect(svc.decrypt(a)).toBe('8600 1234 5678 9012');
  });

  it("o'zgartirilgan shifrmatnni rad etadi (autentifikatsiya)", () => {
    const svc = make(`1:${k1}`, 1);
    const [v, iv, tag, ct] = svc.encrypt('secret').split(':');
    const tampered = Buffer.from(ct, 'base64');
    tampered[0] ^= 0xff;
    expect(() => svc.decrypt([v, iv, tag, tampered.toString('base64')].join(':'))).toThrow();
  });

  it("AAD mos kelmasa ochilmaydi (boshqa yozuvga ko'chirib bo'lmaydi)", () => {
    const svc = make(`1:${k1}`, 1);
    const enc = svc.encrypt('secret', 'row-1');
    expect(svc.decrypt(enc, 'row-1')).toBe('secret');
    expect(() => svc.decrypt(enc, 'row-2')).toThrow();
  });

  it('kalit versiyalari: eski kalit bilan shifrlangan qiymat yangi faol kalitda ham ochiladi', () => {
    const old = make(`1:${k1}`, 1).encrypt('legacy');
    const svc = make(`1:${k1},2:${k2}`, 2);
    expect(svc.decrypt(old)).toBe('legacy');
    expect(svc.needsRotation(old)).toBe(true);
    expect(svc.encrypt('x').startsWith('v2:')).toBe(true);
  });

  it("noto'g'ri kalit konfiguratsiyasini rad etadi", () => {
    expect(() => make('1:short', 1)).toThrow();
    expect(() => make(`1:${k1}`, 2)).toThrow();
  });

  it('L5: qisqartirilgan (16 baytdan kam) GCM tegi rad etiladi', () => {
    const svc = make(`1:${k1}`, 1);
    const [v, iv, tag, ct] = svc.encrypt('secret').split(':');
    for (const len of [4, 8, 12, 15]) {
      const short = Buffer.from(tag, 'base64').subarray(0, len).toString('base64');
      expect(() => svc.decrypt([v, iv, short, ct].join(':'))).toThrow(/teg uzunligi/);
    }
    expect(Buffer.from(tag, 'base64')).toHaveLength(16);
  });

  it('JSON yordamchilari', () => {
    const svc = make(`1:${k1}`, 1);
    expect(svc.decryptJson(svc.encryptJson({ mfo: '00014', acc: '2020' }))).toEqual({
      mfo: '00014',
      acc: '2020',
    });
  });
});
