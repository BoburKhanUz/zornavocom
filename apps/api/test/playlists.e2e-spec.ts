import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeCatalog, makeUser, setSetting, type CatalogFixture, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Pleylistlar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let cat: CatalogFixture;
  let owner: TestUser;
  let other: TestUser;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cat = await makeCatalog(app, 6);
    owner = await makeUser(app, { name: 'Owner' });
    other = await makeUser(app, { name: 'Other' });
  });

  after(async () => {
    await app.close();
  });

  const ids = (d: { items: { track: { id: string } }[] }) => d.items.map((i) => i.track.id);

  it('yaratish, qo\'shish, tartib, dublikatlar, hisoblagichlar', async () => {
    const c = await http({ method: 'POST', url: '/me/playlists', headers: owner.headers, payload: { title: 'Yo\'l uchun', isPublic: false } });
    expect(c.statusCode).toBe(201);
    const p = c.json();
    expect(p).toMatchObject({ title: 'Yo\'l uchun', visibility: 'private', isOwner: true, trackCount: 0, kind: 'user' });
    expect(p.shareToken).toHaveLength(22);

    const [t0, t1, t2, t3] = cat.trackIds;
    const add = await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: [t0, t1, t2] } });
    expect(add.statusCode).toBe(201);
    expect(add.json().trackCount).toBe(3);
    // boshiga qo'shish
    await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: [t3], position: 0 } });
    let d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: owner.headers })).json();
    expect(ids(d)).toEqual([t3, t0, t1, t2]);
    expect(d.totalDurationSec).toBe(4 * 180);

    // dublikat: skip (default), error, allow
    const skip = (await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: [t0, t0] } })).json();
    expect(skip).toMatchObject({ added: [], skippedDuplicates: [t0], trackCount: 4 });
    const err = await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: [t1], onDuplicate: 'error' } });
    expect(err.statusCode).toBe(409);
    expect(err.json()).toMatchObject({ code: 'PLAYLIST_DUPLICATE_TRACKS', details: { trackIds: [t1] } });
    const allow = (await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: [t1], onDuplicate: 'allow', position: 1 } })).json();
    expect(allow.trackCount).toBe(5);
    d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: owner.headers })).json();
    expect(ids(d)).toEqual([t3, t1, t0, t1, t2]);
    expect(d.items.map((i: { position: number }) => i.position)).toEqual([0, 1, 2, 3, 4]);

    // trackIds bilan qayta tartiblash dublikatda rad; itemIds bilan — ishlaydi
    expect((await http({ method: 'PUT', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: [t0, t1, t2, t3] } })).json().code).toBe('PLAYLIST_HAS_DUPLICATES');
    const items: string[] = d.items.map((i: { itemId: string }) => i.itemId);
    const reversed = [...items].reverse();
    expect((await http({ method: 'PUT', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { itemIds: reversed } })).statusCode).toBe(200);
    d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: owner.headers })).json();
    expect(ids(d)).toEqual([t2, t1, t0, t1, t3]);
    // eskirgan holat → 409
    expect((await http({ method: 'PUT', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { itemIds: items.slice(1) } })).json().code).toBe('PLAYLIST_REORDER_MISMATCH');

    // bitta elementni ko'chirish
    const mv = await http({ method: 'POST', url: `/playlists/${p.id}/items/move`, headers: owner.headers, payload: { itemId: d.items[4].itemId, position: 0 } });
    expect(mv.json()).toEqual({ itemId: d.items[4].itemId, position: 0 });
    d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: owner.headers })).json();
    expect(ids(d)).toEqual([t3, t2, t1, t0, t1]);

    // trekni olib tashlash (barcha nusxalari)
    const rm = (await http({ method: 'DELETE', url: `/playlists/${p.id}/tracks/${t1}`, headers: owner.headers })).json();
    expect(rm).toEqual({ removed: 2, trackCount: 3 });
    const pl = await prisma.playlist.findUnique({ where: { id: p.id } });
    expect(pl).toMatchObject({ trackCount: 3, durationSec: 540 });
  });

  it('ko\'p marta bir joyga ko\'chirish — rank uzaysa ham tartib to\'g\'ri (qayta muvozanatlash)', async () => {
    const p = (await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: 'Rank', trackIds: cat.trackIds.slice(0, 3) } })).json();
    let d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: owner.headers })).json();
    for (let i = 0; i < 60; i++) {
      // oxirgi elementni 1-o'ringa qayta-qayta ko'chiramiz (0 va 1 orasiga)
      const last = d.items[d.items.length - 1].itemId;
      await http({ method: 'POST', url: `/playlists/${p.id}/items/move`, headers: owner.headers, payload: { itemId: last, position: 1 } });
      d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: owner.headers })).json();
    }
    expect(d.items).toHaveLength(3);
    const ranks = await prisma.playlistTrack.findMany({ where: { playlistId: p.id }, select: { rank: true } });
    expect(ranks.every((r) => r.rank.length <= 48)).toBe(true);
  });

  it('maksimal hajm sozlamadan', async () => {
    await setSetting(app, 'playlist_max_tracks', 2);
    const p = (await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: 'Kichik' } })).json();
    const r = await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: cat.trackIds.slice(0, 3) } });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'PLAYLIST_TRACK_LIMIT', details: { max: 2 } });
    await setSetting(app, 'playlist_max_tracks', 10_000);
  });

  it('ko\'rinish: private/unlisted/public, share token, IDOR', async () => {
    const p = (await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: 'Maxfiy', trackIds: [cat.trackIds[0]] } })).json();
    // begona: ko'ra olmaydi, tahrir qila olmaydi — 404
    expect((await http({ method: 'GET', url: `/playlists/${p.id}`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'GET', url: `/playlists/${p.id}` })).statusCode).toBe(404);
    expect((await http({ method: 'PATCH', url: `/playlists/${p.id}`, headers: other.headers, payload: { title: 'X' } })).statusCode).toBe(404);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: other.headers, payload: { trackIds: [cat.trackIds[1]] } })).statusCode).toBe(404);
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/tracks/${cat.trackIds[0]}`, headers: other.headers })).statusCode).toBe(404);
    // token bilan — ko'radi (shareToken ko'rsatilmaydi)
    const viaToken = await http({ method: 'GET', url: `/playlists/shared/${p.shareToken}`, headers: other.headers });
    expect(viaToken.statusCode).toBe(200);
    expect(viaToken.json()).toMatchObject({ id: p.id, isOwner: false, shareToken: null });
    expect((await http({ method: 'GET', url: `/playlists/${p.id}?token=${p.shareToken}` })).statusCode).toBe(200);
    // tokenni yangilash — eskisi ishlamaydi
    const rotated = (await http({ method: 'POST', url: `/playlists/${p.id}/share-token`, headers: owner.headers })).json();
    expect(rotated.shareToken).not.toBe(p.shareToken);
    expect((await http({ method: 'GET', url: `/playlists/shared/${p.shareToken}` })).statusCode).toBe(404);
    // public qilish — hammaga ochiq, obuna bo'lish mumkin
    expect((await http({ method: 'PATCH', url: `/playlists/${p.id}`, headers: owner.headers, payload: { isPublic: true } })).json().visibility).toBe('public');
    expect((await http({ method: 'GET', url: `/playlists/${p.id}` })).statusCode).toBe(200);
    expect((await http({ method: 'PUT', url: `/me/following/playlists/${p.id}`, headers: other.headers })).json()).toEqual({ active: true, count: 1 });
    expect((await http({ method: 'PUT', url: `/me/following/playlists/${p.id}`, headers: owner.headers })).json().code).toBe('PLAYLIST_OWN');
    const followed = (await http({ method: 'GET', url: '/me/following/playlists', headers: other.headers })).json();
    expect(followed.items.map((x: { id: string }) => x.id)).toEqual([p.id]);
    expect(followed.items[0].followed).toBe(true);
    const mine = (await http({ method: 'GET', url: '/me/playlists?filter=all', headers: other.headers })).json();
    expect(mine.items.map((x: { id: string }) => x.id)).toContain(p.id);
    expect((await http({ method: 'GET', url: `/users/${owner.id}/playlists` })).json().items.map((x: { id: string }) => x.id)).toEqual([p.id]);
    // o'chirish
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}`, headers: owner.headers })).json()).toEqual({ deleted: true });
    expect((await http({ method: 'GET', url: `/playlists/${p.id}` })).statusCode).toBe(404);
  });

  it('tizim pleylisti — faqat egasiga, faqat o\'qish', async () => {
    const sys = await prisma.playlist.create({ data: { kind: 'system', ownerUserId: owner.id, title: 'Haftalik', shareToken: 'sys-token-1234567890ab' } });
    expect((await http({ method: 'GET', url: `/playlists/${sys.id}`, headers: owner.headers })).statusCode).toBe(200);
    expect((await http({ method: 'GET', url: `/playlists/${sys.id}`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'PATCH', url: `/playlists/${sys.id}`, headers: owner.headers, payload: { title: 'X' } })).statusCode).toBe(404);
  });

  it('muqova: faqat o\'zi yuklagan playlist_cover fayli', async () => {
    const p = (await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: 'Muqova' } })).json();
    const mine = await prisma.mediaAsset.create({ data: { kind: 'image_original', usage: 'playlist_cover', status: 'uploaded', bucket: 'up', storageKey: `u/${owner.id}/c.jpg`, uploadedById: owner.id } });
    const foreign = await prisma.mediaAsset.create({ data: { kind: 'image_original', usage: 'playlist_cover', status: 'uploaded', bucket: 'up', storageKey: `u/${other.id}/c.jpg`, uploadedById: other.id } });
    expect((await http({ method: 'PUT', url: `/playlists/${p.id}/cover`, headers: owner.headers, payload: { assetId: foreign.id } })).json().code).toBe('INVALID_COVER_ASSET');
    const ok = (await http({ method: 'PUT', url: `/playlists/${p.id}/cover`, headers: owner.headers, payload: { assetId: mine.id } })).json();
    expect(ok.coverUrl).toContain(`u/${owner.id}/c.jpg`);
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/cover`, headers: owner.headers })).json().coverUrl).toBeNull();
  });

  it('hamkorlikdagi pleylist: taklif, qo\'shilish, tahrir huquqi, chiqarish, IDOR', async () => {
    const third = await makeUser(app, { name: 'Third' });
    const [t0, t1, t2] = cat.trackIds;
    const p = (await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: 'Birga', trackIds: [t0] } })).json();
    expect(p).toMatchObject({ collaborative: false, isCollaborator: false, canEdit: true });
    // hamkorlik o'chiq — ro'yxat egasiga ko'rinadi, token yo'q; begonaga 404
    expect((await http({ method: 'GET', url: `/playlists/${p.id}/collaborators`, headers: owner.headers })).json()).toMatchObject({ collaborative: false, inviteToken: null, items: [] });
    expect((await http({ method: 'GET', url: `/playlists/${p.id}/collaborators`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/invite-token`, headers: owner.headers })).json().code).toBe('COLLAB_DISABLED');

    // faqat egasi yoqadi
    expect((await http({ method: 'PATCH', url: `/playlists/${p.id}`, headers: other.headers, payload: { collaborative: true } })).statusCode).toBe(404);
    const on = (await http({ method: 'PATCH', url: `/playlists/${p.id}`, headers: owner.headers, payload: { collaborative: true } })).json();
    expect(on.collaborative).toBe(true);
    const list = (await http({ method: 'GET', url: `/playlists/${p.id}/collaborators`, headers: owner.headers })).json();
    const token: string = list.inviteToken;
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(token).not.toBe(p.shareToken);

    // taklifsiz/yolg'on token — 404 COLLAB_INVITE_INVALID; validatsiya — 400; egasi — 409
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: other.headers, payload: { token: 'x'.repeat(22) } })).json()).toMatchObject({ statusCode: 404, code: 'COLLAB_INVITE_INVALID' });
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: other.headers, payload: { token: 'bad' } })).statusCode).toBe(400);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, payload: { token } })).statusCode).toBe(401);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: owner.headers, payload: { token } })).json().code).toBe('COLLAB_OWNER');
    // taklif tokeni bilan qo'shilishdan oldin ko'rish mumkin (private pleylist)
    expect((await http({ method: 'GET', url: `/playlists/${p.id}`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'GET', url: `/playlists/${p.id}?token=${token}`, headers: other.headers })).json()).toMatchObject({ id: p.id, isCollaborator: false, canEdit: false });

    // qo'shilish (idempotent) — endi ko'radi va treklarni tahrirlaydi
    const joined = await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: other.headers, payload: { token } });
    expect(joined.statusCode).toBe(201);
    expect(joined.json()).toMatchObject({ id: p.id, isOwner: false, isCollaborator: true, canEdit: true, shareToken: null });
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: other.headers, payload: { token } })).statusCode).toBe(201);
    let d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: other.headers })).json();
    expect(d).toMatchObject({ isCollaborator: true, canEdit: true });
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: other.headers, payload: { trackIds: [t1, t2] } })).statusCode).toBe(201);
    d = (await http({ method: 'GET', url: `/playlists/${p.id}`, headers: owner.headers })).json();
    expect(ids(d)).toEqual([t0, t1, t2]);
    expect(d.items[0].addedBy).toMatchObject({ id: owner.id });
    expect(d.items[1].addedBy).toMatchObject({ id: other.id, displayName: 'Other' });
    expect((await http({ method: 'PUT', url: `/playlists/${p.id}/tracks`, headers: other.headers, payload: { trackIds: [t2, t1, t0] } })).statusCode).toBe(200);
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/tracks/${t0}`, headers: other.headers })).json()).toMatchObject({ removed: 1 });
    // hamkor: nom/ko'rinish/o'chirish/muqova/token — mumkin emas
    expect((await http({ method: 'PATCH', url: `/playlists/${p.id}`, headers: other.headers, payload: { title: 'Mine' } })).statusCode).toBe(404);
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/share-token`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/invite-token`, headers: other.headers })).statusCode).toBe(404);
    // hamkor ro'yxatni ko'radi, lekin tokenni emas; kutubxonasida chiqadi
    const asCollab = (await http({ method: 'GET', url: `/playlists/${p.id}/collaborators`, headers: other.headers })).json();
    expect(asCollab).toMatchObject({ inviteToken: null, owner: { id: owner.id }, items: [{ user: { id: other.id } }] });
    const mine = (await http({ method: 'GET', url: '/me/playlists?filter=collaborative', headers: other.headers })).json();
    expect(mine.items.map((x: { id: string }) => x.id)).toEqual([p.id]);
    expect(mine.items[0]).toMatchObject({ isCollaborator: true, canEdit: true });
    expect((await http({ method: 'GET', url: '/me/playlists', headers: other.headers })).json().items.map((x: { id: string }) => x.id)).toContain(p.id);

    // begona (third): hamkorni chiqara olmaydi, tahrir qila olmaydi
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/collaborators/${other.id}`, headers: third.headers })).statusCode).toBe(404);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: third.headers, payload: { trackIds: [t0] } })).statusCode).toBe(404);

    // limit sozlamadan
    await setSetting(app, 'playlist_max_collaborators', 1);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: third.headers, payload: { token } })).json()).toMatchObject({ code: 'COLLAB_LIMIT', details: { max: 1 } });
    await setSetting(app, 'playlist_max_collaborators', 50);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: third.headers, payload: { token } })).statusCode).toBe(201);
    // hamkor boshqa hamkorni chiqara olmaydi, o'zini — chiqadi
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/collaborators/${third.id}`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/collaborators/${third.id}`, headers: third.headers })).json()).toEqual({ removed: true });
    expect((await http({ method: 'GET', url: `/playlists/${p.id}`, headers: third.headers })).statusCode).toBe(404);

    // tokenni yangilash — eski taklif ishlamaydi, mavjud hamkor qoladi
    const rotated = (await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/invite-token`, headers: owner.headers })).json();
    expect(rotated.inviteToken).not.toBe(token);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: third.headers, payload: { token } })).json().code).toBe('COLLAB_INVITE_INVALID');
    expect((await http({ method: 'GET', url: `/playlists/${p.id}`, headers: other.headers })).statusCode).toBe(200);

    // egasi hamkorni chiqaradi; hamkorlikni o'chirish — hammasi chiqariladi
    await http({ method: 'POST', url: `/playlists/${p.id}/collaborators/join`, headers: third.headers, payload: { token: rotated.inviteToken } });
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/collaborators/${third.id}`, headers: owner.headers })).json()).toEqual({ removed: true });
    expect((await http({ method: 'DELETE', url: `/playlists/${p.id}/collaborators/${third.id}`, headers: owner.headers })).statusCode).toBe(404);
    expect((await http({ method: 'PATCH', url: `/playlists/${p.id}`, headers: owner.headers, payload: { collaborative: false } })).json().collaborative).toBe(false);
    expect(await prisma.playlistCollaborator.count({ where: { playlistId: p.id } })).toBe(0);
    expect((await http({ method: 'GET', url: `/playlists/${p.id}`, headers: other.headers })).statusCode).toBe(404);
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: other.headers, payload: { trackIds: [t0] } })).statusCode).toBe(404);
    // taklif tokeni bekor qilingan (join endpointi limitga yaqin — 10/daq — shuning uchun bazadan tekshiramiz)
    expect((await prisma.playlist.findUniqueOrThrow({ where: { id: p.id } })).collabToken).toBeNull();
  });

  it('validatsiya', async () => {
    expect((await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: '' } })).statusCode).toBe(400);
    expect((await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: 'x'.repeat(201) } })).statusCode).toBe(400);
    const p = (await http({ method: 'POST', url: '/playlists', headers: owner.headers, payload: { title: 'V' } })).json();
    expect((await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: [] } })).statusCode).toBe(400);
    const nf = await http({ method: 'POST', url: `/playlists/${p.id}/tracks`, headers: owner.headers, payload: { trackIds: ['01a29e04-0000-7000-8000-000000000000'] } });
    expect(nf.json().code).toBe('TRACK_NOT_FOUND');
    expect((await http({ method: 'PATCH', url: `/playlists/${p.id}`, headers: owner.headers, payload: {} })).statusCode).toBe(400);
  });
});
