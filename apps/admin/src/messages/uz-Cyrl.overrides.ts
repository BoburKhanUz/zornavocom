/**
 * uz-Cyrl qo'lda tuzatishlari: avtomatik transliteratsiya noto'g'ri chiqaradigan joylar.
 * Kalit — lug'at yo'li ('a.b.c'), qiymat — to'g'ri kirill matni. Qo'shgandan keyin: `pnpm --filter @zornavo/admin i18n:cyrl`.
 */
export const cyrlOverrides: Record<string, string> = {
  // CSV ustun nomlari va qiymatlari — lotincha qoladi
  'import.csvHint': 'Устунлар: release_title, artist, track_title, isrc, genre, language, explicit, release_date, audio_file, cover_file',
};
