import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Avatar, Badge, Button, Card, Chip, Empty, H2, Input, P, Row, Screen, useTheme } from '../../components/ui';
import { ScoreEditor } from '../../components/ScoreEditor';
import { STATUS_COLOR } from '../../components/MatchCard';
import { opponentOf, useApp } from '../../lib/store';
import { fmtDateTime } from '../../lib/time';
import { formatScore, validateScore } from '../../lib/rating';
import { RISK_COLOR, RISK_ICON, slotWeather } from '../../lib/weather';
import { preMatchAdvice, STROKE_LABEL } from '../../lib/advice';
import { addMatchToCalendar, scheduleMatchReminders } from '../../lib/device';
import { STROKES, type SetScore, type Stroke } from '../../lib/types';
import { findReplacements } from '../../lib/cancellation';

export default function MatchDetail() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useApp();
  useApp((x) => x.weatherVersion);
  const m = s.matches.find((x) => x.id === id);
  const [editing, setEditing] = useState(false);
  const [sets, setSets] = useState<SetScore[]>(m?.score?.sets ?? [{ a: 0, b: 0 }, { a: 0, b: 0 }]);
  const [outcome, setOutcome] = useState<'normal' | 'retired' | 'walkover'>(m?.score?.outcome ?? 'normal');
  const [wo, setWo] = useState<string | undefined>(m?.score?.winnerId);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState('');
  const [review, setReview] = useState<Partial<Record<Stroke, -1 | 0 | 1>>>({});
  if (!m) return <Screen><Empty text="Match not found." /></Screen>;

  const me = s.me;
  const involved = m.playerA === me || m.playerB === me;
  const A = s.players.find((p) => p.id === m.playerA)!;
  const B = s.players.find((p) => p.id === m.playerB)!;
  const opp = s.players.find((p) => p.id === (involved ? opponentOf(m, me) : m.playerB))!;
  const meP = s.players.find((p) => p.id === me)!;
  const court = s.courts.find((c) => c.id === m.courtId);
  const start = new Date(m.start);
  const w = slotWeather(court, start, m.durationMin);
  const future = start.getTime() > Date.now();
  const started = start.getTime() <= Date.now();
  const div = s.divisions.find((d) => d.id === m.divisionId);
  const original = m.replacesMatchId ? s.matches.find((x) => x.id === m.replacesMatchId) : undefined;

  const confirm = async () => {
    s.confirmMatch(m.id, me);
    const updated = useApp.getState().matches.find((x) => x.id === m.id)!;
    if (updated.status === 'confirmed') {
      if (s.settings.reminders) await scheduleMatchReminders(updated, opp, court);
      if (s.settings.addToCalendarOnConfirm) {
        const ev = await addMatchToCalendar(updated, opp, court);
        if (ev) s.setCalendarEvent(m.id, me, ev);
      }
    }
  };

  const submit = () => {
    let winnerId: string;
    if (outcome === 'walkover') {
      if (!wo) return Alert.alert('Walkover', 'Choose who wins the walkover.');
      winnerId = wo;
    } else {
      const v = validateScore(sets, outcome);
      if (!v.ok) return Alert.alert('Check the score', v.error);
      if (outcome === 'retired') {
        if (!wo) return Alert.alert('Retired', 'Choose who won (the player who did not retire).');
        winnerId = wo;
      } else winnerId = v.aSets > v.bSets ? m.playerA : m.playerB;
    }
    s.submitScore(m.id, me, outcome === 'walkover' ? [] : sets, outcome, winnerId);
    setEditing(false);
    Alert.alert('Score submitted', `${opp.name} will be asked to confirm.`);
  };

  const score = m.score;
  const awaitingMyConfirm = involved && score && !score.confirmedBy && score.submittedBy !== me && m.status === 'completed';
  const mySubmissionPending = involved && score && !score.confirmedBy && score.submittedBy === me;
  const canReview = involved && m.status === 'completed' && !m.reviews?.[me];

  return (
    <Screen>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Badge label={m.status} color={STATUS_COLOR[m.status]} />
          <P sub>{div?.name}{m.createdVia !== 'auto' ? ` · ${m.createdVia.replace('-', ' ')}` : ''}</P>
        </Row>
        <Row style={{ justifyContent: 'space-around', paddingVertical: 6 }}>
          {[A, B].map((p) => (
            <View key={p.id} style={{ alignItems: 'center', gap: 4, flex: 1 }}>
              <Avatar name={p.name} color={p.color} size={48} />
              <Text style={{ color: t.text, fontWeight: '700' }}>{p.name}</Text>
              <Text style={{ color: t.sub, fontSize: 12 }}>{p.level.toFixed(1)} · {p.rating}</Text>
              {m.status === 'proposed' && <Text style={{ color: m.confirmations[p.id] ? t.primary : t.warn, fontSize: 12 }}>{m.confirmations[p.id] ? '✓ confirmed' : 'awaiting'}</Text>}
            </View>
          ))}
        </Row>
        {score && <Text style={{ color: t.text, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>{score.outcome === 'walkover' ? 'Walkover' : formatScore(score.sets)}{score.outcome === 'retired' ? ' ret.' : ''}</Text>}
        {score && <P sub style={{ textAlign: 'center' }}>Winner: {s.players.find((p) => p.id === score.winnerId)?.name}{score.confirmedBy ? ' · confirmed' : ' · awaiting confirmation'}</P>}
        <Row><Ionicons name="time" size={16} color={t.sub} /><P>{fmtDateTime(m.start)} · {m.durationMin} min</P></Row>
        <Row><Ionicons name="location" size={16} color={t.sub} /><P>{court?.name} · {court?.surface}{court?.indoor ? ' · indoor' : ''}</P></Row>
        {future && <Row><Ionicons name={RISK_ICON[w.risk] as never} size={16} color={RISK_COLOR[w.risk]} /><P style={{ color: RISK_COLOR[w.risk] }}>{w.summary}</P></Row>}
        {m.status === 'cancelled' && <P sub>Cancelled by {s.players.find((p) => p.id === m.cancelledBy)?.name}: {m.cancelReason}{m.lateCancel ? ' (late)' : ''}</P>}
        {original && <P sub>Replaces the match originally vs {s.players.find((p) => p.id === opponentOf(original, original.cancelledBy ?? ''))?.name ?? 'someone'}.</P>}
      </Card>

      {involved && m.status === 'cancelled' && m.cancelledBy !== me && future && !s.offers.some((o) => o.originalMatchId === m.id) && (
        <Card>
          <H2>Your opponent cancelled</H2>
          <P sub>Find someone else for the same court and time in one tap.</P>
          <Row>
            <Button title="Invite replacements" icon="flash" onPress={() => {
              const reps = findReplacements(s, m, m.cancelledBy!).slice(0, 5).map((r) => r.playerId);
              if (!reps.length) return Alert.alert('No one available', 'Nobody suitable is free or on standby. Try posting the court on the open board.');
              s.startOffer(m.id, 'broadcast', reps);
              router.push('/offers');
            }} />
            <Button title="Post open court" variant="secondary" icon="megaphone" onPress={() => { s.postOpenCourt(m.id, me); Alert.alert('Posted', 'Players near your level can claim it.'); }} />
          </Row>
        </Card>
      )}

      {/* proposals */}
      {involved && m.status === 'proposed' && !m.confirmations[me] && (
        <Card>
          <H2>Can you play?</H2>
          <Row>
            <Button title="Confirm" icon="checkmark" onPress={confirm} style={{ flex: 1 }} />
            <Button title="Decline / other time" variant="secondary" onPress={() => router.push(`/cancel/${m.id}`)} />
          </Row>
        </Card>
      )}

      {/* upcoming actions */}
      {involved && future && (m.status === 'confirmed' || m.status === 'proposed') && (
        <Card>
          <Row>
            <Button small title={m.calendarEventIds?.[me] ? 'In calendar ✓' : 'Add to calendar'} icon="calendar" variant="secondary" onPress={async () => {
              const ev = await addMatchToCalendar(m, opp, court);
              if (ev) s.setCalendarEvent(m.id, me, ev);
            }} />
            <Button small title="Remind me" icon="notifications" variant="secondary" onPress={async () => {
              const ids = await scheduleMatchReminders(m, opp, court);
              Alert.alert('Reminders', ids.length ? `${ids.length} reminder${ids.length > 1 ? 's' : ''} set.` : 'Notifications are off or the match is too soon.');
            }} />
            <Button small title="Cancel / reschedule" icon="close-circle" variant="danger" onPress={() => router.push(`/cancel/${m.id}`)} />
          </Row>
          {w.risk === 'bad' && <P style={{ color: t.danger }}>Rain/wind expected — consider moving indoors or rescheduling now, before it gets late.</P>}
        </Card>
      )}

      {involved && future && m.status !== 'cancelled' && (
        <Card>
          <H2>Game plan</H2>
          {preMatchAdvice(meP, opp, w).map((tip, i) => <P key={i}>• {tip}</P>)}
        </Card>
      )}

      {/* score confirmation */}
      {awaitingMyConfirm && !disputing && (
        <Card style={{ borderColor: t.warn, borderWidth: 2 }}>
          <H2>{s.players.find((p) => p.id === score!.submittedBy)?.name} submitted this score</H2>
          <Row>
            <Button title="Confirm score" icon="checkmark-done" onPress={() => s.confirmScore(m.id, me)} style={{ flex: 1 }} />
            <Button title="Dispute" variant="danger" icon="alert-circle" onPress={() => setDisputing(true)} />
          </Row>
        </Card>
      )}
      {disputing && (
        <Card>
          <H2>Dispute the score</H2>
          <Input label="What happened?" value={reason} onChangeText={setReason} multiline placeholder="e.g. Second set was 7-5 for me" />
          <P sub>Your version of the score (optional):</P>
          <ScoreEditor sets={sets} onChange={setSets} nameA={A.name} nameB={B.name} outcome={outcome} onOutcome={setOutcome} />
          <Row>
            <Button title="Send to admin" icon="send" disabled={!reason.trim()} onPress={() => { s.disputeScore(m.id, me, reason.trim(), sets); setDisputing(false); Alert.alert('Dispute opened', 'A league admin will review it. Standings exclude this match until resolved.'); }} />
            <Button title="Cancel" variant="ghost" onPress={() => setDisputing(false)} />
          </Row>
        </Card>
      )}
      {m.dispute && (
        <Card>
          <H2>Dispute · {m.dispute.status}</H2>
          <P>{s.players.find((p) => p.id === m.dispute!.by)?.name}: “{m.dispute.reason}”</P>
          {m.dispute.proposedSets && <P sub>Their version: {formatScore(m.dispute.proposedSets)}</P>}
          {m.dispute.resolution && <P sub>Resolution: {m.dispute.resolution}</P>}
        </Card>
      )}

      {/* score entry / modification */}
      {involved && (m.status === 'confirmed' || m.status === 'completed') && (started || score) && !awaitingMyConfirm && (
        <Card>
          <H2 right={!editing ? <Button small title={score ? 'Modify' : 'Enter score'} icon="create" onPress={() => setEditing(true)} /> : undefined}>Score</H2>
          {!editing && !score && <P sub>Enter the score after the match; your opponent confirms it.</P>}
          {!editing && mySubmissionPending && <P sub>Waiting for {opp.name} to confirm. You can still modify it.</P>}
          {!editing && score?.confirmedBy && <P sub>Confirmed. Modifying sends it back to {opp.name} for confirmation.</P>}
          {editing && (
            <>
              <ScoreEditor sets={sets} onChange={setSets} nameA={A.name} nameB={B.name} outcome={outcome} onOutcome={setOutcome} />
              {outcome !== 'normal' && (
                <Row><P sub>Winner:</P>{[A, B].map((p) => <Chip key={p.id} label={p.name} selected={wo === p.id} onPress={() => setWo(p.id)} />)}</Row>
              )}
              <Row>
                <Button title="Submit score" icon="checkmark" onPress={submit} />
                <Button title="Cancel" variant="ghost" onPress={() => setEditing(false)} />
              </Row>
            </>
          )}
        </Card>
      )}
      {!involved && meP.isAdmin && m.status !== 'cancelled' && (
        <Card><P sub>You are viewing as admin. Disputes are resolved from Admin → Disputes.</P></Card>
      )}

      {score && score.history.length > 0 && (
        <Card>
          <H2>Score history</H2>
          {score.history.map((h, i) => <P key={i} sub>{new Date(h.at).toLocaleDateString()} · {formatScore(h.sets)} by {s.players.find((p) => p.id === h.by)?.name} ({h.note ?? 'previous'})</P>)}
        </Card>
      )}

      {/* post-match review */}
      {canReview && (
        <Card>
          <H2>How did each shot feel?</H2>
          <P sub>Feeds your trajectory and training advice. Takes 10 seconds.</P>
          {STROKES.map((k) => (
            <Row key={k} style={{ justifyContent: 'space-between' }}>
              <Text style={{ color: t.text, width: 100 }}>{STROKE_LABEL[k]}</Text>
              <Row gap={4}>
                <Chip label="Worse" selected={review[k] === -1} color={t.danger} onPress={() => setReview({ ...review, [k]: -1 })} />
                <Chip label="Usual" selected={review[k] === 0 || review[k] === undefined} color={t.sub} onPress={() => setReview({ ...review, [k]: 0 })} />
                <Chip label="Better" selected={review[k] === 1} onPress={() => setReview({ ...review, [k]: 1 })} />
              </Row>
            </Row>
          ))}
          <Button title="Save review" icon="save" onPress={() => { s.reviewMatch(m.id, me, review); router.push('/progress'); }} />
        </Card>
      )}
    </Screen>
  );
}
