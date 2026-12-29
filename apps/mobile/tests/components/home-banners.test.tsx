/** Bosh sahifa bannerlari: telefonda ixcham, planshetda keng; bosilganda to'g'ri sahifa; matn va bosish maydoni. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { bannerHref, HomeBanners } from '@/components/HomeBanners';
import { i18n } from '@/i18n';
import { setWindow } from '../helpers/window';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (h: string) => mockPush(h) } }));
jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));

const banner = (id: string, type: 'track' | 'album' | 'playlist' = 'playlist') => ({
  id,
  title: `Tungi yoʻl uchun ${id}`,
  subtitle: '40 ta sokin qoʻshiq',
  imageUrl: null,
  target: { type, id: `t-${id}` },
});
const card = (id: string) =>
  StyleSheet.flatten(screen.getByTestId(`home-banner-${id}`).props.style);

beforeAll(() => i18n.changeLanguage('uz-Latn'));
beforeEach(() => mockPush.mockClear());

it("banner bo'lmasa yoki maqsadsiz bo'lsa hech narsa chizilmaydi", async () => {
  await render(<HomeBanners banners={[{ ...banner('a'), target: null }]} />);
  expect(screen.toJSON()).toBeNull();
});

it.each([320, 390])('telefon %i: bitta banner butun kenglikda, qator ixcham', async (w) => {
  setWindow(w, 800);
  await render(<HomeBanners banners={[banner('a')]} />);
  expect(card('a').width).toBe(w - 32);
  expect(card('a').minHeight).toBeGreaterThanOrEqual(44);
  expect(card('a').height).toBeUndefined();
  expect(screen.getByText('Pleylist')).toBeTruthy();
});

it("bir nechta bo'lsa keyingisi chetdan ko'rinib turadi", async () => {
  setWindow(390, 800);
  await render(<HomeBanners banners={[banner('a'), banner('b', 'album')]} />);
  expect(card('a').width).toBeLessThan(390 - 32);
});

it('planshetda keng karta', async () => {
  setWindow(1024, 768);
  await render(<HomeBanners banners={[banner('a'), banner('b')]} />);
  expect(card('a').minHeight).toBe(180);
});

it('bosilganda kontent sahifasi ochiladi', async () => {
  setWindow(390, 800);
  await render(<HomeBanners banners={[banner('a'), banner('b', 'album')]} />);
  await fireEvent.press(screen.getByTestId('home-banner-b'));
  expect(mockPush).toHaveBeenCalledWith('/album/t-b');
  expect(bannerHref({ type: 'playlist', id: '1' })).toBe('/collection/1');
});
