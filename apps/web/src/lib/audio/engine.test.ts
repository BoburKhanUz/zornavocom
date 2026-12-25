import { describe, expect, it } from 'vitest';
import { hlsFatalAction } from './engine';

const types = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError' };

describe('hlsFatalAction', () => {
  it("CDN 401/403 — muddati o'tgan imzo (cheksiz startLoad emas)", () => {
    expect(hlsFatalAction({ type: 'networkError', response: { code: 403 } }, types)).toBe(
      'expired',
    );
    expect(hlsFatalAction({ type: 'networkError', response: { code: 401 } }, types)).toBe(
      'expired',
    );
  });
  it('boshqa tarmoq xatolari — qayta yuklash; media — tiklash; qolgani — xato', () => {
    expect(hlsFatalAction({ type: 'networkError', response: { code: 0 } }, types)).toBe('retry');
    expect(hlsFatalAction({ type: 'networkError', response: { code: 502 } }, types)).toBe('retry');
    expect(hlsFatalAction({ type: 'networkError' }, types)).toBe('retry');
    expect(hlsFatalAction({ type: 'mediaError' }, types)).toBe('recoverMedia');
    expect(hlsFatalAction({ type: 'otherError' }, types)).toBe('error');
  });
});
