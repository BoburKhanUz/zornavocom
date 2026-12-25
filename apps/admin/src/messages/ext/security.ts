import type { DeepStrings } from '@zornavo/panel-ui';

/** "security" bo'limi matnlari (uz-Latn asosiy; uz-Cyrl avtomatik transliteratsiya). Asosiy lug'atga `xSecurity` nomi bilan qo'shiladi. */
export const securityUz = {
  inviteHint:
    'Foydalanuvchi avval ZoʻrNavo’da roʻyxatdan oʻtgan boʻlishi kerak. Ikkinchi admin tasdiqlagach rol beriladi.',
  enforcement: 'IP cheklovi (admin panel)',
  enforced: 'Faol',
  notEnforced: 'Oʻchirilgan',
  ipAllowed: 'IP manzilingiz roʻyxatda',
  ipNotAllowed: 'IP manzilingiz roʻyxatda yoʻq',
  breakGlass:
    'Roʻyxat boʻsh boʻlsa cheklov ishlamaydi. Favqulodda holatda server muhitida ADMIN_IP_ALLOWLIST_BREAK_GLASS=true qoʻying.',
  addYourIp:
    'Cheklovni yoqishdan oldin joriy IP manzilingizni ({ip}) qoʻshing — aks holda oʻzingizni bloklab qoʻyasiz.',
  auditSearchHint: 'Amal, obyekt yoki admin',
  from: 'Dan',
  to: 'Gacha',
};
export const securityRu: DeepStrings<typeof securityUz> = {
  inviteHint:
    'Пользователь должен быть зарегистрирован в ZoʻrNavo. Роль выдаётся после подтверждения вторым администратором.',
  enforcement: 'Ограничение по IP (админ-панель)',
  enforced: 'Включено',
  notEnforced: 'Выключено',
  ipAllowed: 'Ваш IP в списке',
  ipNotAllowed: 'Вашего IP нет в списке',
  breakGlass:
    'При пустом списке ограничение не действует. В экстренном случае задайте ADMIN_IP_ALLOWLIST_BREAK_GLASS=true в окружении сервера.',
  addYourIp: 'Перед включением добавьте свой текущий IP ({ip}) — иначе вы заблокируете себя.',
  auditSearchHint: 'Действие, объект или администратор',
  from: 'С',
  to: 'По',
};
export const securityEn: DeepStrings<typeof securityUz> = {
  inviteHint:
    'The user must already be registered on ZoʻrNavo. The role is granted after a second admin approves.',
  enforcement: 'IP restriction (admin panel)',
  enforced: 'On',
  notEnforced: 'Off',
  ipAllowed: 'Your IP is on the list',
  ipNotAllowed: 'Your IP is not on the list',
  breakGlass:
    'An empty list is never enforced. In an emergency set ADMIN_IP_ALLOWLIST_BREAK_GLASS=true in the server environment.',
  addYourIp: 'Add your current IP ({ip}) before enabling — otherwise you will lock yourself out.',
  auditSearchHint: 'Action, target or admin',
  from: 'From',
  to: 'To',
};
