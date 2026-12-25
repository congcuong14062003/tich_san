import type { ExpoConfig } from 'expo/config';

const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
const developmentHttp = process.env.TICHSAN_MOBILE_DEV_HTTP === '1';
const googleServicesFile = process.env.TICHSAN_GOOGLE_SERVICES_FILE;

const config: ExpoConfig = {
  name: 'TichSan', slug: 'tichsan', scheme: 'tichsan', version: '0.1.0',
  orientation: 'portrait', platforms: ['android', 'ios'],
  android: { package: 'vn.tichsan.app', allowBackup: false, ...(googleServicesFile ? { googleServicesFile } : {}) },
  ios: { bundleIdentifier: 'vn.tichsan.app', supportsTablet: true },
  plugins: [
    'expo-router', 'expo-notifications',
    ['expo-image-picker', { photosPermission: 'Chọn ảnh để đính kèm hóa đơn của bạn.', cameraPermission: 'Chụp hóa đơn để lưu vào giao dịch.', microphonePermission: false }],
    ['expo-sqlite', { useSQLCipher: true }],
    ['expo-secure-store', { faceIDPermission: 'Cho phép TichSan mở khóa dữ liệu trên thiết bị bằng Face ID.' }],
    ['expo-build-properties', { android: { usesCleartextTraffic: developmentHttp } }],
    ...(process.platform === 'win32' ? ['./plugins/short-android-paths'] : []),
  ],
  extra: projectId ? { eas: { projectId } } : {},
};

export default config;
