import { logSafePath } from './mask.util';

describe('logSafePath', () => {
  it("query va yo'ldagi maxfiy havola tokenlarini yashiradi", () => {
    expect(logSafePath('/billing/invites/abcDEF123_-xyz')).toBe('/billing/invites/[REDACTED]');
    expect(logSafePath('/v1/playlists/shared/tok123?x=1')).toBe('/v1/playlists/shared/[REDACTED]');
    expect(logSafePath('/playlists/0190a3b4-0000-7000-8000-000000000000')).toBe(
      '/playlists/0190a3b4-0000-7000-8000-000000000000',
    );
    expect(logSafePath('/auth/email/verify?token=secret')).toBe('/auth/email/verify');
    expect(logSafePath(undefined)).toBeUndefined();
  });
});
