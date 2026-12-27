import {
  VALIDATION_MESSAGES,
  clientPlaylistSummarySchema,
  supportAttachmentLimitsSchema,
  uploadTicketSchema,
  userMeSchema,
  usernameAvailabilitySchema,
  usernameProfileSchema,
  usernameStatusSchema,
} from '@zornavo/shared';
import { z } from 'zod';
import { createApiClient } from '@/api/client';
import { createMockServer } from '@/api/mock/server';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { remoteMeta, syncPlaylists } from '@/features/playlistSync';
import en from '@/i18n/locales/account/en';
import ru from '@/i18n/locales/account/ru';
import uzCyrl from '@/i18n/locales/account/uz-Cyrl';
import uzLatn from '@/i18n/locales/account/uz-Latn';
import { apiErrorText, setLocale, validationText } from '@/i18n';
import { reportHref, sharedPlaylistUrl } from '../api';
import { attachmentIssue, attachmentIssueText, typesLabel } from '../attachmentRules';
import { localUsernameCheck, usernameUrl } from '../usernames';
import { validateImage } from '../image';
import { createMockAccountApi } from '../mock';

const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`],
  );
const UUID = '11111111-1111-4111-8111-111111111111';

describe('akkaunt (mobil): tarjimalar', () => {
  it.each([
    ['uz-Cyrl', uzCyrl],
    ['ru', ru],
    ['en', en],
  ])('%s: barcha kalitlar mavjud', (_n, loc) => {
    expect(keys(loc).sort()).toEqual(keys(uzLatn).sort());
  });

  it('i18next interpolyatsiyasi ({{x}}) — ICU ({x}) qolmagan', () => {
    for (const loc of [uzLatn, uzCyrl, ru, en])
      for (const k of keys(loc)) {
        const v = k
          .split('.')
          .reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], loc) as string;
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
    await expect(api.stepUp({ method: 'sms', code: '000000' })).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
    await expect(api.stepUp({ method: 'sms', code: '123456' })).resolves.toBeUndefined();
  });

  it('murojaat va shikoyat', async () => {
    const api = createMockAccountApi(0);
    const tk = await api.createTicket({
      subject: 'Ilova ochilmayapti',
      category: 'technical',
      body: 'Ochilganda darhol yopiladi',
      attachmentAssetIds: [],
    });
    expect(
      (await api.replyTicket(tk.id, { body: "Qo'shimcha ma'lumot", attachmentAssetIds: [] }))
        .status,
    ).toBe('pending_staff');
    expect(
      (await api.report({ targetType: 'artist', targetId: UUID, reason: 'impersonation' })).created,
    ).toBe(true);
    expect(
      (await api.report({ targetType: 'artist', targetId: UUID, reason: 'impersonation' })).created,
    ).toBe(false);
  });
});

describe('akkaunt (mobil): mock server — avatar va pleylist tahriri', () => {
  async function authed() {
    const server = createMockServer();
    const client = createApiClient({
      transport: server.transport,
      tokenStore: createMemoryTokenStore(),
    });
    const r = await client.post<{
      tokens: { accessToken: string; refreshToken: string; expiresIn: number };
    }>(
      '/auth/email/login',
      { email: 'demo@zornavo.com', password: 'zornavo123' },
      { auth: 'none', schema: z.any() },
    );
    await client.setTokens(r.tokens);
    return client;
  }

  it('rasm yuklash → PUT /me/avatar', async () => {
    const client = await authed();
    await expect(
      client.post(
        '/media/uploads',
        { usage: 'avatar', contentType: 'image/gif', sizeBytes: 10, filename: 'a.gif' },
        { auth: 'required' },
      ),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT_TYPE' });
    const t = await client.post(
      '/media/uploads',
      { usage: 'avatar', contentType: 'image/jpeg', sizeBytes: 1000, filename: 'a.jpg' },
      { auth: 'required', schema: uploadTicketSchema },
    );
    await client.post(
      `/media/uploads/${t.assetId}/complete`,
      { mockUri: 'file:///a.jpg' },
      { auth: 'required' },
    );
    const me = await client.request('PUT', '/me/avatar', {
      body: { assetId: t.assetId },
      auth: 'required',
      schema: userMeSchema,
    });
    expect(me.avatarUrl).toBe('file:///a.jpg');
    expect(
      (await client.del('/me/avatar', { auth: 'required', schema: userMeSchema })).avatarUrl,
    ).toBeNull();
  });

  it('PATCH /playlists/:id, maxfiy havola, sinxronlash maydonlarni qurilmaga olib keladi', async () => {
    const client = await authed();
    const p = await client.post(
      '/me/playlists',
      { title: 'Yo‘l uchun' },
      { auth: 'required', schema: clientPlaylistSummarySchema },
    );
    const s = await client.patch(
      `/playlists/${p.id}`,
      { title: 'Yo‘lda', description: 'Uzoq safar', visibility: 'unlisted' },
      { auth: 'required', schema: clientPlaylistSummarySchema },
    );
    expect(s).toMatchObject({
      title: 'Yo‘lda',
      description: 'Uzoq safar',
      visibility: 'unlisted',
      isPublic: false,
    });
    const rotated = await client.post(
      `/playlists/${p.id}/share-token`,
      {},
      { auth: 'required', schema: clientPlaylistSummarySchema },
    );
    expect(rotated.shareToken).toBeTruthy();
    expect(rotated.shareToken).not.toBe(s.shareToken);
    const mine = () =>
      client.get('/me/playlists', {
        auth: 'required',
        schema: z.array(clientPlaylistSummarySchema),
      });
    const res = await syncPlaylists([], {
      mine,
      get: (id) => client.get(`/playlists/${id}`, { auth: 'required', schema: z.any() }),
      create: () => Promise.reject(new Error('no')),
      addTracks: () => Promise.resolve(),
      removeTrack: () => Promise.resolve(),
      reorder: () => Promise.resolve(),
    });
    expect(res.playlists[0]).toMatchObject({
      title: 'Yo‘lda',
      description: 'Uzoq safar',
      visibility: 'unlisted',
      shareToken: rotated.shareToken,
    });
  });
});

describe('akkaunt (mobil): yordamchilar', () => {
  it('rasm tekshiruvi', () => {
    expect(validateImage({ type: 'image/png', size: 100 })).toBeNull();
    expect(validateImage({ type: 'image/heic', size: 100 })).toBe('type');
    expect(validateImage({ type: 'image/jpeg', size: 11 * 1024 * 1024 })).toBe('size');
  });

  it('havolalar', () => {
    expect(sharedPlaylistUrl('https://zornavo.com/', 'abc_DEF')).toBe(
      'https://zornavo.com/playlist/shared/abc_DEF',
    );
    expect(reportHref('track', UUID, 'A & B')).toBe(
      `/report?type=track&id=${UUID}&title=A%20%26%20B`,
    );
    expect(
      remoteMeta({
        description: null,
        coverUrl: null,
        visibility: undefined,
        shareToken: undefined,
      }),
    ).toEqual({ description: null, coverUrl: null });
  });
});

describe('W35: murojaat ilovalari (PDF, chegaralar, jarayon)', () => {
  it('mock: chegaralar API kontraktiga mos; PDF qabul qilinadi; tur/hajm — API kodlari; jarayon 0..1', async () => {
    const api = createMockAccountApi(0);
    const limits = supportAttachmentLimitsSchema.parse(await api.supportLimits());
    expect(limits.types).toContain('application/pdf');
    const progress: number[] = [];
    const id = await api.uploadAttachment(
      { uri: 'file:///chek.pdf', name: 'chek.pdf', type: 'application/pdf', size: 20_000 },
      (f) => progress.push(f),
    );
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(progress).toEqual([0.25, 0.5, 0.75, 1]);
    await expect(
      api.uploadAttachment({
        uri: 'file:///a.exe',
        name: 'a.exe',
        type: 'application/x-msdownload',
        size: 10,
      }),
    ).rejects.toMatchObject({ code: 'ATTACHMENT_TYPE_NOT_ALLOWED' });
    await expect(
      api.uploadAttachment({
        uri: 'file:///big.pdf',
        name: 'big.pdf',
        type: 'application/pdf',
        size: limits.maxBytes + 1,
      }),
    ).rejects.toMatchObject({ code: 'ATTACHMENT_TOO_LARGE' });
  });

  it('tanlangan fayl tekshiruvi: settings chegaralari, kengaytmadan MIME, soni', async () => {
    const limits = {
      maxBytes: 1024,
      maxCount: 2,
      types: ['image/png', 'application/pdf'] as ('image/png' | 'application/pdf')[],
    };
    const file = (name: string, type: string, size = 100) => ({
      ok: true as const,
      file: { uri: `file:///${name}`, name, type, size },
    });
    expect(attachmentIssue(file('a.pdf', 'application/pdf'), limits, 0)).toBeNull();
    expect(attachmentIssue(file('a.pdf', 'application/octet-stream'), limits, 0)).toBeNull();
    expect(attachmentIssue(file('a.jpg', 'image/jpeg'), limits, 0)).toBe(
      'ATTACHMENT_TYPE_NOT_ALLOWED',
    );
    expect(attachmentIssue(file('a.pdf', 'application/pdf', 2048), limits, 0)).toBe(
      'ATTACHMENT_TOO_LARGE',
    );
    expect(attachmentIssue(file('a.pdf', 'application/pdf'), limits, 2)).toBe(
      'ATTACHMENTS_TOO_MANY',
    );
    expect(attachmentIssue({ ok: false, reason: 'cancelled' }, limits, 0)).toBe('skip');
    expect(attachmentIssue({ ok: false, reason: 'size' }, limits, 0)).toBe('ATTACHMENT_TOO_LARGE');
    expect(typesLabel(limits.types)).toBe('PNG, PDF');
    const t = (k: string, o?: Record<string, unknown>) => `${k}:${JSON.stringify(o)}`;
    expect(attachmentIssueText(t, 'ATTACHMENT_TYPE_NOT_ALLOWED', limits)).toBe(
      'support.attachBadType:{"types":"PNG, PDF"}',
    );
    expect(attachmentIssueText(t, 'ATTACHMENT_TOO_LARGE', limits)).toBe(
      'support.attachTooBig:{"mb":0}',
    );
    expect(attachmentIssueText(t, 'ATTACHMENTS_TOO_MANY', limits)).toBe(
      'support.attachLimit:{"count":2}',
    );
  });
});

describe('W35: @username (mock server ↔ @zornavo/shared kontrakti)', () => {
  it("band/rezerv nomlar, validatsiya kodlari, cooldown, eski nom yo'naltirishi, ommaviy profil", async () => {
    const server = createMockServer();
    const client = createApiClient({
      transport: server.transport,
      tokenStore: createMemoryTokenStore(),
    });
    const login = await client.post<{
      tokens: { accessToken: string; refreshToken: string; expiresIn: number };
    }>(
      '/auth/email/login',
      { email: 'demo@zornavo.com', password: 'zornavo123' },
      { auth: 'none', schema: z.any() },
    );
    await client.setTokens(login.tokens);
    const check = (u: string) =>
      client.get(`/me/username/availability?username=${encodeURIComponent(u)}`, {
        auth: 'required',
        schema: usernameAvailabilitySchema,
      });
    const put = (u: string) =>
      client.request('PUT', '/me/username', {
        body: { username: u },
        auth: 'required',
        schema: usernameStatusSchema,
      });
    expect(await check('Dilnoza')).toMatchObject({ available: false, reason: 'taken' });
    expect(await check('support')).toMatchObject({ available: false, reason: 'reserved' });
    expect(await check('ab')).toMatchObject({
      available: false,
      reason: 'invalid',
      validationCode: 'USERNAME_TOO_SHORT',
    });
    await expect(put('dilnoza')).rejects.toMatchObject({ code: 'USERNAME_TAKEN' });
    await expect(put('zornavo_fan')).rejects.toMatchObject({ code: 'USERNAME_RESERVED' });
    await expect(put('a..b')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ message: 'USERNAME_CONSECUTIVE_SYMBOLS' }],
    });
    const first = await put('@Demo.User');
    expect(first).toMatchObject({
      username: 'demo.user',
      nextChangeAt: expect.any(String),
      cooldownDays: 30,
    });
    await expect(put('demo.two')).rejects.toMatchObject({ code: 'USERNAME_CHANGE_COOLDOWN' });
    const me = await client.get('/me', { auth: 'required', schema: userMeSchema });
    expect(me.username).toBe('demo.user');
    const own = await client.get('/users/by-username/Demo.User', {
      auth: 'optional',
      schema: usernameProfileSchema,
    });
    expect(own).toMatchObject({
      id: me.id,
      username: 'demo.user',
      redirected: false,
      isSelf: true,
    });
    const demo = await client.get('/users/by-username/dilnoza', {
      auth: 'optional',
      schema: usernameProfileSchema,
    });
    expect(demo).toMatchObject({ displayName: 'Dilnoza', username: 'dilnoza', redirected: false });
    await expect(
      client.get('/users/by-username/no.such.user', { auth: 'optional' }),
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
  });

  it('localUsernameCheck va profil havolasi', async () => {
    expect(localUsernameCheck('', null)).toEqual({ kind: 'idle' });
    expect(localUsernameCheck('@Aziza', 'aziza')).toEqual({ kind: 'idle' });
    expect(localUsernameCheck('12345', null)).toEqual({
      kind: 'invalid',
      code: 'USERNAME_DIGITS_ONLY',
    });
    expect(localUsernameCheck('aziza.music', null)).toBeNull();
    expect(usernameUrl('https://zornavo.com/', 'Aziza.Music')).toBe(
      'https://zornavo.com/u/aziza.music',
    );
  });
});

describe('W35: validatsiya kodlari mobil ilovada (4 tilda)', () => {
  it('apiErrorText: VALIDATION_ERROR details → aniq matn; validationText — kod emas, tarjima', async () => {
    for (const loc of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
      setLocale(loc);
      expect(
        apiErrorText('VALIDATION_ERROR', [{ path: 'code', message: 'OTP_CODE_INVALID' }]),
      ).toBe(VALIDATION_MESSAGES[loc].OTP_CODE_INVALID);
      expect(validationText('MFA_CODE_INVALID')).toBe(VALIDATION_MESSAGES[loc].MFA_CODE_INVALID);
    }
    expect(validationText('Kod noto‘g‘ri')).toBeNull();
    setLocale('uz-Latn');
  });
});
