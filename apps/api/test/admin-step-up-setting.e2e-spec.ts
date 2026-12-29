/** `admin_step_up_enabled`: standart holatda admin panel parol/kodni qayta so'ramaydi; akkaunt himoyasi va ruxsatlar joyida. */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SettingsService } from '../src/settings/settings.service';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Admin panel: qayta tasdiqlash sozlamasi', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let admin: Staff;

  const save = (at: string, key: string, value: unknown) =>
    http({
      method: 'PUT',
      url: `/admin/settings/${key}`,
      headers: bearer(at),
      payload: { value },
    });

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    await fx.prisma.setting.deleteMany({ where: { key: 'admin_step_up_enabled' } });
    admin = await fx.staff('+998903000911', 'settings.manage');
    await app.get(SettingsService).invalidate('admin_step_up_enabled');
    await fx.expireStepUp(admin.userId);
  });

  after(async () => {
    await app.close();
  });

  it("standart: eski sessiya bilan ham parolsiz saqlanadi, ruxsatsiz admin baribir o'tmaydi", async () => {
    expect((await save(admin.at, 'min_play_seconds', 30)).statusCode).toBe(200);
    const viewer = await fx.staff('+998903000912', 'users.read');
    expect((await save(viewer.at, 'min_play_seconds', 31)).statusCode).toBe(403);
  });

  it("akkaunt himoyasi (2FA'ni o'chirish) baribir qayta tasdiqlashni talab qiladi", async () => {
    await fx.expireStepUp(admin.userId);
    const r = await http({
      method: 'POST',
      url: '/auth/mfa/recovery-codes',
      headers: bearer(admin.at),
      payload: {},
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe('STEP_UP_REQUIRED');
  });

  it("yoqilsa darhol so'raydi; o'chirish uchun ham tasdiq kerak", async () => {
    expect((await save(admin.at, 'admin_step_up_enabled', true)).statusCode).toBe(200);
    await fx.expireStepUp(admin.userId);
    const r = await save(admin.at, 'admin_step_up_enabled', false);
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe('STEP_UP_REQUIRED');
    await fx.stepUp(admin);
    expect((await save(admin.at, 'admin_step_up_enabled', false)).statusCode).toBe(200);
  });
});
