import { render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StyleSheet } from 'react-native';
import { billingMeSchema, type BillingMe } from '@zornavo/shared';
import { PaymentMethodsPanel } from '@/billing/panels';
import { createMockBillingApi } from '@/billing/mock';
import { i18n } from '@/i18n';
import { setWindow } from '../helpers/window';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('react-native-reanimated', () => require('../helpers/reanimatedMock'));

beforeAll(() => i18n.changeLanguage('ru'));
const g = globalThis as { localStorage?: unknown };
afterEach(() => {
  delete g.localStorage;
});

async function meFor(persona: string): Promise<BillingMe> {
  g.localStorage = { getItem: (k: string) => (k === 'zv-mock-persona' ? persona : null) };
  return createMockBillingApi().me();
}

describe('obuna demo holatlari', () => {
  it.each([
    ['family', 'active', 'family'],
    ['past_due', 'past_due', 'individual'],
  ])('%s: kontraktga mos', async (persona, status, plan) => {
    const me = billingMeSchema.parse(await meFor(persona));
    expect(me.subscription).toMatchObject({ status, plan: { code: plan } });
    expect(me.paymentMethods).toHaveLength(2);
  });
});

describe("To'lov usullari", () => {
  it('320 dp: karta nomi va tugmalar alohida qatorda, matn ustuni siqilmaydi', async () => {
    setWindow(320, 640, 1.5);
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <PaymentMethodsPanel me={await meFor('family')} />
      </QueryClientProvider>,
    );
    const label = screen.getByText('MASTERCARD •••• 4477');
    let node = label.parent;
    let basis: unknown;
    while (node && basis === undefined) {
      basis = (StyleSheet.flatten(node.props.style) as { flexBasis?: number } | undefined)
        ?.flexBasis;
      node = node.parent;
    }
    expect(basis).toBe(195);
    expect(screen.getByText('Сделать основной')).toBeTruthy();
  });
});
