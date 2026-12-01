import React, { useState } from 'react';
import { Alert, Pressable, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chip, H2, Input, P, Row, Screen, useTheme } from '../components/ui';
import { useApp } from '../lib/store';
import type { Feedback } from '../lib/types';
import { useSpeech } from '../lib/useSpeech';

const KINDS: { value: Feedback['kind']; label: string }[] = [
  { value: 'bug', label: '🐞 Bug' }, { value: 'improvement', label: '🔧 Change' }, { value: 'feature', label: '✨ New feature' }, { value: 'praise', label: '❤️ Praise' },
];
const SCREENS = ['Home', 'Availability', 'Matches', 'Rankings', 'Scores', 'Cancellation', 'Prizes', 'Other'];

export default function FeedbackScreen() {
  const t = useTheme();
  const s = useApp();
  const me = s.players.find((p) => p.id === s.me)!;
  const [kind, setKind] = useState<Feedback['kind']>('feature');
  const [screen, setScreen] = useState('Other');
  const [text, setText] = useState('');
  const speech = useSpeech((said) => setText((prev) => (prev ? `${prev} ${said}` : said)));
  const STATUS: Record<Feedback['status'], string> = { new: t.info, planned: t.warn, done: t.primary, wontfix: t.sub };
  const sorted = [...s.feedback].sort((a, b) => b.upvotes.length - a.upvotes.length);

  return (
    <Screen>
      <Card>
        <H2>Tell us what to change</H2>
        <Row>{KINDS.map((k) => <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => setKind(k.value)} />)}</Row>
        <P sub>Where?</P>
        <Row>{SCREENS.map((x) => <Chip key={x} label={x} selected={screen === x} onPress={() => setScreen(x)} />)}</Row>
        <Input value={text} onChangeText={setText} multiline placeholder="Describe it in your words…" style={{ minHeight: 90 }} />
        <Row>
          <Button title="Send" icon="send" disabled={!text.trim()} onPress={() => {
            s.addFeedback({ playerId: me.id, kind, screen, text: text.trim() });
            setText('');
            Alert.alert('Thank you!', 'Others can upvote it below. We review the top items every week.');
          }} />
          <Button title={speech.listening ? 'Stop' : 'Dictate'} variant="secondary" icon="mic" onPress={speech.listening ? speech.stop : speech.start} />
        </Row>
        {speech.error && <P sub>{speech.error}</P>}
      </Card>

      <H2>Community requests</H2>
      {sorted.map((f) => {
        const voted = f.upvotes.includes(me.id);
        return (
          <Card key={f.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row>
                <Badge label={f.kind} color={t.info} />
                <Badge label={f.status} color={STATUS[f.status]} />
              </Row>
              <Pressable onPress={() => s.upvoteFeedback(f.id, me.id)} hitSlop={8} accessibilityLabel="Upvote">
                <Row gap={4}>
                  <Ionicons name={voted ? 'arrow-up-circle' : 'arrow-up-circle-outline'} size={24} color={voted ? t.primary : t.sub} />
                  <Text style={{ color: t.text, fontWeight: '700' }}>{f.upvotes.length}</Text>
                </Row>
              </Pressable>
            </Row>
            <P>{f.text}</P>
            <P sub>{s.players.find((p) => p.id === f.playerId)?.name} · {f.screen ?? ''} · {new Date(f.createdAt).toLocaleDateString()}</P>
            {me.isAdmin && (
              <Row>{(['new', 'planned', 'done', 'wontfix'] as const).map((st) => <Chip key={st} label={st} selected={f.status === st} onPress={() => s.setFeedbackStatus(f.id, st)} />)}</Row>
            )}
          </Card>
        );
      })}
    </Screen>
  );
}
