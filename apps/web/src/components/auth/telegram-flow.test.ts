// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { loadPendingTelegram, savePendingTelegram } from './telegram-flow';

const p = {
  requestId: 'request-id-0123456789',
  url: 'https://t.me/zornavo_bot?start=abc',
  expiresInSec: 600,
};

describe("boshlangan Telegram kirishi sahifa qayta yuklanganda yo'qolmaydi", () => {
  beforeEach(() => sessionStorage.clear());
  it('muddat ichida tiklanadi, keyin yo‘q', () => {
    savePendingTelegram(p, 1000);
    expect(loadPendingTelegram(500_000)).toMatchObject(p);
    expect(loadPendingTelegram(1000 + 600_000)).toBeNull();
  });
  it('tozalash va buzilgan qiymat', () => {
    savePendingTelegram(p);
    savePendingTelegram(null);
    expect(loadPendingTelegram()).toBeNull();
    sessionStorage.setItem('zv-telegram-login', '{"url":"javascript:alert(1)"}');
    expect(loadPendingTelegram()).toBeNull();
  });
});
