import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Platform } from 'react-native';
import { env } from '@/lib/env';
import { storeAccountFor } from './flow';
import {
  createExpoIapBilling,
  createMockStoreBilling,
  type StoreAccount,
  type StoreBilling,
} from './storeBilling';

let instance: StoreBilling | null = null;

/** Do'kon billing'i: mock rejim va web — mock; iOS/Android build — expo-iap. */
export function storeBilling(): StoreBilling {
  if (!instance) {
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    instance =
      env.useMocks || Platform.OS === 'web'
        ? createMockStoreBilling(platform)
        : createExpoIapBilling(platform);
  }
  return instance;
}

export function storeAccount(userId: string): Promise<StoreAccount> {
  return storeAccountFor(userId, (s) => digestStringAsync(CryptoDigestAlgorithm.SHA256, s));
}
