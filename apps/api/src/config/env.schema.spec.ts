import { randomBytes } from 'node:crypto';
import { envSchema } from './env.schema';

const rnd = () => randomBytes(32).toString('hex');

/** Productionga yaroqli minimal muhit. */
function prodEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://app:pw@pgbouncer:6432/zornavo?pgbouncer=true',
    REDIS_URL: 'redis://:pw@redis:6379',
    JWT_ACCESS_SECRET: rnd(),
    JWT_REFRESH_SECRET: rnd(),
    OTP_SECRET: rnd(),
    CDN_SIGNING_SECRET: rnd(),
    FIELD_ENCRYPTION_KEYS: `1:${randomBytes(32).toString('base64')}`,
    COOKIE_SECURE: 'true',
    MAIL_TRANSPORT: 'queue',
    SMS_PROVIDERS: 'eskiz',
    METRICS_TOKEN: rnd(),
    TRUST_PROXY: 'true',
    TRUSTED_PROXY_CIDRS: '172.18.0.0/16',
    ...overrides,
  };
}

const issuesOf = (env: Record<string, string | undefined>) => {
  const r = envSchema.safeParse(env);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('envSchema (production)', () => {
  it("yaroqli production muhiti o'tadi; Swagger standart o'chiq", () => {
    const r = envSchema.safeParse(prodEnv());
    expect(r.success).toBe(true);
    expect(r.success && r.data.SWAGGER_ENABLED).toBe(false);
  });

  it('L3: productionda Swagger faqat SWAGGER_ALLOW_IN_PROD=true bilan', () => {
    expect(issuesOf(prodEnv({ SWAGGER_ENABLED: 'true' }))).toContain('SWAGGER_ENABLED');
    expect(issuesOf(prodEnv({ SWAGGER_ENABLED: 'true', SWAGGER_ALLOW_IN_PROD: 'true' }))).toEqual(
      [],
    );
  });

  it('serverda (APP_ENV=production) localhost manzillar rad etiladi', () => {
    expect(issuesOf(prodEnv({ APP_ENV: 'production' }))).toEqual(
      expect.arrayContaining([
        'API_PUBLIC_URL',
        'WEB_PUBLIC_URL',
        'STUDIO_LABEL_URL',
        'CDN_PUBLIC_URL',
      ]),
    );
  });

  it('L3: productionda METRICS_TOKEN majburiy (≥ 32)', () => {
    expect(issuesOf(prodEnv({ METRICS_TOKEN: '' }))).toContain('METRICS_TOKEN');
    expect(issuesOf(prodEnv({ METRICS_TOKEN: 'short' }))).toContain('METRICS_TOKEN');
    expect(issuesOf(prodEnv({ METRICS_TOKEN: '', METRICS_ENABLED: 'false' }))).toEqual([]);
  });

  it('productionda console mailer taqiqlangan (havolalar logga yozilmasin)', () => {
    expect(issuesOf(prodEnv({ MAIL_TRANSPORT: 'console' }))).toContain('MAIL_TRANSPORT');
    expect(issuesOf(prodEnv({ MAIL_TRANSPORT: undefined }))).toContain('MAIL_TRANSPORT');
  });

  it('L4: .env.example / dev qiymatlari rad etiladi', () => {
    expect(
      issuesOf(
        prodEnv({ FIELD_ENCRYPTION_KEYS: '1:ZGV2LW9ubHktZmllbGQta2V5LWNoYW5nZS1tZS0zMmI=' }),
      ),
    ).toContain('FIELD_ENCRYPTION_KEYS');
    expect(
      issuesOf(prodEnv({ OTP_SECRET: 'change-me-otp-secret-min-16-xxxxxxxxxxxxxxxx' })),
    ).toContain('OTP_SECRET');
    expect(
      issuesOf(prodEnv({ JWT_ACCESS_SECRET: 'test-access-secret-0123456789abcdef' })),
    ).toContain('JWT_ACCESS_SECRET');
    expect(issuesOf(prodEnv({ MEILI_MASTER_KEY: 'dev-master-key-change-me' }))).toContain(
      'MEILI_MASTER_KEY',
    );
    expect(issuesOf(prodEnv({ S3_SECRET_ACCESS_KEY: 'zornavo-dev-secret' }))).toContain(
      'S3_SECRET_ACCESS_KEY',
    );
    expect(issuesOf(prodEnv({ S3_ACCESS_KEY_ID: 'minioadmin' }))).toContain('S3_ACCESS_KEY_ID');
    const same = rnd();
    expect(issuesOf(prodEnv({ JWT_ACCESS_SECRET: same, JWT_REFRESH_SECRET: same }))).toContain(
      'JWT_ACCESS_SECRET',
    );
  });

  it("L8: TRUST_PROXY=true productionda TRUSTED_PROXY_CIDRS talab qiladi; noto'g'ri CIDR rad", () => {
    expect(issuesOf(prodEnv({ TRUSTED_PROXY_CIDRS: '' }))).toContain('TRUSTED_PROXY_CIDRS');
    expect(issuesOf(prodEnv({ TRUSTED_PROXY_CIDRS: '10.0.0.0/99' }))).toContain(
      'TRUSTED_PROXY_CIDRS',
    );
  });

  it("dev muhitida bu cheklovlar qo'llanmaydi", () => {
    expect(
      issuesOf({
        ...prodEnv({ METRICS_TOKEN: '', TRUSTED_PROXY_CIDRS: '' }),
        NODE_ENV: 'development',
        COOKIE_SECURE: 'false',
      }),
    ).toEqual([]);
  });
});
