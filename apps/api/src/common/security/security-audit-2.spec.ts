/** Ikkinchi xavfsizlik auditi (docs/SECURITY-AUDIT-2.md) — sxema darajasidagi regressiya testlari. */
import { createHash } from 'node:crypto';
import {
  adCampaignSchema,
  appVersionUpsertSchema,
  httpUrlSchema,
  labelProfileUpdateSchema,
  partnerApplicationSummarySchema,
  socialLinksSchema,
} from '@zornavo/shared';
import { ClickShopService } from '../../billing/providers/click/click-shop.service';

describe('SEC2-L01: foydalanuvchi havolalari faqat http(s)', () => {
  const bad = [
    'javascript:alert(1)//',
    'JAVASCRIPT:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
  ];
  it('httpUrlSchema', () => {
    for (const v of bad) expect(httpUrlSchema.safeParse(v).success).toBe(false);
    expect(httpUrlSchema.safeParse('https://instagram.com/zornavo').success).toBe(true);
    expect(httpUrlSchema.safeParse('http://example.uz').success).toBe(true);
  });
  it('ijtimoiy tarmoqlar, leybl sayti, ariza havolalari, reklama clickUrl', () => {
    for (const v of bad) {
      expect(socialLinksSchema.safeParse({ website: v }).success).toBe(false);
      expect(socialLinksSchema.safeParse({ instagram: v }).success).toBe(false);
      expect(labelProfileUpdateSchema.safeParse({ website: v }).success).toBe(false);
      expect(
        partnerApplicationSummarySchema.safeParse({ displayName: 'X', links: [v] }).success,
      ).toBe(false);
      expect(adCampaignSchema.shape.clickUrl.safeParse(v).success).toBe(false);
    }
    expect(
      socialLinksSchema.safeParse({ website: '', telegram: 'https://t.me/zornavo' }).success,
    ).toBe(true);
    expect(labelProfileUpdateSchema.safeParse({ website: 'https://label.uz' }).success).toBe(true);
  });
});

describe("SEC2-L02: Click imzosi — sir bo'sh bo'lsa fail-closed", () => {
  const params = (secret: string) => {
    const p: Record<string, string> = {
      click_trans_id: '1',
      service_id: '10',
      merchant_trans_id: 'ref',
      amount: '1000',
      action: '0',
      sign_time: '2026-01-01 00:00:00',
    };
    p.sign_string = createHash('md5')
      .update(
        [
          p.click_trans_id,
          p.service_id,
          secret,
          p.merchant_trans_id,
          p.amount,
          p.action,
          p.sign_time,
        ].join(''),
      )
      .digest('hex');
    return p;
  };
  const svc = (secret: string) =>
    new ClickShopService({} as never, { env: { CLICK_SECRET_KEY: secret } } as never, {} as never);
  it("bo'sh sir bilan hisoblangan imzo rad etiladi", () => {
    expect(svc('').verifySign(params('') as never, 0)).toBe(false);
  });
  it("to'g'ri sir bilan imzo qabul qilinadi, noto'g'risi — yo'q", () => {
    expect(svc('s3cret').verifySign(params('s3cret') as never, 0)).toBe(true);
    expect(svc('s3cret').verifySign(params('other') as never, 0)).toBe(false);
  });
});

describe('SEC2-L04: ilova versiyasi storeUrl faqat http(s)', () => {
  const base = { platform: 'android', minSupported: '1.0.0', latest: '1.2.0' };
  it('javascript:/data: rad, https qabul', () => {
    expect(
      appVersionUpsertSchema.safeParse({ ...base, storeUrl: 'javascript:alert(1)' }).success,
    ).toBe(false);
    expect(
      appVersionUpsertSchema.safeParse({ ...base, storeUrl: 'data:text/html,x' }).success,
    ).toBe(false);
    expect(
      appVersionUpsertSchema.safeParse({
        ...base,
        storeUrl: 'https://play.google.com/store/apps/details?id=uz.zornavo',
      }).success,
    ).toBe(true);
    expect(appVersionUpsertSchema.safeParse({ ...base, storeUrl: null }).success).toBe(true);
  });
});
