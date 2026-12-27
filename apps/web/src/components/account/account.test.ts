import { AUTH_COOKIES, AUTH_HEADERS } from '@zornavo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpAccountApi, isSafeDownloadUrl } from './account-api';
import { createMockAccountApi } from './account-mock';
import { cropRect, imageSrc, panBy, validateImage } from './image-crop';
import { sharedPlaylistUrl } from './playlist-edit-dialog';
import { validateAttachment } from './support-views';

const UUID = '11111111-1111-4111-8111-111111111111';
type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('account HTTP klienti', () => {
  let calls: Call[];
  let responses: Response[];
  beforeEach(() => {
    calls = [];
    responses = [];
    document.cookie = `${AUTH_COOKIES.csrf}=tok; path=/`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return responses.shift() ?? json({});
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = `${AUTH_COOKIES.csrf}=; max-age=0; path=/`;
  });

  it("o'chirish so'rovi: POST /me/account-deletion, CSRF bilan; STEP_UP_REQUIRED xato kodi va usullar saqlanadi", async () => {
    responses.push(
      json(
        {
          statusCode: 403,
          code: 'STEP_UP_REQUIRED',
          message: 'x',
          details: { methods: ['password', 'sms'] },
        },
        403,
      ),
    );
    const api = createHttpAccountApi('https://api.test');
    const err = await api.requestDeletion('sabab').catch((e: unknown) => e);
    expect(calls[0]!.url).toBe('https://api.test/me/account-deletion');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>)[AUTH_HEADERS.csrf]).toBe('tok');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ reason: 'sabab' });
    expect(err).toMatchObject({ code: 'STEP_UP_REQUIRED', statusCode: 403 });
  });

  it('401 → /auth/refresh → qayta urinish', async () => {
    responses.push(
      json({ statusCode: 401, code: 'UNAUTHORIZED', message: 'x' }, 401),
      json({ ok: true }),
      json({ items: [] }),
    );
    const api = createHttpAccountApi('https://api.test');
    expect(await api.dataRequests()).toEqual([]);
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.test/me/data-requests',
      'https://api.test/auth/refresh',
      'https://api.test/me/data-requests',
    ]);
  });

  it('murojaat yaratish: body kontraktga mos, javob sxema bilan tekshiriladi', async () => {
    const now = new Date().toISOString();
    responses.push(
      json({
        id: UUID,
        number: 7,
        subject: 'Salom dunyo',
        category: 'payment',
        status: 'open',
        createdAt: now,
        updatedAt: now,
        lastMessageAt: now,
        awaitingYou: false,
        messages: [],
      }),
    );
    const api = createHttpAccountApi('https://api.test');
    const t = await api.createTicket({
      subject: 'Salom dunyo',
      category: 'payment',
      body: 'Batafsil matn shu yerda',
      attachmentAssetIds: [],
    });
    expect(t.number).toBe(7);
    expect(calls[0]!.url).toBe('https://api.test/support/tickets');
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      category: 'payment',
      attachmentAssetIds: [],
    });
  });

  it("noto'g'ri javob — INVALID_RESPONSE", async () => {
    responses.push(json({ nope: true }));
    const api = createHttpAccountApi('https://api.test');
    await expect(api.deletionStatus()).rejects.toMatchObject({
      code: expect.stringMatching(/INVALID/i),
    });
  });

  it('shikoyat: POST /reports', async () => {
    responses.push(json({ reportId: UUID, created: true }));
    const api = createHttpAccountApi('https://api.test');
    await api.report({ targetType: 'track', targetId: UUID, reason: 'poor_quality' });
    expect(calls[0]!.url).toBe('https://api.test/reports');
  });
});

describe('account mock', () => {
  beforeEach(() => localStorage.clear());

  it("eksport: bir vaqtda bittadan; o'chirish va bekor qilish", async () => {
    const api = createMockAccountApi(0);
    const before = (await api.dataRequests()).length;
    await api.requestExport();
    await expect(api.requestExport()).rejects.toMatchObject({ code: 'DATA_EXPORT_IN_PROGRESS' });
    expect((await api.dataRequests()).length).toBe(before + 1);
    const del = await api.requestDeletion();
    expect(del.scheduledFor).toBeTruthy();
    expect((await api.deletionStatus()).pending?.id).toBe(del.id);
    await api.cancelDeletion();
    expect((await api.deletionStatus()).pending).toBeNull();
  });

  it('murojaat: yaratish, javob (pending_staff), hal qilish', async () => {
    const api = createMockAccountApi(0);
    const t = await api.createTicket({
      subject: 'Ilova ochilmayapti',
      category: 'technical',
      body: 'Ilova ishga tushganda yopilib qoladi',
      attachmentAssetIds: [],
    });
    expect(t.status).toBe('open');
    expect(
      (await api.replyTicket(t.id, { body: "Qo'shimcha ma'lumot", attachmentAssetIds: [] })).status,
    ).toBe('pending_staff');
    expect((await api.resolveTicket(t.id)).status).toBe('resolved');
  });

  it('shikoyat: takror yuborilsa created=false', async () => {
    const api = createMockAccountApi(0);
    expect(
      (await api.report({ targetType: 'album', targetId: UUID, reason: 'wrong_metadata' })).created,
    ).toBe(true);
    expect(
      (await api.report({ targetType: 'album', targetId: UUID, reason: 'wrong_metadata' })).created,
    ).toBe(false);
  });
});

describe('rasm va fayl yordamchilari', () => {
  it('validateImage: tur va hajm', () => {
    expect(validateImage({ type: 'image/png', size: 1000 })).toBeNull();
    expect(validateImage({ type: 'image/gif', size: 1000 })).toBe('type');
    expect(validateImage({ type: 'image/jpeg', size: 11 * 1024 * 1024 })).toBe('size');
  });

  it('cropRect: markaz, zoom va chegaralar', () => {
    expect(cropRect(1000, 500, { zoom: 1, x: 0, y: 0 })).toEqual({ sx: 250, sy: 0, size: 500 });
    expect(cropRect(1000, 500, { zoom: 2, x: -1, y: 1 })).toEqual({ sx: 0, sy: 250, size: 250 });
    expect(cropRect(1000, 500, { zoom: 9, x: 5, y: 0 }).size).toBe(167);
  });

  it("panBy: o'ngga sudrash kesimni chapga siljitadi va chegaralanadi", () => {
    const s = panBy({ zoom: 1, x: 0, y: 0 }, 100, 0, 250, 1000, 500);
    expect(s.x).toBeLessThan(0);
    expect(panBy(s, 10_000, 0, 250, 1000, 500).x).toBe(-1);
    expect(panBy({ zoom: 1, x: 0, y: 0 }, 0, 50, 250, 1000, 500).y).toBe(0);
  });

  it('imageSrc: faqat xavfsiz manzillar', () => {
    const safe = (v: string | null | undefined) => (v && v.startsWith('https://') ? v : null);
    expect(imageSrc('data:image/png;base64,AAAA', safe)).toBe('data:image/png;base64,AAAA');
    expect(imageSrc('data:text/html;base64,AAAA', safe)).toBeNull();
    expect(imageSrc('javascript:alert(1)', safe)).toBeNull();
    expect(imageSrc('https://cdn.test/a.jpg', safe)).toBe('https://cdn.test/a.jpg');
  });

  it('isSafeDownloadUrl va ulashish havolasi', () => {
    expect(isSafeDownloadUrl('https://s3.test/x?sig=1')).toBe(true);
    expect(isSafeDownloadUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeDownloadUrl('http://evil.test/x')).toBe(false);
    expect(sharedPlaylistUrl('https://zornavo.com', 'abc_DEF-123')).toBe(
      'https://zornavo.com/playlist/shared/abc_DEF-123',
    );
  });

  it('validateAttachment: PDF va rasmlar, 10 MB', () => {
    expect(validateAttachment({ type: 'application/pdf', size: 100 })).toBeNull();
    expect(validateAttachment({ type: 'application/zip', size: 100 })).toBe('type');
    expect(validateAttachment({ type: 'image/png', size: 20 * 1024 * 1024 })).toBe('size');
  });
});
