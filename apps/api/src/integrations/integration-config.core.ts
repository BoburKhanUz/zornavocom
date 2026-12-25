import {
  integrationDef,
  INTEGRATION_IDS,
  type IntegrationConfig,
  type IntegrationDef,
  type IntegrationFieldDef,
  type IntegrationId,
  type IntegrationSource,
} from '@zornavo/shared';

/**
 * Framework'ga bog'liq bo'lmagan integratsiya konfiguratsiyasi resolveri (API ham, worker ham ishlatadi).
 * Ustuvorlik har bir maydon uchun: seyf (DB, deshifrlangan) > muhit o'zgaruvchisi > registry `default`.
 * Natija xotirada qisqa TTL bilan keshlanadi; o'zgarishda `invalidate()` (Redis pub/sub orqali barcha instansiyalarda).
 */

export interface VaultRow {
  integration: string;
  field: string;
  valueEnc: string;
}

export interface ResolverDeps {
  /** Seyf qatorlari (bitta integratsiya yoki `undefined` — hammasi). */
  loadRows(integration?: IntegrationId): Promise<VaultRow[]>;
  decrypt(payload: string, aad: string): string;
  env: Readonly<Record<string, string | undefined>>;
  ttlMs?: number;
  now?: () => number;
  onError?: (err: unknown, ctx: { integration: string; field?: string }) => void;
}

export interface ResolvedField {
  value: string | undefined;
  source: IntegrationSource;
}

/** Shifrlash AAD'si: qiymatni boshqa integratsiya/maydonga ko'chirib bo'lmaydi. */
export const vaultAad = (integration: string, field: string) =>
  `integration:${integration}:${field}`;

/** Env zaxirasi: birinchi bo'sh bo'lmagan o'zgaruvchi (vergulli ro'yxatlar — masalan GOOGLE_CLIENT_IDS — qo'llanmaydi). */
export function envValue(
  f: IntegrationFieldDef,
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  for (const name of f.env ?? []) {
    const v = env[name];
    if (typeof v === 'string' && v.trim() !== '') return v;
  }
  return undefined;
}

export function resolveField(
  f: IntegrationFieldDef,
  dbValue: string | undefined,
  env: Readonly<Record<string, string | undefined>>,
): ResolvedField {
  if (dbValue !== undefined) return { value: dbValue, source: 'db' };
  const e = envValue(f, env);
  if (e !== undefined) return { value: e, source: 'env' };
  if (f.default !== undefined) return { value: f.default, source: 'default' };
  return { value: undefined, source: 'none' };
}

/** Barcha majburiy maydonlar bormi. */
export function isComplete(
  def: IntegrationDef,
  cfg: Readonly<Record<string, string | undefined>>,
): boolean {
  return def.fields.every((f) => !f.required || (cfg[f.key] !== undefined && cfg[f.key] !== ''));
}

export class IntegrationConfigResolver {
  private readonly cache = new Map<
    IntegrationId,
    { value: Record<string, string | undefined>; expiresAt: number }
  >();
  private readonly inflight = new Map<IntegrationId, Promise<Record<string, string | undefined>>>();
  private readonly ttlMs: number;
  private readonly now: () => number;
  /** Invalidatsiya avlodi: eskirgan yuklash natijasi keshni qayta to'ldirmasin. */
  private generation = 0;

  constructor(private readonly deps: ResolverDeps) {
    this.ttlMs = deps.ttlMs ?? 30_000;
    this.now = deps.now ?? Date.now;
  }

  /** Deshifrlangan konfiguratsiya (DB > env > default). Readonly (infra) integratsiyalar faqat env'dan. */
  async get<I extends IntegrationId>(id: I): Promise<IntegrationConfig<I>> {
    const hit = this.cache.get(id);
    if (hit && hit.expiresAt > this.now()) return hit.value as IntegrationConfig<I>;
    let p = this.inflight.get(id);
    if (!p) {
      const gen = this.generation;
      p = this.load(id).then((value) => {
        if (gen === this.generation)
          this.cache.set(id, { value, expiresAt: this.now() + this.ttlMs });
        return value;
      });
      this.inflight.set(id, p);
      void p.finally(() => this.inflight.delete(id)).catch(() => undefined);
    }
    return (await p) as IntegrationConfig<I>;
  }

  /**
   * Sinxron o'qish (masalan `isConfigured()` kabi sinxron metodlar uchun): keshdagi qiymat, bo'lmasa faqat env/default.
   * Muddati o'tgan bo'lsa fonda yangilanadi. Iloji bo'lsa `get()` ishlating.
   */
  peek<I extends IntegrationId>(id: I): IntegrationConfig<I> {
    const hit = this.cache.get(id);
    if (!hit || hit.expiresAt <= this.now()) void this.get(id).catch(() => undefined);
    if (hit) return hit.value as IntegrationConfig<I>;
    const def = integrationDef(id);
    return Object.fromEntries(
      def.fields.map((f) => [f.key, resolveField(f, undefined, this.deps.env).value]),
    ) as IntegrationConfig<I>;
  }

  /** Hamma integratsiyalarni bitta so'rov bilan oldindan yuklash (ishga tushishda). */
  async warmUp(): Promise<void> {
    const rows = await this.deps.loadRows();
    const gen = this.generation;
    for (const id of INTEGRATION_IDS) {
      const value = this.build(
        id,
        rows.filter((r) => r.integration === id),
      );
      if (gen === this.generation)
        this.cache.set(id, { value, expiresAt: this.now() + this.ttlMs });
    }
  }

  invalidate(id: IntegrationId | '*'): void {
    this.generation++;
    if (id === '*') this.cache.clear();
    else this.cache.delete(id);
  }

  private async load(id: IntegrationId): Promise<Record<string, string | undefined>> {
    const def = integrationDef(id);
    const rows = def.readOnly ? [] : await this.deps.loadRows(id);
    return this.build(id, rows);
  }

  private build(id: IntegrationId, rows: VaultRow[]): Record<string, string | undefined> {
    const def = integrationDef(id);
    const out: Record<string, string | undefined> = {};
    for (const f of def.fields) {
      const row = def.readOnly ? undefined : rows.find((r) => r.field === f.key);
      let dbValue: string | undefined;
      if (row) {
        try {
          dbValue = this.deps.decrypt(row.valueEnc, vaultAad(id, f.key));
        } catch (err) {
          // Deshifrlanmadi (kalit yo'q/buzilgan) — env zaxirasiga tushamiz, xato logga (qiymatsiz).
          this.deps.onError?.(err, { integration: id, field: f.key });
        }
      }
      out[f.key] = resolveField(f, dbValue, this.deps.env).value;
    }
    return out;
  }
}
