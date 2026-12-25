import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Role } from '@zornavo/shared';
import { randomUUID } from 'node:crypto';
import { TokenService } from '../src/auth/token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PermissionService } from '../src/rbac/permission.service';

export const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

/** Foydalanuvchi + sessiya + access token (OTP oqimisiz, kashfiyot testlari uchun). */
export async function makeUser(
  app: NestFastifyApplication,
  name: string,
  opts: { hideExplicit?: boolean; locale?: string; roles?: Role[]; mfa?: boolean } = {},
): Promise<{ id: string; token: string }> {
  const prisma = app.get(PrismaService);
  const roles = opts.roles ?? ['listener'];
  const user = await prisma.user.create({
    data: {
      displayName: name,
      hideExplicit: opts.hideExplicit ?? false,
      locale: opts.locale ?? 'uz-Latn',
      roles: { create: roles.map((role) => ({ role })) },
    },
  });
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      refreshTokenHash: randomUUID(),
      transport: 'bearer',
      expiresAt: new Date(Date.now() + 86_400_000),
      mfaVerifiedAt: opts.mfa ? new Date() : null,
      reauthenticatedAt: opts.mfa ? new Date() : null,
    },
  });
  const token = app
    .get(TokenService)
    .signAccess({
      sub: user.id,
      sid: session.id,
      roles,
      mfa: Boolean(opts.mfa),
      mfae: Boolean(opts.mfa),
      tv: user.tokenVersion,
    });
  return { id: user.id, token };
}

export async function grantPermissions(
  app: NestFastifyApplication,
  userId: string,
  codes: string[],
): Promise<void> {
  const prisma = app.get(PrismaService);
  const perms = await Promise.all(
    codes.map((code) =>
      prisma.permission.upsert({
        where: { code },
        create: { code, group: code.split('.')[0] },
        update: {},
      }),
    ),
  );
  const role = await prisma.adminRole.create({
    data: {
      code: `r_${randomUUID().slice(0, 8)}`,
      name: 'Test',
      permissions: { create: perms.map((p) => ({ permissionId: p.id })) },
    },
  });
  await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
  await app.get(PermissionService).invalidate(userId);
}

/** Fonda yoziladigan (fire-and-forget) yozuvlarni kutish. */
export async function eventually<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  timeoutMs = 2000,
): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (ok(v) || Date.now() > until) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
}

let seq = 0;

export interface Catalog {
  genrePop: string;
  genreRap: string;
  moodChill: string;
  shahzoda: string;
  yulduz: string;
  rapper: string;
  albumA: string;
  singleS: string;
  rapAlbum: string;
  futureAlbum: string;
  blockedAlbum: string;
  t1: string; // "Oʻzbegim" — Shahzoda, albumA, pop, lyrics
  t2: string; // "Sevgi" — Shahzoda, singleS, pop
  t3: string; // "Koʻcha" — Rapper, explicit, rap
  t4: string; // "Birga" — Rapper feat. Shahzoda, rapAlbum
  t5: string; // draft (ko'rinmaydi)
  t6: string; // kelajakdagi reliz (ko'rinmaydi)
  t7: string; // faqat KZ (UZ'da ko'rinmaydi)
  extra: string[]; // radio uchun qo'shimcha treklar
  editorial: string;
  privatePlaylist: string;
  privateOwner: string;
}

/** Kashfiyot testlari uchun kichik, lekin to'liq katalog. */
export async function seedCatalog(
  app: NestFastifyApplication,
  privateOwnerId: string,
): Promise<Catalog> {
  const prisma = app.get(PrismaService);
  const s = () => ++seq;
  const names = (uz: string, cyr: string, ru: string, en: string) => ({
    'uz-Latn': uz,
    'uz-Cyrl': cyr,
    ru,
    en,
  });
  const genrePop = await prisma.genre.create({
    data: {
      slug: 'pop',
      nameI18n: names('Pop', 'Поп', 'Поп', 'Pop'),
      color: '#ff0000,#00ff00',
      sortOrder: 1,
    },
  });
  const genreRap = await prisma.genre.create({
    data: { slug: 'rap', nameI18n: names('Rep', 'Рэп', 'Рэп', 'Rap'), sortOrder: 2 },
  });
  await prisma.genre.create({
    data: { slug: 'old', nameI18n: names('Eski', 'Эски', 'Старый', 'Old'), isActive: false },
  });
  const moodChill = await prisma.mood.create({
    data: { slug: 'chill', nameI18n: names('Sokin', 'Сокин', 'Спокойное', 'Chill') },
  });

  const artist = (slug: string, name: string, extra: object = {}) =>
    prisma.artist.create({ data: { slug, name, ...extra } });
  const shahzoda = await artist('shahzoda', 'Shahzoda', {
    aliases: ['Шаҳзода'],
    verifiedAt: new Date(),
    monthlyListeners: 500,
    followerCount: 100,
  });
  const yulduz = await artist('yulduz-usmonova', 'Yulduz Usmonova', { monthlyListeners: 300 });
  const rapper = await artist('rapper-x', 'Rapper X', { monthlyListeners: 50 });

  const owner = (a: { id: string }) => ({
    rightsHolderType: 'artist' as const,
    ownerArtistId: a.id,
  });
  const past = new Date(Date.now() - 10 * 86_400_000);
  const album = (title: string, a: { id: string }, extra: object = {}) =>
    prisma.album.create({
      data: {
        slug: `al-${s()}`,
        title,
        type: 'album',
        status: 'published',
        publishedAt: past,
        releaseDate: past,
        genreId: genrePop.id,
        ...owner(a),
        artists: { create: { artistId: a.id, role: 'primary' } },
        ...extra,
      },
    });
  const albumA = await album('Oltin albom', shahzoda);
  const singleS = await album('Sevgi', shahzoda, {
    type: 'single',
    releaseDate: new Date(Date.now() - 2 * 86_400_000),
  });
  const rapAlbum = await album('Koʻcha hikoyalari', rapper, {
    genreId: genreRap.id,
    explicit: true,
  });
  const futureAlbum = await album('Kelajak', shahzoda, {
    releaseAt: new Date(Date.now() + 30 * 86_400_000),
  });
  const blockedAlbum = await album('Yopiq albom', yulduz, {
    availability: { create: { mode: 'exclude', territories: ['UZ'] } },
  });

  const track = async (
    title: string,
    artists: { id: string; role?: 'primary' | 'featured' }[],
    extra: Record<string, unknown> = {},
    albumId?: string,
  ) => {
    const t = await prisma.track.create({
      data: {
        slug: `t-${s()}`,
        title,
        durationMs: 180_000,
        status: 'published',
        publishedAt: past,
        genreId: genrePop.id,
        ...owner(artists[0]),
        artists: {
          create: artists.map((a, i) => ({
            artistId: a.id,
            role: a.role ?? 'primary',
            position: i,
          })),
        },
        ...extra,
      },
    });
    if (albumId) {
      const pos = await prisma.releaseTrack.count({ where: { albumId } });
      await prisma.releaseTrack.create({ data: { albumId, trackId: t.id, position: pos + 1 } });
    }
    return t.id;
  };
  const t1 = await track('Oʻzbegim', [shahzoda], { playCount: 1000n }, albumA.id);
  const t2 = await track('Sevgi', [shahzoda], { playCount: 800n }, singleS.id);
  const t3 = await track(
    'Koʻcha',
    [rapper],
    { explicit: true, genreId: genreRap.id, playCount: 600n },
    rapAlbum.id,
  );
  const t4 = await track(
    'Birga',
    [rapper, { id: shahzoda.id, role: 'featured' }],
    { genreId: genreRap.id, playCount: 400n },
    rapAlbum.id,
  );
  const t5 = await track('Qoralama', [shahzoda], { status: 'draft' });
  const t6 = await track('Ertangi', [shahzoda], {
    releaseAt: new Date(Date.now() + 5 * 86_400_000),
  });
  const t7 = await track('Faqat Qozogʻiston', [yulduz], {
    availability: { create: { mode: 'include', territories: ['KZ'] } },
  });
  const extra: string[] = [];
  for (let i = 0; i < 6; i++)
    extra.push(
      await track(
        `Qoʻshiq ${i + 1}`,
        [i % 2 ? yulduz : shahzoda],
        { playCount: BigInt(100 - i) },
        i < 2 ? albumA.id : undefined,
      ),
    );
  await track('Yopiq trek', [yulduz], {}, blockedAlbum.id);
  await prisma.trackMood.createMany({
    data: [
      { trackId: t1, moodId: moodChill.id },
      { trackId: t2, moodId: moodChill.id },
    ],
  });

  await prisma.lyrics.create({
    data: {
      trackId: t1,
      language: 'uz-Latn',
      status: 'published',
      plainText: 'Oʻzbegim, jonim\nSen mening shonim',
      syncedLrc: "[ar:Shahzoda]\n[00:01.50]O'zbegim, jonim\n[00:05.00]Sen mening shonim",
    },
  });
  await prisma.lyrics.create({
    data: { trackId: t2, language: 'ru', status: 'draft', plainText: 'Черновик' },
  });

  const editorial = await prisma.playlist.create({
    data: {
      kind: 'editorial',
      title: 'Sokin oqshom',
      titleI18n: names('Sokin oqshom', 'Сокин оқшом', 'Тихий вечер', 'Calm evening'),
      visibility: 'public',
      editorialStatus: 'published',
      shareToken: `share${s()}`,
      genreId: genrePop.id,
      moodId: moodChill.id,
      isFeatured: true,
      trackCount: 2,
      tracks: {
        create: [
          { trackId: t1, rank: 'a0' },
          { trackId: t2, rank: 'a1' },
          { trackId: t5, rank: 'a2' },
        ],
      },
    },
  });
  const priv = await prisma.playlist.create({
    data: {
      kind: 'user',
      ownerUserId: privateOwnerId,
      title: 'Mening sirlarim',
      visibility: 'private',
      shareToken: `share${s()}`,
      tracks: { create: [{ trackId: t1, rank: 'a0' }] },
    },
  });
  // Rejalashtirilgan (hali chiqmagan) tahririy pleylist — ko'rinmaydi.
  await prisma.playlist.create({
    data: {
      kind: 'editorial',
      title: 'Kelajak pleylisti',
      visibility: 'public',
      editorialStatus: 'scheduled',
      publishAt: new Date(Date.now() + 86_400_000),
      shareToken: `share${s()}`,
    },
  });

  return {
    genrePop: genrePop.id,
    genreRap: genreRap.id,
    moodChill: moodChill.id,
    shahzoda: shahzoda.id,
    yulduz: yulduz.id,
    rapper: rapper.id,
    albumA: albumA.id,
    singleS: singleS.id,
    rapAlbum: rapAlbum.id,
    futureAlbum: futureAlbum.id,
    blockedAlbum: blockedAlbum.id,
    t1,
    t2,
    t3,
    t4,
    t5,
    t6,
    t7,
    extra,
    editorial: editorial.id,
    privatePlaylist: priv.id,
    privateOwner: privateOwnerId,
  };
}

/** Tinglash hodisalari (play_events) — co-occurrence va oylik tinglovchilar uchun. */
export async function seedPlays(
  app: NestFastifyApplication,
  rows: { userId: string; trackId: string; artistId: string; hoursAgo?: number; n?: number }[],
) {
  const prisma = app.get(PrismaService);
  const data = rows.flatMap((r) =>
    Array.from({ length: r.n ?? 1 }, (_, i) => ({
      occurredAt: new Date(Date.now() - ((r.hoursAgo ?? 2) * 3600 + i * 60) * 1000),
      clientEventId: randomUUID(),
      userId: r.userId,
      trackId: r.trackId,
      artistId: r.artistId,
      rightsHolderType: 'artist' as const,
      rightsHolderId: r.artistId,
      durationListenedMs: 60_000,
      trackDurationMs: 180_000,
      counted: true,
    })),
  );
  await prisma.playEvent.createMany({ data });
}

/** Kunlik statistika (chartlar uchun). */
export async function seedDailyStats(
  app: NestFastifyApplication,
  rows: { date: Date; trackId: string; plays: number; byCountry?: Record<string, number> }[],
) {
  const prisma = app.get(PrismaService);
  await prisma.dailyTrackStats.createMany({
    data: rows.map((r) => ({
      date: r.date,
      trackId: r.trackId,
      plays: r.plays,
      uniqueListeners: r.plays,
      byCountry: r.byCountry,
    })),
  });
}
