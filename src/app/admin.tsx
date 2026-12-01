import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { Badge, Button, Card, Chip, Empty, H2, Input, P, Row, Screen, Segmented, useTheme } from '../components/ui';
import { useApp } from '../lib/store';
import type { Division, LevelAssessment } from '../lib/types';
import { formatScore } from '../lib/rating';
import { fmtDateTime, uid } from '../lib/time';

const SPLITS = [[100], [60, 40], [50, 30, 20], [40, 30, 20, 10]];

function DivisionEditor({ initial, onClose }: { initial: Division; onClose: () => void }) {
  const t = useTheme();
  const s = useApp();
  const [d, setD] = useState<Division>(initial);
  const up = (p: Partial<Division>) => setD({ ...d, ...p });
  const inRange = s.players.filter((p) => p.level >= d.minLevel && p.level <= d.maxLevel && (d.region === 'All' || p.region === d.region));
  const toggle = (id: string) => up({ playerIds: d.playerIds.includes(id) ? d.playerIds.filter((x) => x !== id) : [...d.playerIds, id] });

  return (
    <Card style={{ borderColor: t.primary, borderWidth: 2 }}>
      <Input label="Name" value={d.name} onChangeText={(v) => up({ name: v })} />
      <P sub>Format</P>
      <Row>{(['round-robin', 'box', 'ladder'] as const).map((f) => <Chip key={f} label={f} selected={d.format === f} onPress={() => up({ format: f })} />)}</Row>
      <P sub>Level range: {d.minLevel.toFixed(2)} – {d.maxLevel.toFixed(2)}</P>
      <Row>
        <Button small variant="secondary" title="min −" onPress={() => up({ minLevel: d.minLevel - 0.25 })} />
        <Button small variant="secondary" title="min +" onPress={() => up({ minLevel: Math.min(d.maxLevel, d.minLevel + 0.25) })} />
        <Button small variant="secondary" title="max −" onPress={() => up({ maxLevel: Math.max(d.minLevel, d.maxLevel - 0.25) })} />
        <Button small variant="secondary" title="max +" onPress={() => up({ maxLevel: d.maxLevel + 0.25 })} />
      </Row>
      <P sub>Region</P>
      <Row>{['All', 'North', 'South'].map((r) => <Chip key={r} label={r} selected={d.region === r} onPress={() => up({ region: r })} />)}</Row>
      <Row>
        <View style={{ flex: 1 }}><Input label="Entry fee" keyboardType="numeric" value={String(d.entryFee)} onChangeText={(v) => up({ entryFee: Number(v) || 0 })} /></View>
        <View style={{ flex: 1 }}><Input label="Matches / week" keyboardType="numeric" value={String(d.matchesPerWeek)} onChangeText={(v) => up({ matchesPerWeek: Math.max(1, Number(v) || 1) })} /></View>
      </Row>
      <P sub>Prize split</P>
      <Row>{SPLITS.map((sp) => <Chip key={sp.join()} label={sp.join('/')} selected={d.prizeSplit.join() === sp.join()} onPress={() => up({ prizeSplit: sp })} />)}</Row>
      <Row style={{ justifyContent: 'space-between' }}>
        <P sub>Players ({d.playerIds.length}) — green = fits level range</P>
        <Button small variant="ghost" title={`Add all ${inRange.length} in range`} onPress={() => up({ playerIds: [...new Set([...d.playerIds, ...inRange.map((p) => p.id)])] })} />
      </Row>
      <Row>
        {s.players.map((p) => (
          <Chip key={p.id} label={`${p.name} ${p.level.toFixed(1)}`} selected={d.playerIds.includes(p.id)} color={inRange.includes(p) ? t.primary : t.warn} onPress={() => toggle(p.id)} />
        ))}
      </Row>
      <Row>
        <Button title="Save" icon="save" disabled={!d.name.trim()} onPress={() => {
          const ladder = d.format === 'ladder' ? [...(d.ladder ?? []).filter((x) => d.playerIds.includes(x)), ...d.playerIds.filter((x) => !(d.ladder ?? []).includes(x))] : undefined;
          s.saveDivision({ ...d, ladder });
          onClose();
        }} />
        <Button title="Cancel" variant="ghost" onPress={onClose} />
        {s.divisions.some((x) => x.id === d.id) && (
          <Button title="Delete" variant="danger" icon="trash" onPress={() => Alert.alert('Delete division?', d.name, [{ text: 'Cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { s.deleteDivision(d.id); onClose(); } }])} />
        )}
      </Row>
    </Card>
  );
}

function CoachReview({ a }: { a: LevelAssessment }) {
  const s = useApp();
  const player = useVideoPlayer(a.videoUri ?? null);
  const [level, setLevel] = useState(s.players.find((p) => p.id === a.playerId)!.level);
  const [notes, setNotes] = useState('');
  return (
    <Card>
      <H2>{s.players.find((p) => p.id === a.playerId)?.name} · {a.strokeShown}</H2>
      {a.videoUri && <VideoView player={player} style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 10 }} nativeControls />}
      <Row>{[2.5, 3, 3.25, 3.5, 3.75, 4, 4.5, 5].map((l) => <Chip key={l} label={l.toFixed(2)} selected={level === l} onPress={() => setLevel(l)} />)}</Row>
      <Input placeholder="Notes for the player (technique, tips)" value={notes} onChangeText={setNotes} multiline />
      <Button title="Save assessment" icon="checkmark" onPress={() => s.resolveAssessment(a.id, level, notes)} />
    </Card>
  );
}

export default function Admin() {
  const t = useTheme();
  const s = useApp();
  const [tab, setTab] = useState<'divisions' | 'disputes' | 'reviews'>('divisions');
  const [editing, setEditing] = useState<Division | null>(null);
  const [size, setSize] = useState(6);
  const [fmt, setFmt] = useState<Division['format']>('round-robin');
  const [region, setRegion] = useState('All');
  const disputes = s.matches.filter((m) => m.status === 'disputed');
  const pending = s.assessments.filter((a) => a.status === 'pending' && a.method === 'video-coach');
  const name = (id?: string) => s.players.find((p) => p.id === id)?.name ?? '?';

  const blank = (): Division => ({
    id: uid('d'), name: '', minLevel: 3, maxLevel: 3.5, region: 'All', format: 'round-robin', playerIds: [],
    season: s.divisions[0]?.season ?? 'Season', entryFee: 30, currency: 'USD', sponsorAmount: 0, prizeSplit: [50, 30, 20], matchesPerWeek: 1,
  });

  return (
    <Screen>
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'divisions', label: 'Divisions' }, { value: 'disputes', label: `Disputes${disputes.length ? ` (${disputes.length})` : ''}` }, { value: 'reviews', label: `Videos${pending.length ? ` (${pending.length})` : ''}` },
      ]} />

      {tab === 'divisions' && (
        <>
          {editing ? <DivisionEditor initial={editing} onClose={() => setEditing(null)} /> : (
            <>
              <Button title="New division" icon="add-circle" onPress={() => setEditing(blank())} />
              <Card>
                <H2>Auto-create divisions</H2>
                <P sub>Sorts all players by rating and splits them into balanced groups.</P>
                <Row><P sub>Size</P>{[4, 6, 8, 10].map((n) => <Chip key={n} label={`${n}`} selected={size === n} onPress={() => setSize(n)} />)}</Row>
                <Row><P sub>Format</P>{(['round-robin', 'box', 'ladder'] as const).map((f) => <Chip key={f} label={f} selected={fmt === f} onPress={() => setFmt(f)} />)}</Row>
                <Row><P sub>Region</P>{['All', 'North', 'South'].map((r) => <Chip key={r} label={r} selected={region === r} onPress={() => setRegion(r)} />)}</Row>
                <Button variant="secondary" icon="color-wand" title="Generate" onPress={() => {
                  const c = s.generateDivisions(size, fmt, region);
                  Alert.alert('Created', c.map((d) => `${d.name} (${d.playerIds.length})`).join('\n') || 'No players matched.');
                }} />
              </Card>
            </>
          )}
          {s.divisions.map((d) => (
            <Card key={d.id} onPress={() => setEditing(d)}>
              <Row style={{ justifyContent: 'space-between' }}>
                <H2>{d.name}</H2>
                <Badge label={d.format} color={t.info} />
              </Row>
              <P sub>{d.playerIds.length} players · levels {d.minLevel}–{d.maxLevel} · {d.region} · fee {d.entryFee} {d.currency} · {d.matchesPerWeek}/wk</P>
              <P sub numberOfLines={2}>{d.playerIds.map(name).join(', ')}</P>
            </Card>
          ))}
        </>
      )}

      {tab === 'disputes' && (disputes.length === 0 ? <Empty icon="checkmark-circle" text="No open disputes." /> : disputes.map((m) => (
        <Card key={m.id}>
          <H2>{name(m.playerA)} vs {name(m.playerB)}</H2>
          <P sub>{fmtDateTime(m.start)} · {s.divisions.find((d) => d.id === m.divisionId)?.name}</P>
          <P>Submitted by {name(m.score?.submittedBy)}: <P style={{ fontWeight: '800' }}>{m.score ? formatScore(m.score.sets) : '—'}</P></P>
          <P>{name(m.dispute?.by)} says: “{m.dispute?.reason}”</P>
          {m.dispute?.proposedSets && <P>Their version: <P style={{ fontWeight: '800' }}>{formatScore(m.dispute.proposedSets)}</P></P>}
          <Row>
            {m.score && <Button small title="Keep submitted" onPress={() => s.resolveDispute(m.id, m.score!.sets, m.score!.winnerId, 'Admin kept the submitted score')} />}
            {m.dispute?.proposedSets && <Button small variant="secondary" title="Use disputer's" onPress={() => {
              const ps = m.dispute!.proposedSets!;
              const a = ps.filter((x) => x.a > x.b).length;
              const b = ps.length - a;
              s.resolveDispute(m.id, ps, a > b ? m.playerA : m.playerB, "Admin accepted the disputing player's score");
            }} />}
            <Button small variant="danger" title="Void match" onPress={() => s.cancelMatch(m.id, m.playerA, 'Voided by admin after dispute')} />
          </Row>
        </Card>
      )))}

      {tab === 'reviews' && (pending.length === 0 ? <Empty icon="videocam-outline" text="No videos waiting for review." /> : pending.map((a) => <CoachReview key={a.id} a={a} />))}
    </Screen>
  );
}
