import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { IntegrationConfigResolver, vaultAad, type VaultRow } from './integration-config.core';

const k1 = Buffer.alloc(32, 7).toString('base64');
const crypto = new FieldEncryptionService({
  get: (k: string) => (k === 'FIELD_ENCRYPTION_KEYS' ? `1:${k1}` : 1),
} as never);

function setup(env: Record<string, string> = {}) {
  let rows: VaultRow[] = [];
  let loads = 0;
  let now = 1_000;
  const resolver = new IntegrationConfigResolver({
    env,
    ttlMs: 30_000,
    now: () => now,
    loadRows: async (integration) => {
      loads++;
      return rows.filter((r) => !integration || r.integration === integration);
    },
    decrypt: (p, aad) => crypto.decrypt(p, aad),
  });
  const put = (integration: string, field: string, value: string) => {
    rows = rows.filter((r) => !(r.integration === integration && r.field === field));
    rows.push({
      integration,
      field,
      valueEnc: crypto.encrypt(value, vaultAad(integration, field)),
    });
  };
  return {
    resolver,
    put,
    setRows: (r: VaultRow[]) => (rows = r),
    loads: () => loads,
    advance: (ms: number) => (now += ms),
  };
}

describe('IntegrationConfigResolver', () => {
  it("shifrlash round-trip: seyfdagi qiymat deshifrlanib qaytadi, shifrmatnda ochiq matn yo'q", async () => {
    const t = setup();
    t.put('sms.eskiz', 'password', 'super-secret-pass');
    t.put('sms.eskiz', 'email', 'ops@zornavo.com');
    const cfg = await t.resolver.get('sms.eskiz');
    expect(cfg.password).toBe('super-secret-pass');
    expect(cfg.email).toBe('ops@zornavo.com');
    const enc = crypto.encrypt('super-secret-pass', vaultAad('sms.eskiz', 'password'));
    expect(enc).not.toContain('super-secret-pass');
  });

  it('ustuvorlik: DB > env > default', async () => {
    const t = setup({ ESKIZ_EMAIL: 'env@zornavo.com', ESKIZ_PASSWORD: 'env-pass' });
    let cfg = await t.resolver.get('sms.eskiz');
    expect(cfg).toMatchObject({
      email: 'env@zornavo.com',
      password: 'env-pass',
      from: '4546',
      apiUrl: 'https://notify.eskiz.uz/api',
    });
    t.put('sms.eskiz', 'password', 'db-pass');
    t.resolver.invalidate('sms.eskiz');
    cfg = await t.resolver.get('sms.eskiz');
    expect(cfg.password).toBe('db-pass');
    expect(cfg.email).toBe('env@zornavo.com');
  });

  it("env aliaslari: birinchi bo'sh bo'lmagani olinadi", async () => {
    const t = setup({ ONLINEGROUP_API_KEY: '', ONLINEGROUP_TOKEN: 'legacy-token' });
    expect((await t.resolver.get('sms.onlinegroup')).apiKey).toBe('legacy-token');
  });

  it("kesh TTL ichida DB'ga qayta murojaat qilmaydi; invalidate darhol yangilaydi", async () => {
    const t = setup();
    t.put('messaging.telegram', 'botToken', 'token-1');
    expect((await t.resolver.get('messaging.telegram')).botToken).toBe('token-1');
    expect((await t.resolver.get('messaging.telegram')).botToken).toBe('token-1');
    expect(t.loads()).toBe(1);
    t.put('messaging.telegram', 'botToken', 'token-2');
    expect((await t.resolver.get('messaging.telegram')).botToken).toBe('token-1'); // hali kesh
    t.resolver.invalidate('messaging.telegram');
    expect((await t.resolver.get('messaging.telegram')).botToken).toBe('token-2');
    t.put('messaging.telegram', 'botToken', 'token-3');
    t.advance(31_000); // TTL o'tdi
    expect((await t.resolver.get('messaging.telegram')).botToken).toBe('token-3');
  });

  it("invalidatsiya paytidagi eski yuklash keshni qayta to'ldirmaydi", async () => {
    const t = setup();
    t.put('push.expo', 'accessToken', 'old-token-xxxxxxxx');
    const p = t.resolver.get('push.expo');
    t.resolver.invalidate('push.expo'); // yuklash davomida o'zgarish
    t.put('push.expo', 'accessToken', 'new-token-xxxxxxxx');
    await p;
    expect((await t.resolver.get('push.expo')).accessToken).toBe('new-token-xxxxxxxx');
  });

  it("AAD: boshqa maydonga ko'chirilgan shifrmatn ochilmaydi va env zaxirasiga tushadi", async () => {
    const t = setup({ SMTP_PASSWORD: 'env-smtp' });
    t.setRows([
      {
        integration: 'email.smtp',
        field: 'password',
        valueEnc: crypto.encrypt('stolen', vaultAad('sms.eskiz', 'password')),
      },
    ]);
    const errors: unknown[] = [];
    const r = new IntegrationConfigResolver({
      env: { SMTP_PASSWORD: 'env-smtp' },
      loadRows: async () => [
        {
          integration: 'email.smtp',
          field: 'password',
          valueEnc: crypto.encrypt('stolen', vaultAad('sms.eskiz', 'password')),
        },
      ],
      decrypt: (p, aad) => crypto.decrypt(p, aad),
      onError: (e) => errors.push(e),
    });
    expect((await r.get('email.smtp')).password).toBe('env-smtp');
    expect(errors).toHaveLength(1);
  });

  it("readOnly (infra) integratsiyalar seyfdan o'qilmaydi — faqat env", async () => {
    const t = setup({ DATABASE_URL: 'postgresql://env' });
    t.put('infra.database', 'databaseUrl', 'postgresql://evil');
    expect((await t.resolver.get('infra.database')).databaseUrl).toBe('postgresql://env');
  });

  it("peek: yuklanmagan bo'lsa env/default, warmUp'dan keyin seyf qiymati", async () => {
    const t = setup({ TELEGRAM_BOT_TOKEN: 'env-bot' });
    t.put('messaging.telegram', 'botToken', 'db-bot');
    expect(t.resolver.peek('messaging.telegram').botToken).toBe('env-bot');
    await t.resolver.warmUp();
    expect(t.resolver.peek('messaging.telegram').botToken).toBe('db-bot');
  });
});
