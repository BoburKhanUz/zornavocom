import {
  CREATOR_NOTIFICATION_TYPES,
  EDITABLE_NOTIFICATION_TYPES,
  visibleNotificationTypes,
} from '@/features/notifications/preferenceTypes';

describe('visibleNotificationTypes', () => {
  it('tinglovchiga studio turlarini (shartnoma, royalti, leybl…) ko‘rsatmaydi', () => {
    const types = visibleNotificationTypes(['listener']);
    for (const c of CREATOR_NOTIFICATION_TYPES) expect(types).not.toContain(c);
    expect(types).toEqual(
      expect.arrayContaining([
        'new_release',
        'comment_reply',
        'subscription',
        'payment',
        'support',
        'marketing',
      ]),
    );
    expect(types).not.toContain('system');
  });

  it('rollar hali yuklanmagan bo‘lsa — tinglovchi deb hisoblanadi', () => {
    expect(visibleNotificationTypes(undefined)).toEqual(visibleNotificationTypes(['listener']));
  });

  it('artist / leybl a’zosiga barcha tahrirlanadigan turlar', () => {
    expect(visibleNotificationTypes(['listener', 'artist'])).toEqual([
      ...EDITABLE_NOTIFICATION_TYPES,
    ]);
    expect(visibleNotificationTypes(['label_member'])).toEqual([...EDITABLE_NOTIFICATION_TYPES]);
  });
});
