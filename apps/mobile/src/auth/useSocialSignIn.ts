import * as AppleAuthentication from 'expo-apple-authentication';
import * as Google from 'expo-auth-session/providers/google';
import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytes } from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { AppleLogin, TelegramLogin } from '@zornavo/shared';
import { api, type LoginResponse } from '@/api';
import { env } from '@/lib/env';
import {
  googleSignInConfig,
  parseTelegramResult,
  randomNonce,
  TELEGRAM_RETURN_URL,
  telegramAuthUrl,
} from './social';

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
 * Provayderdan olingan xom ma'lumot bilan nima qilinadi: standart — kirish (`/auth/google` …); Sozlamalarda —
 * bog'lash (`/auth/link/*`) yoki qayta tasdiqlash (`/auth/step-up`).
 */
export interface SocialHandlers<T> {
  google(idToken: string): Promise<T>;
  apple(body: AppleLogin): Promise<T>;
  telegram(payload: TelegramLogin): Promise<T>;
}
const loginHandlers: SocialHandlers<LoginResponse> = {
  google: (idToken) => api.auth.google(idToken),
  apple: (body) => api.auth.apple(body),
  telegram: (payload) => api.auth.telegram(payload),
};

/**
 * Google (expo-auth-session, ID token), Apple (faqat iOS, expo-apple-authentication) va Telegram (OAuth sahifasi +
 * zornavo.com ko'prigi). Har biri API'ga yuboriladigan kirish javobini qaytaradi; imzo/aud/nonce API'da tekshiriladi.
 */
export function useSocialSignIn<T = LoginResponse>(handlers?: SocialHandlers<T>) {
  // Ishlovchilar bir marta olinadi (chaqiruvchilar doimiy obyekt beradi).
  const [h] = useState(() => (handlers ?? loginHandlers) as SocialHandlers<T>);
  // Platformaga ID sozlanmagan bo'lsa tugma yashiriladi; hook'ka placeholder (web'da bo'sh ID bilan yiqilmasin).
  const { configured: googleConfigured, hookConfig } = googleSignInConfig(Platform.OS, env);
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest(hookConfig);
  const pending = useRef<{ resolve: (r: T) => void; reject: (e: unknown) => void } | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void AppleAuthentication.isAvailableAsync().then(setAppleAvailable, () =>
      setAppleAvailable(false),
    );
  }, []);

  useEffect(() => {
    const p = pending.current;
    if (!p || !response) return;
    pending.current = null;
    if (response.type === 'success') {
      const idToken = response.params.id_token ?? response.authentication?.idToken;
      if (idToken) h.google(idToken).then(p.resolve, p.reject);
      else p.reject(new Error('GOOGLE_NO_ID_TOKEN'));
    } else {
      p.reject(new SocialCancelled());
    }
  }, [response, h]);

  const google = useCallback(
    () =>
      new Promise<T>((resolve, reject) => {
        if (!googleConfigured || !request) return reject(new Error('GOOGLE_NOT_READY'));
        pending.current = { resolve, reject };
        void promptAsync().catch(reject);
      }),
    [googleConfigured, request, promptAsync],
  );

  const apple = useCallback(async (): Promise<T> => {
    const nonce = randomNonce(getRandomBytes);
    const hashed = await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce);
    try {
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashed,
      });
      if (!cred.identityToken) throw new Error('APPLE_NO_TOKEN');
      const fullName =
        cred.fullName?.givenName || cred.fullName?.familyName
          ? {
              givenName: cred.fullName.givenName ?? undefined,
              familyName: cred.fullName.familyName ?? undefined,
            }
          : undefined;
      return await h.apple({
        identityToken: cred.identityToken,
        nonce,
        ...(fullName ? { fullName } : {}),
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new SocialCancelled();
      throw e;
    }
  }, [h]);

  const telegram = useCallback(async (): Promise<T> => {
    const res = await WebBrowser.openAuthSessionAsync(
      telegramAuthUrl(env.telegramBotId),
      TELEGRAM_RETURN_URL,
    );
    if (res.type !== 'success') throw new SocialCancelled();
    const payload = parseTelegramResult(res.url);
    if (!payload) throw new Error('TELEGRAM_BAD_RESULT');
    return h.telegram(payload);
  }, [h]);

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
