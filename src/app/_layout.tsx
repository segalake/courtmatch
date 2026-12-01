import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useApp } from '../lib/store';
import { useTheme } from '../components/ui';
import { WebAlertHost } from '../components/WebAlertHost';

export default function RootLayout() {
  const t = useTheme();
  const [hydrated, setHydrated] = useState(useApp.persist.hasHydrated());
  const onboarded = useApp((s) => s.onboarded);
  const refreshWeather = useApp((s) => s.refreshWeather);

  useEffect(() => {
    const unsub = useApp.persist.onFinishHydration(() => setHydrated(true));
    return unsub;
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    refreshWeather().catch(() => undefined);
    if (!onboarded) router.replace('/onboarding');
  }, [hydrated, onboarded, refreshWeather]);

  // Tapping a reminder opens the match.
  useEffect(() => {
    try {
      const sub = Notifications.addNotificationResponseReceivedListener((r) => {
        const id = r.notification.request.content.data?.matchId;
        if (typeof id === 'string') router.push(`/match/${id}`);
      });
      return () => sub.remove();
    } catch {
      return undefined;
    }
  }, []);

  if (!hydrated) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg }}>
        <ActivityIndicator color={t.primary} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.card },
          headerTintColor: t.text,
          contentStyle: { backgroundColor: t.bg },
          headerBackTitle: 'Back',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ title: 'Welcome', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="match/[id]" options={{ title: 'Match' }} />
        <Stack.Screen name="cancel/[id]" options={{ title: 'Cancel & find alternatives', presentation: 'modal' }} />
        <Stack.Screen name="find" options={{ title: 'Find matches' }} />
        <Stack.Screen name="progress" options={{ title: 'My trajectory' }} />
        <Stack.Screen name="level" options={{ title: 'Level assessment' }} />
        <Stack.Screen name="admin" options={{ title: 'Admin · Divisions' }} />
        <Stack.Screen name="prizes" options={{ title: 'Prize money' }} />
        <Stack.Screen name="feedback" options={{ title: 'Feedback' }} />
        <Stack.Screen name="ideas" options={{ title: 'Growth ideas' }} />
        <Stack.Screen name="offers" options={{ title: 'Invitations' }} />
        <Stack.Screen name="+not-found" options={{ headerShown: false }} />
      </Stack>
      <WebAlertHost />
    </SafeAreaProvider>
  );
}
