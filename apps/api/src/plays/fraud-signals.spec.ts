import { exceedsTrackDuration, isBotUserAgent, overlapsTooMuch } from './fraud-signals';
import { uuidv7 } from './uuidv7';

describe('fraud signals', () => {
  it('bot UA', () => {
    expect(isBotUserAgent('curl/8.1')).toBe(true);
    expect(isBotUserAgent('python-requests/2.31')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Zornavo/1.0')).toBe(false);
    expect(isBotUserAgent(null)).toBe(false);
  });

  it('trek davomiyligidan oshish', () => {
    expect(exceedsTrackDuration(200_000, 180_000)).toBe(false);
    expect(exceedsTrackDuration(400_000, 180_000)).toBe(true);
  });

  it('ustma-ust tinglash', () => {
    const base = { start: 0, end: 180_000 };
    expect(overlapsTooMuch(base, [{ start: 175_000, end: 360_000 }])).toBe(false); // crossfade
    expect(overlapsTooMuch(base, [{ start: 10_000, end: 170_000 }])).toBe(true);
  });

  it('uuidv7 formati va vaqt tartibi', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
});
