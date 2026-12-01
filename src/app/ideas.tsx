import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, H2, Input, Meter, P, Row, Screen, Segmented, Stars, useTheme } from '../components/ui';
import { useApp } from '../lib/store';
import { combinedScore, teamScore, userScore } from '../lib/league';
import type { Idea } from '../lib/types';

const AUDIENCES: Idea['audience'][] = ['players', 'coaches', 'schools', 'clubs', 'sponsors', 'platform'];

export default function Ideas() {
  const t = useTheme();
  const s = useApp();
  const me = s.me;
  const [sort, setSort] = useState<'combined' | 'team' | 'users'>('combined');
  const [aud, setAud] = useState<Idea['audience'] | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [newAud, setNewAud] = useState<Idea['audience']>('players');

  const scoreOf = (i: Idea) => (sort === 'combined' ? combinedScore(i) : sort === 'team' ? teamScore(i) : userScore(i).score);
  const list = s.ideas.filter((i) => aud === 'all' || i.audience === aud).sort((a, b) => scoreOf(b) - scoreOf(a));

  return (
    <Screen>
      <P sub>How CourtMatch could grow beyond leagues — to coaches, tennis schools, clubs and more. Ranked by our impact/effort analysis and by your ratings. Rate the ones you'd use.</P>
      <Segmented value={sort} onChange={setSort} options={[{ value: 'combined', label: 'Overall' }, { value: 'team', label: 'Our analysis' }, { value: 'users', label: 'User ratings' }]} />
      <Row><Chip label="all" selected={aud === 'all'} onPress={() => setAud('all')} />{AUDIENCES.map((a) => <Chip key={a} label={a} selected={aud === a} onPress={() => setAud(a)} />)}</Row>

      {list.map((i, idx) => {
        const u = userScore(i);
        return (
          <Card key={i.id} onPress={() => setOpen(open === i.id ? null : i.id)}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <Row style={{ flexShrink: 1 }}>
                <Text style={{ color: t.sub, fontWeight: '800', fontSize: 18 }}>#{idx + 1}</Text>
                <View style={{ flexShrink: 1 }}>
                  <H2>{i.title}</H2>
                </View>
              </Row>
              <Badge label={`${scoreOf(i)}`} color={t.primary} />
            </Row>
            <Row><Badge label={i.audience} color={t.info} />{i.proposedBy !== 'team' && <Badge label="user idea" color={t.warn} />}<P sub>{u.count ? `★ ${u.avg.toFixed(1)} (${u.count})` : 'not rated yet'}</P></Row>
            <P>{i.summary}</P>
            <Row style={{ justifyContent: 'space-between' }}>
              <P sub>Your rating</P>
              <Stars value={i.ratings[me] ?? 0} onChange={(v) => s.rateIdea(i.id, me, v)} />
            </Row>
            {open === i.id && (
              <View style={{ gap: 6 }}>
                <Meter label="Reach" value={i.reach} />
                <Meter label="Impact" value={i.impact} />
                <Meter label="Confidence" value={i.confidence} />
                <Meter label="Effort (lower is easier)" value={i.effort} color={t.warn} />
                <P sub>Team score {teamScore(i)} = reach × impact × confidence ÷ effort. User score {u.score} (Bayesian average). Overall weighs users more as more people vote (up to 60%).</P>
              </View>
            )}
          </Card>
        );
      })}

      {adding ? (
        <Card>
          <H2>Suggest an idea</H2>
          <Input placeholder="Title" value={title} onChangeText={setTitle} />
          <Input placeholder="What would it do and for whom?" value={summary} onChangeText={setSummary} multiline />
          <Row>{AUDIENCES.map((a) => <Chip key={a} label={a} selected={newAud === a} onPress={() => setNewAud(a)} />)}</Row>
          <Row>
            <Button title="Add" disabled={!title.trim() || !summary.trim()} onPress={() => { s.addIdea(title.trim(), summary.trim(), newAud, me); setAdding(false); setTitle(''); setSummary(''); Alert.alert('Added', 'Others can now rate it.'); }} />
            <Button title="Cancel" variant="ghost" onPress={() => setAdding(false)} />
          </Row>
        </Card>
      ) : <Button title="Suggest an idea" icon="bulb" variant="secondary" onPress={() => setAdding(true)} />}
    </Screen>
  );
}
