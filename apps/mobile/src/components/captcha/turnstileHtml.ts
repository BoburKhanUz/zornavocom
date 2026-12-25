/**
 * Turnstile vidjeti uchun minimal HTML. Site key faqat [A-Za-z0-9_-] belgilaridan iborat bo'lishi
 * tekshiriladi (HTML'ga in'ektsiya bo'lmasligi uchun). Token ilovaga postMessage orqali qaytadi.
 */
export function turnstileHtml(siteKey: string, lang: string): string {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(siteKey)) throw new Error('invalid turnstile site key');
  const safeLang = /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(lang) ? lang : 'auto';
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; connect-src https://challenges.cloudflare.com">
<style>html,body{margin:0;background:#09090b;display:flex;align-items:center;justify-content:center;height:100%}</style>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTsLoad&render=explicit" async defer></script>
<script>
function post(m){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m));}
function onTsLoad(){turnstile.render('#ts',{sitekey:'${siteKey}',theme:'dark',language:'${safeLang}',
callback:function(t){post({type:'token',token:t});},
'error-callback':function(){post({type:'error'});},
'expired-callback':function(){post({type:'expired'});}});}
</script></head><body><div id="ts"></div></body></html>`;
}

export type TurnstileMessage =
  { type: 'token'; token: string } | { type: 'error' } | { type: 'expired' };

/** WebView'dan kelgan xabarni qat'iy tekshirish. */
export function parseTurnstileMessage(raw: string): TurnstileMessage | null {
  try {
    const m = JSON.parse(raw) as unknown;
    if (typeof m !== 'object' || m === null) return null;
    const type = (m as { type?: unknown }).type;
    if (type === 'token') {
      const token = (m as { token?: unknown }).token;
      return typeof token === 'string' && token.length > 0 && token.length < 4096
        ? { type, token }
        : null;
    }
    if (type === 'error' || type === 'expired') return { type };
    return null;
  } catch {
    return null;
  }
}
