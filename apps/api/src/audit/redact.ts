import { maskEmail, maskPhone } from '../common/security/mask.util';

/**
 * Audit (audit_logs.before/after/meta) va entity_changes.diff uchun PII redaksiyasi.
 * Qoidalar (kalit nomi bo'yicha, registrga sezgir emas, ichma-ich obyekt/massivlarda ham):
 *  - sirlar butunlay olib tashlanadi: parol, token, OTP kod, maxfiy kalit, shifrlangan (`...Enc`) maydonlar,
 *    karta/hisob raqamlari, PINFL/STIR, xom provayder javobi;
 *  - telefon va email maskalanadi (+99890***4567, u***@example.com);
 *  - shaxsiy erkin matn (ism, manzil, tug'ilgan sana, IP, user-agent) — "[redacted]";
 *  - ID'lar, statuslar, raqamlar, sanalar va boshqa texnik qiymatlar o'zgarmaydi.
 */
const DROP =
  /^(password|passwordhash|newpassword|oldpassword|token|accesstoken|refreshtoken|idtoken|captchatoken|secret|totpsecret|code|otp|recoverycodes?|hash|apikey|privatekey|signature|eimzosignature|cardnumber|pan|cvv|cvc|accountnumber|iban|pinfl|stir|inn|passport.*|rawpayload|payload|providertoken.*|.*enc)$/i;
const PHONE = /^(phone|invitephone|signerphone|contactphone|phonenumber|msisdn)$/i;
const EMAIL = /^(email|contactemail|inviteemail)$/i;
const PERSONAL =
  /^(fullname|firstname|lastname|holdername|legalname|address|birthdate|dateofbirth|ip|useragent)$/i;

export const REDACTED = '[redacted]';

export function redactAuditPayload<T>(value: T, depth = 0): T {
  if (value === null || value === undefined || depth > 8) return value;
  if (Array.isArray(value))
    return value.map((v) => redactAuditPayload(v, depth + 1)) as unknown as T;
  if (typeof value !== 'object' || value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (DROP.test(k)) continue;
    if (isDiffEntry(v)) out[k] = redactDiffEntry(k, v, depth);
    else if (PHONE.test(k))
      out[k] = typeof v === 'string' ? maskPhone(v) : v === null ? null : REDACTED;
    else if (EMAIL.test(k))
      out[k] = typeof v === 'string' ? maskEmail(v) : v === null ? null : REDACTED;
    else if (PERSONAL.test(k)) out[k] = v === null ? null : REDACTED;
    else out[k] = redactAuditPayload(v, depth + 1);
  }
  return out as T;
}

/** entity_changes.diff formati: {"field": {"from": x, "to": y}} — maydon nomi bo'yicha qiymatlar ham redaksiya. */
function isDiffEntry(v: unknown): v is { from: unknown; to: unknown } {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    Object.keys(v).length === 2 &&
    'from' in v &&
    'to' in v
  );
}

function redactDiffEntry(field: string, v: { from: unknown; to: unknown }, depth: number) {
  const one = (x: unknown) => {
    if (PHONE.test(field))
      return typeof x === 'string' ? maskPhone(x) : x === null ? null : REDACTED;
    if (EMAIL.test(field))
      return typeof x === 'string' ? maskEmail(x) : x === null ? null : REDACTED;
    if (PERSONAL.test(field)) return x === null ? null : REDACTED;
    return redactAuditPayload(x, depth + 1);
  };
  return { from: one(v.from), to: one(v.to) };
}
