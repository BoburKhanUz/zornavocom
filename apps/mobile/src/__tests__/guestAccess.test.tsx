import { act, render, screen } from '@testing-library/react-native';
import { DEFAULT_PUBLIC_SETTINGS, type ClientPublicSettings } from '@zornavo/shared';
import { createApiClient, type TransportRequest } from '@/api/client';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { guestGateDecision, returnTargetOf, useGuestReturn } from '@/features/guestAccess';

const UUID = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';

const mockRouter = {
  replace: jest.fn(),
  back: jest.fn(),
  push: jest.fn(),
  canGoBack: jest.fn(() => false),
};
let mockPath = '/';
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: mockRouter,
  usePathname: () => mockPath,
  useGlobalSearchParams: () => mockParams,
}));

let mockSettings: ClientPublicSettings = DEFAULT_PUBLIC_SETTINGS;
jest.mock('@/features/listener/clientConfig', () => ({ usePublicSettings: () => mockSettings }));
const mockRefresh = jest.fn(async (_force?: boolean) => undefined);
jest.mock('@/features/listener/wiring', () => ({
  refreshClientConfig: (f?: boolean) => mockRefresh(f),
}));
const mockLoginRequired = new Set<() => void>();
jest.mock('@/api', () => ({
  onLoginRequired: (l: () => void) => {
    mockLoginRequired.add(l);
    return () => mockLoginRequired.delete(l);
  },
}));
jest.mock('@/stores/auth', () => {
  const { create } = jest.requireActual('zustand');
  return { useAuth: create(() => ({ status: 'guest', runPendingAction: jest.fn() })) };
});
jest.mock('@/stores/authFlow', () => ({ useAuthFlow: { getState: () => ({ clear: jest.fn() }) } }));
jest.mock('@/stores/toast', () => ({ toast: jest.fn() }));
jest.mock('@/i18n', () => ({ i18n: { t: (k: string) => k } }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useAuth } = require('@/stores/auth') as { useAuth: { setState: (s: object) => void } };
const { GuestAccessGate } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@/features/listener/GuestAccessGate') as typeof import('@/features/listener/GuestAccessGate');
const { closeAuth } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@/features/authNavigation') as typeof import('@/features/authNavigation');

beforeEach(() => {
  jest.clearAllMocks();
  mockPath = '/';
  mockParams = {};
  mockSettings = DEFAULT_PUBLIC_SETTINGS;
  useGuestReturn.setState({ target: null });
  useAuth.setState({ status: 'guest' });
});

describe('guestGateDecision — "faqat akkaunt bilan" (mobil)', () => {
  it('ochiq rejim, kirgan foydalanuvchi va auth ekranlari — allow', () => {
    expect(guestGateDecision({ closed: false, status: 'guest', pathname: '/' })).toBe('allow');
    expect(guestGateDecision({ closed: true, status: 'authed', pathname: '/artist/x' })).toBe(
      'allow',
    );
    for (const p of ['/login', '/otp', '/captcha', '/email', '/mfa', '/name'])
      expect(guestGateDecision({ closed: true, status: 'guest', pathname: p })).toBe('allow');
  });
  it('yopiq: mehmon — redirect; sessiya tiklanmoqda — wait', () => {
    expect(guestGateDecision({ closed: true, status: 'guest', pathname: '/' })).toBe('redirect');
    expect(guestGateDecision({ closed: true, status: 'guest', pathname: '/search' })).toBe(
      'redirect',
    );
    expect(guestGateDecision({ closed: true, status: 'loading', pathname: '/' })).toBe('wait');
  });
});

describe('returnTargetOf — deep link manzili kirgandan keyin', () => {
  it('artist / presale / qisqa havola / trek izohlari saqlanadi', () => {
    expect(returnTargetOf(`/artist/${UUID}`, { id: UUID })).toBe(`/artist/${UUID}`);
    expect(returnTargetOf(`/presale/${UUID}`, { id: UUID })).toBe(`/presale/${UUID}`);
    expect(returnTargetOf('/s/AbCd1234', { code: 'AbCd1234' })).toBe('/s/AbCd1234');
    expect(returnTargetOf(`/track/${UUID}`, { id: UUID, comments: '1' })).toBe(
      `/track/${UUID}?comments=1`,
    );
  });
  it("noma'lum yoki xavfli yo'l — bosh sahifa", () => {
    expect(returnTargetOf('/artist/not-a-uuid', { id: 'not-a-uuid' })).toBe('/');
    expect(returnTargetOf('//evil.com')).toBe('/');
  });
});

describe('GuestAccessGate', () => {
  const closed = { ...DEFAULT_PUBLIC_SETTINGS, guest_access_mobile: false };

  it('yopiq rejim: mehmon deep link bilan kirdi → /login, manzil eslab qolinadi, kontent yopiladi', async () => {
    mockSettings = closed;
    mockPath = `/artist/${UUID}`;
    mockParams = { id: UUID };
    await render(<GuestAccessGate />);
    expect(screen.getByTestId('guest-gate', { includeHiddenElements: true })).toBeTruthy();
    expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    expect(useGuestReturn.getState().target).toBe(`/artist/${UUID}`);
  });

  it("yopiq rejim: splashdan keyin bosh sahifa → /login (qaytish manzili yo'q)", async () => {
    mockSettings = closed;
    await render(<GuestAccessGate />);
    expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    expect(useGuestReturn.getState().target).toBeNull();
  });

  it('yopiq rejim: kirish ekranida va kirgan foydalanuvchida hech narsa qilmaydi', async () => {
    mockSettings = closed;
    mockPath = '/login';
    await render(<GuestAccessGate />);
    expect(screen.queryByTestId('guest-gate', { includeHiddenElements: true })).toBeNull();
    useAuth.setState({ status: 'authed' });
    mockPath = '/search';
    await render(<GuestAccessGate />);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("web yopiq bo'lsa ham mobil ochiq — ta'sir qilmaydi", async () => {
    mockSettings = {
      ...DEFAULT_PUBLIC_SETTINGS,
      guest_access_web: false,
      guest_access_mobile: true,
    };
    mockPath = '/search';
    await render(<GuestAccessGate />);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('guest-gate', { includeHiddenElements: true })).toBeNull();
  });

  it("sessiya tiklanmoqda — yopiladi, lekin yo'naltirilmaydi", async () => {
    mockSettings = closed;
    useAuth.setState({ status: 'loading' });
    await render(<GuestAccessGate />);
    expect(screen.getByTestId('guest-gate', { includeHiddenElements: true })).toBeTruthy();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('API LOGIN_REQUIRED → sozlamalar majburan yangilanadi', async () => {
    await render(<GuestAccessGate />);
    await act(async () => mockLoginRequired.forEach((l) => l()));
    expect(mockRefresh).toHaveBeenCalledWith(true);
  });
});

describe('closeAuth — kirgandan keyin eslab qolingan sahifa', () => {
  it("manzil bo'lsa — o'sha sahifa (bir marta), bo'lmasa — bosh sahifa", () => {
    useGuestReturn.getState().remember(`/presale/${UUID}`);
    closeAuth();
    expect(mockRouter.replace).toHaveBeenCalledWith(`/presale/${UUID}`);
    expect(useGuestReturn.getState().target).toBeNull();
    mockRouter.replace.mockClear();
    closeAuth();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('API klienti — mehmon doirasi', () => {
  function setup(status: number, body: unknown) {
    const calls: TransportRequest[] = [];
    const onLoginRequired = jest.fn();
    const client = createApiClient({
      transport: async (req) => {
        calls.push(req);
        return { status, body };
      },
      tokenStore: createMemoryTokenStore(),
      defaultHeaders: async () => ({ 'x-client-platform': 'ios' }),
      onLoginRequired,
    });
    return { client, calls, onLoginRequired };
  }

  it("standart sarlavhalar har so'rovga qo'shiladi", async () => {
    const { client, calls } = setup(200, { ok: true });
    await client.get('/home');
    expect(calls[0]!.headers['x-client-platform']).toBe('ios');
  });

  it('401 LOGIN_REQUIRED (tokensiz) → onLoginRequired', async () => {
    const { client, onLoginRequired } = setup(401, {
      statusCode: 401,
      code: 'LOGIN_REQUIRED',
      message: 'kiring',
    });
    await expect(client.get('/home')).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' });
    expect(onLoginRequired).toHaveBeenCalledTimes(1);
  });

  it("boshqa 401 — signal yo'q", async () => {
    const { client, onLoginRequired } = setup(401, {
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'x',
    });
    await expect(client.get('/me')).rejects.toBeTruthy();
    expect(onLoginRequired).not.toHaveBeenCalled();
  });
});
