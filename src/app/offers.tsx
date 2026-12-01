import { router } from 'expo-router';
import React from 'react';
import { Alert } from 'react-native';
import { Badge, Button, Card, Empty, H2, P, Row, Screen, useTheme } from '../components/ui';
import { useApp } from '../lib/store';
import { invitedNow } from '../lib/cancellation';
import { fmtDateTime } from '../lib/time';

export default function Offers() {
  const t = useTheme();
  const s = useApp();
  const me = s.me;
  const name = (id?: string) => s.players.find((p) => p.id === id)?.name ?? '?';

  const forMe = s.offers.filter((o) => invitedNow(o).includes(me));
  const related = s.offers.filter((o) => {
    const m = s.matches.find((x) => x.id === o.originalMatchId);
    return m && (m.playerA === me || m.playerB === me);
  });

  const respond = (offerId: string, playerId: string, accept: boolean) => {
    const m = s.respondOffer(offerId, playerId, accept);
    if (accept && m) {
      if (playerId === me) router.push(`/match/${m.id}`);
      else Alert.alert('Filled', `${name(playerId)} accepted.`);
    } else if (accept) Alert.alert('Too late', 'Someone else accepted first.');
  };

  return (
    <Screen>
      <H2>Invitations for you</H2>
      {forMe.length === 0 ? <Card><Empty icon="flash-outline" text="No open invitations. Turn on standby in More → Preferences to receive them." /></Card> :
        forMe.map((o) => {
          const m = s.matches.find((x) => x.id === o.originalMatchId)!;
          const remaining = m.playerA === m.cancelledBy ? m.playerB : m.playerA;
          return (
            <Card key={o.id} style={{ borderColor: t.warn, borderWidth: 2 }}>
              <H2>Play {name(remaining)}?</H2>
              <P>{fmtDateTime(m.start)} · {s.courts.find((c) => c.id === m.courtId)?.name}</P>
              <P sub>{o.mode === 'broadcast' ? `${o.candidates.length} players invited — first to accept plays.` : 'You are being asked personally.'} Expires {fmtDateTime(o.expiresAt)}.</P>
              <Row>
                <Button title="Accept" icon="checkmark" onPress={() => respond(o.id, me, true)} />
                <Button title="Decline" variant="secondary" onPress={() => respond(o.id, me, false)} />
              </Row>
            </Card>
          );
        })}

      <H2>Replacement searches for your matches</H2>
      {related.length === 0 ? <Empty text="None." /> : related.map((o) => {
        const m = s.matches.find((x) => x.id === o.originalMatchId)!;
        const live = invitedNow(o);
        return (
          <Card key={o.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <P>{fmtDateTime(m.start)} · {o.mode}</P>
              <Badge label={o.status} color={o.status === 'filled' ? t.primary : o.status === 'open' ? t.warn : t.sub} />
            </Row>
            {o.status === 'filled' && <P>✅ {name(o.acceptedBy)} accepted.</P>}
            {o.status === 'open' && <P sub>Waiting on: {live.map(name).join(', ')}</P>}
            {o.declined.length > 0 && <P sub>Declined: {o.declined.map(name).join(', ')}</P>}
            {o.status === 'open' && live.length > 0 && (
              <Row>
                <P sub>Demo: simulate a reply from {name(live[0])}</P>
                <Button small title="Accepts" onPress={() => respond(o.id, live[0], true)} />
                <Button small variant="secondary" title="Declines" onPress={() => respond(o.id, live[0], false)} />
              </Row>
            )}
          </Card>
        );
      })}
    </Screen>
  );
}
