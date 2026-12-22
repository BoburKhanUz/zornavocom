/** Web (Expo web preview): native push yo'q. */
export const push = { sync: async () => 'denied' as const, unregister: async () => undefined };
export function syncPushToken() {}
