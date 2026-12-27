import {
  DEFAULT_SMS_TEXT_POLICY,
  SMS_BRAND,
  countSegments,
  detectEncoding,
  isGsm7,
  normalizeApostrophes,
  otpSmsText,
  prepareSmsText,
} from './sms-text';

describe('SMS kodlash va segmentlar', () => {
  it('GSM-7: 160 belgigacha 1 segment, 161 → 2 (153 lik)', () => {
    expect(countSegments('a'.repeat(160))).toMatchObject({
      encoding: 'GSM-7',
      segments: 1,
      units: 160,
    });
    expect(countSegments('a'.repeat(161))).toMatchObject({ encoding: 'GSM-7', segments: 2 });
    expect(countSegments('a'.repeat(306)).segments).toBe(2);
    expect(countSegments('a'.repeat(307)).segments).toBe(3);
    expect(countSegments('').segments).toBe(0);
  });

  it('kengaytma belgilari (^ { } [ ] ~ \\ | €) ikki slot', () => {
    expect(countSegments('€'.repeat(80))).toMatchObject({
      encoding: 'GSM-7',
      units: 160,
      segments: 1,
    });
    expect(countSegments('€'.repeat(81)).segments).toBe(2);
    // ESC-juftlik segment chegarasida bo'linmaydi: 152 oddiy + € (2) → ikkinchi segmentga o'tadi
    expect(countSegments('a'.repeat(152) + '€' + 'a'.repeat(10)).segments).toBe(2);
  });

  it.each([
    ['ʻ', 'U+02BB'],
    ['ʼ', 'U+02BC'],
    ['‘', 'U+2018'],
    ['’', 'U+2019'],
  ])("o'zbek apostrofi %s (%s) butun xabarni UCS-2 ga o'tkazadi", (ch) => {
    const text = `${'a'.repeat(70)}o${ch}zbek ${'b'.repeat(70)}`; // ~148 belgi
    expect(isGsm7(text)).toBe(false);
    expect(countSegments(text)).toMatchObject({ encoding: 'UCS-2', segments: 3 });
    const fixed = normalizeApostrophes(text);
    expect(fixed).toContain("o'zbek");
    expect(countSegments(fixed)).toMatchObject({ encoding: 'GSM-7', segments: 1 });
  });

  it("hujjatdagi misol: 150 belgili matn — ' bilan 1 segment, ʻ bilan 3", () => {
    const base = "...ma'lumot uchun...";
    const ascii = base + 'x'.repeat(150 - base.length);
    expect(ascii.length).toBe(150);
    expect(countSegments(ascii)).toMatchObject({ encoding: 'GSM-7', segments: 1 });
    expect(countSegments(ascii.replace("'", 'ʻ'))).toMatchObject({
      encoding: 'UCS-2',
      segments: 3,
    });
  });

  it('kirill → UCS-2: 70 / 67', () => {
    expect(detectEncoding('Салом')).toBe('UCS-2');
    expect(countSegments('я'.repeat(70)).segments).toBe(1);
    expect(countSegments('я'.repeat(71)).segments).toBe(2);
    expect(countSegments('я'.repeat(134)).segments).toBe(2);
    expect(countSegments('я'.repeat(135)).segments).toBe(3);
  });

  it("emoji UCS-2 da ikki slot va segmentlar orasida bo'linmaydi", () => {
    expect(countSegments('😀'.repeat(35))).toMatchObject({
      encoding: 'UCS-2',
      units: 70,
      segments: 1,
    });
    expect(countSegments('😀'.repeat(36)).segments).toBe(2);
    expect(countSegments('a'.repeat(66) + '😀').segments).toBe(1);
    expect(countSegments('a'.repeat(66) + '😀' + 'a'.repeat(4)).segments).toBe(2);
  });

  it("backtick va acute ham normallashadi; siyosat o'chiq bo'lsa matn o'zgarmaydi", () => {
    expect(normalizeApostrophes('o`zbek g´oya')).toBe("o'zbek g'oya");
    expect(prepareSmsText('oʻzbek', { normalizeApostrophes: false, forceLatinOtp: true })).toBe(
      'oʻzbek',
    );
    expect(prepareSmsText('oʻzbek', { normalizeApostrophes: true, forceLatinOtp: true })).toBe(
      "o'zbek",
    );
  });
});

describe('OTP shablonlari', () => {
  const locales = ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const;

  it.each(locales)('%s: forceLatinOtp → ASCII GSM-7, 1 segment', (locale) => {
    const t = otpSmsText('482913', locale);
    expect(t).toContain('482913');
    expect(t).toMatch(/^[\x20-\x7E]+$/);
    expect(countSegments(t)).toMatchObject({ encoding: 'GSM-7', segments: 1 });
    expect(t.length).toBeLessThanOrEqual(70);
  });

  it("brend nomi SMS'da GSM-7 (ASCII apostrof): ʻ (U+02BB) UCS-2 ga o'tkazib yuborardi", () => {
    expect(SMS_BRAND).toBe("Zo'rNavo");
    expect(isGsm7(SMS_BRAND)).toBe(true);
    expect(isGsm7('Zo\u02BBrNavo')).toBe(false);
    for (const locale of locales) expect(otpSmsText('482913', locale)).toContain(SMS_BRAND);
    expect(otpSmsText('072207', 'uz-Latn')).toBe("Zo'rNavo: Sizning tasdiqlash kodingiz 072207");
    // Bildirishnoma shablonlaridagi "ZoʻrNavo" SMS'ga ketishda ASCII ga normallashadi (sms_text_policy standarti)
    const notify = prepareSmsText(
      "Yangi reliz: «Qo‘shiq» ZoʻrNavo'da chiqdi",
      DEFAULT_SMS_TEXT_POLICY,
    );
    expect(notify).toContain(SMS_BRAND);
    expect(notify).not.toContain('\u02BB');
  });

  it.each(locales)('%s: native rejim ham 1 segment', (locale) => {
    const t = otpSmsText('48291378', locale, { forceLatinOtp: false });
    expect(countSegments(t).segments).toBe(1);
  });

  it("kirill lokallar native rejimda kirillcha; noma'lum lokal → uz-Latn", () => {
    expect(detectEncoding(otpSmsText('1234', 'uz-Cyrl', { forceLatinOtp: false }))).toBe('UCS-2');
    expect(detectEncoding(otpSmsText('1234', 'ru', { forceLatinOtp: false }))).toBe('UCS-2');
    expect(otpSmsText('1234', 'de')).toBe(otpSmsText('1234', 'uz-Latn'));
    expect(otpSmsText('1234', null)).toBe(otpSmsText('1234', 'uz-Latn'));
  });

  it('kod faqat 4–8 raqam', () => {
    expect(() => otpSmsText('12a4', 'en')).toThrow();
    expect(() => otpSmsText('123', 'en')).toThrow();
  });
});
