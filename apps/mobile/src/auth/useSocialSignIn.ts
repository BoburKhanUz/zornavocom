import * as AppleAuthentication from 'expo-apple-authentication';
import * as Google from 'expo-auth-session/providers/google';
import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytes } from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { api, type LoginResponse } from '@/api';
import { env } from '@/lib/env';
import { parseTelegramResult, randomNonce, TELEGRAM_RETURN_URL, telegramAuthUrl } from './social';

WebBrowser.maybeCompleteAuthSession();

export type SocialProvider = 'google' | 'apple' | 'telegram';
/** `cancelled` — foydalanuvchi oynani yopdi (xato ko'rsatilmaydi). */
export class SocialCancelled extends Error {
  constructor() {
    super('SOCIAL_CANCELLED');
    this.name = 'SocialCancelled';
  }
}

/**
 * Google (expo-auth-session, ID token), Apple (faqat iOS, expo-apple-authentication) va Telegram (OAuth sahifasi +
 * zornavo.com ko'prigi). Har biri API'ga yuboriladigan kirish javobini qaytaradi; imzo/aud/nonce API'da tekshiriladi.
 */
export function useSocialSignIn() {
  const googleConfigured = Boolean(Platform.OS === 'ios' ? env.googleIosClientId : env.googleAndroidClientId);
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    iosClientId: env.googleIosClientId || 'unset',
    androidClientId: env.googleAndroidClientId || 'unset',
    webClientId: env.googleWebClientId || undefined,
  });
  const pending = useRef<{ resolve: (r: LoginResponse) => void; reject: (e: unknown) => void } | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void AppleAuthentication.isAvailableAsync().then(setAppleAvailable, () => setAppleAvailable(false));
  }, []);

  useEffect(() => {
    const p = pending.current;
    if (!p || !response) return;
    pending.current = null;
    if (response.type === 'success') {
      const idToken = response.params.id_token ?? response.authentication?.idToken;
      if (idToken) api.auth.google(idToken).then(p.resolve, p.reject);
      else p.reject(new Error('GOOGLE_NO_ID_TOKEN'));
    } else {
      p.reject(new SocialCancelled());
    }
  }, [response]);

  const google = useCallback(
    () =>
      new Promise<LoginResponse>((resolve, reject) => {
        if (!request) return reject(new Error('GOOGLE_NOT_READY'));
        pending.current = { resolve, reject };
        void promptAsync().catch(reject);
      }),
    [request, promptAsync],
  );

  const apple = useCallback(async (): Promise<LoginResponse> => {
    const nonce = randomNonce(getRandomBytes);
    const hashed = await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce);
    try {
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce: hashed,
      });
      if (!cred.identityToken) throw new Error('APPLE_NO_TOKEN');
      const fullName =
        cred.fullName?.givenName || cred.fullName?.familyName
          ? { givenName: cred.fullName.givenName ?? undefined, familyName: cred.fullName.familyName ?? undefined }
          : undefined;
      return await api.auth.apple({ identityToken: cred.identityToken, nonce, ...(fullName ? { fullName } : {}) });
    } catch (e) {
      if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new SocialCancelled();
      throw e;
    }
  }, []);

  const telegram = useCallback(async (): Promise<LoginResponse> => {
    const res = await WebBrowser.openAuthSessionAsync(telegramAuthUrl(env.telegramBotId), TELEGRAM_RETURN_URL);
    if (res.type !== 'success') throw new SocialCancelled();
    const payload = parseTelegramResult(res.url);
    if (!payload) throw new Error('TELEGRAM_BAD_RESULT');
    return api.auth.telegram(payload);
  }, []);

  return {
    available: {
      google: googleConfigured,
      apple: Platform.OS === 'ios' && appleAvailable,
      telegram: Boolean(env.telegramBotId),
    },
    google,
    apple,
    telegram,
  };
}
