import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

const light = {
  bg: '#F3F6F2', card: '#FFFFFF', text: '#14241A', sub: '#5B6B60', border: '#DDE5DF',
  primary: '#2E7D32', primaryText: '#FFFFFF', accent: '#C6E03A', danger: '#C62828', warn: '#F9A825', info: '#1565C0', chip: '#E8F1E9',
};
const dark: typeof light = {
  bg: '#0E1511', card: '#18221C', text: '#E8F0EA', sub: '#9DB0A3', border: '#2A3A30',
  primary: '#5CBF60', primaryText: '#0B1A0E', accent: '#C6E03A', danger: '#EF5350', warn: '#FFCA28', info: '#64B5F6', chip: '#22322A',
};
export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export function Screen({ children, scroll = true, style }: { children: React.ReactNode; scroll?: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const body = scroll ? (
    <ScrollView contentContainerStyle={[{ padding: 16, paddingBottom: 48, gap: 12 }, style]} keyboardShouldPersistTaps="handled">{children}</ScrollView>
  ) : <View style={[{ flex: 1, padding: 16, gap: 12 }, style]}>{children}</View>;
  return <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: t.bg }}>{body}</SafeAreaView>;
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const s = [styles.card, { backgroundColor: t.card, borderColor: t.border }, style];
  if (onPress) return <Pressable onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }]} accessibilityRole="button">{children}</Pressable>;
  return <View style={s}>{children}</View>;
}

export function H1({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  return <Text style={{ fontSize: 24, fontWeight: '800', color: t.text }}>{children}</Text>;
}
export function H2({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.rowBetween}>
      <Text style={{ fontSize: 17, fontWeight: '700', color: t.text, flexShrink: 1 }}>{children}</Text>
      {right}
    </View>
  );
}
export function P({ children, sub, style, numberOfLines }: { children: React.ReactNode; sub?: boolean; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const t = useTheme();
  return <Text numberOfLines={numberOfLines} style={[{ fontSize: 15, color: sub ? t.sub : t.text, lineHeight: 21 }, style]}>{children}</Text>;
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
export function Button({ title, onPress, icon, variant = 'primary', disabled, loading, small, style }: {
  title: string; onPress: () => void; icon?: IconName; variant?: Variant; disabled?: boolean; loading?: boolean; small?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const bg = { primary: t.primary, secondary: t.chip, danger: t.danger, ghost: 'transparent' }[variant];
  const fg = { primary: t.primaryText, secondary: t.text, danger: '#fff', ghost: t.primary }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [styles.btn, small && styles.btnSmall, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, variant === 'ghost' && { borderWidth: 1, borderColor: t.border }, style]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={small ? 16 : 19} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 13 : 15 }}>{title}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, color, icon }: { label: string; selected?: boolean; onPress?: () => void; color?: string; icon?: IconName }) {
  const t = useTheme();
  const c = color ?? t.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={{ selected }}
      style={[styles.chip, { backgroundColor: selected ? c : t.chip, borderColor: selected ? c : t.border }]}
    >
      {icon && <Ionicons name={icon} size={14} color={selected ? '#fff' : c} />}
      <Text style={{ color: selected ? '#fff' : t.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.badge, { backgroundColor: color + '22', borderColor: color }]}>
      <Text style={{ color, fontSize: 11, fontWeight: '700' }}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function Avatar({ name, color, size = 36 }: { name: string; color: string; size?: number }) {
  const initials = name.split(' ').map((x) => x[0]).slice(0, 2).join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

export function Row({ children, style, gap = 8 }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap, flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function Input(props: TextInputProps & { label?: string }) {
  const t = useTheme();
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 4 }}>
      {label && <Text style={{ color: t.sub, fontSize: 13, fontWeight: '600' }}>{label}</Text>}
      <TextInput
        placeholderTextColor={t.sub}
        {...rest}
        style={[{ borderWidth: 1, borderColor: t.border, borderRadius: 10, padding: 12, color: t.text, backgroundColor: t.card, fontSize: 15 }, style]}
      />
    </View>
  );
}

export function Empty({ icon = 'tennisball-outline', text }: { icon?: IconName; text: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', padding: 24, gap: 8 }}>
      <Ionicons name={icon} size={36} color={t.sub} />
      <P sub style={{ textAlign: 'center' }}>{text}</P>
    </View>
  );
}

export function Stars({ value, onChange, size = 22 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  const t = useTheme();
  return (
    <Row gap={2}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable key={i} disabled={!onChange} onPress={() => onChange?.(i)} hitSlop={6} accessibilityLabel={`${i} star${i > 1 ? 's' : ''}`}>
          <Ionicons name={i <= value ? 'star' : 'star-outline'} size={size} color={i <= value ? '#F9A825' : t.sub} />
        </Pressable>
      ))}
    </Row>
  );
}

/** Lightweight line/area chart made from Views (no native chart dependency). */
export function Sparkline({ values, height = 80, color, labels }: { values: number[]; height?: number; color?: string; labels?: [string, string] }) {
  const t = useTheme();
  const c = color ?? t.primary;
  if (values.length < 2) return <P sub>Not enough data yet.</P>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return (
    <View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
        {values.map((v, i) => (
          <View key={i} style={{ flex: 1, height: 6 + ((v - min) / span) * (height - 6), backgroundColor: c, opacity: 0.35 + (0.65 * i) / values.length, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
        ))}
      </View>
      <View style={styles.rowBetween}>
        <Text style={{ color: t.sub, fontSize: 11 }}>{labels?.[0] ?? ''}</Text>
        <Text style={{ color: t.sub, fontSize: 11 }}>min {Math.round(min)} · max {Math.round(max)}</Text>
        <Text style={{ color: t.sub, fontSize: 11 }}>{labels?.[1] ?? ''}</Text>
      </View>
    </View>
  );
}

export function Meter({ value, max = 10, color, label, delta }: { value: number; max?: number; color?: string; label: string; delta?: number }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.rowBetween}>
        <Text style={{ color: t.text, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: t.sub }}>
          {value.toFixed(1)}
          {delta ? <Text style={{ color: delta > 0 ? t.primary : t.danger }}>{`  ${delta > 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(1)}`}</Text> : null}
        </Text>
      </View>
      <View style={{ height: 8, backgroundColor: t.chip, borderRadius: 4, overflow: 'hidden' }}>
        <View style={{ width: `${(value / max) * 100}%`, height: 8, backgroundColor: color ?? t.primary, borderRadius: 4 }} />
      </View>
    </View>
  );
}

export function ListItem({ title, subtitle, icon, onPress, right }: { title: string; subtitle?: string; icon?: IconName; onPress?: () => void; right?: React.ReactNode }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.listItem, { borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
      {icon && <Ionicons name={icon} size={22} color={t.primary} />}
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        {subtitle && <Text style={{ color: t.sub, fontSize: 13 }}>{subtitle}</Text>}
      </View>
      {right ?? (onPress && <Ionicons name="chevron-forward" size={18} color={t.sub} />)}
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: t.chip, borderRadius: 10, padding: 3 }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={{ flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: o.value === value ? t.card : 'transparent', alignItems: 'center' }}>
          <Text style={{ color: o.value === value ? t.text : t.sub, fontWeight: '700', fontSize: 13 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, padding: 14, borderWidth: StyleSheet.hairlineWidth, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, minHeight: 46 },
  btnSmall: { paddingVertical: 7, paddingHorizontal: 12, minHeight: 34, borderRadius: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 11, borderRadius: 16, borderWidth: 1 },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1, alignSelf: 'flex-start' },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
