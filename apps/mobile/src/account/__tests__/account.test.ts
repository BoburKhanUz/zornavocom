import { clientPlaylistSummarySchema, uploadTicketSchema, userMeSchema } from '@zornavo/shared';
import { z } from 'zod';
import { createApiClient } from '@/api/client';
import { createMockServer } from '@/api/mock/server';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { remoteMeta, syncPlaylists } from '@/features/playlistSync';
import en from '@/i18n/locales/account/en';
import ru from '@/i18n/locales/account/ru';
import uzCyrl from '@/i18n/locales/account/uz-Cyrl';
import uzLatn from '@/i18n/locales/account/uz-Latn';
import { reportHref, sharedPlaylistUrl } from '../api';
import { validateImage } from '../image';
import { createMockAccountApi } from '../mock';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
const UUID = '11111111-1111-4111-8111-111111111111';

describe('akkaunt (mobil): tarjimalar', () => {
  it.each([
    ['uz-Cyrl', uzCyrl],
    ['ru', ru],
    ['en', en],
  ])('%s: barcha kalitlar mavjud', (_n, loc) => {
    expect(keys(loc).sort()).toEqual(keys(uzLatn).sort());
  });

  it("i18next interpolyatsiyasi ({{x}}) — ICU ({x}) qolmagan", () => {
    for (const loc of [uzLatn, uzCyrl, ru, en]) for (const k of keys(loc)) {
      const v = k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], loc) as string;
      expect(v).not.toMatch(/(^|[^{])\{[a-z]+\}(?!\})/);
    }
  });
});

describe('akkaunt (mobil): mock API', () => {
  it("eksport, o'chirish va bekor qilish", async () => {
    const api = createMockAccountApi(0);
    await api.requestExport();
    await expect(api.requestExport()).rejects.toMatchObject({ code: 'DATA_EXPORT_IN_PROGRESS' });
    const d = await api.requestDeletion('sabab');
    expect((await api.deletionStatus()).pending?.id).toBe(d.id);
    await api.cancelDeletion();
    expect((await api.deletionStatus()).pending).toBeNull();
  });

  it('qayta tasdiqlash: SMS kodi tekshiriladi', async () => {
    const api = createMockAccountApi(0);
    await expect(api.stepUp({ method: 'sms', code: '000000' })).rejects.toMatchObject({ code: 'OTP_INVALID' });
    await expect(api.stepUp({ method: 'sms', code: '123456' })).resolves.toBeUndefined();
  });

  it('murojaat va shikoyat', async () => {
    const api = createMockAccountApi(0);
    const tk = await api.createTicket({ subject: 'Ilova ochilmayapti', category: 'technical', body: 'Ochilganda darhol yopiladi', attachmentAssetIds: [] });
    expect((await api.replyTicket(tk.id, { body: "Qo'shimcha ma'lumot", attachmentAssetIds: [] })).status).toBe('pending_staff');
    expect((await api.report({ targetType: 'artist', targetId: UUID, reason: 'impersonation' })).created).toBe(true);
    expect((await api.report({ targetType: 'artist', targetId: UUID, reason: 'impersonation' })).created).toBe(false);
  });
});

describe('akkaunt (mobil): mock server — avatar va pleylist tahriri', () => {
  async function authed() {
    const server = createMockServer();
    const client = createApiClient({ transport: server.transport, tokenStore: createMemoryTokenStore() });
    const r = await client.post<{ tokens: { accessToken: string; refreshToken: string; expiresIn: number } }>('/auth/email/login', { email: 'demo@zornavo.com', password: 'zornavo123' }, { auth: 'none', schema: z.any() });
    await client.setTokens(r.tokens);
    return client;
  }

  it('rasm yuklash → PUT /me/avatar', async () => {
    const client = await authed();
    await expect(client.post('/media/uploads', { usage: 'avatar', contentType: 'image/gif', sizeBytes: 10, filename: 'a.gif' }, { auth: 'required' })).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT_TYPE' });
    const t = await client.post('/media/uploads', { usage: 'avatar', contentType: 'image/jpeg', sizeBytes: 1000, filename: 'a.jpg' }, { auth: 'required', schema: uploadTicketSchema });
    await client.post(`/media/uploads/${t.assetId}/complete`, { mockUri: 'file:///a.jpg' }, { auth: 'required' });
    const me = await client.request('PUT', '/me/avatar', { body: { assetId: t.assetId }, auth: 'required', schema: userMeSchema });
    expect(me.avatarUrl).toBe('file:///a.jpg');
    expect((await client.del('/me/avatar', { auth: 'required', schema: userMeSchema })).avatarUrl).toBeNull();
  });

  it("PATCH /playlists/:id, maxfiy havola, sinxronlash maydonlarni qurilmaga olib keladi", async () => {
    const client = await authed();
    const p = await client.post('/me/playlists', { title: 'Yo‘l uchun' }, { auth: 'required', schema: clientPlaylistSummarySchema });
    const s = await client.patch(`/playlists/${p.id}`, { title: 'Yo‘lda', description: 'Uzoq safar', visibility: 'unlisted' }, { auth: 'required', schema: clientPlaylistSummarySchema });
    expect(s).toMatchObject({ title: 'Yo‘lda', description: 'Uzoq safar', visibility: 'unlisted', isPublic: false });
    const rotated = await client.post(`/playlists/${p.id}/share-token`, {}, { auth: 'required', schema: clientPlaylistSummarySchema });
    expect(rotated.shareToken).toBeTruthy();
    expect(rotated.shareToken).not.toBe(s.shareToken);
    const mine = () => client.get('/me/playlists', { auth: 'required', schema: z.array(clientPlaylistSummarySchema) });
    const res = await syncPlaylists([], {
      mine,
      get: (id) => client.get(`/playlists/${id}`, { auth: 'required', schema: z.any() }),
      create: () => Promise.reject(new Error('no')),
      addTracks: () => Promise.resolve(),
      removeTrack: () => Promise.resolve(),
      reorder: () => Promise.resolve(),
    });
    expect(res.playlists[0]).toMatchObject({ title: 'Yo‘lda', description: 'Uzoq safar', visibility: 'unlisted', shareToken: rotated.shareToken });
  });
});

describe('akkaunt (mobil): yordamchilar', () => {
  it('rasm tekshiruvi', () => {
    expect(validateImage({ type: 'image/png', size: 100 })).toBeNull();
    expect(validateImage({ type: 'image/heic', size: 100 })).toBe('type');
    expect(validateImage({ type: 'image/jpeg', size: 11 * 1024 * 1024 })).toBe('size');
  });

  it('havolalar', () => {
    expect(sharedPlaylistUrl('https://zornavo.com/', 'abc_DEF')).toBe('https://zornavo.com/playlist/shared/abc_DEF');
    expect(reportHref('track', UUID, 'A & B')).toBe(`/report?type=track&id=${UUID}&title=A%20%26%20B`);
    expect(remoteMeta({ description: undefined, coverUrl: null, visibility: undefined, shareToken: undefined })).toEqual({ description: null, coverUrl: null });
  });
});
