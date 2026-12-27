/**
 * Admin Playwright e2e uchun fixture (faqat lokal test bazasi): moderator xodimi (email + parol, 2FA'siz —
 * UI'da enrolment tokeni bilan yoqadi) va moderatsiya navbatida turgan reliz. Natija stdout'ga JSON.
 * Ishga tushirish: DATABASE_URL=... ts-node --transpile-only test/pw-fixture.ts
 */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

async function main() {
  const url = process.env.DATABASE_URL ?? '';
  if (!/localhost|127\.0\.0\.1/.test(url)) throw new Error('pw-fixture faqat lokal baza uchun');
  const prisma = new PrismaClient();
  const email = 'moderator.e2e@zornavo.local';
  const password = 'Moderator-e2e-Passw0rd';
  const stamp = Date.now().toString(36);

  // Moderator xodimi: staff + `moderator` admin roli, 2FA yo'q
  const existing = await prisma.authIdentity.findUnique({
    where: { provider_providerUserId: { provider: 'email', providerUserId: email } },
  });
  if (existing) {
    await prisma.mfaFactor.deleteMany({ where: { userId: existing.userId } });
    await prisma.user.update({ where: { id: existing.userId }, data: { mfaEnabled: false } });
  }
  const user = existing
    ? await prisma.user.findUniqueOrThrow({ where: { id: existing.userId } })
    : await prisma.user.create({
        data: {
          displayName: 'E2E Moderator',
          email,
          emailVerifiedAt: new Date(),
          status: 'active',
        },
      });
  for (const role of ['listener', 'staff'] as const) {
    await prisma.userRole.upsert({
      where: { userId_role: { userId: user.id, role } },
      create: { userId: user.id, role },
      update: {},
    });
  }
  const modRole = await prisma.adminRole.findUniqueOrThrow({ where: { code: 'moderator' } });
  await prisma.adminRoleAssignment.upsert({
    where: { userId_adminRoleId: { userId: user.id, adminRoleId: modRole.id } },
    create: { userId: user.id, adminRoleId: modRole.id },
    update: {},
  });
  if (!existing) {
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    await prisma.authIdentity.create({
      data: {
        userId: user.id,
        provider: 'email',
        providerUserId: email,
        email,
        passwordHash,
        verifiedAt: new Date(),
      },
    });
  }

  // Navbatdagi reliz (1 trek) + worker auto-check natijalari
  const artist = await prisma.artist.create({
    data: { name: `E2E Artist ${stamp}`, slug: `e2e-artist-${stamp}`, status: 'active' },
  });
  const album = await prisma.album.create({
    data: {
      title: `E2E Reliz ${stamp}`,
      slug: `e2e-reliz-${stamp}`,
      type: 'single',
      status: 'in_review',
      rightsHolderType: 'artist',
      ownerArtistId: artist.id,
    },
  });
  await prisma.albumArtist.create({
    data: { albumId: album.id, artistId: artist.id, role: 'primary' },
  });
  const track = await prisma.track.create({
    data: {
      title: `E2E Trek ${stamp}`,
      slug: `e2e-trek-${stamp}`,
      durationMs: 185_000,
      status: 'in_review',
      rightsHolderType: 'artist',
      ownerArtistId: artist.id,
    },
  });
  await prisma.trackArtist.create({
    data: { trackId: track.id, artistId: artist.id, role: 'primary' },
  });
  await prisma.releaseTrack.create({ data: { albumId: album.id, trackId: track.id, position: 1 } });
  const item = await prisma.moderationItem.create({
    data: {
      targetType: 'album',
      targetId: album.id,
      artistId: artist.id,
      priority: 10,
      autoChecks: {
        loudness: { lufs: -9.5 },
        cover: { width: 3000, height: 3000 },
        explicitLyrics: { detected: false },
      },
      snapshot: { title: album.title },
    },
  });
  await prisma.$disconnect();
  process.stdout.write(
    JSON.stringify({
      moderator: { userId: user.id, email, password },
      albumId: album.id,
      albumTitle: album.title,
      itemId: item.id,
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
