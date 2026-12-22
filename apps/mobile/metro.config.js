// Expo SDK 52+ monorepo'ni avtomatik aniqlaydi (watchFolders va nodeModulesPaths).
// pnpm'ning izolyatsiyalangan node_modules tuzilmasi SDK 54+ da qo'llab-quvvatlanadi,
// shuning uchun qo'shimcha sozlama kerak emas. Bu fayl kelajakdagi o'zgarishlar uchun.
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

module.exports = config;
