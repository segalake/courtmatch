import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useApp } from '../lib/store';
import { useTheme } from '../components/ui';
import { WebAlertHost } from '../components/WebAlertHost';
import { backendConfigured, supabase } from '../lib/supabase';
import { remote, subscribe } from '../lib/remote';
import { getPushToken } from '../lib/device';
import type { Session } from '@supabase/supabase-js';

export default function RootLayout() {
  const t = useTheme();
  const [hydrated, setHydrated] = useState(useApp.persist.hasHydrated());
  const onboarded = useApp((s) => s.onboarded);
  const refreshWeather = useApp((s) => s.refreshWeather);

  useEffect(() => {
    const unsub = useApp.persist.onFinishHydration(() => setHydrated(true));
    return unsub;
  }, []);

  // Demo mode (no backend configured): local data, onboarding on first launch.
  useEffect(() => {
    if (!hydrated) return;
    refreshWeather().catch(() => undefined);
    if (!backendConfigured && !onboarded) router.replace('/onboarding');
  }, [hydrated, onboarded, refreshWeather]);

  // Live mode: follow the Supabase session; load the league and stream changes while signed in.
  // undefined = not handled yet, null = signed out, string = signed-in user id
  const activeUser = useRef<string | null | undefined>(undefined);
  const unsubscribe = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!hydrated || !supabase) return;
    const handle = async (session: Session | null) => {
      const uid = session?.user.id ?? null;
      if (uid === activeUser.current) return; // token refreshes etc.
      activeUser.current = uid;
      unsubscribe.current?.();
      unsubscribe.current = null;
      if (!uid) {
        if (useApp.getState().live) useApp.getState().leaveLive();
        router.replace('/login');
        return;
      }
      try {
        await useApp.getState().goLive(uid);
        unsubscribe.current = subscribe(
          (slice) => useApp.getState().applySlice(slice),
          (e) => console.warn('sync', e.message),
        );
        const st = useApp.getState();
        router.replace(st.onboarded ? '/' : '/onboarding');
        refreshWeather().catch(() => undefined);
        getPushToken().then((tok) => { if (tok) remote.setPushToken(st.me, tok).catch(() => undefined); });
      } catch (e) {
        activeUser.current = undefined;
        Alert.alert('Could not load your league', (e as Error).message);
      }
    };
    supabase.auth.getSession().then(({ data }) => handle(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => { handle(session); });
    return () => {
      sub.subscription.unsubscribe();
      unsubscribe.current?.();
    };
  }, [hydrated, refreshWeather]);

  // Tapping a reminder opens the match.
  useEffect(() => {
    try {
      const sub = Notifications.addNotificationResponseReceivedListener((r) => {
        const data = r.notification.request.content.data ?? {};
        if (typeof data.matchId === 'string') router.push(`/match/${data.matchId}`);
        else if (typeof data.offerId === 'string') router.push('/offers');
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
 <Stack.Screen name="login" options={{ title: 'Sign in', headerBackVisible: false, gestureEnabled: false }} />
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
