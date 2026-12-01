/**
 * React Native's Alert.alert does nothing in a browser. On web, this replaces it
 * with an in-app dialog so confirmations (pay fee, reset demo…) work there too.
 */
import React, { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, Text, View, type AlertButton } from 'react-native';
import { useTheme } from './ui';

type Pending = { title: string; message?: string; buttons: AlertButton[] };
let push: ((p: Pending) => void) | null = null;

if (Platform.OS === 'web') {
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    push?.({ title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] });
  };
}

export function WebAlertHost() {
  const t = useTheme();
  const [queue, setQueue] = useState<Pending[]>([]);
  useEffect(() => {
    push = (p) => setQueue((q) => [...q, p]);
    return () => { push = null; };
  }, []);
  if (Platform.OS !== 'web' || !queue.length) return null;
  const cur = queue[0];
  const close = (b: AlertButton) => {
    setQueue((q) => q.slice(1));
    b.onPress?.();
  };
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 1000 }}>
      <View accessibilityRole="alert" style={{ backgroundColor: t.card, borderRadius: 16, padding: 20, gap: 10, width: '100%', maxWidth: 380 }}>
        <Text style={{ color: t.text, fontSize: 17, fontWeight: '800' }}>{cur.title}</Text>
        {cur.message ? <Text style={{ color: t.sub, fontSize: 15, lineHeight: 21 }}>{cur.message}</Text> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          {cur.buttons.map((b, i) => (
            <Pressable key={i} onPress={() => close(b)} style={{ paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, backgroundColor: b.style === 'cancel' || (cur.buttons.length > 1 && i === 0) ? t.chip : b.style === 'destructive' ? t.danger : t.primary }}>
              <Text style={{ color: b.style === 'cancel' || (cur.buttons.length > 1 && i === 0) ? t.text : '#fff', fontWeight: '700' }}>{b.text ?? 'OK'}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}
