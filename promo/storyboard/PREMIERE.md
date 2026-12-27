# Premyera videosi: «Taqdim etamiz»

38 soniya · 30 fps · 1140 kadr · 16:9 va 9:16 · ovoz: Davronbek (VoiceLab)

**Gʻoya: parda ochiladi.** Rasmiy taqdimot ohangida boshlanadi, 11-soniyada parda ortidan logo chiqadi va video
tezlashadi. Oxirida barcha muqovalar bitta javonga teriladi: «Siz sevgan musiqiy javon!»

| # | Vaqt | Ovoz | Kadrda | Harakat |
|---|---|---|---|---|
| 1 | 0–6.6 | Qadrli musiqa ixlosmandlari! Siz uzoq kutgan lahza keldi! | Metall parda, ustidan nur yuradi | Kamera sekin yaqinlashadi |
| 2 | 6.6–11 | Biz sizga yangi musiqa ilovasini taqdim etamiz! | Ustunlar burilib, orasidan oltin nur chiqadi | Nur kuchayadi, zarbadan oldin sukut |
| 3 | 11–13.4 | ZoʻrNavo! | Logo va nomi, nur portlashi | Musiqa toʻliq ochiladi, kamera logo ichiga kiradi |
| 4 | 13.4–15.9 | Milliy popdan maqomgacha, | Muqovalar tunneli, janr nomlari | Har janr ritmga tushadi |
| 5 | 15.9–18.5 | sevimli ohanglaringiz bir joyda! | Muqovalar telefon atrofida aylanadi | Tunnel telefonga yigʻiladi |
| 6 | 18.5–23.3 | Bitta tugma, va musiqa kayfiyatingizga moslashadi! | «Tinglash» bosiladi, nuqtali toʻlqin: Yoʻlda, Ishda, Sportda | Har kayfiyatda rang almashadi |
| 7 | 23.3–26.5 | Soʻzlari koʻz oldingizda, joʻr boʻling! | Aylanuvchi qoʻshiq matni, soʻng toʻliq oltin kadr | Soʻzlar ovozga mos yonadi |
| 8 | 26.5–32 | ZoʻrNavo! Siz sevgan musiqiy javon! | Muqovalar javonga teriladi, oʻrtada logo | Kamera orqaga chekinadi |
| 9 | 32–38 | Bugundan siz bilan! Marhamat, tinglang! | «Bugundan. Bepul.», Tinglash, zornavo.com | Tugma bosiladi, qorongʻilashadi |

## Eʼlon qilishdan oldin
- Sayt va ilova haqiqatan ishlayotgan boʻlishi kerak («Bugundan siz bilan»).
- «Bepul» faqat ishga tushirish bepul boʻlsa qoladi (`all_free_mode`).

## Texnika
- 3D sahna: three.js (`src/premiere/stage.ts`), nur va porlash: `post.ts`, yozuvlar: `Premiere.tsx`.
- Muqovalar toʻqima, `scripts/build-covers.py` chizadi. Logo shakli oʻzgarmagan.
- Vaqtlar manbasi: `premiere.json`.
