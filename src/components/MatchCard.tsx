import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Text, View } from 'react-native';
import type { Match } from '../lib/types';
import { opponentOf, useApp } from '../lib/store';
import { fmtDateTime } from '../lib/time';
import { formatScore } from '../lib/rating';
import { RISK_COLOR, RISK_ICON, slotWeather } from '../lib/weather';
import { Avatar, Badge, Card, Row, useTheme } from './ui';

export const STATUS_COLOR: Record<Match['status'], string> = {
  proposed: '#F9A825', confirmed: '#2E7D32', cancelled: '#78909C', completed: '#1565C0', disputed: '#C62828',
};

export function MatchCard({ match }: { match: Match }) {
  const t = useTheme();
  const me = useApp((s) => s.me);
  const players = useApp((s) => s.players);
  const courts = useApp((s) => s.courts);
  useApp((s) => s.weatherVersion);
  const involved = match.playerA === me || match.playerB === me;
  const oppId = involved ? opponentOf(match, me) : match.playerB;
  const a = players.find((p) => p.id === (involved ? me : match.playerA));
  const opp = players.find((p) => p.id === oppId);
  const court = courts.find((c) => c.id === match.courtId);
  const w = slotWeather(court, new Date(match.start), match.durationMin);
  const upcoming = new Date(match.start).getTime() > Date.now();
  const needsMe = involved && match.status === 'proposed' && !match.confirmations[me];
  const scoreToConfirm = involved && match.score && !match.score.confirmedBy && match.score.submittedBy !== me && match.status === 'completed';
  const flip = involved && match.playerB === me;

  return (
    <Card onPress={() => router.push(`/match/${match.id}`)}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row>
          <Avatar name={opp?.name ?? '?'} color={opp?.color ?? '#999'} size={34} />
          <View>
            <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>
              {involved ? `vs ${opp?.name}` : `${a?.name} vs ${opp?.name}`}
            </Text>
            <Text style={{ color: t.sub, fontSize: 13 }}>{fmtDateTime(match.start)} · {court?.name}</Text>
          </View>
        </Row>
        <Badge label={match.status} color={STATUS_COLOR[match.status]} />
      </Row>
      <Row>
        {match.score && <Text style={{ color: t.text, fontWeight: '700' }}>{formatScore(match.score.sets, flip)}{match.score.winnerId === me ? '  ✓ Won' : involved ? '  Lost' : ''}</Text>}
        {upcoming && match.status !== 'cancelled' && (
          <Row gap={4}>
            <Ionicons name={RISK_ICON[w.risk] as never} size={16} color={RISK_COLOR[w.risk]} />
            <Text style={{ color: RISK_COLOR[w.risk], fontSize: 13 }}>{w.summary}</Text>
          </Row>
        )}
      </Row>
      {needsMe && <Text style={{ color: t.warn, fontWeight: '700' }}>Tap to confirm or decline</Text>}
      {scoreToConfirm && <Text style={{ color: t.warn, fontWeight: '700' }}>Opponent submitted a score — confirm or dispute</Text>}
      {match.createdVia !== 'auto' && match.createdVia !== 'manual' && <Text style={{ color: t.sub, fontSize: 12 }}>via {match.createdVia.replace('-', ' ')}</Text>}
    </Card>
  );
}
