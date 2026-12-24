# Qabul qilingan mahsulot va texnik qarorlar

| Sana | Qaror | Izoh |
|---|---|---|
| 2026-12-22 | San'atkor bir vaqtda bir nechta leyblda bo'lishi mumkin | Har bir reliz egasi (mustaqil yoki aniq leybl) alohida; ruxsat va daromad reliz egasi orqali |
| 2026-12-22 | DB backup'lari Cloudflare R2'da, shifrlangan holda saqlanadi | WAL-G (libsodium) + rclone crypt. Shaxsiy ma'lumotlar lokalizatsiyasi bo'yicha yurist xulosasi olinishi tavsiya etiladi (docs/legal/README.md) |
| 2026-12-22 | OTP kodlarini platformaning o'zi yaratadi va tekshiradi; OnlineGroup faqat SMS transporti sifatida | Eskiz/Playmobile/OnlineGroup o'rtasida avtomatik o'tish uchun |
| 2026-12-22 | Integratsiya kalitlari (SMS, to'lov, OAuth, SMTP, push) deploydan keyin admin paneldagi super admin "Integratsiyalar" sahifasidan kiritiladi | Shifrlangan holda DB'da, faqat yozish mumkin, step-up + to'lov kalitlari uchun ikki kishilik tasdiq. Infra kalitlari (DB, JWT, shifrlash) faqat server muhitida (sops) |
| 2026-12-22 | Huquqiy hujjatlar namunasi lex.uz asosida tayyorlanadi, yurist ko'rib chiqadi | docs/legal/ |
| 2026-12-22 | Merchant, SMS, do'kon hisoblari va brend (logotip) deploydan keyin | |
| 2026-12-22 | Mobil offline: shifrlangan HLS yuklanib, qurilmada AES-GCM bilan shifrlangan bitta M4A faylga qayta o'raladi (lokal HLS emas) | RNTP iOS'da kalit uchun resource-loader yo'q; M4A ikkala platformada seek bilan ishlaydi. Tafsilot: apps/mobile/README.md "Offline HLS" |
| 2026-12-24 | Navbat oxirida "Keyingi" (mobil): takrorlash o'chiq bo'lsa ijro muloyim to'xtaydi (pauza + trek boshiga), avtoijro/radio yo'q | SPEC va OQIM.md avtomatik davomiy oqimni belgilamaydi — to'lqin faqat foydalanuvchi tanlovi ("Shu trekdan to'lqin"). Bosish skip hisoblanadi: bepul tarifda soatlik limit tekshiriladi va sarflanadi (limit tugagan bo'lsa — skip limiti oynasi). Keyingi trek yo'qligi uchun hisob faqat klientda. To'lqin navbatida (fonda to'ldiriladi) to'xtatilmaydi. `apps/mobile/src/player/store.ts` `stopAtQueueEnd` |
| 2026-12-24 | Mobil audio sifati: standart "auto" — tarif ruxsat bergan eng yuqori (`/player/entitlements.maxQuality`); qo'lda tanlov tarif chegarasi bilan cheklanadi | Profil yorlig'i amaldagi sifatni ko'rsatadi. Eski saqlangan `normal` (avvalgi qat'iy standart) `auto` ga ko'chiriladi. Bepul tarifda qulflangan variant Premium upsell oynasini ochadi |
