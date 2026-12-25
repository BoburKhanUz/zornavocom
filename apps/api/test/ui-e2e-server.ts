/**
 * Admin panel Playwright e2e uchun API server (faqat test bazasida!): bazani tozalaydi, ikkita super admin
 * (email + parol + TOTP), royalti uchun katalog va o'tgan oy tinglashlarini yaratadi, so'ng HTTP'da tinglaydi.
 * TOTP sirlari `UI_E2E_STATE` faylga yoziladi — Playwright kod generatsiya qiladi.
 *
 *   node -r ts-node/register/transpile-only -r ./test/setup-env.ts test/global-setup.ts
 *   UI_E2E_STATE=/tmp/state.json API_PORT=4105 CORS_ORIGINS=http://localhost:3105 \
 *     node -r ts-node/register/transpile-only -r ./test/setup-env.ts test/ui-e2e-server.ts
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { authenticator } from 'otplib';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PasswordService } from '../src/auth/password.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { addMonths } from '../src/royalty/royalty-calc';
import { RoyaltyCalculationService } from '../src/royalty/royalty-calculation.service';
import { RevenueRecognitionService } from '../src/royalty/revenue-recognition.service';
import { tashkentMonth, tashkentMonthRange } from '../src/royalty/royalty-rules';
import { createApp } from '../src/app.factory';
import { flushRedis, resetDb } from './utils';

const PASSWORD = 'Zornavo-e2e-Passw0rd!';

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
  const superRole = await prisma.adminRole.upsert({
    where: { code: 'super_admin' },
    create: { code: 'super_admin', name: 'Super admin', grantsAll: true, isSystem: true },
    update: { grantsAll: true },
  });
  const admins: Record<
    string,
    { email: string; password: string; secret: string; userId: string }
  > = {};
  for (const [key, name] of [
    ['a', 'Aziza Karimova'],
    ['b', 'Bobur Aliyev'],
  ] as const) {
    const email = `${key}@e2e.zornavo.test`;
    const user = await prisma.user.create({
      data: {
        displayName: name,
        email,
        mfaEnabled: true,
        roles: { create: [{ role: 'listener' }, { role: 'staff' }] },
        emailVerifiedAt: new Date(),
        identities: {
          create: {
            provider: 'email',
            providerUserId: email,
            email,
            verifiedAt: new Date(),
            passwordHash: await passwords.hash(PASSWORD),
            passwordUpdatedAt: new Date(),
          },
        },
      },
    });
    await prisma.adminRoleAssignment.create({
      data: { userId: user.id, adminRoleId: superRole.id },
    });
    const secret = authenticator.generateSecret(20);
    const factor = await prisma.mfaFactor.create({
      data: { userId: user.id, type: 'totp', label: 'Authenticator', verifiedAt: new Date() },
    });
    await prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: enc.encrypt(secret, factor.id) },
    });
    admins[key] = { email, password: PASSWORD, secret, userId: user.id };
  }

  // Royalti: o'tgan oy — 2 artist, 1 leybl, tinglashlar.
  const month = addMonths(tashkentMonth(new Date()), -1);
  const range = tashkentMonthRange(month);
  const at = (day: number) => new Date(range.start.getTime() + (day * 24 + 12) * 3600_000);
  const a1 = await prisma.artist.create({ data: { slug: 'shahzoda-e2e', name: 'Shahzoda' } });
  const a2 = await prisma.artist.create({ data: { slug: 'rayhon-e2e', name: 'Rayhon' } });
  const l1 = await prisma.label.create({ data: { slug: 'tarona-e2e', name: 'Tarona Records' } });
  const t1 = await prisma.track.create({
    data: {
      slug: 'soginch-e2e',
      title: 'Sog‘inch',
      durationMs: 180_000,
      status: 'published',
      rightsHolderType: 'artist',
      ownerArtistId: a1.id,
    },
  });
  const t2 = await prisma.track.create({
    data: {
      slug: 'yuragim-e2e',
      title: 'Yuragim',
      durationMs: 200_000,
      status: 'published',
      rightsHolderType: 'label',
      ownerLabelId: l1.id,
    },
  });
  const t3 = await prisma.track.create({
    data: {
      slug: 'bahor-e2e',
      title: 'Bahor',
      durationMs: 190_000,
      status: 'published',
      rightsHolderType: 'artist',
      ownerArtistId: a2.id,
    },
  });
  const play = (trackId: string, holderType: 'artist' | 'label', holderId: string, day: number) =>
    prisma.$executeRaw`INSERT INTO play_events (occurred_at, client_event_id, user_id, track_id, rights_holder_type, rights_holder_id, duration_listened_ms, track_duration_ms, counted, received_at)
      VALUES (${at(day)}, ${randomUUID()}::uuid, ${randomUUID()}::uuid, ${trackId}::uuid, ${holderType}::"RightsHolderType", ${holderId}::uuid, 90000, 180000, true, ${at(day)})`;
  for (let d = 1; d <= 9; d++) await play(t1.id, 'artist', a1.id, d);
  for (let d = 1; d <= 5; d++) await play(t2.id, 'label', l1.id, d);
  for (let d = 1; d <= 3; d++) await play(t3.id, 'artist', a2.id, d);
  // Davr va kirim (UI'da "Davr ochish" idempotent — shu davr tanlanadi).
  const period = await app.get(RoyaltyCalculationService).ensurePeriod(month.slice(0, 7));
  await app
    .get(RevenueRecognitionService)
    .addManualInput(
      period.id,
      {
        source: 'ads',
        description: 'Reklama tushumi (e2e)',
        grossMinor: 50_000_000n,
        feesMinor: 0n,
        taxesMinor: 0n,
        originalCurrency: 'UZS',
        originalAmountMinor: null,
        fxRate: '1',
      },
      admins.a!.userId,
    );

  const port = Number(process.env.API_PORT ?? 4105);
  await app.listen({ port, host: '127.0.0.1' });
  if (process.env.UI_E2E_STATE)
    writeFileSync(
      process.env.UI_E2E_STATE,
      JSON.stringify({ admins, month: month.slice(0, 7) }, null, 2),
    );
  // eslint-disable-next-line no-console
  console.log(`ui-e2e api ready on :${port}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
