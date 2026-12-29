# Tezlik hisoboti

> Keyingi bosqich o'lchovlari: `FINAL_SEO_REPORT.md`.

Lighthouse 12, mobil profil. Eski (`main`, 4ac9b23) va yangi yig'ma **bitta mashinada**, bir xil namunaviy ma'lumot bilan
o'lchandi; 3 martadan o'rtacha (mediana). Bosh sahifada har versiyadan bittadan o'lchov xato bilan tugadi
(`NO_NAVSTART`), qolgan 2 tadan kichigi olindi. Mashinada GPU yo'q — bosh sahifadagi WebGL fon natijani yomonlashtiradi.

| Ko'rsatkich | Bosh: eski | Bosh: yangi | Trek: eski | Trek: yangi | Maqsad |
| --- | --- | --- | --- | --- | --- |
| Performance | 42 | 47 | 48 | 60 | — |
| FCP | 1,5 s | 1,5 s | 1,7 s | 1,5 s | — |
| LCP (Lighthouse modeli, sekin 4G) | 7,3 s | **8,1 s** | 7,6 s | 7,1 s | ≤ 2,5 s |
| LCP (haqiqiy chizilish, sekinlashtirilmagan) | 0,72 s | 0,59 s | 1,72 s | 0,56 s | — |
| TBT | 2 536 ms | 1 372 ms | 900 ms | 650 ms | — |
| CLS | 0,001 | 0,001 | 0,128 | 0,001 | ≤ 0,1 |
| Sahifa hajmi | 2 235 KB | 2 213 KB | 916 KB | 883 KB | — |

Alohida o'lchov (protsessor 4 barobar sekin, tarmoq cheklanmagan, bittadan): bosh sahifada asosiy matn 2,05 → 1,28 s, trekda
muqova 3,44 → 1,66 s.

## Xulosa

- **CLS maqsadga yetdi** (laboratoriyada). Trek ancha tez ko'rinadi.
- **LCP ≤ 2,5 s maqsadiga yetilmadi**: Lighthouse modeli bo'yicha 7–8 s, bosh sahifada model qiymati hatto sal yomonlashdi.
  Model matnni barcha JavaScript bajarilgach chizilgan deb hisoblaydi, brauzer esa uni ancha oldin chizadi. Asl
  sabab — umumiy JavaScript hajmi (~314 KB siqilgan holda har sahifada).
- **INP** o'lchanmagan: faqat haqiqiy foydalanuvchilarda ko'rinadi (Search Console → Core Web Vitals).
- Jonli serverda yangi versiya hali o'lchanmagan (chiqarilmagan).

## Nima qilindi

Birinchi ochilishda kirish animatsiyasi yo'q; ustuvor muqova JS'siz ko'rinadi; muqovalar WebP `srcset`; logotip alohida
keshlanadigan fayl; fon animatsiyasi bo'sh vaqtda boshlanadi va tinchda 30 kadr; CDN/API'ga oldindan ulanish;
yuklanish ekrani balandligi.

## Keyingi qadamlar

1. Umumiy JavaScript'ni kamaytirish (pleyer, HLS, animatsiya kutubxonasini kerak bo'lganda yuklash) — LCP uchun eng muhimi.
2. Cloudflare'da `cdn.zornavo.com/img/*` uchun Cache Rule (hisob egasi).
3. Matnlarni sahifa bo'yicha bo'lib yuborish.
