import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Avatar, Badge, Button, Card, Chip, Empty, P, Row, Screen, Segmented, useTheme } from '../../components/ui';
import { useApp } from '../../lib/store';
import { divisionStandings, ladderChallengeable, ratingRanking, ratingToLevel, type RankingScope } from '../../lib/rating';
import { nextMutualSlots } from '../../lib/matching';
import { fmtDateTime } from '../../lib/time';

export default function Rankings() {
  const t = useTheme();
  const state = useApp();
  const { me, players, divisions, matches, createMatch } = state;
  const meP = players.find((p) => p.id === me)!;
  const [scope, setScope] = useState<Exclude<RankingScope, 'overall'>>('division');
  const rr = divisions.filter((d) => d.format !== 'ladder');
  const ladders = divisions.filter((d) => d.format === 'ladder');
  const [divId, setDivId] = useState(rr.find((d) => d.playerIds.includes(me))?.id ?? rr[0]?.id);
  const [ladderId, setLadderId] = useState(ladders[0]?.id);
  const name = (id: string) => players.find((p) => p.id === id);

  const standings = useMemo(() => {
    const d = divisions.find((x) => x.id === divId);
    return d ? divisionStandings(d, matches) : [];
  }, [divisions, divId, matches]);

  const ladder = divisions.find((d) => d.id === ladderId);
  const canChallenge = ladder?.ladder ? ladderChallengeable(ladder.ladder, me) : [];

  const challenge = (oppId: string) => {
    const slots = nextMutualSlots(state, me, oppId, new Date(), 1);
    if (!slots.length) {
      Alert.alert('No common slot', 'You have no overlapping availability yet. Add availability and try again.');
      return;
    }
    const s = slots[0];
    const m = createMatch({ ...s, divisionId: ladder!.id }, 'ladder-challenge');
    Alert.alert('Challenge sent', `Proposed ${fmtDateTime(s.start.toISOString())} — waiting for ${name(oppId)?.name} to confirm.`);
    router.push(`/match/${m.id}`);
  };

  const ratingList = scope === 'region'
    ? ratingRanking(players, (p) => p.region === meP.region)
    : ratingRanking(players, (p) => p.section === meP.section);

  const RowView = ({ rank, id, right, sub }: { rank: number; id: string; right: React.ReactNode; sub?: string }) => {
    const p = name(id)!;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 0.5, borderColor: t.border, backgroundColor: id === me ? t.chip : 'transparent', borderRadius: 8, paddingHorizontal: 6 }}>
        <Text style={{ width: 26, color: t.sub, fontWeight: '800', textAlign: 'right' }}>{rank}</Text>
        <Avatar name={p.name} color={p.color} size={30} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontWeight: '700' }}>{p.name}</Text>
          {sub && <Text style={{ color: t.sub, fontSize: 12 }}>{sub}</Text>}
        </View>
        {right}
      </View>
    );
  };

  return (
    <Screen>
      <Segmented value={scope} onChange={setScope} options={[
        { value: 'division', label: 'Division' }, { value: 'ladder', label: 'Ladder' }, { value: 'region', label: 'Region' }, { value: 'section', label: 'Section' },
      ]} />

      {scope === 'division' && (
        <>
          <Row>{rr.map((d) => <Chip key={d.id} label={d.name} selected={d.id === divId} onPress={() => setDivId(d.id)} />)}</Row>
          <Card>
            <Row style={{ justifyContent: 'flex-end' }}><P sub>P · W-L · sets · pts</P></Row>
            {standings.length === 0 ? <Empty text="No players yet" /> : standings.map((r, i) => (
              <RowView key={r.playerId} rank={i + 1} id={r.playerId} sub={`Form ${r.form.join(' ') || '—'} · games ${r.gamesWon}-${r.gamesLost}`}
                right={<Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>{r.played} · {r.won}-{r.lost} · {r.setsWon}-{r.setsLost} · <Text style={{ fontWeight: '800' }}>{r.points}</Text></Text>} />
            ))}
            <P sub>Win = 3 pts, loss after winning a set = 1. Ties: set %, then game %.</P>
          </Card>
        </>
      )}

      {scope === 'ladder' && (
        <>
          <Row>{ladders.map((d) => <Chip key={d.id} label={d.name} selected={d.id === ladderId} onPress={() => setLadderId(d.id)} />)}</Row>
          {!ladder?.ladder ? <Empty text="No ladder divisions." /> : (
            <Card>
              {!ladder.ladder.includes(me) && <P sub>You are not on this ladder. Ask an admin to add you.</P>}
              {ladder.ladder.map((id, i) => (
                <RowView key={id} rank={i + 1} id={id} sub={`Rating ${name(id)?.rating}`}
                  right={canChallenge.includes(id) ? <Button small title="Challenge" icon="flash" onPress={() => challenge(id)} /> : id === me ? <Badge label="you" color={t.primary} /> : null} />
              ))}
              <P sub>Challenge up to 3 places above you. Win and you take their spot.</P>
            </Card>
          )}
        </>
      )}

      {(scope === 'region' || scope === 'section') && (
        <Card>
          <P sub>{scope === 'region' ? `Region: ${meP.region}` : `Section: ${meP.section}`} · by rating (from confirmed results)</P>
          {ratingList.map((p, i) => (
            <RowView key={p.id} rank={i + 1} id={p.id} sub={`≈ ${ratingToLevel(p.rating).toFixed(2)} level · ${p.region}`}
              right={<Text style={{ color: t.text, fontWeight: '800' }}>{p.rating}</Text>} />
          ))}
        </Card>
      )}
    </Screen>
  );
}
