import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Avatar, Badge, Button, Card, Chip, Empty, H2, Input, P, Row, Screen, useTheme } from '../../components/ui';
import { opponentOf, useApp } from '../../lib/store';
import { findReplacements, orphanSwaps, reliabilityPenalty, rescheduleOptions, cascadeTimeoutMinutes } from '../../lib/cancellation';
import { fmtDateTime, hoursUntil } from '../../lib/time';
import { slotWeather } from '../../lib/weather';
import { removeCalendarEvent } from '../../lib/device';

const REASONS = ['Injury / sick', 'Work', 'Family', 'Weather', 'Court unavailable', 'Other'];

export default function CancelMatch() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useApp();
  const m = s.matches.find((x) => x.id === id);
  const [reason, setReason] = useState<string>('');
  const [note, setNote] = useState('');
  const [showWhy, setShowWhy] = useState<string | null>(null);
  const me = s.me;

  const data = useMemo(() => {
    if (!m) return null;
    return {
      resched: rescheduleOptions(s, m),
      reps: findReplacements(s, m, me),
      swaps: orphanSwaps(s, m, me),
    };
  }, [s, m, me]);

  if (!m || !data) return <Screen><Empty text="Match not found." /></Screen>;
  const opp = s.players.find((p) => p.id === opponentOf(m, me))!;
  const court = s.courts.find((c) => c.id === m.courtId);
  const h = hoursUntil(m.start);
  const penalty = m.status === 'confirmed' ? reliabilityPenalty(h) : 0;
  const fullReason = [reason, note.trim()].filter(Boolean).join(' — ') || 'No reason given';
  const start = new Date(m.start);

  // Indoor alternative at the same time (weather cancellations)
  const indoor = s.courts.find((c) => c.indoor && c.id !== m.courtId && (s.players.find((p) => p.id === me)!.courtPrefs.includes(c.id) || opp.courtPrefs.includes(c.id)));
  const outdoorBad = court && !court.indoor && ['bad', 'fair'].includes(slotWeather(court, start, m.durationMin).risk);

  const doCancel = () => {
    s.cancelMatch(m.id, me, fullReason);
    const ev = m.calendarEventIds?.[me];
    if (ev) removeCalendarEvent(ev);
  };

  const finish = (msg: string, to?: string) => {
    Alert.alert('Done', msg);
    if (to) router.replace(to as never);
    else router.back();
  };

  const startReplacement = (mode: 'broadcast' | 'cascade') => {
    doCancel();
    const top = data.reps.slice(0, mode === 'broadcast' ? 5 : 8).map((r) => r.playerId);
    if (!top.length) return finish(`Cancelled. No replacement candidates were available for ${opp.name}; they were notified.`);
    s.startOffer(m.id, mode, top);
    const per = cascadeTimeoutMinutes(h, top.length);
    finish(mode === 'broadcast'
      ? `Cancelled. ${top.length} players were invited to play ${opp.name} — the first to accept gets the match.`
      : `Cancelled. Asking ${s.players.find((p) => p.id === top[0])?.name} first; if no answer within ${per} min the next player is asked.`, '/offers');
  };

  return (
    <Screen>
      <Card>
        <H2>vs {opp.name} · {fmtDateTime(m.start)}</H2>
        <P sub>{court?.name} · in {h > 48 ? `${Math.round(h / 24)} days` : `${Math.max(0, Math.round(h))} h`}</P>
        {penalty > 0 && <P style={{ color: t.warn }}>Late cancellation: reliability −{penalty}. Rescheduling or finding a replacement is appreciated.</P>}
        <Row>{REASONS.map((r) => <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />)}</Row>
        <Input placeholder="Optional note to your opponent" value={note} onChangeText={setNote} />
      </Card>

      {(reason === 'Weather' || outdoorBad) && indoor && (
        <Card>
          <H2>☔ Move indoors instead?</H2>
          <P sub>{indoor.name} at the same time — no cancellation needed.</P>
          <Button title={`Move to ${indoor.name}`} icon="home" onPress={() => {
            doCancel();
            const nm = s.reschedule(m.id, { playerA: m.playerA, playerB: m.playerB, divisionId: m.divisionId, courtId: indoor.id, start, durationMin: m.durationMin, score: 0, factors: [], weather: 'indoor' });
            finish(`Proposed ${indoor.name} at the same time. ${opp.name} needs to confirm.`, `/match/${nm.id}`);
          }} />
        </Card>
      )}

      <Card>
        <H2>1 · Reschedule with {opp.name.split(' ')[0]}</H2>
        <P sub>Next times you are both available. One tap proposes it.</P>
        {data.resched.length === 0 ? <P sub>No common slot in your availability. Add availability or try another option.</P> :
          data.resched.map((p, i) => (
            <Button key={i} variant="secondary" icon="calendar" title={`${fmtDateTime(p.start.toISOString())} · ${s.courts.find((c) => c.id === p.courtId)?.name}`} onPress={() => {
              doCancel();
              const nm = s.reschedule(m.id, p);
              finish(`Proposed ${fmtDateTime(p.start.toISOString())}. ${opp.name} will be asked to confirm.`, `/match/${nm.id}`);
            }} />
          ))}
      </Card>

      <Card>
        <H2>2 · Find {opp.name.split(' ')[0]} a replacement</H2>
        <P sub>Players free at the same time and court, similar level. Ranked by fit:</P>
        {data.reps.length === 0 ? <P sub>Nobody suitable is free or on standby at that time.</P> : data.reps.slice(0, 5).map((r) => {
          const p = s.players.find((x) => x.id === r.playerId)!;
          return (
            <View key={r.playerId} style={{ gap: 4 }}>
              <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                <Row style={{ flexShrink: 1 }}>
                  <Avatar name={p.name} color={p.color} size={28} />
                  <Text style={{ color: t.text, fontWeight: '600' }}>{p.name}</Text>
                  <Text style={{ color: t.sub }}>{p.level.toFixed(1)}</Text>
                  <Badge label={r.fit} color={r.fit === 'available' ? t.primary : t.info} />
                </Row>
                <Button small variant="ghost" title={`${r.score}`} icon="information-circle" onPress={() => setShowWhy(showWhy === r.playerId ? null : r.playerId)} />
              </Row>
              {showWhy === r.playerId && <P sub>{r.factors.map((f) => `${f.label} ${f.points >= 0 ? '+' : ''}${f.points}`).join(' · ')}</P>}
            </View>
          );
        })}
        <Row>
          <Button title="Invite top 5 — first wins" icon="flash" disabled={!data.reps.length} onPress={() => startReplacement('broadcast')} />
          <Button title="Ask one by one" variant="secondary" icon="list" disabled={!data.reps.length} onPress={() => startReplacement('cascade')} />
        </Row>
      </Card>

      {data.swaps.length > 0 && (
        <Card>
          <H2>3 · Swap partners</H2>
          <P sub>These players were also just left without an opponent at a similar time:</P>
          {data.swaps.map((o) => {
            const p = s.players.find((x) => x.id === o.partnerId)!;
            return (
              <Button key={o.otherMatchId} variant="secondary" icon="swap-horizontal" title={`Pair ${opp.name.split(' ')[0]} with ${p.name} (${fmtDateTime(o.start.toISOString())})`} onPress={() => {
                doCancel();
                const nm = s.swapWith(m.id, me, o);
                finish(`${opp.name} and ${p.name} have been paired.`, `/match/${nm.id}`);
              }} />
            );
          })}
        </Card>
      )}

      <Card>
        <H2>{data.swaps.length ? '4' : '3'} · Keep the court, open it to anyone</H2>
        <P sub>Posts the slot on the open-court board for players within ±0.5 of {opp.name.split(' ')[0]}'s level.</P>
        <Button variant="secondary" icon="megaphone" title="Post on open-court board" onPress={() => {
          doCancel();
          s.postOpenCourt(m.id, opp.id);
          finish('Posted. The first player to claim it plays.');
        }} />
      </Card>

      <Button variant="danger" icon="close" title="Just cancel" onPress={() => {
        doCancel();
        if (s.settings.autoReplace && data.reps.length) {
          s.startOffer(m.id, 'broadcast', data.reps.slice(0, 5).map((r) => r.playerId));
          finish(`Cancelled. ${opp.name} has auto-replace on, so replacements were invited automatically.`);
        } else finish('Cancelled. Your opponent was notified.');
      }} />
    </Screen>
  );
}
