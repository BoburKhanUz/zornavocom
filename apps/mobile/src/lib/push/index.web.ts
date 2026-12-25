/** Web (Expo web preview): native push yo'q. */
export const push = { sync: async () => 'denied' as const, unregister: async () => undefined };
export function syncPushToken() {}
export function listenNotificationOpens(
  _handler: (data: Record<string, unknown>) => void,
): () => void {
  return () => undefined;
}
