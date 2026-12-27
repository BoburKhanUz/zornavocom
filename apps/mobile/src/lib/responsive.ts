/**
 * Ekran o'lchamiga bog'liq sof hisob-kitoblar (test qilinadi). Komponentlar o'lchamni `useWindowDimensions()` dan oladi
 * (aylantirish, iPad Split View, Android ko'p oyna va foldable'da yangilanadi) — `Dimensions.get` modul yuklanishida emas.
 */

/** Android `sw600dp` / iPad: eng qisqa tomoni 600 dp dan katta ekran planshet hisoblanadi. */
export const TABLET_MIN_SIDE = 600;

/** Planshetda matnli/ro'yxatli kontent shu kenglikdan cho'zilmaydi (`layout.maxContentWidth`). */
export const CONTENT_MAX_WIDTH = 720;

/** Kartalar panjarasi (janrlar, kayfiyatlar, qidiruv) uchun maksimal kenglik. */
export const GRID_MAX_WIDTH = 1000;

export interface Size {
  width: number;
  height: number;
}

/** Fizik ekran (oyna emas) planshetmi: foldable ochilganda true, yopilganda false. */
export function isTabletScreen(screen: Size): boolean {
  return Math.min(screen.width, screen.height) >= TABLET_MIN_SIDE;
}

/**
 * Telefonlar faqat portret rejimida ishlaydi (docs/DECISIONS.md, "Mobil: telefon — portret, planshet — aylanadi"),
 * planshet va ochilgan foldable — erkin aylanadi.
 */
export function shouldLockPortrait(screen: Size): boolean {
  return !isTabletScreen(screen);
}

/** Panjara ustunlari soni oyna kengligiga qarab: telefon 2, kichik planshet 3, katta planshet 4. */
export function gridColumns(width: number): number {
  if (width >= 900) return 4;
  if (width >= TABLET_MIN_SIDE) return 3;
  return 2;
}

/** Bitta panjara katagining kengligi (yon padding va oraliqlar hisobga olinadi, juda keng ekranda cheklanadi). */
export function gridTileWidth(width: number, padding = 16, gap = 12): number {
  const columns = gridColumns(width);
  const usable = Math.min(width, GRID_MAX_WIDTH) - padding * 2 - (columns - 1) * gap;
  return Math.floor((usable / columns) * 100) / 100;
}

/**
 * ScrollView ichidagi maydon klaviatura ochilganda ko'rinishi uchun kerakli yangi `scrollY`. `null` — siljitish shart emas.
 * `fieldTop`/`fieldBottom` — kontent boshidan (scroll offset hisobga olinmagan) koordinatalar, `visibleHeight` —
 * klaviaturadan tepada qolgan scroll maydoni balandligi.
 */
export function scrollToReveal({
  fieldTop,
  fieldBottom,
  scrollY,
  visibleHeight,
  margin = 24,
}: {
  fieldTop: number;
  fieldBottom: number;
  scrollY: number;
  visibleHeight: number;
  margin?: number;
}): number | null {
  if (visibleHeight <= 0) return null;
  const viewTop = scrollY;
  const viewBottom = scrollY + visibleHeight;
  if (fieldTop - margin >= viewTop && fieldBottom + margin <= viewBottom) return null;
  // Maydon pastda qolgan bo'lsa — uni ko'rinadigan qismning pastiga; juda baland bo'lsa — tepasiga tekislanadi.
  const target =
    fieldBottom - fieldTop + margin * 2 > visibleHeight || fieldTop - margin < viewTop
      ? fieldTop - margin
      : fieldBottom + margin - visibleHeight;
  return Math.max(0, Math.round(target));
}

/**
 * Kirish ekranidagi telefon maydoni ("+998 | 90 123 45 67 ✓") bitta qatorga sig'ishi uchun: 320 dp telefonda yoki katta
 * shriftda chekka joylar qisqaradi, juda tor bo'lsa bayroq olinadi. Aks holda TextInput raqam boshini ("90") kesib qo'yadi.
 */
export function phoneFieldFit(width: number, fontScale: number) {
  const maxScale = width < 360 ? 1.2 : 1.4;
  const effective = width / Math.min(Math.max(fontScale, 1), maxScale);
  return { tight: effective < 375, showFlag: effective >= 310, maxScale };
}

/**
 * Yonida tugma/yorliq turgan matnning eng kichik kengligi: shu joy yetmasa qator keyingisiga o'tadi (`flexWrap`).
 * `minWidth` ga beriladi, `flexBasis` ga emas: Yoga qisqara oladigan elementni ko'chirmaydi, siqadi (brauzer ko'chiradi).
 */
export function textBasis(base: number, fontScale: number) {
  return Math.round(base * Math.min(Math.max(fontScale, 1), 1.5));
}
