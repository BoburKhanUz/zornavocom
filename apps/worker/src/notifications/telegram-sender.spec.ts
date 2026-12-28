import { channelAllowed } from './policy';
import { TelegramSender } from './telegram-sender';

const make = (
  answers: Array<{ status: number; body: object }>,
  botToken: string | null = '1:T',
) => {
  const sent: Array<{ method: string; body: Record<string, unknown> }> = [];
  const s = new TelegramSender({ get: async () => ({ botToken }) } as never);
  s.fetchFn = async (url, init) => {
    sent.push({ method: String(url).split('/').pop()!, body: JSON.parse(String(init?.body)) });
    const a = answers.shift() ?? { status: 200, body: { ok: true, result: { message_id: 7 } } };
    return new Response(JSON.stringify(a.body), { status: a.status });
  };
  return { s, sent };
};
const m = {
  title: 'Yangi <reliz>',
  body: 'A & B',
  imageUrl: 'https://cdn.test/a.jpg',
  url: 'https://zornavo.test/album/1',
  button: '▶ Tinglash',
};

describe('TelegramSender', () => {
  it('muqova bilan, ekranlangan matn va tugma', async () => {
    const { s, sent } = make([]);
    expect(await s.notify('5', m)).toEqual({ kind: 'sent', messageId: 7 });
    expect(sent[0]).toMatchObject({
      method: 'sendPhoto',
      body: {
        chat_id: '5',
        caption: '<b>Yangi &lt;reliz&gt;</b>\nA &amp; B',
        reply_markup: { inline_keyboard: [[{ text: '▶ Tinglash', url: m.url }]] },
      },
    });
  });
  it('rasm olinmasa — matn bilan', async () => {
    const { s, sent } = make([{ status: 400, body: { ok: false, description: 'wrong file' } }]);
    expect((await s.notify('5', m)).kind).toBe('sent');
    expect(sent.map((x) => x.method)).toEqual(['sendPhoto', 'sendMessage']);
  });
  it('bloklangan bot — xato emas; 429 — qayta urinish uchun xato', async () => {
    const b = make([{ status: 403, body: { ok: false, description: 'bot was blocked' } }]);
    expect(await b.s.notify('5', m)).toEqual({ kind: 'blocked' });
    const r = make([{ status: 429, body: { ok: false, parameters: { retry_after: 1 } } }]);
    await expect(r.s.notify('5', { ...m, imageUrl: null })).rejects.toThrow('telegram 429');
  });
  it("token yo'q — yuborilmaydi; xatoda token ko'rinmaydi", async () => {
    expect(await make([], null).s.notify('5', m)).toEqual({ kind: 'not_configured' });
    const { s } = make([{ status: 401, body: { ok: false, description: 'bad 1:T' } }]);
    await expect(s.notify('5', { ...m, imageUrl: null })).rejects.not.toThrow('1:T');
  });
});

describe('Telegram kanali qoidasi', () => {
  it('marketing — faqat rozilik bilan, ijtimoiy mayda xabarlar sukut bo‘yicha o‘chiq', () => {
    expect(channelAllowed('marketing', 'telegram', undefined)).toBe(false);
    expect(channelAllowed('marketing', 'telegram', true)).toBe(true);
    expect(channelAllowed('new_follower', 'telegram', undefined)).toBe(false);
    expect(channelAllowed('new_release', 'telegram', undefined)).toBe(true);
    expect(channelAllowed('new_release', 'telegram', false)).toBe(false);
  });
});
