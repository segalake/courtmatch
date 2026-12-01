import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/tabs';
import React from 'react';
import { useTheme, type IconName } from '../../components/ui';
import { useApp } from '../../lib/store';

const icon = (name: IconName) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} size={size} color={color as string} />;

export default function TabsLayout() {
  const t = useTheme();
  const me = useApp((s) => s.me);
  const pending = useApp((s) => s.matches.filter((m) =>
    (m.playerA === me || m.playerB === me) &&
    ((m.status === 'proposed' && !m.confirmations[me]) || (m.status === 'completed' && m.score && !m.score.confirmedBy && m.score.submittedBy !== me))).length);
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.sub,
        tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border },
        headerStyle: { backgroundColor: t.card },
        headerTintColor: t.text,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('tennisball') }} />
      <Tabs.Screen name="availability" options={{ title: 'Availability', tabBarIcon: icon('calendar') }} />
      <Tabs.Screen name="matches" options={{ title: 'Matches', tabBarIcon: icon('people'), tabBarBadge: pending || undefined }} />
      <Tabs.Screen name="rankings" options={{ title: 'Rankings', tabBarIcon: icon('trophy') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('menu') }} />
    </Tabs>
  );
}
