/**
 * uz-Cyrl qo'lda tuzatishlari: avtomatik transliteratsiya noto'g'ri chiqaradigan joylar.
 * Kalit — lug'at yo'li ('a.b.c'), qiymat — to'g'ri kirill matni. Qo'shgandan keyin: `pnpm --filter @zornavo/studio i18n:cyrl`.
 */
export const cyrlOverrides: Record<string, string> = {
  // "E" — explicit belgisi (ilovada lotin harfi bilan ko'rsatiladi)
  'wizard.explicit': '“E” — 18+ сўзлар бор',
};
