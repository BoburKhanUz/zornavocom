import { createHash, createHmac } from 'node:crypto';
import { verifyTelegramLogin } from './telegram.verifier';

const BOT = '123456:TEST-BOT-TOKEN';

function sign(data: Record<string, string | number>, bot = BOT) {
  const check = Object.keys(data)
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  return createHmac('sha256', createHash('sha256').update(bot).digest())
    .update(check)
    .digest('hex');
}

describe('verifyTelegramLogin', () => {
  const now = 1_800_000_000;
  const base = { id: 42, first_name: 'Ali', username: 'ali_uz', auth_date: now - 60 };

  it("to'g'ri imzoni qabul qiladi", () => {
    expect(verifyTelegramLogin({ ...base, hash: sign(base) }, BOT, now)).toEqual({ ok: true });
  });

  it("o'zgartirilgan maydonni rad etadi", () => {
    const hash = sign(base);
    expect(verifyTelegramLogin({ ...base, id: 43, hash }, BOT, now)).toEqual({
      ok: false,
      reason: 'bad_hash',
    });
  });

  it('boshqa bot tokeni bilan imzolanganini rad etadi', () => {
    expect(verifyTelegramLogin({ ...base, hash: sign(base, '999:OTHER') }, BOT, now)).toEqual({
      ok: false,
      reason: 'bad_hash',
    });
  });

  it('L6: 10 daqiqadan eski auth_date ni rad etadi', () => {
    const old = { ...base, auth_date: now - 601 };
    expect(verifyTelegramLogin({ ...old, hash: sign(old) }, BOT, now)).toEqual({
      ok: false,
      reason: 'expired',
    });
    const fresh = { ...base, auth_date: now - 599 };
    expect(verifyTelegramLogin({ ...fresh, hash: sign(fresh) }, BOT, now)).toEqual({ ok: true });
  });

  it('kelajakdagi auth_date ni rad etadi', () => {
    const future = { ...base, auth_date: now + 3600 };
    expect(verifyTelegramLogin({ ...future, hash: sign(future) }, BOT, now)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it("bot tokeni bo'lmasa not_configured", () => {
    expect(verifyTelegramLogin({ ...base, hash: sign(base) }, '', now)).toEqual({
      ok: false,
      reason: 'not_configured',
    });
  });

  it('ixtiyoriy maydonlar (undefined) imzoga kirmaydi', () => {
    const withUndefined = { ...base, last_name: undefined, hash: sign(base) };
    expect(verifyTelegramLogin(withUndefined, BOT, now)).toEqual({ ok: true });
  });
});
