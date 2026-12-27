/**
 * Integratsiyalar seyfi: eski maydon nomlaridagi qatorlar (payments.uzum: terminalId/apiKey/webhookSecret;
 * payments.card: provider=stripe/publishableKey/secretKey/webhookSecret) ko'chiriladi yoki belgilanadi (W21).
 * Idempotent, yangi qiymat ustidan yozilmaydi, hisobot/audit'da qiymatlar yo'q.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { vaultAad } from '../src/integrations/integration-config.core';
import { IntegrationConfigService } from '../src/integrations/integration-config.service';
import { IntegrationLegacyMigrationService } from '../src/integrations/legacy-vault-migration';
import { PrismaService } from '../src/prisma/prisma.service';
import { bootApp, flushRedis, resetDb } from './utils';

describe("Integratsiyalar seyfi: eski qatorlarni ko'chirish", () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let crypto: FieldEncryptionService;
  let svc: IntegrationLegacyMigrationService;

  const SECRET_UZUM_HMAC = 'uzum-hmac-secret-value-0001';
  const SECRET_UZUM_API = 'uzum-api-key-should-not-leak-77';
  const SECRET_CARD = 'card-secret-key-value-xyz-9876';
  const PUBLISHABLE = 'pk_live_should_not_leak_123';

  const put = (integration: string, field: string, value: string) =>
    prisma.integrationSecret.create({
      data: { integration, field, valueEnc: crypto.encrypt(value, vaultAad(integration, field)) },
    });
  const fields = async (integration: string) =>
    (
      await prisma.integrationSecret.findMany({
        where: { integration },
        select: { field: true },
        orderBy: { field: 'asc' },
      })
    ).map((r) => r.field);

  before(async () => {
    await flushRedis();
    app = await bootApp();
    prisma = app.get(PrismaService);
    crypto = app.get(FieldEncryptionService);
    svc = app.get(IntegrationLegacyMigrationService);
    await resetDb(prisma);
    await prisma.integrationSecret.deleteMany({});
  });

  after(async () => {
    await prisma.integrationSecret.deleteMany({});
    await app.close();
  });

  it("dry-run hech narsa yozmaydi; haqiqiy ishga tushirish ko'chiradi, qayta kiritish kerak bo'lganlarni belgilaydi", async () => {
    await put('payments.uzum', 'terminalId', '123456');
    await put('payments.uzum', 'apiKey', SECRET_UZUM_API);
    await put('payments.uzum', 'webhookSecret', SECRET_UZUM_HMAC);
    await put('payments.card', 'provider', 'stripe');
    await put('payments.card', 'publishableKey', PUBLISHABLE);
    await put('payments.card', 'secretKey', SECRET_CARD);
    // Yangi maydon allaqachon bor — eski `webhookSecret` uning ustidan yozilmaydi.
    await put('payments.card', 'uniqueKey', 'new-unique-key-entered-by-admin');
    await put('payments.card', 'webhookSecret', 'old-webhook-secret');

    const dry = await svc.run({ dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(await fields('payments.uzum')).toEqual(['apiKey', 'terminalId', 'webhookSecret']);
    expect(
      dry.findings
        .filter((f) => f.reason === 'mapped')
        .map((f) => `${f.integration}.${f.field}`)
        .sort(),
    ).toEqual([
      'payments.card.secretKey',
      'payments.uzum.terminalId',
      'payments.uzum.webhookSecret',
    ]);

    const report = await svc.run();
    const by = (i: string, f: string) =>
      report.findings.find((x) => x.integration === i && x.field === f);
    expect(by('payments.uzum', 'terminalId')).toMatchObject({
      to: 'serviceId',
      reason: 'mapped',
      removed: true,
      needsReentry: false,
    });
    expect(by('payments.uzum', 'webhookSecret')).toMatchObject({
      to: 'hmacSecret',
      reason: 'mapped',
      removed: true,
    });
    expect(by('payments.uzum', 'apiKey')).toMatchObject({
      reason: 'no_equivalent',
      needsReentry: true,
      removed: false,
    });
    expect(by('payments.card', 'secretKey')).toMatchObject({ to: 'secret', reason: 'mapped' });
    expect(by('payments.card', 'publishableKey')).toMatchObject({
      reason: 'no_equivalent',
      needsReentry: true,
    });
    expect(by('payments.card', 'provider')).toMatchObject({
      reason: 'invalid_value',
      needsReentry: true,
    });
    expect(by('payments.card', 'webhookSecret')).toMatchObject({
      to: 'uniqueKey',
      reason: 'superseded',
      removed: false,
    });

    // Hisobot va audit'da qiymatlar yo'q.
    const serialized = JSON.stringify(report);
    for (const v of [SECRET_UZUM_API, SECRET_UZUM_HMAC, SECRET_CARD, PUBLISHABLE, '123456'])
      expect(serialized).not.toContain(v);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'integrations.legacy_migrate' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit).toBeTruthy();
    for (const v of [SECRET_UZUM_API, SECRET_UZUM_HMAC, SECRET_CARD])
      expect(JSON.stringify(audit)).not.toContain(v);

    // Yangi maydonlar yangi AAD bilan o'qiladi (billing shu orqali oladi); last4 faqat showLast4 sirida.
    const uzum = await app.get(IntegrationConfigService).get('payments.uzum');
    expect(uzum.serviceId).toBe('123456');
    expect(uzum.hmacSecret).toBe(SECRET_UZUM_HMAC);
    const card = await app.get(IntegrationConfigService).get('payments.card');
    expect(card.secret).toBe(SECRET_CARD);
    expect(card.uniqueKey).toBe('new-unique-key-entered-by-admin');
    expect(
      (
        await prisma.integrationSecret.findUniqueOrThrow({
          where: { integration_field: { integration: 'payments.card', field: 'secret' } },
        })
      ).last4,
    ).toBe('9876');
    expect(await fields('payments.uzum')).toEqual(['apiKey', 'hmacSecret', 'serviceId']);
  });

  it("idempotent: qayta ishga tushirish hech narsani o'zgartirmaydi; --purge eskirgan qatorlarni tozalaydi", async () => {
    const before = await prisma.integrationSecret.findMany({
      orderBy: [{ integration: 'asc' }, { field: 'asc' }],
    });
    const again = await svc.run();
    expect(again.findings.some((f) => f.reason === 'mapped')).toBe(false);
    expect(
      await prisma.integrationSecret.findMany({
        orderBy: [{ integration: 'asc' }, { field: 'asc' }],
      }),
    ).toEqual(before);

    const purged = await svc.run({ purge: true });
    expect(
      purged.findings
        .filter((f) => f.removed)
        .map((f) => `${f.integration}.${f.field}`)
        .sort(),
    ).toEqual([
      'payments.card.provider',
      'payments.card.publishableKey',
      'payments.card.webhookSecret',
      'payments.uzum.apiKey',
    ]);
    expect(await fields('payments.card')).toEqual(['secret', 'uniqueKey']);
    expect(await fields('payments.uzum')).toEqual(['hmacSecret', 'serviceId']);
    expect((await svc.run()).findings).toEqual([]);
  });
});
