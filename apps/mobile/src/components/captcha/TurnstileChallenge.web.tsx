import { useTranslation } from 'react-i18next';
import { Text } from '@/components/ui/Text';

/** Veb-fallback: ilova veb-versiyasida Turnstile hali ulanmagan (mobil ilova uchun native WebView). */
export function TurnstileChallenge(_: {
  siteKey: string;
  lang: string;
  onToken: (t: string) => void;
  onError: () => void;
}) {
  const { t } = useTranslation();
  return <Text variant="caption">{t('auth.captchaFailed')}</Text>;
}
