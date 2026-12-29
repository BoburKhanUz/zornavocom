# AI qidiruv (AEO / GEO / LLMO)

## Tayyorlik

| Shart | Holat |
| --- | --- |
| AI botlariga ruxsat | GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot ommaviy sahifalarni o'qiy oladi (jonli saytda 200) |
| JavaScript'siz o'qilishi | Trek, albom, artist, janr, chart, bosh sahifa matni HTML'da (chiqarilgandan keyin) |
| Obyektlar bog'lanishi | JSON-LD'da trek → artist → albom bir xil `@id` bilan; sayt → tashkilot |
| Aniq javob | Tavsifda kim, nima, janr, davomiylik, yil bitta jumlada |
| Tillar | 4 tilda alohida manzil |

## Ataylab qilinmagan

- **llms.txt** — yirik qidiruv tizimlari undan foydalanishini tasdiqlamagan; sitemap va HTML shu vazifani bajaradi.
- **FAQPage** — saytda savol-javob sahifasi yo'q.
- **AI uchun sun'iy matn** — yozilmagan.
- **`sameAs`** — rasmiy ijtimoiy tarmoq manzillari berilmagan; ular ochilsa `structured-data.ts` ga qo'shiladi.

## Cheklovlar

- AI javoblarida chiqish kafolatlanmaydi va o'lchanmagan.
- Katalog hali kichik. Eng katta foyda: ko'proq qo'shiq, artist bio'si va rasmi (hozir artistda bio va rasm yo'q bo'lsa
  tavsif shablondan olinadi), qo'shiq matnlari.
- Chart hozir bo'sh: u tinglashlar yig'ilgach to'ladi.
