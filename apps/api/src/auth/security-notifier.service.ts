import { Injectable, Logger } from '@nestjs/common';
import type { NotificationChannel, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Foydalanuvchiga yuboriladigan xavfsizlik hodisalari. i18n kaliti: `notifications.security.<event>`. */
export type SecurityEvent =
  | 'mfa_enabled'
  | 'mfa_replaced'
  | 'mfa_disabled'
  | 'mfa_recovery_codes_regenerated'
  | 'mfa_recovery_code_used'
  | 'mfa_enrolment_token_issued'
  | 'login_method_linked'
  | 'login_method_unlinked'
  | 'register_attempt_existing_email'
  | 'password_reset'
  | 'password_changed'
  | 'email_changed'
  | 'new_login';

/**
 * Xavfsizlik bildirishnomalari: ilova ichidagi bildirishnoma + email/push yetkazish navbati
 * (`notification_deliveries.status = pending` — worker yuboradi). Xato auth oqimini to'xtatmaydi, lekin logga yoziladi.
 */
@Injectable()
export class SecurityNotifier {
  private readonly logger = new Logger(SecurityNotifier.name);

  constructor(private readonly prisma: PrismaService) {}

  async notify(
    userId: string,
    event: SecurityEvent,
    params: Record<string, string | number | null> = {},
  ): Promise<void> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          email: true,
          telegramChat: { select: { blockedAt: true } },
          _count: { select: { pushTokens: true } },
        },
      });
      if (!user) return;
      const channels: NotificationChannel[] = ['in_app'];
      if (user.email) channels.push('email');
      if (user._count.pushTokens > 0) channels.push('push');
      if (user.telegramChat && !user.telegramChat.blockedAt) channels.push('telegram');
      await this.prisma.notification.create({
        data: {
          userId,
          type: 'system',
          titleKey: `notifications.security.${event}`,
          params: { ...params, at: new Date().toISOString() } as Prisma.InputJsonValue,
          data: { kind: 'security', event },
          deliveries: {
            create: channels.map((channel) => ({
              channel,
              status: channel === 'in_app' ? 'delivered' : 'pending',
            })),
          },
        },
      });
    } catch (err) {
      this.logger.error({ err, userId, event }, 'Xavfsizlik bildirishnomasi yozilmadi');
    }
  }
}
