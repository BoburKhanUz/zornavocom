# ZoʻrNavo promo videosi

Remotion loyihasi: bitta manbadan 16:9 (1920×1080) va 9:16 (1080×1920), 30 fps.
pnpm workspace'ga kirmaydi — ilova yigʻilishi va deploy'ga taʼsir qilmaydi.

**Holati:** ssenariy, storyboard va uslub namunalari tayyor (`previews/uslub`); animatsiya va render hali yoʻq.

```bash
cd promo && npm ci --ignore-scripts
```

## Qoidalar
- Reklamada haqiqiy sanʼatkorlar nomi va qoʻshiqlari ishlatilmaydi (demo maʼlumotlarda ular bor) — toʻqima ijrochilar qoʻyiladi.
- Logo shakli oʻzgarmaydi; ranglar va shrift `@zornavo/brand` dan.
- Remotion litsenziyasi: jismoniy shaxs va kichik jamoalarga bepul, kattaroq kompaniyaga pullik boʻlishi mumkin (remotion.dev/license).

## Oʻrganilgan skilllar
- [video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) — Apache 2.0
- [agent-skill-remotion-motion-graphics](https://github.com/Boriwatopal/agent-skill-remotion-motion-graphics) — MIT

## Skriptlar
- `node scripts/capture.js` — ilova ekranlarini 3x sifatda oladi, ijrochi nomlarini toʻqimaga almashtiradi.
- `node scripts/stills.mjs <papka> [kompozitsiya:kadr,...]` — tekshiruv kadrlari.
- `python3 scripts/build-vo.py <chiqish.wav>` — ovozni storyboard vaqtlariga joylaydi.
