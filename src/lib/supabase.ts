/**
 * Supabase client. The app runs in "live" mode when these build-time variables are set
 * (see .env.example); without them it stays in offline demo mode.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const backendConfigured = !!url && !!anonKey;
export const supabaseUrl = url;

export const supabase: SupabaseClient | null = backendConfigured
  ? createClient(url, anonKey, {
      auth: {
        // AsyncStorage on phones; on web it falls back to localStorage.
        storage: Platform.OS === 'web' ? undefined : AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

export function db(): SupabaseClient {
  if (!supabase) throw new Error('Backend not configured');
  return supabase;
}
