import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { Badge, Button, Card, Chip, Empty, H2, Input, P, Row, Screen, Segmented, useTheme } from '../components/ui';
import { useApp, useRegions } from '../lib/store';
import type { Division, LevelAssessment } from '../lib/types';
import { formatScore } from '../lib/rating';
import { fmtDateTime, uid } from '../lib/time';
import { remote } from '../lib/remote';
import * as Location from 'expo-location';
import type { Court } from '../lib/types';

const SPLITS = [[100], [60, 40], [50, 30, 20], [40, 30, 20, 10]];

function DivisionEditor({ initial, onClose }: { initial: Division; onClose: () => void }) {
  const t = useTheme();
  const s = useApp();
  const regions = useRegions();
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
      <Row>{['All', ...regions].map((r) => <Chip key={r} label={r} selected={d.region === r} onPress={() => up({ region: r })} />)}</Row>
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
  const [src, setSrc] = useState<string | null>(a.videoUri && !a.videoUri.startsWith('storage:') ? a.videoUri : null);
  useEffect(() => {
    if (a.videoUri?.startsWith('storage:')) remote.videoUrl(a.videoUri).then(setSrc).catch((e) => Alert.alert('Video', e.message));
  }, [a.videoUri]);
  const player = useVideoPlayer(src);
  const [level, setLevel] = useState(s.players.find((p) => p.id === a.playerId)!.level);
  const [notes, setNotes] = useState('');
  return (
    <Card>
      <H2>{s.players.find((p) => p.id === a.playerId)?.name} · {a.strokeShown}</H2>
      {src && <VideoView player={player} style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 10 }} nativeControls />}
      <Row>{[2.5, 3, 3.25, 3.5, 3.75, 4, 4.5, 5].map((l) => <Chip key={l} label={l.toFixed(2)} selected={level === l} onPress={() => setLevel(l)} />)}</Row>
      <Input placeholder="Notes for the player (technique, tips)" value={notes} onChangeText={setNotes} multiline />
      <Button title="Save assessment" icon="checkmark" onPress={() => s.resolveAssessment(a.id, level, notes)} />
    </Card>
  );
}

function CourtsAdmin() {
  const t = useTheme();
  const s = useApp();
  const blank = (): Court => ({ id: uid('c'), name: '', aliases: [], lat: 0, lon: 0, surface: 'hard', indoor: false, region: 'South' });
  const [c, setC] = useState<Court | null>(null);
  const [aliases, setAliases] = useState('');
  const [locating, setLocating] = useState(false);
  const edit = (x: Court) => { setC(x); setAliases(x.aliases.join(', ')); };
  const here = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) throw new Error('Location permission denied');
      const pos = await Location.getCurrentPositionAsync({});
      setC((x) => x && { ...x, lat: Math.round(pos.coords.latitude * 1e4) / 1e4, lon: Math.round(pos.coords.longitude * 1e4) / 1e4 });
    } catch (e) {
      Alert.alert('Location', (e as Error).message);
    } finally {
      setLocating(false);
    }
  };
  return (
    <>
      <P sub>Courts players can choose. Location is used for the weather forecast; aliases help voice input (e.g. "river" for Riverside).</P>
      {c ? (
        <Card style={{ borderColor: t.primary, borderWidth: 2 }}>
          <Input label="Name" value={c.name} onChangeText={(v) => setC({ ...c, name: v })} placeholder="Riverside Park" />
          <Input label="Other names people say (comma separated)" value={aliases} onChangeText={setAliases} placeholder="river, riverside courts" />
          <Row>{(['hard', 'clay', 'grass', 'carpet'] as const).map((x) => <Chip key={x} label={x} selected={c.surface === x} onPress={() => setC({ ...c, surface: x })} />)}</Row>
          <Row><Chip label="Outdoor" selected={!c.indoor} onPress={() => setC({ ...c, indoor: false })} /><Chip label="Indoor" selected={c.indoor} onPress={() => setC({ ...c, indoor: true })} /></Row>
          <Input label="Region" value={c.region} onChangeText={(v) => setC({ ...c, region: v })} placeholder="North" />
          <Row>
            <View style={{ flex: 1 }}><Input label="Latitude" keyboardType="numbers-and-punctuation" value={String(c.lat)} onChangeText={(v) => setC({ ...c, lat: Number(v) || 0 })} /></View>
            <View style={{ flex: 1 }}><Input label="Longitude" keyboardType="numbers-and-punctuation" value={String(c.lon)} onChangeText={(v) => setC({ ...c, lon: Number(v) || 0 })} /></View>
          </Row>
          <Button small variant="secondary" icon="locate" title="I'm at this court — use my location" loading={locating} onPress={here} />
          <Row>
            <Button title="Save court" icon="save" disabled={!c.name.trim()} onPress={() => {
              s.saveCourt({ ...c, name: c.name.trim(), aliases: aliases.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) });
              setC(null);
            }} />
            <Button title="Cancel" variant="ghost" onPress={() => setC(null)} />
            {s.courts.some((x) => x.id === c.id) && <Button title="Delete" variant="danger" icon="trash" onPress={() => Alert.alert('Delete court?', c.name, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { s.deleteCourt(c.id); setC(null); } }])} />}
          </Row>
        </Card>
      ) : <Button title="Add court" icon="add-circle" onPress={() => edit(blank())} />}
      {s.courts.length === 0 && !c && <Empty icon="location-outline" text="No courts yet. Add the courts your league plays on." />}
      {s.courts.map((x) => (
        <Card key={x.id} onPress={() => edit(x)}>
          <Row style={{ justifyContent: 'space-between' }}><H2>{x.name}</H2><Badge label={x.indoor ? 'indoor' : x.surface} color={t.info} /></Row>
          <P sub>{x.region}{x.lat || x.lon ? ` · ${x.lat}, ${x.lon}` : ' · no location (no weather)'}{x.aliases.length ? ` · also "${x.aliases.join('", "')}"` : ''}</P>
        </Card>
      ))}
    </>
  );
}

export default function Admin() {
  const t = useTheme();
  const s = useApp();
  const [tab, setTab] = useState<'divisions' | 'courts' | 'disputes' | 'reviews'>(s.courts.length ? 'divisions' : 'courts');
  const [editing, setEditing] = useState<Division | null>(null);
  const [size, setSize] = useState(6);
  const [fmt, setFmt] = useState<Division['format']>('round-robin');
  const [region, setRegion] = useState('All');
  const regions = useRegions();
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
        { value: 'divisions', label: 'Divisions' }, { value: 'courts', label: 'Courts' }, { value: 'disputes', label: `Disputes${disputes.length ? ` (${disputes.length})` : ''}` }, { value: 'reviews', label: `Videos${pending.length ? ` (${pending.length})` : ''}` },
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
                <Row><P sub>Region</P>{['All', ...regions].map((r) => <Chip key={r} label={r} selected={region === r} onPress={() => setRegion(r)} />)}</Row>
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

      {tab === 'courts' && <CourtsAdmin />}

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
            <Button small variant="danger" title="Void match" onPress={() => s.voidMatch(m.id, 'Voided by admin after dispute')} />
          </Row>
        </Card>
      )))}

      {tab === 'reviews' && (pending.length === 0 ? <Empty icon="videocam-outline" text="No videos waiting for review." /> : pending.map((a) => <CoachReview key={a.id} a={a} />))}
    </Screen>
  );
}
