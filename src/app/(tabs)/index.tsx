import { router } from 'expo-router';
import React, { useMemo } from 'react';
import { Alert } from 'react-native';
import { Button, Card, Empty, H1, H2, P, Row, Screen } from '../../components/ui';
import { MatchCard } from '../../components/MatchCard';
import { opponentOf, useApp, useMe } from '../../lib/store';
import { preMatchAdvice } from '../../lib/advice';
import { slotWeather } from '../../lib/weather';
import { invitedNow } from '../../lib/cancellation';
import { fmtDateTime, weekStartOf } from '../../lib/time';

export default function Home() {
  const me = useMe();
  const matches = useApp((s) => s.matches);
  const players = useApp((s) => s.players);
  const courts = useApp((s) => s.courts);
  const offers = useApp((s) => s.offers);
  const openCourts = useApp((s) => s.openCourts);
  const availability = useApp((s) => s.availability);
  const claimOpenCourt = useApp((s) => s.claimOpenCourt);
  useApp((s) => s.weatherVersion);

  const mine = useMemo(() => matches.filter((m) => m.playerA === me.id || m.playerB === me.id), [matches, me.id]);
  const upcoming = mine.filter((m) => (m.status === 'confirmed' || m.status === 'proposed') && new Date(m.start).getTime() > Date.now())
    .sort((a, b) => a.start.localeCompare(b.start));
  const next = upcoming.find((m) => m.status === 'confirmed');
  const todo = mine.filter((m) => (m.status === 'proposed' && !m.confirmations[me.id]) ||
    (m.status === 'completed' && m.score && !m.score.confirmedBy && m.score.submittedBy !== me.id) ||
    (m.status === 'confirmed' && !m.score && new Date(m.start).getTime() + m.durationMin * 60000 < Date.now()));
  const myInvites = offers.filter((o) => invitedNow(o).includes(me.id));
  const thisWeek = weekStartOf(new Date());
  const nextWeek = weekStartOf(new Date(Date.now() + 7 * 86400000));
  const unconfirmed = availability.filter((a) => a.playerId === me.id && a.status === 'proposed' && (a.weekStart === thisWeek || a.weekStart === nextWeek)).length;
  const hasNextWeek = availability.some((a) => a.playerId === me.id && a.weekStart === nextWeek);
  const boards = openCourts.filter((o) => !o.claimedBy && o.postedBy !== me.id && new Date(o.start).getTime() > Date.now() && me.level >= o.minLevel && me.level <= o.maxLevel);

  const advice = next ? (() => {
    const opp = players.find((p) => p.id === opponentOf(next, me.id))!;
    const court = courts.find((c) => c.id === next.courtId);
    return preMatchAdvice(me, opp, slotWeather(court, new Date(next.start), next.durationMin)).slice(0, 2);
  })() : [];

  return (
    <Screen>
      <H1>Hi {me.name === 'You' ? 'there' : me.name.split(' ')[0]} 👋</H1>
      <P sub>Level {me.level.toFixed(1)} · rating {me.rating} · reliability {me.reliability}%</P>

      {myInvites.length > 0 && (
        <Card style={{ borderColor: '#F9A825', borderWidth: 2 }}>
          <H2>🎾 {myInvites.length} match invitation{myInvites.length > 1 ? 's' : ''}</H2>
          <P sub>Someone needs a partner — first to accept gets the court.</P>
          <Button title="View invitations" icon="flash" onPress={() => router.push('/offers')} />
        </Card>
      )}

      {(unconfirmed > 0 || !hasNextWeek) && (
        <Card>
          <H2>Availability</H2>
          <P sub>{!hasNextWeek ? 'You have not given availability for next week yet.' : `${unconfirmed} slot${unconfirmed > 1 ? 's' : ''} waiting for your confirmation.`}</P>
          <Row>
            <Button title="Speak availability" icon="mic" onPress={() => router.push({ pathname: '/availability', params: { speak: '1' } })} />
            {unconfirmed > 0 && <Button title="Review" variant="secondary" onPress={() => router.push('/availability')} />}
          </Row>
        </Card>
      )}

      <H2 right={<Button small variant="ghost" title="Find matches" icon="search" onPress={() => router.push('/find')} />}>Next match</H2>
      {next ? (
        <>
          <MatchCard match={next} />
          {advice.length > 0 && (
            <Card>
              <H2>Coach's tip</H2>
              {advice.map((a, i) => <P key={i}>• {a}</P>)}
            </Card>
          )}
        </>
      ) : <Card><Empty text="No confirmed match yet. Give your availability and tap Find matches." /></Card>}

      {todo.length > 0 && (
        <>
          <H2>Needs your action</H2>
          {todo.map((m) => <MatchCard key={m.id} match={m} />)}
        </>
      )}

      {boards.length > 0 && (
        <>
          <H2>Open courts near your level</H2>
          {boards.map((o) => {
            const poster = players.find((p) => p.id === o.postedBy)!;
            const court = courts.find((c) => c.id === o.courtId);
            return (
              <Card key={o.id}>
                <P>{poster.name} has {court?.name} on {fmtDateTime(o.start)}</P>
                <Button small title="Claim this court" icon="hand-left" onPress={() => {
                  const m = claimOpenCourt(o.id, me.id);
                  if (m) router.push(`/match/${m.id}`);
                  else Alert.alert('Too late', 'Someone already claimed it.');
                }} />
              </Card>
            );
          })}
        </>
      )}

      {upcoming.filter((m) => m !== next).length > 0 && (
        <>
          <H2>Coming up</H2>
          {upcoming.filter((m) => m !== next).map((m) => <MatchCard key={m.id} match={m} />)}
        </>
      )}
    </Screen>
  );
}
