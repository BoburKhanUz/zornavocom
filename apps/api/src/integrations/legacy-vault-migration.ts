import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { integrationDef, isIntegrationId, type IntegrationId } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { vaultAad } from './integration-config.core';
import { IntegrationConfigService } from './integration-config.service';

/**
 * Integratsiyalar seyfining ESKI maydon nomlari (W10 gacha `payments.uzum` / `payments.card` boshqa provayderlarga
 * mo'ljallangan edi). Hozirgi registr (`@zornavo/shared` contracts/integrations) ularni o'qimaydi — qiymatlar jimgina
 * e'tiborsiz qolardi. Xarita: eski maydon → yangi maydon (`null` — mos maydon yo'q, admin qayta kiritishi kerak).
 * Moslik registrdagi env taxalluslariga asoslangan (masalan `serviceId` ← `UZUM_TERMINAL_ID`, `secret` ← `CARD_SECRET_KEY`).
 */
export const LEGACY_INTEGRATION_FIELDS: Partial<
  Record<IntegrationId, Record<string, string | null>>
> = {
  'payments.uzum': { terminalId: 'serviceId', webhookSecret: 'hmacSecret', apiKey: null },
  'payments.card': { secretKey: 'secret', webhookSecret: 'uniqueKey', publishableKey: null },
};

/** Sirning oxirgi 4 belgisi faqat shundan uzun qiymatlar uchun (integration-vault.service bilan bir xil). */
const LAST4_MIN_LENGTH = 12;
/** Bir nechta API replikasi bir vaqtda ishga tushsa — faqat bittasi bajaradi. */
const ADVISORY_LOCK_KEY = 7_212_026_006;

export type LegacyReason =
  /** Eski maydon yangisiga ko'chirildi (qayta shifrlandi), eski qator o'chirildi. */
  | 'mapped'
  /** Yangi maydon allaqachon to'ldirilgan — eski qator e'tiborsiz (`--purge` bilan o'chiriladi). */
  | 'superseded'
  /** Mos yangi maydon yo'q — admin qayta kiritishi kerak. */
  | 'no_equivalent'
  /** Qiymat hozirgi variantlarga mos emas (masalan eski `provider=stripe`) — qayta kiritish kerak. */
  | 'invalid_value'
  /** Registrda yo'q maydon yoki integratsiya. */
  | 'unknown_field'
  /** Eski qiymatni deshifrlab bo'lmadi (kalit almashgan) — qayta kiritish kerak. */
  | 'undecryptable';

export interface LegacyFinding {
  integration: string;
  field: string;
  /** Ko'chirilgan bo'lsa — yangi maydon nomi. */
  to?: string;
  reason: LegacyReason;
  /** Admin panelda qayta kiritish kerakmi. */
  needsReentry: boolean;
  /** Qator o'chirildimi (ko'chirilgandan keyin yoki `purge`). */
  removed: boolean;
}

export interface LegacyMigrationOptions {
  /** Hech narsa yozilmaydi — faqat hisobot. */
  dryRun?: boolean;
  /** Ko'chirib bo'lmaydigan/eskirgan qatorlarni o'chirish (admin yangi maydonlarni kiritgandan keyin tozalash uchun). */
  purge?: boolean;
}

export interface LegacyMigrationReport {
  dryRun: boolean;
  findings: LegacyFinding[];
  /** Advisory lock band (boshqa replika bajaryapti) — hech narsa qilinmadi. */
  skipped?: boolean;
}

type Row = { integration: string; field: string; valueEnc: string };

export interface LegacyMigrationDeps {
  encrypt(plain: string, aad: string): string;
  decrypt(payload: string, aad: string): string;
}

/**
 * Yadro (tranzaksiya ichida): eski qatorlarni topadi, mos bo'lsa yangi AAD bilan qayta shifrlab ko'chiradi.
 * Idempotent: yangi maydon bor bo'lsa ustidan yozilmaydi; ko'chirilgan eski qator o'chiriladi, shuning uchun takroriy
 * ishga tushirish hech narsa qilmaydi. Qiymatlar hech qachon hisobotga/logga chiqmaydi.
 */
export async function migrateLegacyIntegrationRows(
  tx: Prisma.TransactionClient,
  deps: LegacyMigrationDeps,
  opts: LegacyMigrationOptions = {},
): Promise<LegacyFinding[]> {
  const rows: Row[] = await tx.integrationSecret.findMany({
    select: { integration: true, field: true, valueEnc: true },
  });
  const present = new Set(rows.map((r) => `${r.integration}\u0000${r.field}`));
  const has = (integration: string, field: string) => present.has(`${integration}\u0000${field}`);
  const findings: LegacyFinding[] = [];
  const toRemove: Row[] = [];

  for (const row of rows) {
    if (!isIntegrationId(row.integration)) {
      findings.push({
        integration: row.integration,
        field: row.field,
        reason: 'unknown_field',
        needsReentry: false,
        removed: false,
      });
      continue;
    }
    const def = integrationDef(row.integration);
    const current = def.fields.find((f) => f.key === row.field);
    if (current) {
      // Hozirgi maydon, lekin tanlov qiymati eskirgan (payments.card.provider: stripe/checkout/other → octo).
      if (current.options?.length) {
        let value: string | null = null;
        try {
          value = deps.decrypt(row.valueEnc, vaultAad(row.integration, row.field));
        } catch {
          findings.push({
            integration: row.integration,
            field: row.field,
            reason: 'undecryptable',
            needsReentry: true,
            removed: false,
          });
          continue;
        }
        if (value && !current.options.includes(value)) {
          findings.push({
            integration: row.integration,
            field: row.field,
            reason: 'invalid_value',
            needsReentry: true,
            removed: false,
          });
          if (opts.purge) toRemove.push(row);
        }
      }
      continue;
    }
    const map = LEGACY_INTEGRATION_FIELDS[row.integration];
    if (!map || !(row.field in map)) {
      findings.push({
        integration: row.integration,
        field: row.field,
        reason: 'unknown_field',
        needsReentry: false,
        removed: false,
      });
      if (opts.purge) toRemove.push(row);
      continue;
    }
    const target = map[row.field];
    if (target === null || target === undefined) {
      findings.push({
        integration: row.integration,
        field: row.field,
        reason: 'no_equivalent',
        needsReentry: true,
        removed: false,
      });
      if (opts.purge) toRemove.push(row);
      continue;
    }
    if (has(row.integration, target)) {
      findings.push({
        integration: row.integration,
        field: row.field,
        to: target,
        reason: 'superseded',
        needsReentry: false,
        removed: false,
      });
      if (opts.purge) toRemove.push(row);
      continue;
    }
    let plain: string;
    try {
      plain = deps.decrypt(row.valueEnc, vaultAad(row.integration, row.field));
    } catch {
      findings.push({
        integration: row.integration,
        field: row.field,
        to: target,
        reason: 'undecryptable',
        needsReentry: true,
        removed: false,
      });
      continue;
    }
    const f = def.fields.find((x) => x.key === target)!;
    if (!opts.dryRun) {
      const last4 =
        f.kind === 'secret' && f.showLast4 && plain.length >= LAST4_MIN_LENGTH
          ? plain.slice(-4)
          : null;
      await tx.integrationSecret.create({
        data: {
          integration: row.integration,
          field: target,
          valueEnc: deps.encrypt(plain, vaultAad(row.integration, target)),
          last4,
        },
      });
      await tx.integrationSecret.delete({
        where: { integration_field: { integration: row.integration, field: row.field } },
      });
    }
    present.add(`${row.integration}\u0000${target}`);
    findings.push({
      integration: row.integration,
      field: row.field,
      to: target,
      reason: 'mapped',
      needsReentry: false,
      removed: !opts.dryRun,
    });
  }

  if (opts.purge && !opts.dryRun) {
    for (const row of toRemove) {
      await tx.integrationSecret.delete({
        where: { integration_field: { integration: row.integration, field: row.field } },
      });
      const fi = findings.find((x) => x.integration === row.integration && x.field === row.field);
      if (fi) fi.removed = true;
    }
  }
  return findings;
}

/**
 * Ishga tushishda (API, `IntegrationsModule`) bir marta: eski seyf qatorlarini ko'chiradi/belgilaydi va qaysilarini
 * admin qayta kiritishi kerakligini logga yozadi (faqat integratsiya va maydon NOMLARI). CLI: `integrations-cli legacy-migrate
 * [--dry-run] [--purge]`. `INTEGRATIONS_LEGACY_MIGRATION=off` — ishga tushishdagi bajarilish o'chiriladi (CLI shunday qiladi).
 */
@Injectable()
export class IntegrationLegacyMigrationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(IntegrationLegacyMigrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    private readonly audit: AuditService,
    private readonly config: IntegrationConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.INTEGRATIONS_LEGACY_MIGRATION === 'off') return;
    try {
      await this.run();
    } catch (err) {
      // Ishga tushishni to'xtatmaydi: eski qatorlar baribir e'tiborsiz qoladi, keyingi deployda qayta urinadi.
      this.logger.error(
        { err: (err as Error)?.name },
        "Integratsiyalar seyfi: eski qatorlarni ko'chirib bo'lmadi",
      );
    }
  }

  async run(opts: LegacyMigrationOptions = {}): Promise<LegacyMigrationReport> {
    const dryRun = Boolean(opts.dryRun);
    const result = await this.prisma.$transaction(async (tx) => {
      const [{ locked }] = await tx.$queryRaw<
        { locked: boolean }[]
      >`SELECT pg_try_advisory_xact_lock(${ADVISORY_LOCK_KEY}::bigint) AS locked`;
      if (!locked) return null;
      return migrateLegacyIntegrationRows(
        tx,
        {
          encrypt: (p, a) => this.crypto.encrypt(p, a),
          decrypt: (p, a) => this.crypto.decrypt(p, a),
        },
        opts,
      );
    });
    if (result === null) return { dryRun, findings: [], skipped: true };
    for (const f of result) {
      const ctx = {
        integration: f.integration,
        field: f.field,
        to: f.to,
        reason: f.reason,
        removed: f.removed,
        dryRun,
      };
      if (f.needsReentry)
        this.logger.warn(
          ctx,
          'Integratsiyalar seyfi: eski qator — admin panelda qayta kiritish kerak',
        );
      else if (f.reason === 'mapped')
        this.logger.log(ctx, "Integratsiyalar seyfi: eski maydon yangisiga ko'chirildi");
      else
        this.logger.warn(
          ctx,
          "Integratsiyalar seyfi: e'tiborsiz qolgan eski qator (purge bilan o'chiriladi)",
        );
    }
    const changed = result.filter((f) => f.removed);
    if (!dryRun && changed.length) {
      for (const id of new Set(changed.map((f) => f.integration)))
        if (isIntegrationId(id)) await this.config.invalidate(id);
      await this.audit.log({
        actorUserId: null,
        action: 'integrations.legacy_migrate',
        entityType: 'integration',
        entityId: null,
        meta: {
          changes: changed.map((f) => ({
            integration: f.integration,
            field: f.field,
            to: f.to ?? null,
            reason: f.reason,
          })),
        },
      });
    }
    return { dryRun, findings: result };
  }
}
