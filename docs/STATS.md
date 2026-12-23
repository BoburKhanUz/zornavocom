# Studio statistikasi: noyob tinglovchilar (I-3)

Studio boshqaruv panelidagi "Tinglovchilar" ko'rsatkichi tanlangan davrda kamida bitta hisoblangan tinglash qilgan **noyob** foydalanuvchilar soni.
Tinglash `counted AND NOT fraud_flagged` bo'lsa hisoblanadi.

Bu ta'rif quyidagilarga qo'llanadi:
- jami ko'rsatkich va oldingi davr bilan taqqoslash;
- grafikning har bir bo'lagi (kun, hafta yoki oy);
- top treklar ro'yxatida har bir trek;
- bitta trek yoki reliz sahifasi.

## Nima uchun kunlik agregatlar yetmaydi

`daily_track_stats.unique_listeners` qiymati faqat bitta kun va bitta trek ichida noyob.
Ularni yig'ib chiqsak, bir odam bir necha marta sanaladi. Masalan, 1 tinglovchi 2 trekni tinglasa, natija 2 bo'ladi. Shu odam 2 kun tinglasa ham 2 bo'ladi. ACCEPTANCE-REPORT I-3 aynan shu xatoni topgan.

## Hisoblash usuli

Hisob `StudioStatsService.distinctListeners`, `distinctListenersByBucket` va `distinctListenersPerTrack` metodlarida bajariladi.

So'rov:

```sql
count(DISTINCT user_id) FROM play_events
WHERE track_id = ANY(:tracks) AND occurred_at >= :from AND occurred_at < :to AND counted AND NOT fraud_flagged
```

## Masshtab

So'rov tezkor qoladi, chunki:
- `play_events` oyma-oy partitsiyalangan;
- so'rov `(track_id, occurred_at)` indeksidan foydalanadi va faqat davrga tushgan partitsiyalarni o'qiydi;
- eng uzun davr 365 kun;
- natija Redis'da `LISTENERS_CACHE_TTL_SEC` = 600 soniya saqlanadi. Kesh kaliti treklar to'plami, davr va bo'lak turidan yasaladi.

Agar bir artistning bir yillik hodisalari juda ko'payib, bu so'rov sekinlashsa, keyingi qadam HyperLogLog bo'ladi.
Har kuni har bir trek va artist uchun HLL sketch saqlanadi (`postgresql-hll` yoki Redis `PFADD`/`PFMERGE`), davr uchun esa sketchlar birlashtiriladi.
API javobining shakli o'zgarmaydi.

## Xom hodisalar saqlanmagan davr

`play_events_hot_months` sozlamasidan eski partitsiyalar arxivlanib o'chiriladi. Masalan, 365 kunlik davrning "oldingi davr" qismi shunday bo'lishi mumkin.
Bunday davrda qiymat pastki chegaradan kam ko'rsatilmaydi. Pastki chegara — kun va trek bo'yicha eng katta `unique_listeners`, ya'ni haqiqiy noyob sondan katta bo'lishi mumkin emas.
