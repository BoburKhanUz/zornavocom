/**
 * JSON-LD. `dangerouslySetInnerHTML` ishlatilmaydi: matn — oddiy React bolasi, `<` esa JSON'ning o'zida
 * `\u003c` bo'ladi, shuning uchun artist yoki qo'shiq nomi skript tegini yopa olmaydi. Bu ma'lumot bloki —
 * brauzer uni bajarmaydi, CSP nonce kerak emas.
 */
export function JsonLd({ data }: { data: object | null }) {
  if (!data) return null;
  return <script type="application/ld+json">{serializeJsonLd(data)}</script>;
}

export const serializeJsonLd = (data: object): string =>
  JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => {
    return `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
