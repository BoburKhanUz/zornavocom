> **NAMUNA — yurist tomonidan koʻrib chiqilishi shart.**
> Namunaviy loyiha, yuridik maslahat emas. `[...]` joylar toʻldiriladi. Cookie roʻyxati kod bazasidagi haqiqiy nomlarga moslab yozilgan (`packages/shared/src/auth-contract.ts`, `apps/web/src/i18n/config.ts`, `apps/studio/src/lib/mode.ts`); yangi cookie qoʻshilsa, jadval yangilanishi kerak.
> Hujjat kodi: `cookie_policy` · Versiya: [1.0] · Kuchga kirish sanasi: [KK.OO.YYYY]

# ZoʻrNavo — Cookie siyosati

**Rekvizitlar:** [Kompaniya nomi], STIR [...], manzil [...], bank rekvizitlari [...], [privacy@zornavo.com], [telefon].

## 1. Cookie nima

Cookie — veb-sayt brauzeringizda saqlaydigan kichik matnli fayl. Shunga oʻxshash texnologiyalar: brauzerning `localStorage` / `IndexedDB` ombori va mobil ilovadagi xavfsiz saqlash (Keychain/Keystore). Ushbu siyosat zornavo.com, artist.zornavo.com, leybl.zornavo.com va admin.zornavo.com saytlariga hamda mobil ilovalarga taalluqli va [Maxfiylik siyosati](/privacy) ning bir qismi hisoblanadi.

## 2. Biz qanday cookieʼlardan foydalanamiz

### 2.1. Zarur cookieʼlar (rozilik talab qilinmaydi)

Ularsiz kirish, xavfsizlik va asosiy funksiyalar ishlamaydi.

| Nomi | Maqsadi | Muddati |
| --- | --- | --- |
| `zv_at` (`__Host-zv_at`) | Kirish (access) tokeni — siz tizimga kirganingizni tasdiqlaydi; `HttpOnly` | Qisqa ([15] daqiqa) |
| `zv_rt` (`__Secure-zv_rt`) | Sessiyani yangilash (refresh) tokeni; faqat `/auth` yoʻlida, `HttpOnly` | Sessiya muddati ([30] kun) |
| `zv_csrf` (`__Host-zv_csrf`) | Soxta soʻrovlardan (CSRF) himoya | Sessiya muddati |
| `NEXT_LOCALE` | Tanlangan interfeys tili | [1 yil] |
| `zn_studio_mode` | Kabinetda sanʼatkor yoki leybl rejimi | Sessiya / [1 yil] |
| Cloudflare xavfsizlik cookieʼlari (masalan, `__cf_bm`, `cf_clearance`) | Botlar va DDoS hujumlaridan himoya | [30 daqiqa – 1 yil] |

### 2.2. Funksional saqlash (rozilik talab qilinmaydi)

`localStorage` da pleyer holati (ovoz balandligi, navbat, shuffle/repeat), 18+ yashirish va audio sifati kabi sozlamalar saqlanadi. Ular serverga yuborilmaydi va brauzer maʼlumotlarini tozalash orqali oʻchiriladi.

### 2.3. Analitika va reklama cookieʼlari (faqat rozilik bilan)

Hozirda ZoʻrNavo uchinchi tomon analitika yoki reklama cookieʼlaridan **foydalanmaydi**. Kelajakda ular joriy qilinsa:
- birinchi tashrifda cookie banneri orqali **oldindan rozilik** soʻraladi (standart holatda oʻchiq);
- ushbu jadvalga provayder nomi, maqsad va muddat qoʻshiladi;
- rozilikni istalgan vaqtda sayt pastidagi “Cookie sozlamalari” havolasi orqali qaytarib olish mumkin.

## 3. Cookieʼlarni boshqarish

Brauzer sozlamalari orqali cookieʼlarni bloklash yoki oʻchirish mumkin. Zarur cookieʼlar bloklansa, tizimga kirish va tinglash ishlamaydi. Mobil ilovada tokenlar qurilmaning xavfsiz omborida saqlanadi va tizimdan chiqqanda yoki ilova oʻchirilganda yoʻqoladi.

## 4. Oʻzgarishlar va aloqa

Siyosat yangilanganda sana oʻzgaradi; muhim oʻzgarishlar haqida saytda xabar beriladi. Savollar: [privacy@zornavo.com].

---
*Huquqiy asoslar: “Shaxsga doir maʼlumotlar toʻgʻrisida”gi Qonun (ZRU-547), 21-modda (rozilik). Roʻyxat: [README](./README.md).*
