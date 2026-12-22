import { parseTelegramResult, randomNonce, telegramAuthUrl } from '@/auth/social';
import { describeSession, sessionIcon } from '@/features/sessionLabel';

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('Telegram mobil OAuth', () => {
  it('auth URL zornavo.com ko\'prigiga qaytadi', () => {
    const u = new URL(telegramAuthUrl('123456'));
    expect(u.origin).toBe('https://oauth.telegram.org');
    expect(u.searchParams.get('bot_id')).toBe('123456');
    expect(u.searchParams.get('return_to')).toBe('https://zornavo.com/auth/telegram/mobile');
  });

  it('tgAuthResult ni o\'qiydi (base64url, unicode ism)', () => {
    const data = { id: 42, first_name: 'Oʻtkir', auth_date: 1700000000, hash: 'abc' };
    expect(parseTelegramResult(`zornavo://auth/telegram#tgAuthResult=${b64url(data)}`)).toEqual(data);
  });

  it('noto\'g\'ri natijani rad etadi', () => {
    expect(parseTelegramResult('zornavo://auth/telegram')).toBeNull();
    expect(parseTelegramResult('zornavo://auth/telegram#tgAuthResult=bm90LWpzb24')).toBeNull();
    expect(parseTelegramResult(`zornavo://auth/telegram#tgAuthResult=${b64url({ id: 'x' })}`)).toBeNull();
  });

  it('Apple nonce hex', () => {
    expect(randomNonce((n) => new Uint8Array(n).fill(255), 4)).toBe('ffffffff');
  });
});

describe('sessiya nomi', () => {
  it('deviceName → UA → platforma', () => {
    expect(describeSession({ deviceName: 'iPhone 16', userAgent: null, platform: 'ios' })).toBe('iPhone 16');
    expect(describeSession({ deviceName: null, userAgent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/130.0 Safari/537', platform: 'web' })).toBe('Chrome · Windows');
    expect(describeSession({ deviceName: null, userAgent: null, platform: 'android' })).toBe('Android');
    expect(describeSession({ deviceName: null, userAgent: null, platform: null })).toBeNull();
    expect(sessionIcon('ios')).toBe('phone-portrait-outline');
    expect(sessionIcon(null)).toBe('globe-outline');
  });
});
