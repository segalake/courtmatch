import { router } from 'expo-router';
import React, { useState } from 'react';
import { Button, Card, Chip, H1, H2, Input, P, Row, Screen } from '../components/ui';
import { LevelAssessment } from '../components/LevelAssessment';
import { useApp, useRegions } from '../lib/store';
import { ensureNotifications } from '../lib/device';

export default function Onboarding() {
  const s = useApp();
  const me = s.players.find((p) => p.id === s.me)!;
  const [step, setStep] = useState(0);
  const regions = useRegions();
  const [name, setName] = useState(me.name === 'You' ? '' : me.name);

  const finish = (to: string) => {
    s.finishOnboarding();
    router.replace(to as never);
  };

  return (
    <Screen>
      <P sub>Step {step + 1} of 4</P>
      {step === 0 && (
        <>
          <H1>🎾 CourtMatch</H1>
          <P>Tell us when you can play — by voice — and we find opponents at your level, on courts you like, when the weather is good.</P>
          <Input label="Your name" value={name} onChangeText={setName} placeholder="First and last name" autoComplete="name" />
          <Button title="Continue" disabled={!name.trim()} onPress={() => { s.updatePlayer(me.id, { name: name.trim() }); setStep(1); }} />
        </>
      )}
      {step === 1 && (
        <>
          <H2>What's your level?</H2>
          <P sub>Upload a video (best), enter recent results, or self-rate. You can refine it later.</P>
          <LevelAssessment onDone={() => setStep(2)} />
          <Button variant="ghost" title="Skip for now" onPress={() => setStep(2)} />
        </>
      )}
      {step === 2 && (
        <>
          <H2>Where do you play?</H2>
          <Card>
            <P sub>Region</P>
            <Row>{regions.map((r) => <Chip key={r} label={r} selected={me.region === r} onPress={() => s.updatePlayer(me.id, { region: r })} />)}</Row>
            <P sub>Courts you like (tap in order of preference)</P>
            <Row>
              {s.courts.map((c) => (
                <Chip key={c.id} label={`${c.name}${c.indoor ? ' · indoor' : ''}`} selected={me.courtPrefs.includes(c.id)}
                  onPress={() => s.updatePlayer(me.id, { courtPrefs: me.courtPrefs.includes(c.id) ? me.courtPrefs.filter((x) => x !== c.id) : [...me.courtPrefs, c.id] })} />
              ))}
            </Row>
          </Card>
          {s.courts.length === 0 && <P sub>No courts have been added yet{me.isAdmin ? ' — you can add them in More → Admin → Courts.' : '. Your league admin will add them; pick yours later in Availability.'}</P>}
          <Button title="Continue" disabled={!me.courtPrefs.length && s.courts.length > 0} onPress={() => setStep(3)} />
        </>
      )}
      {step === 3 && (
        <>
          <H2>Stay in the loop</H2>
          <P>We remind you 24h and 2h before matches and tell you instantly when a last-minute match is available.</P>
          <Button title="Allow notifications" icon="notifications" variant="secondary" onPress={() => ensureNotifications()} />
          <Button title="Say my availability now" icon="mic" onPress={() => finish('/availability?speak=1')} />
          <Button title="Go to home" variant="ghost" onPress={() => finish('/')} />
        </>
      )}
    </Screen>
  );
}
