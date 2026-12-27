import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import CaptchaScreen from '@/app/(auth)/captcha';
import { i18n } from '@/i18n';
import { env } from '@/lib/env';

jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));
jest.mock('@/components/captcha/TurnstileChallenge', () => ({ TurnstileChallenge: 'Turnstile' }));

const e = env as { useMocks: boolean; turnstileSiteKey: string };
const show = () =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 320, height: 640 },
        insets: { top: 24, bottom: 0, left: 0, right: 0 },
      }}
    >
      <CaptchaScreen />
    </SafeAreaProvider>,
  );

describe('captcha ekrani', () => {
  it("haqiqiy yig'ilishda kalit yo'q: soxta katakcha chiqmaydi, boshqa usulga qaytaradi", async () => {
    Object.assign(e, { useMocks: false, turnstileSiteKey: '' });
    const replace = jest.spyOn(router, 'replace').mockImplementation(() => undefined);
    await show();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByTestId('captcha-unavailable')).toBeTruthy();
    await fireEvent.press(screen.getByText(i18n.t('auth.captchaOtherWays')));
    expect(replace).toHaveBeenCalledWith('/login');
  });

  it("demo yig'ilishda katakcha qoladi", async () => {
    Object.assign(e, { useMocks: true, turnstileSiteKey: '' });
    await show();
    expect(screen.getByRole('checkbox')).toBeTruthy();
    expect(screen.queryByTestId('captcha-unavailable')).toBeNull();
  });
});
