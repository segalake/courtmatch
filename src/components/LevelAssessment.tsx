/**
 * Level assessment: video (coach or AI-assisted), past results, or questionnaire.
 * Used both during intake (onboarding) and later from "More".
 */
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { Badge, Button, Card, Chip, H2, P, Row, Segmented, useTheme } from './ui';
import { useApp } from '../lib/store';
import { levelFromResults, SELF_LEVELS, STROKE_LABEL } from '../lib/advice';
import { STROKES, type Stroke } from '../lib/types';

function Preview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; });
  return <VideoView player={player} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12, backgroundColor: '#000' }} nativeControls contentFit="contain" />;
}

export function LevelAssessment({ onDone }: { onDone?: () => void }) {
  const t = useTheme();
  const s = useApp();
  const me = s.players.find((p) => p.id === s.me)!;
  const [mode, setMode] = useState<'video' | 'results' | 'self'>('video');
  const [video, setVideo] = useState<string | null>(null);
  const [shown, setShown] = useState<Stroke | 'rally' | 'match'>('rally');
  const [results, setResults] = useState<{ opponentLevel: number; won: boolean }[]>([]);
  const [oppLevel, setOppLevel] = useState(3.5);
  const mine = s.assessments.filter((a) => a.playerId === me.id).reverse();

  const pick = async (camera: boolean) => {
    try {
      const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return Alert.alert('Permission needed', 'Allow access to pick or record a video.');
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], videoMaxDuration: 120, quality: 0.7 };
      const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (!res.canceled && res.assets[0]) setVideo(res.assets[0].uri);
    } catch (e) {
      Alert.alert('Video', (e as Error).message);
    }
  };

  return (
    <>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'video', label: 'Video' }, { value: 'results', label: 'Results' }, { value: 'self', label: 'Self-rate' }]} />

      {mode === 'video' && (
        <Card>
          <H2>Upload a clip of you playing</H2>
          <P sub>30–120 s, filmed from behind the baseline, full court visible. Rally or a specific stroke. This judges how you play, not just who you beat.</P>
          <Row>
            <Button title="Record" icon="videocam" onPress={() => pick(true)} />
            <Button title="Choose video" icon="images" variant="secondary" onPress={() => pick(false)} />
          </Row>
          {video && (
            <>
              <Preview uri={video} />
              <P sub>What does the clip show?</P>
              <Row>
                <Chip label="Rally" selected={shown === 'rally'} onPress={() => setShown('rally')} />
                <Chip label="Match play" selected={shown === 'match'} onPress={() => setShown('match')} />
                {STROKES.slice(0, 6).map((k) => <Chip key={k} label={STROKE_LABEL[k]} selected={shown === k} onPress={() => setShown(k)} />)}
              </Row>
              <Button title="Send for coach review" icon="person" onPress={() => {
                s.addAssessment({ playerId: me.id, videoUri: video, strokeShown: shown, method: 'video-coach', status: 'pending' });
                setVideo(null);
                Alert.alert('Sent', 'A league coach will review it (usually within 48h). Until then your current level is used.');
                onDone?.();
              }} />
              <P sub>AI-assisted estimates (pose & ball tracking) are on the roadmap; coach review is the reliable path today.</P>
            </>
          )}
        </Card>
      )}

      {mode === 'results' && (
        <Card>
          <H2>Recent results</H2>
          <P sub>Add your last matches: opponent's level and whether you won.</P>
          <Row>{[2.5, 3, 3.5, 4, 4.5, 5].map((l) => <Chip key={l} label={l.toFixed(1)} selected={oppLevel === l} onPress={() => setOppLevel(l)} />)}</Row>
          <Row>
            <Button small title="I won" icon="trophy" onPress={() => setResults([...results, { opponentLevel: oppLevel, won: true }])} />
            <Button small variant="secondary" title="I lost" onPress={() => setResults([...results, { opponentLevel: oppLevel, won: false }])} />
            {results.length > 0 && <Button small variant="ghost" title="Undo" onPress={() => setResults(results.slice(0, -1))} />}
          </Row>
          {results.length > 0 && <P>{results.map((r) => `${r.won ? 'W' : 'L'} vs ${r.opponentLevel}`).join(' · ')}</P>}
          {results.length > 0 && (
            <Button title={`Use level ${levelFromResults(results)?.toFixed(2)}`} icon="checkmark" onPress={() => {
              const l = levelFromResults(results)!;
              s.setLevel(me.id, l, 'results');
              s.addAssessment({ playerId: me.id, method: 'results', status: 'done', suggestedLevel: l, results });
              onDone?.();
            }} />
          )}
        </Card>
      )}

      {mode === 'self' && (
        <Card>
          <H2>Which describes you best?</H2>
          {SELF_LEVELS.map((l) => (
            <Card key={l.level} onPress={() => { s.setLevel(me.id, l.level, 'self'); onDone?.(); }} style={{ borderColor: me.level === l.level ? t.primary : t.border, borderWidth: me.level === l.level ? 2 : 0.5 }}>
              <P style={{ fontWeight: '700' }}>{l.label}</P>
              <P sub>{l.desc}</P>
            </Card>
          ))}
        </Card>
      )}

      {mine.length > 0 && (
        <Card>
          <H2>Your assessments</H2>
          {mine.map((a) => (
            <View key={a.id} style={{ gap: 2 }}>
              <Row><Badge label={a.status} color={a.status === 'done' ? t.primary : t.warn} /><P>{a.method.replace('-', ' ')}{a.strokeShown ? ` · ${a.strokeShown}` : ''}</P></Row>
              {a.suggestedLevel && <P sub>Level {a.suggestedLevel.toFixed(2)}{a.notes ? ` — ${a.notes}` : ''}</P>}
            </View>
          ))}
        </Card>
      )}
    </>
  );
}
