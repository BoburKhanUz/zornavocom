import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import SearchScreen from '@/app/(tabs)/search';
import { i18n } from '@/i18n';
import { useRecentSearches } from '@/stores/recentSearches';

jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => 'Swipeable');

it('yozayotganda oldingi qidiruv taklif qilinadi va bosilsa maydonga tushadi', async () => {
  useRecentSearches.setState({ items: ['Malikam', 'Konsta'] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 320, height: 640 },
        insets: { top: 24, bottom: 0, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <SearchScreen />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  expect(screen.queryByTestId('search-past')).toBeNull();
  const input = screen.getByLabelText(i18n.t('search.placeholder'));
  await fireEvent.changeText(input, 'мал');
  const past = within(screen.getByTestId('search-past'));
  expect(past.queryByText('Konsta')).toBeNull();
  await fireEvent.press(past.getByText('Malikam'));
  expect(input.props.value).toBe('Malikam');
  expect(screen.queryByTestId('search-past')).toBeNull();
});
