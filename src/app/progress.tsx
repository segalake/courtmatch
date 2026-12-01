import React, { useState } from 'react';
import { Text } from 'react-native';
import { Button, Card, Chip, H2, Meter, P, Row, Screen, Sparkline, useTheme } from '../components/ui';
import { useApp } from '../lib/store';
import { improvementPlan, STROKE_LABEL, strokeTrend, strongest } from '../lib/advice';
import { ratingToLevel } from '../lib/rating';
import { STROKES, type Stroke } from '../lib/types';
import { router } from 'expo-router';

export default function Progress() {
  const t = useTheme();
  const me = useApp((s) => s.players.find((p) => p.id === s.me)!);
  const matches = useApp((s) => s.matches);
  const [stroke, setStroke] = useState<Stroke>('backhand');
  const mine = matches.filter((m) => m.status === 'completed' && m.score && (m.playerA === me.id || m.playerB === me.id))
    .sort((a, b) => a.start.localeCompare(b.start));
  const wins = mine.filter((m) => m.score!.winnerId === me.id).length;
  const last5 = mine.slice(-5).map((m) => (m.score!.winnerId === me.id ? 'W' : 'L'));
  const ratings = me.ratingHistory.map((h) => h.rating);
  const delta = ratings.length > 1 ? ratings[ratings.length - 1] - ratings[0] : 0;
  const trend = strokeTrend(me);
  const plan = improvementPlan(me, matches);
  const best = strongest(me.strokes, 2);

  return (
    <Screen>
      <Card>
        <H2>Rating trajectory</H2>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ color: t.text, fontSize: 28, fontWeight: '800' }}>{me.rating}</Text>
          <Text style={{ color: delta >= 0 ? t.primary : t.danger, fontWeight: '700' }}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)} this season</Text>
        </Row>
        <Sparkline values={ratings.length ? ratings : [me.rating, me.rating]} labels={['start', 'now']} />
        <P sub>Record {wins}-{mine.length - wins} · last 5: {last5.join(' ') || '—'} · results suggest level ≈ {ratingToLevel(me.rating).toFixed(2)} (listed {me.level.toFixed(1)})</P>
        {Math.abs(ratingToLevel(me.rating) - me.level) >= 0.5 && <P style={{ color: t.warn }}>Your results suggest a different level. An admin may move you to a better-suited division.</P>}
      </Card>

      <Card>
        <H2>Strokes</H2>
        <P sub>From your intake, coach/video reviews and post-match reviews. Strengths: {best.map((b) => STROKE_LABEL[b]).join(', ')}.</P>
        {STROKES.map((k) => <Meter key={k} label={STROKE_LABEL[k]} value={me.strokes[k]} delta={Math.abs(trend[k]) >= 0.05 ? trend[k] : undefined} />)}
      </Card>

      <Card>
        <H2>Stroke history</H2>
        <Row>{STROKES.map((k) => <Chip key={k} label={STROKE_LABEL[k]} selected={stroke === k} onPress={() => setStroke(k)} />)}</Row>
        <Sparkline values={me.strokeHistory.map((h) => h.strokes[stroke])} labels={['season start', 'now']} color={t.info} />
      </Card>

      <H2>What to work on next</H2>
      {plan.map((p) => (
        <Card key={p.focus}>
          <H2>{STROKE_LABEL[p.focus]}</H2>
          <P sub>{p.why}</P>
          {p.drills.map((d, i) => <P key={i}>• {d}</P>)}
        </Card>
      ))}
      <Button variant="secondary" icon="videocam" title="Get a video review of a stroke" onPress={() => router.push('/level')} />
    </Screen>
  );
}
