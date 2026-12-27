import { randomBytes } from 'node:crypto';
import { envSchema } from '../config/env.schema';

const rnd = () => randomBytes(32).toString('hex');
const prodEnv = (over: Record<string, string | undefined> = {}) => ({
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:pw@pgbouncer:6432/zornavo?pgbouncer=true',
  REDIS_URL: 'redis://:pw@redis:6379',
  JWT_ACCESS_SECRET: rnd(),
  JWT_REFRESH_SECRET: rnd(),
  OTP_SECRET: rnd(),
  CDN_SIGNING_SECRET: rnd(),
  FIELD_ENCRYPTION_KEYS: `1:${randomBytes(32).toString('base64')}`,
  COOKIE_SECURE: 'true',
  SMS_PROVIDERS: 'eskiz',
  METRICS_TOKEN: rnd(),
  TRUST_PROXY: 'true',
  TRUSTED_PROXY_CIDRS: '172.18.0.0/16',
  MAIL_TRANSPORT: 'queue',
  ...over,
});
const issuesOf = (env: Record<string, string | undefined>) => {
  const r = envSchema.safeParse(env);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('env: OnlineGroup', () => {
  it('standart qiymatlar', () => {
    const r = envSchema.parse({ ...prodEnv(), NODE_ENV: 'development' });
    expect(r.ONLINEGROUP_BASE_URL).toBe('https://sms.onlinegroup.uz');
    expect(r.ONLINEGROUP_WEBHOOK_IPS).toEqual([]);
  });

  it("productionda onlinegroup tartibda bo'lmasa kalit talab qilinmaydi", () => {
    expect(issuesOf(prodEnv())).toEqual([]);
  });

  it("productionda kalitlar bo'sh bo'lsa boot to'xtamaydi (Integratsiyalar sahifasidan kiritiladi), berilsa formati tekshiriladi", () => {
    expect(issuesOf(prodEnv({ SMS_PROVIDERS: 'eskiz,onlinegroup' }))).toEqual([]);
    expect(
      issuesOf(
        prodEnv({
          SMS_PROVIDERS: 'onlinegroup',
          ONLINEGROUP_API_KEY: 'tok_123',
          ONLINEGROUP_WEBHOOK_SECRET: rnd(),
        }),
      ),
    ).toContain('ONLINEGROUP_API_KEY');
    expect(
      issuesOf(
        prodEnv({
          SMS_PROVIDERS: 'onlinegroup',
          ONLINEGROUP_API_KEY: `sk_${rnd()}`,
          ONLINEGROUP_WEBHOOK_SECRET: 'change-me-webhook-secret',
        }),
      ),
    ).toContain('ONLINEGROUP_WEBHOOK_SECRET');
    expect(
      issuesOf(
        prodEnv({
          SMS_PROVIDERS: 'onlinegroup',
          ONLINEGROUP_API_KEY: `sk_${rnd()}`,
          ONLINEGROUP_WEBHOOK_SECRET: rnd(),
          ONLINEGROUP_WEBHOOK_IPS: '1.2.3.4,5.6.7.8',
        }),
      ),
    ).toEqual([]);
  });
});
