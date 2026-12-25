import { Stack } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Login } from '../src/login';
import { SessionProvider, useMobile } from '../src/session-provider';
import { Banner, Body, color } from '../src/ui';

function Navigation() {
  const app = useMobile();
  const ready = app.phase === 'ready';
  return <View style={{ flex: 1 }}>
    <View style={{ flex: 1 }} accessibilityElementsHidden={app.privacyShield} importantForAccessibility={app.privacyShield ? 'no-hide-descendants' : 'auto'}>
    <Stack screenOptions={{ headerShown: false, animation: 'none' }}>
      <Stack.Protected guard={ready}><Stack.Screen name="(tabs)" /><Stack.Screen name="finance" /></Stack.Protected>
      <Stack.Protected guard={!ready}><Stack.Screen name="unlock" /></Stack.Protected>
    </Stack>
    {ready && app.needsLogin && <SafeAreaView edges={['bottom']} style={{ padding: 12, backgroundColor: color.bg }}>
      <Banner>Đăng nhập lại để gửi thay đổi. Bạn vẫn có thể xem dữ liệu lưu trên máy.</Banner><Login again />
    </SafeAreaView>}
    </View>
    {app.privacyShield && <View style={[StyleSheet.absoluteFillObject, { backgroundColor: color.bg, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16 }]}><ActivityIndicator color={color.teal} /><Body>Mở khóa TichSan để tiếp tục.</Body></View>}
  </View>;
}

export default function Root() {
  return <SafeAreaProvider><StatusBar style="dark" /><SessionProvider><Navigation /></SessionProvider></SafeAreaProvider>;
}
