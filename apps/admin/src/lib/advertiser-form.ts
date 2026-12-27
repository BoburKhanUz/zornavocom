import { advertiserUpsertSchema } from '@zornavo/shared';
import type { AdvertiserInput } from './api-ext/gaps';

/** Reklama beruvchi formasi (bo'sh satr — "yo'q"). */
export interface AdvertiserForm {
  name: string;
  legalName: string;
  taxId: string;
  contactEmail: string;
  contactPhone: string;
  status: 'pending' | 'active' | 'suspended';
}

/** Forma → API tanasi: bo'sh ixtiyoriy maydonlar `null` (PATCH'da tozalash uchun). */
export function toAdvertiserInput(f: AdvertiserForm): AdvertiserInput {
  const opt = (v: string) => (v.trim() ? v.trim() : null);
  return {
    name: f.name.trim(),
    legalName: opt(f.legalName),
    taxId: opt(f.taxId),
    contactEmail: opt(f.contactEmail),
    contactPhone: opt(f.contactPhone),
    status: f.status,
  };
}

/** Xatolar xaritasi (maydon → true) — umumiy Zod sxemasi (`advertiserUpsertSchema`) bilan tekshiriladi. */
export function advertiserErrors(f: AdvertiserForm): Partial<Record<keyof AdvertiserForm, true>> {
  const r = advertiserUpsertSchema.safeParse(toAdvertiserInput(f));
  if (r.success) return {};
  const out: Partial<Record<keyof AdvertiserForm, true>> = {};
  for (const i of r.error.issues) out[i.path[0] as keyof AdvertiserForm] = true;
  return out;
}
