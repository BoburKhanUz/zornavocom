# Billing (W6)

Premium obunalar, to'lov provayderlari, webhook'lar, huquqlar (entitlement), qaytarishlar, fiskal cheklar.
Platforma **bepul** ishga tushadi: `all_free_mode = true` (settings, four-eyes) — barcha Premium imkoniyatlari
hammaga, checkout `409 BILLING_FREE_MODE`, uzaytirish/expire sweep hech narsa qilmaydi. Infratuzilma to'liq
sandbox'da ishlaydi (`test/billing.e2e-spec.ts`).

## Boshqa modullar uchun: `getEntitlement(userId)` (W1 streaming, skip, reklama, offline)

```ts
// module: imports: [BillingModule]
constructor(private readonly billing: BillingEntitlementService) {}
const ent = await this.billing.getEntitlement(userId);
// { premium, source: 'all_free'|'subscription'|'family'|'none', planCode, subscriptionId, status, expiresAt,
//   maxQuality: 'normal'|'high'|'lossless', adFree, offline, unlimitedSkips, skipLimitPerHour: number|null, earlyAccess }
```
- Redis keshi `billing:ent:v1:<userId>`, TTL ≤ 5 daqiqa va ≤ obuna tugash vaqti. `all_free_mode` va sifat/skip
  sozlamalari keshdan **keyin** qo'llanadi (sozlama o'zgarsa darhol ta'sir qiladi).
- Har bir holat o'zgarishida (to'lov, bekor, qaytarish, a'zo qo'shish/chiqarish, expire) `invalidate(userIds)`
  chaqiriladi — egasi va barcha a'zolar uchun.
- `users.premium_until` ham sinxronlanadi (mavjud `media/EntitlementService` shu maydonni o'qiydi), lekin yangi kod
  `getEntitlement` dan foydalansin (imtiyoz davri, oila a'zoligi, free mode faqat shu yerda hisoblanadi).
- Klientlar: `GET /billing/entitlement` (`entitlementSchema`).

## Endpointlar
| Yo'l | Auth | Izoh |
|---|---|---|
| `GET /billing/plans` | public | tariflar (DB), yoqilgan provayderlar, `allFreeMode` |
| `GET /billing/me`, `/billing/entitlement` | user | obuna, a'zolar, kartalar, huquq |
| `POST /billing/checkout` | user, throttle, `Idempotency-Key` | sinov / promo → `activated`; aks holda `redirect` |
| `POST /billing/promo/validate` | user, throttle | narx kotirovkasi |
| `GET /billing/payments[/:id]` | user (egasi, aks holda 404) | qaytish sahifasi holati |
| `POST /billing/subscription/{cancel,resume,change,renew}`, `DELETE …/pending-change` | egasi | |
| `POST /billing/subscription/members`, `DELETE …/members/:id`, `POST …/leave` | egasi / a'zo | oila/duo |
| `GET /billing/invites/:token`, `POST /billing/invites/accept` | user | taklif (telefon mos kelishi shart, agar berilgan bo'lsa) |
| `GET/POST /billing/payment-methods`, `…/:id/default`, `DELETE …/:id`, `…/click/{request,verify}` | user | |
| `POST /billing/payment-methods/octo/bind`, `GET …/octo/bind/:bindId` | user, throttle | Octo hosted karta biriktirish (PAN bizdan o'tmaydi); qaytish `…/return?bind=<id>` |
| `POST /billing/webhooks/octo/bind/:bindId` | public + IP + bir martalik 192-bit ID | Octo `bind_notify_url` (token shifrlanib saqlanadi) |
| `POST /billing/webhooks/payme` | public + Basic + IP | Payme Merchant API (JSON-RPC) |
| `POST /billing/webhooks/click/{prepare,complete}` | public + MD5 sign + IP | Click SHOP API (form-urlencoded) |
| `POST /billing/webhooks/uzum/{check,create,confirm,reverse,status}` | public + Basic (+HMAC) + IP | Uzum Bank merchant API |
| `POST /billing/webhooks/octo` | public + imzo + IP + server-server tekshiruv | Octo (xalqaro kartalar) |
| `GET /admin/transactions` | `billing.read` + 2FA | admin-finance.controller |
| `POST /admin/payments/:id/refund` | `billing.refund` + 2FA + step-up + audit | `BillingRefundService.refund` |

## Provayderlar
- **Payme** — Merchant API to'liq: `CheckPerformTransaction` (fiskal `detail` bilan), `CreateTransaction`,
  `PerformTransaction`, `CancelTransaction` (state 1 → −1, state 2 → −2 = qaytarish), `CheckTransaction`,
  `GetStatement`, `SetFiscalData`. Vaqtlar ms, 12 soat timeout (reason 4), xato kodlari −31001/−31003/−31007/−31008/
  −31050/−31052/−32504/−32600/−32700/−32601. Tranzaksiyalar `payment_provider_transactions` da (typed ustunlar).
  Checkout URL: base64 `m=…;ac.order_id=…;a=…;l=…;c=…;ct=…;cr=UZS`. Rekurrent: Subscribe API (`cards.check`,
  `receipts.create/pay/cancel`) — chek to'lovi ham Merchant API callback'larini chaqiradi.
- **Click** — SHOP API prepare/complete, `sign_string = md5(click_trans_id + service_id + SECRET + merchant_trans_id
  [+ merchant_prepare_id] + amount + action + sign_time)`, xatolar 0…−9. Merchant API (`Auth: user:sha1(ts+secret):ts`):
  karta tokeni (`CLICK_CARD_TOKENS_ENABLED`, PCI sababli standart o'chiq), token bilan to'lov, reversal (to'liq/qisman),
  OFD `submit_items` + QR.
- **Uzum Bank** — `check/create/confirm/reverse/status`, summa tiyinda, holatlar CREATED/CONFIRMED/REVERSED/FAILED,
  xatolar 10001…10018/99999, HTTP 400/401, `confirm` timeout `UZUM_CONFIRM_TIMEOUT_MIN`.
- **Octo** (`provider = card`) — xalqaro Visa/Mastercard uchun tanlandi: O'zbekiston rezidenti bo'lgan merchant
  uchun so'mda hisob-kitob, UzCard/Humo + Visa/MC bitta integratsiyada, 3-D Secure hosted sahifa (biz karta
  ma'lumotini ko'rmaymiz — PCI SAQ-A), refund API bor. Stripe/Checkout.com O'zbekiston merchantlarini qo'llamaydi.
  Callback imzosi + **server-server `prepare_payment` holat tekshiruvi** (callback'ga yolg'iz ishonilmaydi).
  Karta saqlash: `bind_card` (hosted sahifa) → `bind_notify_url` → `card_token` (AES-GCM, AAD=userId); rekurrent —
  `prepare_payment` + `pay/{uuid}` (`card_token`), natija odatdagi Octo callback'i orqali; o'chirishda `block_card_token`.
  Javob maydon nomlari (`bind_url`, `masked_pan`, `expire`) Octo sandbox'ida tasdiqlanishi kerak — parser muqobil
  nomlarni ham qabul qiladi (`parseBindCallback`).
  Boshqa adapter qo'shish: `PaymentProviderAdapter` (`providers/provider.types.ts`) + `ProviderRegistry`.

Barcha webhook'lar: IP allowlist (env, CIDR; prod'da bo'sh = yopiq) → imzo/auth → xom payload `payment_events`
ga (karta/token maydonlari tozalanadi, `externalEventId = sha256(type+raw)` bilan dedup) → idempotent holat mashinasi
(`SELECT … FOR UPDATE`), takror yuborilgan callback bir xil javob qaytaradi. Summalar ichkarida doim tiyin `BigInt`.

## Obuna holatlari
`pending` (to'lov kutilmoqda) → `trialing` / `active` → davr tugadi: `cancelAtPeriodEnd` → `canceled`, aks holda
`past_due` (`graceUntil = end + subscription_grace_days`) → to'lov bo'lsa `active`, bo'lmasa `expired`.
Bir foydalanuvchida bitta jonli obuna va bitta faol a'zolik (DB partial unique'lar) — checkout/taklif oldidan ham
tekshiriladi; parallel to'lov bo'lsa `metadata.activationConflict` + bildirishnoma (admin qaytaradi).
Egasi har doim `subscription_members` da `owner` sifatida.

**Proratsiya:** `trialing` — almashtirish darhol, to'lovsiz. Upgrade (kunlik narx yuqori yoki ko'proq a'zo) —
darhol: `to'lov = yangi narx − kredit`, `kredit = floor(oxirgi to'lov × qolgan vaqt / davr uzunligi)`; yangi davr
to'lov vaqtidan boshlanadi; kredit narxdan katta bo'lsa to'lovsiz qo'llanadi. Downgrade (shu jumladan oy → yil, chunki
kunlik narx past) — davr oxirida (`metadata.pendingChange`), keyingi uzaytirish yangi narxda; a'zolar soni kamaysa
oxirgi qo'shilganlar chiqariladi. Qaytarish yo'q (kredit faqat upgrade'da ishlatiladi).

## `billing` navbati (worker kontrakti — `@zornavo/shared` `BILLING_QUEUE`, `BILLING_JOBS`, `billingJobPayloadSchemas`)
| Job | Payload | Davriylik |
|---|---|---|
| `billing.sweep` | `{ now?, limit? }` | 10 daqiqa: avtomatik yechish, past_due, expire, eslatmalar |
| `billing.charge` | `{ subscriptionId }` | bitta obunani darhol uzaytirish |
| `billing.expire_pending` | `{ now? }` | soatiga (:35) |
| `billing.fiscal_retry` | `{ limit? }` | soatiga (:50) |
| `billing.retention` | `{ now? }` | kuniga 1 marta, 04:55 (`billing_raw_payload_retention_days`) |

Worker: `apps/worker/src/billing/billing.processor.ts` → `BillingJobsService.run(job.name, job.data)` (idempotent);
jadval — worker `SCHEDULES` (`apps/worker/src/common/scheduler.ts`). Worker `BillingCoreModule` (controller'larsiz)
ni import qiladi. API ichidagi rejalashtiruvchi `BILLING_SCHEDULER_ENABLED` standart **o'chiq** va productionda o'chiq
qolishi kerak (aks holda sweep ikki joyda ishlaydi) — faqat worker'siz lokal/dev uchun.

## Sozlamalar (settings)
`all_free_mode`, `subscription_grace_days`, `billing_enabled_providers`, `billing_pending_payment_ttl_minutes`,
`billing_renewal_lead_hours`, `billing_renewal_retry_hours`, `billing_renewal_reminder_days`, `billing_invite_ttl_hours`,
`billing_trial_once_per_user`, `billing_raw_payload_retention_days`, `billing_fiscal` (IKPU, paket kodi, QQS).
Narxlar — `plans` / `plan_prices` jadvallarida.

## Merchant shartnomasi talab qiladigan narsalar (ishga tushirishdan oldin)
- Payme: kassa ID + kalit (prod va test), Subscribe API ruxsati (rekurrent), IP ro'yxati, fiskalizatsiya yoqilishi.
- Click: service_id, merchant_id, merchant_user_id, secret; card token uchun alohida ruxsat (+PCI); OFD.
- Uzum: serviceId, Basic login/parol, IP ro'yxati, open-service deeplink formati shartnomada tasdiqlanadi.
- Octo: shop_id, secret, unique key; callback IP'lari.
- Fiskal cheklar (OFD / soliq.uz): IKPU kodi (`billing_fiscal.ikpuCode`, 17 raqam), o'lchov birligi (package code),
  QQS stavkasi, INN — soliq maslahatchisi bilan tasdiqlanadi. Payme/Click provayder tomonida fiskallashtiradi
  (`SetFiscalData` / `ofd_data/submit_items`); Uzum/Octo uchun o'z OFD integratsiyasi kerak bo'ladi — hozircha
  `fiscal_receipts` qatori `pending` holatda yaratiladi (model tayyor, OFD klienti yo'q).
