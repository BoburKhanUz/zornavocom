import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * scripts/migrate.sh xavfsizlik tekshiruvi: migratsiya hech qachon PgBouncer transaction pool orqali o'tmaydi.
 * Skript vaqtinchalik papkaga soxta `prisma` bilan nusxalanadi (haqiqiy baza kerak emas).
 */
describe('scripts/migrate.sh — transaction pool himoyasi', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'migrate-sh-'));
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'node_modules/.bin'), { recursive: true });
    copyFileSync(resolve(__dirname, '../../scripts/migrate.sh'), join(dir, 'scripts/migrate.sh'));
    const fake = join(dir, 'node_modules/.bin/prisma');
    writeFileSync(fake, '#!/bin/sh\necho "prisma $1 $DATABASE_URL"\n');
    chmodSync(fake, 0o755);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function run(env: Record<string, string>): { code: number; out: string } {
    try {
      const out = execFileSync('sh', [join(dir, 'scripts/migrate.sh')], {
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LEGAL_SEED: '0', ...env },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { code: 0, out };
    } catch (e) {
      const err = e as { status: number; stderr: string; stdout: string };
      return { code: err.status, out: `${err.stdout}${err.stderr}` };
    }
  }

  it('prod session pool (zornavo_migrate) orqali ruxsat beradi', () => {
    const url =
      'postgresql://zornavo_migrator:pw@pgbouncer:6432/zornavo_migrate?schema=public&sslmode=prefer';
    const r = run({ NODE_ENV: 'production', MIGRATE_DATABASE_URL: url });
    expect(r.code).toBe(0);
    expect(r.out).toContain(`prisma migrate ${url}`);
  });

  it("to'g'ridan-to'g'ri PostgreSQL (5432) ga ruxsat beradi", () => {
    expect(
      run({ MIGRATE_DATABASE_URL: 'postgresql://m:pw@10.0.0.5:5432/zornavo?schema=public' }).code,
    ).toBe(0);
    expect(run({ DATABASE_URL: 'postgresql://zornavo:zornavo@localhost/zornavo' }).code).toBe(0);
  });

  it.each([
    [
      'ilova transaction pool (pgbouncer=true siz)',
      'postgresql://zornavo_app:pw@pgbouncer:6432/zornavo?schema=public&connection_limit=10',
    ],
    [
      'PgBouncer porti boshqa host bilan',
      'postgresql://zornavo_app:pw@10.0.0.7:6432/zornavo?schema=public',
    ],
    ['pgbouncer host nomi, boshqa port', 'postgresql://zornavo_app:pw@PgBouncer:7000/zornavo'],
    ['eski pgbouncer=true', 'postgresql://zornavo_app:pw@db:5432/zornavo?pgbouncer=true'],
  ])('rad etadi: %s', (_name, url) => {
    const r = run({ MIGRATE_DATABASE_URL: url });
    expect(r.code).toBe(1);
    expect(r.out).not.toContain('prisma migrate');
  });

  it('PGBOUNCER_HOST (split DB server IP) ni ham PgBouncer deb taniydi', () => {
    const r = run({
      PGBOUNCER_HOST: '10.1.2.3',
      PGBOUNCER_PORT: '6000',
      MIGRATE_DATABASE_URL: 'postgresql://a:b@10.1.2.3:5432/zornavo',
    });
    expect(r.code).toBe(1);
    expect(
      run({
        PGBOUNCER_HOST: '10.1.2.3',
        MIGRATE_DATABASE_URL: 'postgresql://a:b@10.1.2.3:6432/zornavo_migrate',
      }).code,
    ).toBe(0);
  });

  it("production'da DATABASE_URL ga qaytmaydi (MIGRATE_DATABASE_URL majburiy)", () => {
    const r = run({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://a:b@postgres:5432/zornavo',
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain('MIGRATE_DATABASE_URL majburiy');
  });
});
