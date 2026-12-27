import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import './setup-env';

/** Test bazasini yaratadi (bo'lmasa) va migratsiyalarni qo'llaydi. */
export default async function globalSetup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL!);
  const dbName = url.pathname.slice(1);
  const adminUrl = new URL(url.toString());
  adminUrl.pathname = '/postgres';
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
  const exists = await admin.$queryRawUnsafe<{ count: bigint }[]>(
    `SELECT count(*) FROM pg_database WHERE datname = $1`,
    dbName,
  );
  if (Number(exists[0].count) === 0)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`);
  await admin.$disconnect();
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: process.env,
    cwd: __dirname + '/..',
  });
}

if (require.main === module) {
  globalSetup().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
