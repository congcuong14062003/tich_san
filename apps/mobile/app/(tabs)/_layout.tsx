import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { color } from '../../src/ui';

export default function Layout() {
  return <Tabs screenOptions={{ headerStyle: { backgroundColor: color.bg }, headerShadowVisible: false,
    headerTintColor: color.ink, headerTitleStyle: { fontWeight: '700' }, tabBarActiveTintColor: color.teal,
    tabBarInactiveTintColor: color.muted, tabBarStyle: { backgroundColor: color.paper, borderTopColor: color.line },
  }}>
    <Tabs.Screen name="index" options={{ title: 'Tổng quan', tabBarIcon: ({ color: tint, size }) => <Ionicons name="grid-outline" color={tint} size={size} /> }} />
    <Tabs.Screen name="assets" options={{ title: 'Tài sản', tabBarIcon: ({ color: tint, size }) => <Ionicons name="wallet-outline" color={tint} size={size} /> }} />
    <Tabs.Screen name="activity" options={{ title: 'Giao dịch', tabBarIcon: ({ color: tint, size }) => <Ionicons name="swap-horizontal-outline" color={tint} size={size} /> }} />
    <Tabs.Screen name="plans" options={{ title: 'Tích sản', tabBarIcon: ({ color: tint, size }) => <Ionicons name="trending-up-outline" color={tint} size={size} /> }} />
    <Tabs.Screen name="settings" options={{ title: 'Cá nhân', tabBarIcon: ({ color: tint, size }) => <Ionicons name="person-circle-outline" color={tint} size={size} /> }} />
  </Tabs>;
}
