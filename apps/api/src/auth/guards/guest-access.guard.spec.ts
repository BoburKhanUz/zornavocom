import { Controller, Get, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GuestAllowed, Public } from '../../common/decorators/auth.decorators';
import { AppException } from '../../common/errors/app-exception';
import type { SettingsService } from '../../settings/settings.service';
import { GuestAccessGuard, guestScopeOfRequest } from './guest-access.guard';

@Controller()
class Sample {
  @Public()
  @Get('catalog')
  catalog() {}

  @Public()
  @GuestAllowed()
  @Get('open')
  open() {}

  @Get('private')
  priv() {}
}

@Public()
@GuestAllowed()
@Controller('auth')
class AuthLike {
  @Get('x')
  x() {}
}

function ctx(
  handler: (...a: never[]) => unknown,
  cls: object,
  req: { headers: Record<string, string>; user?: unknown },
): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function guard(values: { guest_access_web: boolean; guest_access_mobile: boolean }) {
  const settings = {
    get: jest.fn(async (k: keyof typeof values) => values[k]),
  } as unknown as SettingsService;
  return { g: new GuestAccessGuard(new Reflector(), settings), settings };
}

async function code(p: Promise<boolean>): Promise<string | boolean> {
  try {
    return await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AppException);
    const r = (e as AppException).getResponse() as { code: string; statusCode: number };
    expect(r.statusCode).toBe(401);
    return r.code;
  }
}

describe('guestScopeOfRequest', () => {
  it.each([
    [{}, 'web'],
    [{ 'x-client-platform': 'web' }, 'web'],
    [{ 'x-client-platform': 'ios' }, 'mobile'],
    [{ 'x-client-platform': 'ANDROID' }, 'mobile'],
    [{ 'x-client-platform': 'tv' }, 'web'],
    [{ 'x-client-platform': 'nonsense' }, 'web'],
  ])('%j → %s', (headers, scope) => {
    expect(guestScopeOfRequest({ headers } as never)).toBe(scope);
  });
});

describe('GuestAccessGuard', () => {
  const s = Sample.prototype;

  it("ikkala doira ochiq — mehmon o'tadi", async () => {
    const { g } = guard({ guest_access_web: true, guest_access_mobile: true });
    await expect(g.canActivate(ctx(s.catalog, Sample, { headers: {} }))).resolves.toBe(true);
  });

  it('web yopiq: sarlavhasiz va `web` — 401 LOGIN_REQUIRED, mobil ochiq', async () => {
    const { g } = guard({ guest_access_web: false, guest_access_mobile: true });
    expect(await code(g.canActivate(ctx(s.catalog, Sample, { headers: {} })))).toBe(
      'LOGIN_REQUIRED',
    );
    expect(
      await code(
        g.canActivate(ctx(s.catalog, Sample, { headers: { 'x-client-platform': 'web' } })),
      ),
    ).toBe('LOGIN_REQUIRED');
    expect(
      await code(
        g.canActivate(ctx(s.catalog, Sample, { headers: { 'x-client-platform': 'ios' } })),
      ),
    ).toBe(true);
    expect(
      await code(
        g.canActivate(ctx(s.catalog, Sample, { headers: { 'x-client-platform': 'android' } })),
      ),
    ).toBe(true);
  });

  it('mobil yopiq: ios/android — 401, web ochiq', async () => {
    const { g } = guard({ guest_access_web: true, guest_access_mobile: false });
    expect(
      await code(
        g.canActivate(ctx(s.catalog, Sample, { headers: { 'x-client-platform': 'ios' } })),
      ),
    ).toBe('LOGIN_REQUIRED');
    expect(
      await code(
        g.canActivate(ctx(s.catalog, Sample, { headers: { 'x-client-platform': 'android' } })),
      ),
    ).toBe('LOGIN_REQUIRED');
    expect(await code(g.canActivate(ctx(s.catalog, Sample, { headers: {} })))).toBe(true);
  });

  it("kirgan foydalanuvchi doim o'tadi", async () => {
    const { g, settings } = guard({ guest_access_web: false, guest_access_mobile: false });
    await expect(
      g.canActivate(ctx(s.catalog, Sample, { headers: {}, user: { id: 'u1', roles: [] } })),
    ).resolves.toBe(true);
    expect(settings.get).not.toHaveBeenCalled();
  });

  it('@GuestAllowed (handler yoki klass) va avtorizatsiyali marshrutlar tekshirilmaydi', async () => {
    const { g, settings } = guard({ guest_access_web: false, guest_access_mobile: false });
    await expect(g.canActivate(ctx(s.open, Sample, { headers: {} }))).resolves.toBe(true);
    await expect(g.canActivate(ctx(AuthLike.prototype.x, AuthLike, { headers: {} }))).resolves.toBe(
      true,
    );
    await expect(g.canActivate(ctx(s.priv, Sample, { headers: {} }))).resolves.toBe(true);
    expect(settings.get).not.toHaveBeenCalled();
  });
});
