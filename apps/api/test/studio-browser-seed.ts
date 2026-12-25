/**
 * Studio brauzer e2e (Playwright, apps/studio/e2e) uchun lokal baza urug'i. FAQAT test bazasi uchun:
 * bazani tozalaydi va artist, leybl, janr, shartnoma yaratadi.
 *   DATABASE_URL=postgresql://…/zornavo_e2e npx ts-node --transpile-only test/studio-browser-seed.ts
 */
import { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';

async function resetDb(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' AND tablename NOT LIKE '%\\_20%' AND tablename NOT LIKE '%\\_default'`;
  await prisma.$executeRawUnsafe(
    `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
}

export const SEED = {
  artistPhone: '+998901110001',
  labelOwnerPhone: '+998901110002',
  newArtistPhone: '+998901110003',
  /** W21: shartnoma imzolash (SMS), 2FA yoqish, rekvizit + chiqarib olish — har biri alohida foydalanuvchi. */
  contractArtistPhone: '+998901110004',
  totpArtistPhone: '+998901110005',
  payoutArtistPhone: '+998901110006',
};

/** Chiqarib olish testi uchun boshlang'ich balans (so'm); minimal summa — settings `payout_min_amount_minor` (standart 100 000). */
export const PAYOUT_SEED_BALANCE_UZS = 500_000;

async function main() {
  const url = process.env.DATABASE_URL ?? '';
  if (!/_(e2e|test)\b/.test(new URL(url).pathname))
    throw new Error('Faqat *_e2e / *_test bazasi uchun');
  const prisma = new PrismaClient();
  await resetDb(prisma);
  const artistUser = await prisma.user.create({
    data: {
      displayName: 'Shahzoda',
      phone: SEED.artistPhone,
      phoneVerifiedAt: new Date(),
      identities: {
        create: { provider: 'phone', providerUserId: SEED.artistPhone, verifiedAt: new Date() },
      },
    },
  });
  const ownerUser = await prisma.user.create({
    data: {
      displayName: 'Sado Records',
      phone: SEED.labelOwnerPhone,
      phoneVerifiedAt: new Date(),
      identities: {
        create: { provider: 'phone', providerUserId: SEED.labelOwnerPhone, verifiedAt: new Date() },
      },
    },
  });
  const newArtistUser = await prisma.user.create({
    data: {
      displayName: 'Jasur',
      phone: SEED.newArtistPhone,
      phoneVerifiedAt: new Date(),
      identities: {
        create: { provider: 'phone', providerUserId: SEED.newArtistPhone, verifiedAt: new Date() },
      },
    },
  });
  const artist = await prisma.artist.create({
    data: { slug: 'shahzoda', name: 'Shahzoda', verifiedAt: new Date(), followerCount: 1200 },
  });
  const artist2 = await prisma.artist.create({ data: { slug: 'jasur', name: 'Jasur' } });
  await prisma.artistMember.create({
    data: { artistId: artist.id, userId: artistUser.id, role: 'owner' },
  });
  await prisma.artistMember.create({
    data: { artistId: artist2.id, userId: newArtistUser.id, role: 'owner' },
  });
  const label = await prisma.label.create({
    data: { slug: 'sado-records', name: 'Sado Records', status: 'active', verifiedAt: new Date() },
  });
  await prisma.labelMember.create({
    data: { labelId: label.id, userId: ownerUser.id, role: 'owner' },
  });
  await prisma.labelArtist.create({
    data: {
      labelId: label.id,
      artistId: artist.id,
      canUpload: true,
      canEditProfile: true,
      canViewRevenue: true,
    },
  });
  await prisma.userRole.createMany({
    data: [
      { userId: artistUser.id, role: 'artist' },
      { userId: newArtistUser.id, role: 'artist' },
      { userId: ownerUser.id, role: 'label_member' },
    ],
    skipDuplicates: true,
  });
  // W21: alohida artistlar (bir test boshqasining holatini — imzo, 2FA, rekvizit — buzmasin).
  const extra: Record<string, string> = {};
  for (const [key, phone, name, slug] of [
    ['contract', SEED.contractArtistPhone, 'Malika', 'malika'],
    ['totp', SEED.totpArtistPhone, 'Bekzod', 'bekzod'],
    ['payout', SEED.payoutArtistPhone, 'Dilnoza', 'dilnoza'],
  ] as const) {
    const u = await prisma.user.create({
      data: {
        displayName: name,
        phone,
        phoneVerifiedAt: new Date(),
        identities: {
          create: { provider: 'phone', providerUserId: phone, verifiedAt: new Date() },
        },
      },
    });
    const a = await prisma.artist.create({ data: { slug, name, verifiedAt: new Date() } });
    await prisma.artistMember.create({ data: { artistId: a.id, userId: u.id, role: 'owner' } });
    await prisma.userRole.create({ data: { userId: u.id, role: 'artist' } });
    extra[key] = a.id;
  }
  await prisma.ledgerEntry.create({
    data: {
      holderType: 'artist',
      artistId: extra.payout!,
      type: 'royalty',
      amountMinor: BigInt(PAYOUT_SEED_BALANCE_UZS) * 100n,
      note: "e2e urug'i",
    },
  });
  for (const [slug, uz, ru, en] of [
    ['pop', 'Estrada', 'Эстрада', 'Pop'],
    ['folk', 'Xalq', 'Народная', 'Folk'],
    ['hiphop', 'Hip-hop', 'Хип-хоп', 'Hip-hop'],
  ]) {
    await prisma.genre.create({ data: { slug, nameI18n: { 'uz-Latn': uz, ru, en } } });
  }
  const tpl = await prisma.contractTemplate.create({
    data: {
      code: 'artist_distribution',
      audience: 'artist',
      titleI18n: {
        'uz-Latn': 'Tarqatish shartnomasi',
        ru: 'Договор дистрибуции',
        en: 'Distribution agreement',
      },
    },
  });
  const body =
    "1. Ushbu shartnoma ZoʻrNavo platformasi va san'atkor o'rtasida tuziladi.\n2. San'atkor yuklagan asarlarga huquqlarga ega ekanini tasdiqlaydi.\n3. Royalti har oy hisoblanadi.";
  const v = await prisma.contractVersion.create({
    data: {
      templateId: tpl.id,
      version: 1,
      texts: {
        create: [
          { locale: 'uz-Latn', body, sha256: createHash('sha256').update(body).digest('hex') },
        ],
      },
    },
  });
  await prisma.contractVersion.update({
    where: { id: v.id },
    data: { status: 'published', publishedAt: new Date() },
  });
  await prisma.$disconnect();
  process.stdout.write(
    `${JSON.stringify({ artistId: artist.id, labelId: label.id, artist2Id: artist2.id, ...extra })}\n`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
