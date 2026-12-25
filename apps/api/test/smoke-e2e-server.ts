/**
 * Ilovalararo smoke e2e (`pnpm e2e:smoke`, docs/E2E.md) uchun API server — FAQAT test bazasida (`*_test`).
 * Bazani tozalaydi, seed qiladi va HTTP'da tinglaydi:
 *  - super admin (email + parol + TOTP), artist foydalanuvchisi (email + parol) va uning artisti;
 *  - nashr etilgan trek (HLS varianti `ready` — `/tracks/:id/stream` 200 qaytaradi) — tinglovchi uchun;
 *  - moderatsiya navbatidagi reliz (shu artist yuborgan) — admin tasdiqlaydi, worker obunachilarga `new_release` yuboradi;
 *  - janr (studio reliz qoralamasi uchun), sokin soatlar o'chiq (fan-out kechiktirilmasin).
 * Holat (`SMOKE_STATE` fayl): kirish ma'lumotlari, ID'lar. Ro'yxatdan o'tish xati havolasi — test uchun alohida
 * lokal boshqaruv porti (`SMOKE_CTL_PORT`, faqat 127.0.0.1): `GET /mail?to=<email>&template=email_verify`.
 *
 *   node -r ts-node/register/transpile-only -r ./test/setup-env.ts test/global-setup.ts
 *   SMOKE_STATE=/tmp/smoke.json API_PORT=57511 SMOKE_CTL_PORT=57513 CORS_ORIGINS=http://localhost:3511,... \
 *     node -r ts-node/register/transpile-only -r ./test/setup-env.ts test/smoke-e2e-server.ts
 */
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { authenticator } from 'otplib';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PasswordService } from '../src/auth/password.service';
import { MailerService } from '../src/auth/mail/mailer.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';
import { createApp } from '../src/app.factory';
import { flushRedis, resetDb } from './utils';

const ADMIN_PASSWORD = 'Zornavo-smoke-Admin-Passw0rd!';
const ARTIST_PASSWORD = 'Zornavo-smoke-Artist-Passw0rd!';

async function main() {
  if (!/_test\b|zornavo_test/.test(process.env.DATABASE_URL ?? ''))
    throw new Error('Faqat test bazasida ishlaydi');
  await flushRedis();
  const app = await createApp({ logger: false });
  await app.init();
  const prisma = app.get(PrismaService);
  await resetDb(prisma);
  await prisma.$executeRawUnsafe(`SELECT zv_ensure_monthly_partitions('play_events', 3, 1)`);

  const passwords = app.get(PasswordService);
  const enc = app.get(FieldEncryptionService);
  await app
    .get(SettingsService)
    .set('notification_quiet_hours', {
      enabled: false,
      start: '22:00',
      end: '08:00',
      timezone: 'Asia/Tashkent',
    });

  // --- super admin (TOTP)
  const superRole = await prisma.adminRole.upsert({
    where: { code: 'super_admin' },
    create: { code: 'super_admin', name: 'Super admin', grantsAll: true, isSystem: true },
    update: { grantsAll: true },
  });
  const adminEmail = 'admin@smoke.zornavo.test';
  const adminUser = await prisma.user.create({
    data: {
      displayName: 'Smoke Admin',
      email: adminEmail,
      mfaEnabled: true,
      emailVerifiedAt: new Date(),
      roles: { create: [{ role: 'listener' }, { role: 'staff' }] },
      identities: {
        create: {
          provider: 'email',
          providerUserId: adminEmail,
          email: adminEmail,
          verifiedAt: new Date(),
          passwordHash: await passwords.hash(ADMIN_PASSWORD),
          passwordUpdatedAt: new Date(),
        },
      },
    },
  });
  await prisma.adminRoleAssignment.create({
    data: { userId: adminUser.id, adminRoleId: superRole.id },
  });
  const secret = authenticator.generateSecret(20);
  const factor = await prisma.mfaFactor.create({
    data: { userId: adminUser.id, type: 'totp', label: 'Authenticator', verifiedAt: new Date() },
  });
  await prisma.mfaFactor.update({
    where: { id: factor.id },
    data: { secretEnc: enc.encrypt(secret, factor.id) },
  });

  // --- artist (studio: email + parol)
  const artistEmail = 'artist@smoke.zornavo.test';
  const artistUser = await prisma.user.create({
    data: {
      displayName: 'Shahzoda',
      email: artistEmail,
      emailVerifiedAt: new Date(),
      roles: { create: [{ role: 'listener' }, { role: 'artist' }] },
      identities: {
        create: {
          provider: 'email',
          providerUserId: artistEmail,
          email: artistEmail,
          verifiedAt: new Date(),
          passwordHash: await passwords.hash(ARTIST_PASSWORD),
          passwordUpdatedAt: new Date(),
        },
      },
    },
  });
  const artist = await prisma.artist.create({
    data: {
      slug: 'shahzoda-smoke',
      name: 'Shahzoda Smoke',
      status: 'active',
      verifiedAt: new Date(),
    },
  });
  await prisma.artistMember.create({
    data: { artistId: artist.id, userId: artistUser.id, role: 'owner' },
  });
  await prisma.genre.create({
    data: { slug: 'pop', nameI18n: { 'uz-Latn': 'Estrada', ru: 'Эстрада', en: 'Pop' } },
  });

  // --- nashr etilgan trek (HLS tayyor)
  const original = await prisma.mediaAsset.create({
    data: {
      kind: 'audio_original',
      usage: 'track_audio',
      status: 'ready',
      bucket: 'zornavo-originals',
      storageKey: 'o/smoke/a.wav',
    },
  });
  const track = await prisma.track.create({
    data: {
      slug: 'soginch-smoke',
      title: 'Sog‘inch Smoke',
      durationMs: 180_000,
      status: 'published',
      publishedAt: new Date(),
      audioAssetId: original.id,
      rightsHolderType: 'artist',
      ownerArtistId: artist.id,
      artists: { create: { artistId: artist.id, role: 'primary' } },
    },
  });
  for (const q of ['low', 'normal'] as const) {
    await prisma.mediaAsset.create({
      data: {
        kind: 'audio_stream',
        usage: 'track_audio',
        status: 'ready',
        bucket: 'zornavo-media',
        storageKey: `hls/${track.id}/${q}/index.m3u8`,
        audioQuality: q,
        parentId: original.id,
      },
    });
  }

  // --- moderatsiya navbatidagi reliz (artist yuborgan)
  const album = await prisma.album.create({
    data: {
      title: 'Bahor Smoke',
      slug: 'bahor-smoke',
      type: 'single',
      status: 'in_review',
      rightsHolderType: 'artist',
      ownerArtistId: artist.id,
    },
  });
  await prisma.albumArtist.create({
    data: { albumId: album.id, artistId: artist.id, role: 'primary' },
  });
  const pendingOriginal = await prisma.mediaAsset.create({
    data: {
      kind: 'audio_original',
      usage: 'track_audio',
      status: 'ready',
      bucket: 'zornavo-originals',
      storageKey: 'o/smoke/b.wav',
    },
  });
  const pendingTrack = await prisma.track.create({
    data: {
      title: 'Bahor kuyi Smoke',
      slug: 'bahor-kuyi-smoke',
      durationMs: 185_000,
      status: 'in_review',
      audioAssetId: pendingOriginal.id,
      rightsHolderType: 'artist',
      ownerArtistId: artist.id,
    },
  });
  await prisma.mediaAsset.create({
    data: {
      kind: 'audio_stream',
      usage: 'track_audio',
      status: 'ready',
      bucket: 'zornavo-media',
      storageKey: `hls/${pendingTrack.id}/normal/index.m3u8`,
      audioQuality: 'normal',
      parentId: pendingOriginal.id,
    },
  });
  await prisma.trackArtist.create({
    data: { trackId: pendingTrack.id, artistId: artist.id, role: 'primary' },
  });
  await prisma.releaseTrack.create({
    data: { albumId: album.id, trackId: pendingTrack.id, position: 1 },
  });
  const item = await prisma.moderationItem.create({
    data: {
      targetType: 'album',
      targetId: album.id,
      artistId: artist.id,
      submittedById: artistUser.id,
      priority: 10,
      autoChecks: {
        loudness: { lufs: -9.5 },
        cover: { width: 3000, height: 3000 },
        explicitLyrics: { detected: false },
      },
      snapshot: { title: album.title },
    },
  });

  const port = Number(process.env.API_PORT ?? 57511);
  await app.listen({ port, host: '127.0.0.1' });

  // Test boshqaruv porti: faqat lokal, faqat test bazasi bilan; dev mailer (MAIL_TRANSPORT=console) xotirasidan havola.
  const mailer = app.get(MailerService);
  const ctlPort = Number(process.env.SMOKE_CTL_PORT ?? port + 2);
  await new Promise<void>((resolve) =>
    createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && u.pathname === '/mail') {
        const m = mailer.lastTo(
          u.searchParams.get('to') ?? '',
          (u.searchParams.get('template') ?? undefined) as never,
        );
        res.writeHead(m ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(m ? { link: m.params.link ?? null } : { link: null }));
        return;
      }
      res.writeHead(404).end();
    }).listen(ctlPort, '127.0.0.1', resolve),
  );

  const state = {
    apiUrl: `http://localhost:${port}`,
    ctlUrl: `http://127.0.0.1:${ctlPort}`,
    admin: { email: adminEmail, password: ADMIN_PASSWORD, secret, userId: adminUser.id },
    artist: {
      email: artistEmail,
      password: ARTIST_PASSWORD,
      userId: artistUser.id,
      artistId: artist.id,
      name: artist.name,
    },
    track: { id: track.id, title: track.title },
    pending: { albumId: album.id, albumTitle: album.title, itemId: item.id },
  };
  if (process.env.SMOKE_STATE)
    writeFileSync(process.env.SMOKE_STATE, JSON.stringify(state, null, 2));
  // eslint-disable-next-line no-console
  console.log(`smoke api ready on :${port} (ctl :${ctlPort})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
