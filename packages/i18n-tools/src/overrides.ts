/**
 * API xato matnlari kirill nusxasidagi qo'lda tuzatishlar (avtomatik transliteratsiya noto'g'ri chiqaradigan so'zlar).
 * Kalit — xato kodi.
 */
export const apiErrorCyrlOverrides: Record<string, string> = {};

/** Umumiy validatsiya matnlari (`validation-messages.ts`) kirill nusxasidagi tuzatishlar. Kalit — validatsiya kodi. */
export const validationCyrlOverrides: Record<string, string> = {
  MFA_CODE_INVALID: '6 рақамли код ёки захира кодни (xxxx-xxxx) киритинг',
};
