import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Switch } from 'react-native';
import { Avatar, Card, Chip, H2, ListItem, P, Row, Screen, useTheme } from '../../components/ui';
import { useApp, useMe } from '../../lib/store';
import { supabase } from '../../lib/supabase';

export default function More() {
  const t = useTheme();
  const me = useMe();
  const players = useApp((s) => s.players);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const updatePlayer = useApp((s) => s.updatePlayer);
  const setMe = useApp((s) => s.setMe);
  const resetDemo = useApp((s) => s.resetDemo);
  const disputes = useApp((s) => s.matches.filter((m) => m.status === 'disputed').length);
  const live = useApp((s) => s.live);
  const [showSwitch, setShowSwitch] = useState(false);

  const Toggle = ({ label, sub, value, onChange }: { label: string; sub: string; value: boolean; onChange: (v: boolean) => void }) => (
    <ListItem title={label} subtitle={sub} right={<Switch value={value} onValueChange={onChange} trackColor={{ true: t.primary }} />} />
  );

  return (
    <Screen>
      <Card>
        <Row>
          <Avatar name={me.name} color={me.color} size={52} />
          <Row style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
            <H2>{me.name}</H2>
            <P sub>Level {me.level.toFixed(1)} ({me.levelSource}) · {me.region} · rating {me.rating}</P>
          </Row>
        </Row>
      </Card>

      <Card>
        <ListItem icon="trending-up" title="My trajectory & advice" subtitle="Rating history, strokes, drills" onPress={() => router.push('/progress')} />
        <ListItem icon="videocam" title="Level assessment" subtitle="Video, results or questionnaire" onPress={() => router.push('/level')} />
        <ListItem icon="cash" title="Prize money" subtitle="Entry fees, sponsors, payouts" onPress={() => router.push('/prizes')} />
        <ListItem icon="flash" title="Replacement invitations" subtitle="Last-minute matches you can grab" onPress={() => router.push('/offers')} />
        {me.isAdmin && <ListItem icon="construct" title="Admin · divisions & disputes" subtitle={disputes ? `${disputes} open dispute${disputes > 1 ? 's' : ''}` : 'Create and manage divisions'} onPress={() => router.push('/admin')} />}
        <ListItem icon="chatbubbles" title="Send feedback" subtitle="Bugs, changes, new features" onPress={() => router.push('/feedback')} />
        <ListItem icon="bulb" title="Growth ideas" subtitle="Coaches, schools, clubs — rate them" onPress={() => router.push('/ideas')} />
      </Card>

      <Card>
        <H2>Preferences</H2>
        <Toggle label="Standby for last-minute matches" sub="Get offered matches when someone cancels" value={me.standby} onChange={(v) => updatePlayer(me.id, { standby: v })} />
        <Toggle label="Auto-find a replacement" sub="If my opponent cancels, invite replacements right away" value={settings.autoReplace} onChange={(v) => updateSettings({ autoReplace: v })} />
        <Toggle label="Match reminders" sub="Notifications 24h and 2h before" value={settings.reminders} onChange={(v) => updateSettings({ reminders: v })} />
        <Toggle label="Add to calendar when confirmed" sub="Opens the calendar sheet automatically" value={settings.addToCalendarOnConfirm} onChange={(v) => updateSettings({ addToCalendarOnConfirm: v })} />
        <P sub>Matches per week</P>
        <Row>{[1, 2, 3].map((n) => <Chip key={n} label={`${n}`} selected={me.maxMatchesPerWeek === n} onPress={() => updatePlayer(me.id, { maxMatchesPerWeek: n })} />)}</Row>
      </Card>

      {live && (
        <Card>
          <H2>Account</H2>
          <ListItem icon="log-out" title="Sign out" onPress={() => Alert.alert('Sign out?', '', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => { supabase?.auth.signOut(); } }])} />
          <ListItem icon="school" title="Replay onboarding" onPress={() => router.push('/onboarding')} />
        </Card>
      )}

      {!live && <Card>
        <H2>Demo tools</H2>
        <P sub>No server yet: switch to another player to accept invitations, confirm scores, etc.</P>
        <ListItem icon="swap-horizontal" title="Act as another player" subtitle={`Currently: ${me.name}`} onPress={() => setShowSwitch(!showSwitch)} />
        {showSwitch && <Row>{players.map((p) => <Chip key={p.id} label={p.name} selected={p.id === me.id} onPress={() => { setMe(p.id); setShowSwitch(false); }} />)}</Row>}
        <ListItem icon="refresh" title="Reset demo data" onPress={() => Alert.alert('Reset demo?', 'All local changes will be lost.', [{ text: 'Cancel' }, { text: 'Reset', style: 'destructive', onPress: resetDemo }])} />
        <ListItem icon="school" title="Replay onboarding" onPress={() => router.push('/onboarding')} />
      </Card>}
    </Screen>
  );
}
