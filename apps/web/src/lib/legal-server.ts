import type { LegalDocument, LegalSlug, Locale } from '@zornavo/shared';
import { cache } from 'react';
import { api, ApiError } from './api';

/**
 * Hujjatni server tomonda olish (metadata va sahifa bitta so'rovni bo'lishadi — React `cache`).
 * Hujjat e'lon qilinmagan (404) yoki API ishlamasa — `null` (sahifa zaxira matnini ko'rsatadi).
 */
export const loadLegalDocument = cache(
  async (slug: LegalSlug, locale: Locale): Promise<LegalDocument | null> => {
    try {
      return await api.legal.document(slug, locale);
    } catch (e) {
      if (e instanceof ApiError) return null;
      throw e;
    }
  },
);
