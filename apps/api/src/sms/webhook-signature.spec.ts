import { createHmac } from 'node:crypto';
import { signWebhookBody, verifyWebhookSignature } from './webhook-signature';

const secret = 'whsec_test_0123456789abcdef';
// Gateway JSON'ni probelsiz yozadi
const raw = Buffer.from('{"event":"message.status","message_id":"9c1e","status":"delivered","error_code":null}');

describe('OnlineGroup webhook imzosi', () => {
  it('to\'g\'ri imzo (kichik harfli hex HMAC-SHA256 xom tana ustida)', () => {
    const sig = createHmac('sha256', secret).update(raw).digest('hex');
    expect(signWebhookBody(raw, secret)).toBe(sig);
    expect(verifyWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(raw, sig.toUpperCase(), secret)).toBe(true);
  });

  it('o\'zgartirilgan tana rad etiladi', () => {
    const sig = signWebhookBody(raw, secret);
    const tampered = Buffer.from(raw.toString().replace('delivered', 'failed'));
    expect(verifyWebhookSignature(tampered, sig, secret)).toBe(false);
  });

  it('qayta serializatsiya qilingan JSON (probel/tartib) mos kelmaydi — faqat xom baytlar', () => {
    const sig = signWebhookBody(raw, secret);
    const reserialized = Buffer.from(JSON.stringify(JSON.parse(raw.toString()), null, 1));
    expect(verifyWebhookSignature(reserialized, sig, secret)).toBe(false);
  });

  it('noto\'g\'ri uzunlik / format / yo\'q imzo / bo\'sh secret / boshqa secret', () => {
    const sig = signWebhookBody(raw, secret);
    expect(verifyWebhookSignature(raw, sig.slice(0, 62), secret)).toBe(false);
    expect(verifyWebhookSignature(raw, sig + '00', secret)).toBe(false);
    expect(verifyWebhookSignature(raw, `sha256=${sig}`, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, 'z'.repeat(64), secret)).toBe(false);
    expect(verifyWebhookSignature(raw, undefined, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, [sig, sig], secret)).toBe(false);
    expect(verifyWebhookSignature(raw, sig, '')).toBe(false);
    expect(verifyWebhookSignature(undefined, sig, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, sig, secret + 'x')).toBe(false);
  });
});
