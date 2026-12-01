import React, { useState } from 'react';
import { Button, Card, H1, Input, P, Screen } from '../components/ui';
import { db } from '../lib/supabase';

/**
 * Passwordless sign-in: email → 6-digit code. New emails create an account;
 * the root layout picks up the session and loads the league.
 */
export default function Login() {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const friendly = (m: string) => (/fetch|network/i.test(m) ? "Can't reach the league server. Check your internet connection and try again." : m);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const send = async () => {
    setBusy(true);
    setMsg(null);
    const { error } = await db().auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: true, data: name.trim() ? { name: name.trim() } : undefined },
    });
    setBusy(false);
    if (error) setMsg(friendly(error.message));
    else setStep('code');
  };

  const verify = async () => {
    setBusy(true);
    setMsg(null);
    const { error } = await db().auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setMsg(error.message.includes('expired') ? 'That code has expired or is wrong. Send a new one.' : friendly(error.message));
    // success: the root layout reacts to the new session
  };

  return (
    <Screen>
      <H1>🎾 CourtMatch</H1>
      <P sub>Sign in to join your league. No password: we email you a 6-digit code.</P>
      {step === 'email' ? (
        <Card>
          <Input label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" autoCapitalize="none"
            autoComplete="email" keyboardType="email-address" textContentType="emailAddress" />
          <Input label="Your name (first time only)" value={name} onChangeText={setName} placeholder="First and last name" autoComplete="name" />
          <Button title="Email me a code" icon="mail" disabled={!validEmail} loading={busy} onPress={send} />
        </Card>
      ) : (
        <Card>
          <P>We sent a code to {email.trim()}. It can take a minute; check spam too.</P>
          <Input label="6-digit code" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} placeholder="123456"
            keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} />
          <Button title="Sign in" icon="log-in" disabled={code.length !== 6} loading={busy} onPress={verify} />
          <Button title="Use a different email / resend" variant="ghost" onPress={() => { setStep('email'); setCode(''); }} />
        </Card>
      )}
      {msg && <P style={{ color: '#C62828' }}>{msg}</P>}
    </Screen>
  );
}
