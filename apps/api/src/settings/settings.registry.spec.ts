import { FOUR_EYES_SETTING_KEYS, requiresFourEyes, SETTINGS } from './settings.registry';

describe('settings registry', () => {
  it("M3: sezgir kalitlar to'rt ko'z ro'yxatida (aniq ro'yxat)", () => {
    for (const k of [
      'sms_daily_budget',
      'otp_captcha_mode',
      'otp_limits',
      'free_skip_limit_per_hour',
      'ad_frequency_tracks',
      'platform_share_bps',
    ] as const) {
      expect(requiresFourEyes(k)).toBe(true);
    }
    expect(requiresFourEyes('min_play_seconds')).toBe(false);
    for (const k of FOUR_EYES_SETTING_KEYS) expect(k in SETTINGS).toBe(true);
  });

  it("M3: otp_limits chegaralari (cheklovlarni amalda o'chirib bo'lmaydi)", () => {
    const s = SETTINGS.otp_limits.schema;
    expect(s.safeParse(SETTINGS.otp_limits.default).success).toBe(true);
    expect(
      s.safeParse({ ...SETTINGS.otp_limits.default, perPhonePerHour: 1_000_000 }).success,
    ).toBe(false);
    expect(s.safeParse({ ...SETTINGS.otp_limits.default, perIpPerHour: 100_000 }).success).toBe(
      false,
    );
    expect(s.safeParse({ ...SETTINGS.otp_limits.default, perPhonePerMinute: 0 }).success).toBe(
      false,
    );
    expect(SETTINGS.sms_daily_budget.schema.safeParse(10_000_000).success).toBe(false);
  });

  // Zod 4 ga o'tish: har bir sozlamaning default qiymati o'z sxemasidan o'zgarmay o'tadi (prefault/default
  // semantikasi o'zgargani defaultlarni jimgina boshqa qiymatga aylantirmasin). JSON orqali (DB/Redis'dagidek) ham.
  it.each(Object.keys(SETTINGS) as Array<keyof typeof SETTINGS>)(
    '%s: schema.parse(default) === default',
    (key) => {
      const { schema, default: def } = SETTINGS[key] as {
        schema: { parse(v: unknown): unknown };
        default: unknown;
      };
      expect(schema.parse(def)).toStrictEqual(def);
      expect(schema.parse(JSON.parse(JSON.stringify(def)))).toStrictEqual(def);
    },
  );
});
