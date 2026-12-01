/**
 * Speech-to-text using the phone's own recognizer (Siri / Google) via
 * expo-speech-recognition. Requires a development build (not Expo Go).
 * If unavailable, the UI falls back to the keyboard's dictation mic.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

type SpeechModule = typeof import('expo-speech-recognition');

let mod: SpeechModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mod = require('expo-speech-recognition') as SpeechModule;
} catch {
  mod = null;
}

export function useSpeech(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const finalRef = useRef(onFinal);
  finalRef.current = onFinal;

  const available = (() => {
    try {
      return !!mod && mod.ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      return false;
    }
  })();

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
        setError(e.message || e.error);
        setListening(false);
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);

  const start = useCallback(async () => {
    if (!mod) {
      setError('Voice input needs the full app build. Use the mic on your keyboard instead.');
      return;
    }
    setError(null);
    setPartial('');
    const perm = await mod.ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      setError('Microphone / speech permission denied');
      return;
    }
    mod.ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, continuous: false, addsPunctuation: true });
    setListening(true);
  }, []);

  const stop = useCallback(() => {
    mod?.ExpoSpeechRecognitionModule.stop();
  }, []);

  return { available, listening, partial, error, start, stop };
}
