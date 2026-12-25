import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import {
  isMfaRequiredError,
  isValidMfaCode,
  mfaErrorKey,
  normalizeMfaCode,
  notifyMfaRequired,
  onMfaRequired,
  shouldSignalMfa,
} from './mfa';

const err = (statusCode: number, code: string) => new ApiError({ statusCode, code, message: 'x' });

describe('2FA mantiqi (SEC2-N01)', () => {
  it('TOTP: faqat 6 raqam', () => {
    expect(normalizeMfaCode(' 123 456 ', 'totp')).toBe('123456');
    expect(isValidMfaCode('123456', 'totp')).toBe(true);
    expect(isValidMfaCode('12345', 'totp')).toBe(false);
    expect(isValidMfaCode('12345a', 'totp')).toBe(false);
  });
  it("tiklash kodi: abcd-efgh ko'rinishiga keltiriladi", () => {
    expect(normalizeMfaCode('ABCD EFGH', 'recovery')).toBe('abcd-efgh');
    expect(normalizeMfaCode('abcd-efgh', 'recovery')).toBe('abcd-efgh');
    expect(isValidMfaCode('abcd-efgh', 'recovery')).toBe(true);
    expect(isValidMfaCode('abc', 'recovery')).toBe(false);
  });
  it('xato kodlari → i18n kalitlari', () => {
    expect(mfaErrorKey(err(400, 'MFA_INVALID_CODE'))).toBe('invalid');
    expect(mfaErrorKey(err(403, 'MFA_NOT_ENROLLED'))).toBe('notEnrolled');
    expect(mfaErrorKey(err(429, 'RATE_LIMITED'))).toBe('tooMany');
    expect(mfaErrorKey(err(401, 'UNAUTHORIZED'))).toBe('expired');
    expect(mfaErrorKey(err(0, 'NETWORK_ERROR'))).toBe('network');
    expect(mfaErrorKey(new Error('x'))).toBe('generic');
  });
  it("403 MFA_REQUIRED — global signal (auth yo'llaridan tashqari)", () => {
    expect(isMfaRequiredError(err(403, 'MFA_REQUIRED'))).toBe(true);
    expect(isMfaRequiredError(err(403, 'FORBIDDEN'))).toBe(false);
    expect(shouldSignalMfa('/me/playlists', 403, 'MFA_REQUIRED')).toBe(true);
    expect(shouldSignalMfa('/auth/mfa/verify', 403, 'MFA_REQUIRED')).toBe(false);
    expect(shouldSignalMfa('/me', 403, 'STEP_UP_REQUIRED')).toBe(false);
    const l = vi.fn();
    const off = onMfaRequired(l);
    notifyMfaRequired();
    off();
    notifyMfaRequired();
    expect(l).toHaveBeenCalledTimes(1);
  });
});
