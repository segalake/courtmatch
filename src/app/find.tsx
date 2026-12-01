import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Avatar, Badge, Button, Card, Chip, Empty, H2, P, Row, Screen, Segmented, useTheme } from '../components/ui';
import { useApp } from '../lib/store';
import { candidatePairs, matchesThisWeek, type Proposal } from '../lib/matching';
import { addDays, fmtDateTime, weekStartOf } from '../lib/time';
import { RISK_COLOR } from '../lib/weather';

export default function Find() {
  const t = useTheme();
  const s = useApp();
  useApp((x) => x.weatherVersion);
  const me = s.players.find((p) => p.id === s.me)!;
  const [wk, setWk] = useState<'0' | '1'>('1');
  const weekStart = addDays(weekStartOf(new Date()), Number(wk) * 7);
  const myDivs = s.divisions.filter((d) => d.playerIds.includes(me.id));
  const [divId, setDivId] = useState<string | undefined>(myDivs[0]?.id);
  const [open, setOpen] = useState<number | null>(null);

  const mine: Proposal[] = useMemo(() => {
    const ps = candidatePairs(s, weekStart, divId).filter((p) => p.playerA === me.id || p.playerB === me.id);
    return ps.slice(0, 6);
  }, [s, weekStart, divId, me.id]);

  const used = matchesThisWeek(s.matches, me.id, weekStart);
  const myConfirmed = s.availability.filter((a) => a.playerId === me.id && a.weekStart === weekStart && a.status === 'confirmed').length;
  const myPending = s.availability.filter((a) => a.playerId === me.id && a.weekStart === weekStart && a.status === 'proposed').length;

  const propose = (p: Proposal) => {
    const m = s.createMatch(p, 'manual');
    router.push(`/match/${m.id}`);
  };

  return (
    <Screen>
      <Segmented value={wk} onChange={setWk} options={[{ value: '0', label: 'This week' }, { value: '1', label: 'Next week' }]} />
      <Row>{myDivs.map((d) => <Chip key={d.id} label={d.name} selected={divId === d.id} onPress={() => setDivId(d.id)} />)}</Row>
      <P sub>{used}/{me.maxMatchesPerWeek} matches booked that week · {myConfirmed} confirmed availability slot{myConfirmed === 1 ? '' : 's'}</P>
      {myPending > 0 && (
        <Card>
          <P>You have {myPending} unconfirmed slot{myPending > 1 ? 's' : ''} — only confirmed availability is used for matching.</P>
          <Button small title="Review availability" onPress={() => router.push('/availability')} />
        </Card>
      )}

      <H2>Best opponents for you</H2>
      {mine.length === 0 ? <Card><Empty text="No overlap with players in this division yet. Add more availability or courts." /></Card> : mine.map((p, i) => {
        const oppId = p.playerA === me.id ? p.playerB : p.playerA;
        const opp = s.players.find((x) => x.id === oppId)!;
        return (
          <Card key={i}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row>
                <Avatar name={opp.name} color={opp.color} />
                <View>
                  <Text style={{ color: t.text, fontWeight: '700' }}>{opp.name} · {opp.level.toFixed(1)}</Text>
                  <Text style={{ color: t.sub }}>{fmtDateTime(p.start.toISOString())} · {s.courts.find((c) => c.id === p.courtId)?.name}</Text>
                </View>
              </Row>
              <Badge label={`${p.score} pts`} color={t.primary} />
            </Row>
            <Row>
              <Badge label={`weather ${p.weather}`} color={RISK_COLOR[p.weather]} />
              <Button small variant="ghost" title={open === i ? 'Hide why' : 'Why this match?'} onPress={() => setOpen(open === i ? null : i)} />
            </Row>
            {open === i && <P sub>{p.factors.map((f) => `${f.label} ${f.points >= 0 ? '+' : ''}${f.points}`).join(' · ')}</P>}
            <Button title="Propose this match" icon="send" onPress={() => propose(p)} />
          </Card>
        );
      })}

      {me.isAdmin && (
        <Card>
          <H2>Admin: schedule the whole division</H2>
          <P sub>Creates proposals for every player (respecting weekly caps, levels, courts and weather). Players then confirm.</P>
          <Button variant="secondary" icon="git-network" title="Generate week schedule" onPress={() => {
            const created = s.runMatching(weekStart, divId);
            Alert.alert('Schedule generated', `${created.length} match${created.length === 1 ? '' : 'es'} proposed for the week of ${weekStart}.`);
          }} />
        </Card>
      )}
    </Screen>
  );
}
