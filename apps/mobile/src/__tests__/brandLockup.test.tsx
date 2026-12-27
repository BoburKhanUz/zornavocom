import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { brand } from '@zornavo/brand';
import { AuthScaffold } from '@/components/AuthScaffold';
import { BrandLockup } from '@/components/brand/BrandLockup';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: () => false },
}));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/IconButton', () => ({ IconButton: () => null }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

describe('BrandLockup', () => {
  it('belgi + yozuv bitta rasm sifatida, nomi brand.name', async () => {
    await render(<BrandLockup />);
    const el = screen.getByTestId('brand-lockup');
    expect(el.props.accessibilityLabel).toBe(brand.name);
    expect(el.props.accessibilityRole).toBe('image');
  });

  it('AuthScaffold: brand prop bo‘lsa lockup sarlavha ustida, bo‘lmasa yo‘q', async () => {
    const view = await render(
      <AuthScaffold brand title="Salom">
        <Text>x</Text>
      </AuthScaffold>,
    );
    expect(screen.getByLabelText(brand.name)).toBeTruthy();
    await view.rerender(
      <AuthScaffold title="Salom">
        <Text>x</Text>
      </AuthScaffold>,
    );
    expect(screen.queryByTestId('brand-lockup')).toBeNull();
  });
});
