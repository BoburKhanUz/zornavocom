import { applyPrivateSession, publicPreferences, supporterBadgesVisible } from './preferences';

describe('users.preferences', () => {
  it("qo'llab-quvvatlovchi nishonlari: standart ko'rinadi, faqat aniq false yashiradi", () => {
    expect(supporterBadgesVisible(null)).toBe(true);
    expect(supporterBadgesVisible({})).toBe(true);
    expect(supporterBadgesVisible([])).toBe(true);
    expect(supporterBadgesVisible({ showSupporterBadges: true })).toBe(true);
    expect(supporterBadgesVisible({ showSupporterBadges: 'false' })).toBe(true);
    expect(supporterBadgesVisible({ showSupporterBadges: false })).toBe(false);
  });

  it('publicPreferences showSupporterBadges ni qaytaradi; shaxsiy seans almashganda saqlanadi', () => {
    expect(publicPreferences({}).showSupporterBadges).toBe(true);
    const hidden = { showSupporterBadges: false, audioQuality: 'high' };
    expect(publicPreferences(hidden)).toMatchObject({
      audioQuality: 'high',
      showSupporterBadges: false,
      privateSession: false,
    });
    const withSession = applyPrivateSession(hidden, true, 6);
    expect(publicPreferences(withSession)).toMatchObject({
      showSupporterBadges: false,
      privateSession: true,
    });
  });
});
