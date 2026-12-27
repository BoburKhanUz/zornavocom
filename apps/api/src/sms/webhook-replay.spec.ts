import {
  parseWebhookTimestamp,
  timestampWithinWindow,
  webhookSeenKey,
  webhookTimestamp,
} from './webhook-replay';

describe('SEC2-N04 webhook replay', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');

  it("vaqt tamg'asi formatlari: soniya, ms, ISO", () => {
    expect(parseWebhookTimestamp(String(now / 1000))).toBe(now);
    expect(parseWebhookTimestamp(now)).toBe(now);
    expect(parseWebhookTimestamp('2026-12-22T12:00:00Z')).toBe(now);
    expect(parseWebhookTimestamp('abc')).toBeNaN();
  });

  it("±5 daqiqa oynasi; tamg'a yo'q bo'lsa o'tadi", () => {
    expect(timestampWithinWindow(undefined, now)).toBe(true);
    expect(timestampWithinWindow(now / 1000 - 299, now)).toBe(true);
    expect(timestampWithinWindow(now / 1000 + 301, now)).toBe(false);
    expect(timestampWithinWindow(now - 301_000, now)).toBe(false);
    expect(timestampWithinWindow('garbage', now)).toBe(false);
  });

  it("sarlavha tanadan ustun; kalit ID yoki imzo xeshi bo'yicha", () => {
    expect(webhookTimestamp({ 'x-timestamp': '123' }, { timestamp: 456 })).toBe('123');
    expect(webhookTimestamp({}, { timestamp: 456 })).toBe(456);
    const byId = webhookSeenKey('og', { 'x-event-id': 'e1' }, {}, 'sig');
    expect(byId).toBe(webhookSeenKey('og', {}, { event_id: 'e1' }, 'other'));
    expect(webhookSeenKey('og', {}, {}, 'ABC')).toBe(webhookSeenKey('og', {}, {}, 'abc'));
    expect(webhookSeenKey('og', {}, {}, 'abc')).not.toBe(byId);
  });
});
