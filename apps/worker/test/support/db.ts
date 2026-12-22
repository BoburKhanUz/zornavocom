import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Worker integratsiya testlari uchun alohida baza (`<TEST_DATABASE_URL bazasi>_worker`): API e2e testlari
 * bir vaqtda (turbo) o'z bazasini tozalaydi — umumiy bazada natijalar buziladi. Yo'q bo'lsa yaratiladi va
 * migratsiyalar qo'llanadi.
 */
export async function ensureWorkerTestDb(baseUrl: string): Promise<string> {
  const url = new URL(baseUrl);
  const dbName = `${url.pathname.slice(1)}_worker`.replace(/[^a-zA-Z0-9_]/g, '');
  url.pathname = `/${dbName}`;
  const admin = new URL(baseUrl);
  admin.pathname = '/postgres';
  const client = new PrismaClient({ datasources: { db: { url: admin.toString() } } });
  try {
    const rows = await client.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM pg_database WHERE datname = $1`, dbName);
    if (!rows[0]?.n) await client.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
  } finally {
    await client.$disconnect();
  }
  const prismaBin = join(__dirname, '..', '..', 'node_modules', '.bin', 'prisma');
  execFileSync(prismaBin, ['migrate', 'deploy', '--schema', join(__dirname, '..', '..', '..', 'api', 'prisma', 'schema.prisma')], {
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: 'pipe',
  });
  return url.toString();
}
