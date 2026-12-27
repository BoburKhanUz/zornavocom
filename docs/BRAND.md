# Brend nomi

- **Ko'rinadigan (display) nom: ZoʻrNavo** — "zoʻr" + "navo"; bosh harflar Z va N, apostrof — U+02BB (`ʻ`, MODIFIER LETTER TURNED COMMA), `'` yoki `’` emas. Barcha 4 tilda (uz-Latn, uz-Cyrl, ru, en) lotincha yoziladi, kirillga o'girilmaydi: "ZoʻrNavo’га", "Добро пожаловать в ZoʻrNavo".
- **Texnik / domen nomi: zornavo** — domenlar (`zornavo.com`, `api.`, `artist.`, `leybl.`, `admin.`), email manzillar, `zornavo://` deep link, bundle/package ID (`com.zornavo.app`), npm paketlari (`@zornavo/*`), Docker/compose, env, DB, cookie/storage kalitlari, kod identifikatorlari (`ZornavoMark`, `ZornavoOffline` …) o'zgarmaydi.
- **SMS**: `Zo'rNavo` (ASCII `'`) — `ʻ` GSM-7 alifbosida yo'q va xabarni UCS-2 ga o'tkazadi (narx ~2 baravar). Qarang: `apps/api/src/sms/sms-text.ts` (`SMS_BRAND`); boshqa SMS matnlaridagi `ʻ` `sms_text_policy` orqali avtomatik `'` ga almashtiriladi.
- Transliteratsiya vositalari (`packages/shared/src/i18n/translit.ts`, `apps/api/src/legal/legal-text.ts`, `apps/web/scripts/translit-messages.ts`) "ZoʻrNavo" ni himoyalangan so'z sifatida lotincha qoldiradi.
- Qiymat manbai: `@zornavo/brand` → `brand.name`.
