import { UPLOAD_RULES } from './upload-policy';

describe('UPLOAD_RULES', () => {
  it("L10: lyrics faqat matn/LRC turlarini qabul qiladi (application/octet-stream yo'q)", () => {
    expect(UPLOAD_RULES.lyrics?.contentTypes).toEqual([
      'text/plain',
      'text/x-lrc',
      'application/x-lrc',
    ]);
    for (const rule of Object.values(UPLOAD_RULES))
      expect(rule?.contentTypes).not.toContain('application/octet-stream');
  });
});
