import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { parseTurnstileMessage, turnstileHtml } from './turnstileHtml';

const ALLOWED = ['about:blank', 'https://challenges.cloudflare.com', 'https://zornavo.com'];

/** Native: Cloudflare Turnstile WebView ichida. Faqat ruxsat etilgan manzillarga o'tishga yo'l qo'yiladi. */
export function TurnstileChallenge({
  siteKey,
  lang,
  onToken,
  onError,
}: {
  siteKey: string;
  lang: string;
  onToken: (t: string) => void;
  onError: () => void;
}) {
  return (
    <View style={styles.box}>
      <WebView
        source={{ html: turnstileHtml(siteKey, lang), baseUrl: 'https://zornavo.com' }}
        originWhitelist={['https://*', 'about:*']}
        onShouldStartLoadWithRequest={(r: WebViewNavigation) =>
          ALLOWED.some((a) => r.url === a || r.url.startsWith(`${a}/`) || r.url.startsWith(`${a}?`))
        }
        onMessage={(e) => {
          const m = parseTurnstileMessage(e.nativeEvent.data);
          if (m?.type === 'token') onToken(m.token);
          else if (m) onError();
        }}
        javaScriptEnabled
        domStorageEnabled={false}
        allowFileAccess={false}
        allowsLinkPreview={false}
        setSupportMultipleWindows={false}
        incognito
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: 90, borderRadius: 12, overflow: 'hidden' },
  web: { backgroundColor: 'transparent' },
});
