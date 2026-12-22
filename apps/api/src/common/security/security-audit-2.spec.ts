/** Ikkinchi xavfsizlik auditi (docs/SECURITY-AUDIT-2.md) — sxema darajasidagi regressiya testlari. */
import { adCampaignSchema, httpUrlSchema, labelProfileUpdateSchema, partnerApplicationSummarySchema, socialLinksSchema } from '@zornavo/shared';

describe('SEC2-L01: foydalanuvchi havolalari faqat http(s)', () => {
  const bad = ['javascript:alert(1)//', 'JAVASCRIPT:alert(document.cookie)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', 'file:///etc/passwd'];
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
      expect(partnerApplicationSummarySchema.safeParse({ displayName: 'X', links: [v] }).success).toBe(false);
      expect(adCampaignSchema.shape.clickUrl.safeParse(v).success).toBe(false);
    }
    expect(socialLinksSchema.safeParse({ website: '', telegram: 'https://t.me/zornavo' }).success).toBe(true);
    expect(labelProfileUpdateSchema.safeParse({ website: 'https://label.uz' }).success).toBe(true);
  });
});
