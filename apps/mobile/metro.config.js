// Expo SDK 52+ monorepo'ni avtomatik aniqlaydi (watchFolders va nodeModulesPaths).
// pnpm'ning izolyatsiyalangan node_modules tuzilmasi SDK 54+ da qo'llab-quvvatlanadi.
const { getDefaultConfig } = require('expo/metro-config');
const { mocksEnabled, withMockAssetStubs } = require('./metro-mock-assets');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Mock muqovalar va demo audio faqat EXPO_PUBLIC_USE_MOCKS=true build'da (metro-mock-assets.js).
config.resolver.resolveRequest = withMockAssetStubs(config.resolver.resolveRequest, mocksEnabled());

module.exports = config;
