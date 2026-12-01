import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, Empty, H2, Input, P, Row, Screen, Segmented, useTheme } from '../../components/ui';
import { useApp, useMe } from '../../lib/store';
import { parseAvailability, type ParsedSlot } from '../../lib/voiceParser';
import { useSpeech } from '../../lib/useSpeech';
import { addDays, DAY_NAMES, DAY_SHORT, fmtRange, slotDate, weekStartOf } from '../../lib/time';
import { RISK_COLOR, RISK_ICON, slotWeather, type WeatherRisk } from '../../lib/weather';
import type { AvailabilitySlot, Court, Weekday } from '../../lib/types';

const PRESETS: { label: string; start: number; end: number }[] = [
  { label: 'Early 7–9', start: 7 * 60, end: 9 * 60 },
  { label: 'Morning 9–12', start: 9 * 60, end: 12 * 60 },
  { label: 'Lunch 12–14', start: 12 * 60, end: 14 * 60 },
  { label: 'Afternoon 14–17', start: 14 * 60, end: 17 * 60 },
  { label: 'Evening 17–21', start: 17 * 60, end: 21 * 60 },
];

function bestWeather(courts: Court[], weekStart: string, day: number, start: number, end: number) {
  const date = slotDate(weekStart, day, start);
  const rank: Record<WeatherRisk, number> = { good: 0, indoor: 1, unknown: 2, fair: 3, bad: 4 };
  const per = courts.map((c) => ({ court: c, w: slotWeather(c, date, end - start) }));
  const outdoor = per.filter((x) => !x.court.indoor);
  const worstOutdoor = outdoor.sort((a, b) => rank[b.w.risk] - rank[a.w.risk])[0];
  const best = [...per].sort((a, b) => rank[a.w.risk] - rank[b.w.risk])[0];
  return { worstOutdoor, best };
}

export default function Availability() {
  const t = useTheme();
  const params = useLocalSearchParams<{ speak?: string }>();
  const me = useMe();
  const allCourts = useApp((s) => s.courts);
  const availability = useApp((s) => s.availability);
  const addParsedSlots = useApp((s) => s.addParsedSlots);
  const addSlot = useApp((s) => s.addSlot);
  const updateSlot = useApp((s) => s.updateSlot);
  const removeSlot = useApp((s) => s.removeSlot);
  const setWeekStatus = useApp((s) => s.setWeekStatus);
  const copyWeek = useApp((s) => s.copyWeek);
  const updatePlayer = useApp((s) => s.updatePlayer);
  const refreshWeather = useApp((s) => s.refreshWeather);
  useApp((s) => s.weatherVersion);

  const thisWeek = weekStartOf(new Date());
  const [offset, setOffset] = useState<'0' | '1' | '2'>('1');
  const weekStart = addDays(thisWeek, Number(offset) * 7);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{ slots: ParsedSlot[]; notes: string[]; week: string } | null>(null);
  const [manualDay, setManualDay] = useState<Weekday | null>(null);
  const [loadingWx, setLoadingWx] = useState(false);

  const handleText = (said: string) => {
    setText(said);
    const r = parseAvailability(said, allCourts);
    const wk = r.weekOffset ? addDays(thisWeek, 7 * r.weekOffset) : weekStart;
    setPreview({ slots: r.slots, notes: r.notes, week: wk });
  };
  const speech = useSpeech(handleText);

  useEffect(() => {
    if (params.speak === '1') speech.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.speak]);

  const myCourts = allCourts.filter((c) => me.courtPrefs.includes(c.id));
  const slots = useMemo(() => availability.filter((a) => a.playerId === me.id && a.weekStart === weekStart)
    .sort((a, b) => a.day - b.day || a.start - b.start), [availability, me.id, weekStart]);

  const toggleCourt = (id: string) => updatePlayer(me.id, { courtPrefs: me.courtPrefs.includes(id) ? me.courtPrefs.filter((c) => c !== id) : [...me.courtPrefs, id] });

  const statusColor = (s: AvailabilitySlot['status']) => (s === 'confirmed' ? t.primary : s === 'declined' ? t.sub : t.warn);

  return (
    <Screen>
      <Segmented value={offset} onChange={setOffset} options={[{ value: '0', label: 'This week' }, { value: '1', label: 'Next week' }, { value: '2', label: 'In 2 weeks' }]} />

      {/* ---------- voice ---------- */}
      <Card>
        <H2>Say when you can play</H2>
        <P sub>e.g. “Tuesday after 6 and Saturday morning at Riverside, but not Friday”</P>
        <Row style={{ justifyContent: 'center', paddingVertical: 6 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={speech.listening ? 'Stop listening' : 'Start speaking'}
            disabled={speech.transcribing}
            onPress={speech.listening ? speech.stop : speech.start}
            style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: speech.listening ? t.danger : t.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name={speech.listening ? 'stop' : 'mic'} size={40} color="#fff" />
          </Pressable>
        </Row>
        {speech.listening && <P style={{ textAlign: 'center' }}>{speech.partial || (speech.mode === 'server' ? 'Recording… tap the button again when you are done.' : 'Listening…')}</P>}
        {speech.transcribing && <P sub style={{ textAlign: 'center' }}>Understanding what you said…</P>}
        {speech.error && <P sub style={{ textAlign: 'center' }}>{speech.error}</P>}
        <Input value={text} onChangeText={setText} placeholder="…or type / use the keyboard mic" multiline onSubmitEditing={() => handleText(text)} />
        <Button title="Understand" icon="sparkles" variant="secondary" onPress={() => handleText(text)} disabled={!text.trim()} />
        {preview && (
          <View style={{ gap: 6 }}>
            <P sub>Week of {preview.week} — I understood:</P>
            {preview.slots.map((s, i) => (
              <Row key={i}>
                <Badge label={DAY_SHORT[s.day]} color={t.primary} />
                <P>{fmtRange(s.start, s.end)}</P>
                {s.courtIds.length > 0 && <P sub>@ {s.courtIds.map((c) => allCourts.find((x) => x.id === c)?.name).join(', ')}</P>}
              </Row>
            ))}
            {preview.notes.map((n, i) => <P key={i} sub>⚠️ {n}</P>)}
            {preview.slots.length > 0 && (
              <Row>
                <Button title={`Add ${preview.slots.length} slot${preview.slots.length > 1 ? 's' : ''}`} icon="checkmark" onPress={() => {
                  addParsedSlots(preview.slots, preview.week, 'voice');
                  if (preview.week !== weekStart) setOffset(String(Math.round((slotDate(preview.week, 0, 0).getTime() - slotDate(thisWeek, 0, 0).getTime()) / (7 * 86400000))) as '0' | '1' | '2');
                  setPreview(null);
                  setText('');
                }} />
                <Button title="Discard" variant="ghost" onPress={() => setPreview(null)} />
              </Row>
            )}
          </View>
        )}
      </Card>

      {/* ---------- weekly list ---------- */}
      <H2 right={<Button small variant="ghost" icon="cloud-download" title="Weather" loading={loadingWx} onPress={async () => {
        setLoadingWx(true);
        const ok = await refreshWeather();
        setLoadingWx(false);
        if (!ok) Alert.alert('Weather', 'Could not load the forecast. Check your connection.');
      }} />}>Week of {weekStart}</H2>

      {slots.length === 0 ? (
        <Card>
          <Empty icon="calendar-outline" text="No availability for this week yet." />
          <Button title="Copy previous week" icon="copy" variant="secondary" onPress={() => {
            const n = copyWeek(addDays(weekStart, -7), weekStart);
            if (!n) Alert.alert('Nothing to copy', 'The previous week has no availability either.');
          }} />
        </Card>
      ) : (
        <>
          <Row>
            <Button small title="Confirm all" icon="checkmark-done" onPress={() => setWeekStatus(weekStart, 'confirmed')} />
            <Button small variant="secondary" title="Copy to next week" icon="copy" onPress={() => {
              const n = copyWeek(weekStart, addDays(weekStart, 7));
              Alert.alert('Copied', `${n} slot${n === 1 ? '' : 's'} copied to the week of ${addDays(weekStart, 7)} — confirm them there.`);
            }} />
          </Row>
          {slots.map((s) => {
            const courts = s.courtIds.length ? allCourts.filter((c) => s.courtIds.includes(c.id)) : myCourts;
            const { worstOutdoor, best } = bestWeather(courts, s.weekStart, s.day, s.start, s.end);
            const showAlt = worstOutdoor && (worstOutdoor.w.risk === 'bad' || worstOutdoor.w.risk === 'fair') && best && best.court.id !== worstOutdoor.court.id;
            const w = worstOutdoor?.w ?? best?.w;
            return (
              <Card key={s.id} style={{ opacity: s.status === 'declined' ? 0.55 : 1, borderLeftWidth: 4, borderLeftColor: statusColor(s.status) }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View>
                    <Text style={{ color: t.text, fontWeight: '700', fontSize: 16 }}>{DAY_NAMES[s.day]} · {fmtRange(s.start, s.end)}</Text>
                    <Text style={{ color: t.sub }}>{courts.map((c) => c.name).join(', ') || 'Any court'}{s.source === 'voice' ? ' · 🎙' : ''}</Text>
                  </View>
                  <Badge label={s.status} color={statusColor(s.status)} />
                </Row>
                {w && (
                  <Row gap={4}>
                    <Ionicons name={RISK_ICON[w.risk] as never} size={16} color={RISK_COLOR[w.risk]} />
                    <Text style={{ color: RISK_COLOR[w.risk], fontSize: 13, flexShrink: 1 }}>{w.summary}</Text>
                  </Row>
                )}
                {showAlt && <P sub>💡 {best!.court.name} looks better ({best!.w.risk}).</P>}
                <Row>
                  {s.status !== 'confirmed' && <Button small title="Confirm" icon="checkmark" onPress={() => updateSlot(s.id, { status: 'confirmed' })} />}
                  {s.status !== 'declined' && <Button small variant="secondary" title="Can't anymore" icon="close" onPress={() => updateSlot(s.id, { status: 'declined' })} />}
                  {showAlt && <Button small variant="secondary" title={`Use ${best!.court.name}`} onPress={() => updateSlot(s.id, { courtIds: [best!.court.id] })} />}
                  <Button small variant="ghost" title="Delete" icon="trash" onPress={() => removeSlot(s.id)} />
                </Row>
              </Card>
            );
          })}
        </>
      )}

      {/* ---------- manual quick add ---------- */}
      <Card>
        <H2>Quick add</H2>
        <Row>{DAY_SHORT.map((d, i) => <Chip key={d} label={d} selected={manualDay === i} onPress={() => setManualDay(i as Weekday)} />)}</Row>
        {manualDay !== null && (
          <Row>
            {PRESETS.map((p) => (
              <Chip key={p.label} label={p.label} icon="add" onPress={() => addSlot({ weekStart, day: manualDay, start: p.start, end: p.end, courtIds: [], source: 'manual' }, 'confirmed')} />
            ))}
          </Row>
        )}
      </Card>

      {/* ---------- courts ---------- */}
      <Card>
        <H2>My courts</H2>
        <P sub>Matches are only proposed at courts you both like. Order = preference.</P>
        <Row>
          {allCourts.map((c) => (
            <Chip key={c.id} label={`${c.name} · ${c.surface}${c.indoor ? ' · indoor' : ''}`} selected={me.courtPrefs.includes(c.id)} onPress={() => toggleCourt(c.id)} />
          ))}
        </Row>
      </Card>
    </Screen>
  );
}
