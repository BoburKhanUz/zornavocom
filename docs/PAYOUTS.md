# To'lovlar: chiqarib olish so'rovlari va paket eksporti

Bu hujjat ACCEPTANCE-REPORT I-1 tuzatishini tasvirlaydi. Muammo shunday edi: studio so'rovi pulni ushlab qo'yardi
(`payout_hold`), lekin hech kim u so'rovni ko'rib chiqmasdi, shuning uchun pul cheksiz band qolardi (B30).

## Ikki to'lov yo'li

| Yo'l | Kim boshlaydi | Summa | Kod |
|---|---|---|---|
| **Paket eksporti** | Moliya (Royalti → "To'lov paketini so'rash", to'rt ko'z `payouts.export`) | ega balansining *bo'sh* qismi: `available − in_flight` | `RoyaltyLedgerService.createPayoutBatch` |
| **Chiqarib olish so'rovi** | Artist/leybl (studio → Daromad → "Chiqarib olish") | aynan so'ralgan summa | `StudioRevenueService.requestPayout` → admin "Pul yechish so'rovlari" (`PayoutRequestsService`) |

## Ledger invariantlari

`available = Σ(royalty, royalty_release, payout_hold, payout_hold_reversal, payout, payout_reversal, adjustment, fee, tax_withholding)`

So'rovning hayot sikli:

| Qadam | Holat | Ledger | `payouts` |
|---|---|---|---|
| Studio so'rovi | `pending` | `payout_hold` −X | — |
| Admin A: "Tasdiqlash" | `pending` | — | — (to'rt ko'z so'rovi `payouts.request`) |
| Admin B tasdiqlaydi | `processing` | — | `processing`, `amount = X`, `payout_request_id` bilan |
| "To'landi" (bank raqami bilan) | `paid` | `payout_hold_reversal` +X **va** `payout` −X (bitta tranzaksiya) | `paid` |
| "To'lov xatosi" | `failed` | `payout_hold_reversal` +X | `failed` |
| "Rad etish" (sabab bilan) | `rejected` | `payout_hold_reversal` +X | — |

Natija: har bir yakunlangan so'rovda `payout_hold + payout_hold_reversal = 0`, ya'ni eskirgan hold qolmaydi. Pul faqat
bitta `payout` yozuvi bilan chiqadi.

## Paket va so'rovlarning kelishuvi

Bu yerda **"hold qilingan mablag'ni paket o'tkazib yuboradi"** modeli tanlangan:

1. Ochiq hold `available` dan allaqachon ayirilgan. Shuning uchun paket hold qilingan pulni **to'lamaydi**: u so'rov
   navbatida, aynan so'ralgan summaga to'lanadi. Paket faqat qolgan bo'sh balansni to'laydi.
2. So'rovga bog'langan `processing` to'lovlar paketning "jarayondagi" (`in_flight`) summasiga **kirmaydi**. Ular
   `payout_request_id IS NULL` filtri bilan chiqarib tashlanadi, aks holda bir summa ikki marta ayirilardi.
3. Paketning `processing` to'lovlari ledger'ga faqat "to'landi" bo'lganda yoziladi. Shuning uchun studio balansi
   (`availableUzs`) ularni ayiradi, va ular `pendingPayoutUzs` ga qo'shiladi. Artist paketdagi pulni so'rov bilan qayta
   chiqara olmaydi.
4. Qulflar:
   - Paket global `pg_advisory_xact_lock('zornavo:payout-export')` ni exclusive rejimda oladi.
   - Studio so'rovi shu qulfni **shared** rejimda oladi, shuningdek ega bo'yicha exclusive qulf (`payout:<type>:<id>`) ham oladi.
   - Shu sababli paket balansni o'qiyotganda yangi hold paydo bo'lmaydi.
   - Admin qarorlari ham shu ega qulfini va `payout_requests ... FOR UPDATE` ni oladi.

**B30 misoli.** Balans 704 797 so'm. Artist 500 000 so'm so'radi:
- Hold yoziladi, `available` = 204 797.
- Paket 204 797 ni to'laydi.
- So'rov tasdiqlanadi va 500 000 lik to'lov yaratiladi. "To'landi" belgilangach `available` = 0, ochiq hold yo'q, jami to'langan 704 797.
- Agar so'rov rad etilsa, 500 000 balansga qaytadi va keyingi paket uni to'laydi.

Bu oqim `apps/api/test/payout-requests.e2e-spec.ts` da tekshiriladi.

## Erta tinglash (presale) daromadi va do'kon kanallari

Presale tushumi royalti ledger'idan alohida (`presale_ledger_entries`, `docs/PRESALE.md`). Asosiy qoida: **artistga
faqat platforma pulni haqiqatan olgandan keyin to'lanadi.** Shuning uchun har yozuvning `available_at` i kanalga bog'liq:

| Kanal | Hold (sozlama, standart) | Pul platformaga qachon keladi |
|---|---|---|
| Click / Payme / Uzum / Octo | `presale_payout_hold_days` (14) | Darhol; hold — chargeback/qaytarish oynasi |
| App Store | `presale_payout_hold_days_apple` (76) | Apple fiskal oyi tugagach ~45 kun ichida (eng yomon holat sotuvdan ~76 kun) |
| Google Play | `presale_payout_hold_days_google` (46) | Sotuv oyidan keyingi oyning ~15-sanasi (eng yomon holat ~46 kun) |

- Tiklangan qaytarish (Apple `REFUND_REVERSED`, admin tiklashi): `max(sotuvning available_at, hozir + kanal hold'i)`.
- Do'kon hold sozlamalari to'rt ko'z talab qiladi (`FOUR_EYES_SETTING_KEYS`).
- Presale payout ulanganda (yurist bilan kelishilgach) u faqat `available_at <= hozir` bo'lgan yozuvlarni to'laydi;
  studio "Keyingi ochilish" va admin dashboard'i shu sanani ko'rsatadi.
- Keyingi yaxshilash: Apple va Google moliyaviy hisobotlari bilan kelishtirish (reconciliation) — pul aynan kelgan kuni
  ochish, "eng yomon holat" hold'i o'rniga.

## Xavfsizlik

- Ruxsat: `payouts.execute`. Har bir qaror step-up talab qiladi va audit'ga yoziladi:
  - `payout_request.approve.request`
  - `approval.execute`
  - `payout_request.mark_paid` / `mark_failed` / `reject`
- Tasdiq to'rt ko'z qoidasi bilan ishlaydi: tasdiq so'rovini yaratgan admin uni o'zi tasdiqlay olmaydi. So'rov yuborgan
  foydalanuvchi va shu artist/leybl a'zosi bo'lgan xodim (`FOUR_EYES_SELF`) ham qaror qabul qila olmaydi.
- To'lov so'rov yaratilgan rekvizitga yuboriladi. Rekvizit tasdiqlanmagan yoki almashtirilgan bo'lsa, tasdiq 409
  `PAYOUT_ACCOUNT_NOT_VERIFIED` bilan rad etiladi va so'rovni rad etish kerak bo'ladi.
- Poyga holatlari:
  - Holat o'tishlari `updateMany(where status=…)` bilan bajariladi.
  - DB'da `payouts (payout_request_id) WHERE status IN ('processing','paid')` unikal indeksi bor (migratsiya `20261224013901`).
  - Ledger'da `(payout_request_id, type)` va `(payout_id, type)` unikal indekslari bor.
  - Natijada parallel tasdiq yoki parallel "to'landi" bitta to'lov va bitta ledger yozuvini beradi.
- Bildirishnomalar (in-app + email, foydalanuvchi sozlamalari bo'yicha):
  - `notifications.payout_request_approved`
  - `notifications.payout_request_paid`
  - `notifications.payout_request_rejected`
  - `notifications.payout_request_failed`

## API

Kontrakt: `packages/shared/src/contracts/payout-requests.ts`.

- `GET /admin/payout-requests?status=open|pending|processing|paid|rejected|failed|all`
- `GET /admin/payout-requests/:id`: egasi, rekvizit (tasdiqlanganmi, amaldagimi), balans, tarix.
- `POST /admin/payout-requests/:id/approve` → 202, to'rt ko'z so'rovi. Ikkinchi admin uni
  `POST /admin/approval-requests/:id/approve` bilan tasdiqlaydi.
- `POST /admin/payout-requests/:id/mark-paid { externalRef }`
- `POST /admin/payout-requests/:id/mark-failed { reason }`
- `POST /admin/payout-requests/:id/reject { reason }`

Studio `GET /studio/payout/requests` endi `paidAt` va `paymentReference` maydonlarini ham qaytaradi.
