import React from 'react';
import { Pressable, Text, View } from 'react-native';
import type { SetScore } from '../lib/types';
import { Button, Chip, P, Row, useTheme } from './ui';

function Stepper({ value, onChange, max }: { value: number; onChange: (v: number) => void; max: number }) {
  const t = useTheme();
  const btn = (label: string, fn: () => void) => (
    <Pressable onPress={fn} hitSlop={6} style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
  return (
    <Row gap={6}>
      {btn('−', () => onChange(Math.max(0, value - 1)))}
      <Text style={{ color: t.text, fontSize: 20, fontWeight: '800', width: 28, textAlign: 'center' }}>{value}</Text>
      {btn('+', () => onChange(Math.min(max, value + 1)))}
    </Row>
  );
}

export function ScoreEditor({ sets, onChange, nameA, nameB, outcome, onOutcome }: {
  sets: SetScore[]; onChange: (s: SetScore[]) => void; nameA: string; nameB: string;
  outcome: 'normal' | 'retired' | 'walkover'; onOutcome: (o: 'normal' | 'retired' | 'walkover') => void;
}) {
  const t = useTheme();
  const upd = (i: number, k: 'a' | 'b', v: number) => onChange(sets.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Chip label="Completed" selected={outcome === 'normal'} onPress={() => onOutcome('normal')} />
        <Chip label="Retired" selected={outcome === 'retired'} onPress={() => onOutcome('retired')} />
        <Chip label="Walkover" selected={outcome === 'walkover'} onPress={() => onOutcome('walkover')} />
      </Row>
      {outcome !== 'walkover' && (
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: t.sub, width: 54 }}> </Text>
            <Text style={{ color: t.text, fontWeight: '700', flex: 1, textAlign: 'center' }} numberOfLines={1}>{nameA}</Text>
            <Text style={{ color: t.text, fontWeight: '700', flex: 1, textAlign: 'center' }} numberOfLines={1}>{nameB}</Text>
          </Row>
          {sets.map((s, i) => (
            <Row key={i} style={{ justifyContent: 'space-between' }}>
              <Text style={{ color: t.sub, width: 54 }}>{i === 2 ? 'Set 3 / TB' : `Set ${i + 1}`}</Text>
              <View style={{ flex: 1, alignItems: 'center' }}><Stepper value={s.a} max={i === 2 ? 20 : 7} onChange={(v) => upd(i, 'a', v)} /></View>
              <View style={{ flex: 1, alignItems: 'center' }}><Stepper value={s.b} max={i === 2 ? 20 : 7} onChange={(v) => upd(i, 'b', v)} /></View>
            </Row>
          ))}
          <Row>
            {sets.length < 3 && <Button small variant="secondary" title="Add set" icon="add" onPress={() => onChange([...sets, { a: 0, b: 0 }])} />}
            {sets.length > 1 && <Button small variant="ghost" title="Remove last set" onPress={() => onChange(sets.slice(0, -1))} />}
          </Row>
          <P sub>Third set can be a match tie-break (first to 10, win by 2).</P>
        </>
      )}
    </View>
  );
}
