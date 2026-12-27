# ZoʻrNavo promo videosi

Remotion loyihasi: bitta manbadan 16:9 (1920×1080) va 9:16 (1080×1920), 30 fps.
pnpm workspace'ga kirmaydi — ilova yigʻilishi va deploy'ga taʼsir qilmaydi.

**Holati:** 33 soniyalik video ikkala formatda tayyor. Vaqtlar manbasi — `storyboard/timeline.json`.

```bash
cd promo && npm ci --ignore-scripts
python3 scripts/build-audio.py        # ovoz + musiqa + SFX → public/audio/mix.wav (numpy, scipy, ffmpeg kerak)
node scripts/render.mjs 16x9          # → renders/app-promo-16x9.mp4
node scripts/render.mjs 9x16          # → renders/app-promo-9x16.mp4 (--nomusic — musiqasiz)

# Premyera videosi (38 s, 3D): storyboard/PREMIERE.md, vaqtlar storyboard/premiere.json
python3 scripts/build-audio.py storyboard/premiere.json
CRF=18 node scripts/render.mjs 16x9 --premiere   # → renders/app-premiere-16x9.mp4
CRF=18 node scripts/render.mjs 9x16 --premiere   # → renders/app-premiere-9x16.mp4
```

## Ovoz
- Diktor: VoiceLab, "Davronbek" ovozi (`assets/voice`).
- Musiqa: "House Vibez" — Lily J, Mixkit Stock Music Free License.
- SFX: manbalari `public/audio/sfx/FREESOUND-CREDITS.md` da, qolganlari oʻz skriptimiz bilan sintez qilingan.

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
