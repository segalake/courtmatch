/**
 * Voice input with fallbacks, so the mic works everywhere:
 *  1. "native": the phone's own recognizer (Siri / Google) via expo-speech-recognition.
 *     Needs the full app build (not Expo Go). In browsers this is Chrome/Edge speech.
 *  2. "server": record audio (expo-audio, included in Expo Go and browsers) and send it
 *     to the `transcribe` Edge Function. Needs the Supabase backend and a signed-in player.
 *  3. "none": explain how to use the keyboard's dictation mic instead.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { backendConfigured } from './supabase';
import { remote } from './remote';
import { useApp } from './store';

type SpeechModule = typeof import('expo-speech-recognition');

let mod: SpeechModule | null = null;
try {
  // Throws in Expo Go, where the native module isn't bundled.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mod = require('expo-speech-recognition') as SpeechModule;
} catch {
  mod = null;
}

function nativeAvailable(): boolean {
  try {
    return !!mod && mod.ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    return false;
  }
}

const MAX_RECORDING_MS = 30_000;

export type SpeechMode = 'native' | 'server' | 'none';

export function useSpeech(onFinal: (text: string) => void) {
  const live = useApp((s) => s.live);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const finalRef = useRef(onFinal);
  finalRef.current = onFinal;
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef<SpeechMode>('none');

  const mode: SpeechMode = nativeAvailable() ? 'native' : backendConfigured && live ? 'server' : 'none';

  useEffect(() => {
    if (!mod) return;
    const M = mod.ExpoSpeechRecognitionModule;
    const subs = [
      M.addListener('result', (e) => {
        const text = e.results[0]?.transcript ?? '';
        setPartial(text);
        if (e.isFinal) finalRef.current(text);
      }),
      M.addListener('end', () => setListening(false)),
      M.addListener('error', (e) => {
        // "not-allowed" in a browser usually means the page may not use the mic.
        setError(e.error === 'not-allowed'
          ? 'Microphone access was blocked. Allow it in your browser/phone settings, or type instead.'
          : e.message || e.error);
        setListening(false);
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);

  const stopServer = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setListening(false);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('Nothing was recorded.');
      setTranscribing(true);
      const text = await remote.transcribe(uri);
      if (!text) throw new Error("Didn't catch that — try again a bit closer to the phone.");
      setPartial(text);
      finalRef.current(text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTranscribing(false);
    }
  }, [recorder]);

  const start = useCallback(async () => {
    setError(null);
    setPartial('');
    modeRef.current = mode;
    if (mode === 'native') {
      const perm = await mod!.ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        setError('Microphone / speech permission was denied. Enable it in Settings, or type instead.');
        return;
      }
      mod!.ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, continuous: false, addsPunctuation: true });
      setListening(true);
      return;
    }
    if (mode === 'server') {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setError('Microphone permission was denied. Enable it in Settings, or type instead.');
          return;
        }
        if (Platform.OS !== 'web') await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setListening(true);
        timer.current = setTimeout(() => { stopServer(); }, MAX_RECORDING_MS);
      } catch (e) {
        setError(`Could not start recording: ${(e as Error).message}`);
      }
      return;
    }
    setError(backendConfigured
      ? 'Sign in to use voice input here, or tap the mic on your keyboard and dictate into the box below.'
      : 'Voice needs the full app build. For now, tap the mic on your keyboard and dictate into the box below.');
  }, [mode, recorder, stopServer]);

  const stop = useCallback(() => {
    if (modeRef.current === 'native') mod?.ExpoSpeechRecognitionModule.stop();
    else if (modeRef.current === 'server') stopServer();
  }, [stopServer]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return { available: mode !== 'none', mode, listening, transcribing, partial, error, start, stop };
}
