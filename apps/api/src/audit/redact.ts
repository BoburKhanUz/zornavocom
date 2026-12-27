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
  // Object.fromEntries: foydalanuvchi bergan `__proto__` kaliti prototipni almashtirmaydi.
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([k]) => !DROP.test(k))
      .map(([k, v]) => [k, redactField(k, v, depth)]),
  ) as T;
}

function redactField(k: string, v: unknown, depth: number): unknown {
  if (isDiffEntry(v)) return redactDiffEntry(k, v, depth);
  if (PHONE.test(k)) return typeof v === 'string' ? maskPhone(v) : v === null ? null : REDACTED;
  if (EMAIL.test(k)) return typeof v === 'string' ? maskEmail(v) : v === null ? null : REDACTED;
  if (PERSONAL.test(k)) return v === null ? null : REDACTED;
  return redactAuditPayload(v, depth + 1);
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
