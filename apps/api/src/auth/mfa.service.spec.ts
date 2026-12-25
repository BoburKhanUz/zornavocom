import { authenticator } from 'otplib';
import { brand } from '@zornavo/brand';
import { totpKeyUri } from './mfa.service';

describe('totpKeyUri (yangi TOTP omili)', () => {
  const secret = 'JBSWY3DPEHPK3PXP';

  it('issuer — brand.name ("ZoʻrNavo"), ʻ (U+02BB) label va parametrda percent-encode qilingan', () => {
    expect(brand.name).toBe('ZoʻrNavo');
    const uri = totpKeyUri('+998901234567', secret);
    expect(uri).toBe(
      `otpauth://totp/Zo%CA%BBrNavo:%2B998901234567?secret=${secret}&period=30&digits=6&algorithm=SHA1&issuer=Zo%CA%BBrNavo`,
    );
    // URI'da xom (kodlanmagan) ʻ yoki bo'shliq qolmaydi.
    expect(uri).not.toMatch(/[ʻ\s]/u);
    const url = new URL(uri);
    expect(url.protocol).toBe('otpauth:');
    expect(url.searchParams.get('issuer')).toBe(brand.name);
    expect(decodeURIComponent(url.pathname.replace(/^\/\/totp\//, '').replace(/^\//, ''))).toBe(
      `${brand.name}:+998901234567`,
    );
  });

  it("akkaunt nomidagi maxsus belgilar ham kodlanadi (email, bo'shliq)", () => {
    const uri = totpKeyUri('ali vali@zornavo.uz', secret);
    expect(uri).toContain('Zo%CA%BBrNavo:ali%20vali%40zornavo.uz?');
  });

  it("issuer sirga ta'sir qilmaydi: eski issuer bilan qo'shilgan kalit uchun kod bir xil", () => {
    const legacy = new URL(authenticator.keyuri('+998901234567', 'Zornavo', secret));
    const current = new URL(totpKeyUri('+998901234567', secret));
    expect(current.searchParams.get('secret')).toBe(legacy.searchParams.get('secret'));
    expect(
      authenticator.check(authenticator.generate(secret), current.searchParams.get('secret')!),
    ).toBe(true);
  });
});
