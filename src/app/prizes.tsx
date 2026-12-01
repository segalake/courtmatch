import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { Badge, Button, Card, Chip, H2, Input, P, Row, Screen, useTheme } from '../components/ui';
import { useApp } from '../lib/store';
import { divisionStandings } from '../lib/rating';
import { PLATFORM_FEE_PCT, poolSummary } from '../lib/league';

export default function Prizes() {
  const t = useTheme();
  const s = useApp();
  const me = s.players.find((p) => p.id === s.me)!;
  const [divId, setDivId] = useState(s.divisions.find((d) => d.playerIds.includes(me.id))?.id ?? s.divisions[0]?.id);
  const [sponsor, setSponsor] = useState('');
  const [amount, setAmount] = useState('');
  const d = s.divisions.find((x) => x.id === divId);
  if (!d) return <Screen><P>No divisions.</P></Screen>;
  const standings = divisionStandings(d, s.matches);
  const pool = poolSummary(d, s.payments, standings);
  const myEntry = s.payments.find((p) => p.divisionId === d.id && p.playerId === me.id && p.kind === 'entry');
  const entries = s.payments.filter((p) => p.divisionId === d.id && p.kind === 'entry');
  const sponsors = s.payments.filter((p) => p.divisionId === d.id && p.kind === 'sponsor');
  const name = (id: string) => s.players.find((p) => p.id === id)?.name ?? id;
  const money = (n: number) => `${n.toFixed(2)} ${d.currency}`;

  return (
    <Screen>
      <Row>{s.divisions.map((x) => <Chip key={x.id} label={x.name} selected={x.id === divId} onPress={() => setDivId(x.id)} />)}</Row>

      <Card>
        <H2>Prize pot</H2>
        <P style={{ fontSize: 30, fontWeight: '800' }}>{money(pool.pot)}</P>
        <P sub>Entry fees collected {money(pool.collected)} + sponsors {money(pool.sponsor)} − platform fee {PLATFORM_FEE_PCT}% ({money(pool.platformFee)}). Pending entries: {money(pool.pending)}.</P>
        {d.playerIds.includes(me.id) && (myEntry?.status === 'paid'
          ? <Badge label="your entry is paid" color={t.primary} />
          : s.live && myEntry ? <P sub>Your entry fee is recorded as pending. The league admin marks it paid once received.</P>
          : s.live ? <Button title={`I'm paying my entry fee · ${money(d.entryFee)}`} icon="card" variant="secondary" onPress={() => {
              s.payEntry(d.id, me.id);
              Alert.alert('Recorded', 'Pay the organiser as agreed (cash, e-transfer…). They will mark it paid. In-app card payment comes with Stripe.');
            }} />
          : <Button title={`Pay entry fee · ${money(d.entryFee)}`} icon="card" onPress={() => Alert.alert('Pay entry fee', `Pay ${money(d.entryFee)} for ${d.name}?\n\n(Demo: no real charge. Production uses Stripe — card, Apple Pay, Google Pay.)`, [
            { text: 'Cancel' }, { text: 'Pay', onPress: () => s.payEntry(d.id, me.id) },
          ])} />)}
      </Card>

      <Card>
        <H2>Payouts if the season ended today</H2>
        {pool.payouts.map((p) => (
          <Row key={p.place} style={{ justifyContent: 'space-between' }}>
            <P>#{p.place}{p.playerIds.length > 1 ? ' (tie)' : ''} {p.playerIds.map(name).join(', ')}</P>
            <P style={{ fontWeight: '700' }}>{money(p.amount)}{p.playerIds.length > 1 ? ' each' : ''} · {p.percent}%</P>
          </Row>
        ))}
        {me.isAdmin && (
          <Button variant="secondary" icon="send" title="Close season & pay out" disabled={pool.paidOut > 0} onPress={() => Alert.alert('Pay out prizes?', 'Sends payouts to winners (demo: records them).', [
            { text: 'Cancel' },
            { text: 'Pay out', onPress: () => s.recordPayouts(d.id, pool.payouts.flatMap((p) => p.playerIds.map((id) => ({ playerId: id, amount: p.amount })))) },
          ])} />
        )}
        {pool.paidOut > 0 && <P sub>Paid out: {money(pool.paidOut)}</P>}
      </Card>

      {me.isAdmin && (
        <>
          <Card>
            <H2>Entry fees</H2>
            {entries.map((p) => (
              <Row key={p.id} style={{ justifyContent: 'space-between' }}>
                <P>{name(p.playerId)}</P>
                <Row>
                  <Badge label={p.status} color={p.status === 'paid' ? t.primary : t.warn} />
                  {p.status !== 'paid' && <Button small variant="ghost" title="Mark paid (cash)" onPress={() => s.markPayment(p.id, 'paid')} />}
                </Row>
              </Row>
            ))}
          </Card>
          <Card>
            <H2>Sponsors</H2>
            {sponsors.map((p) => <P key={p.id}>{p.reference} · {money(p.amount)}</P>)}
            <Row>
              <View style={{ flex: 2 }}><Input placeholder="Sponsor name" value={sponsor} onChangeText={setSponsor} /></View>
              <View style={{ flex: 1 }}><Input placeholder="Amount" keyboardType="numeric" value={amount} onChangeText={setAmount} /></View>
            </Row>
            <Button small title="Add sponsor" icon="add" disabled={!sponsor.trim() || !(Number(amount) > 0)} onPress={() => { s.addSponsor(d.id, sponsor.trim(), Number(amount)); setSponsor(''); setAmount(''); }} />
          </Card>
        </>
      )}
      <P sub>Prize rules: split by final standings; tied players share the combined prize of the places they occupy. Check local rules on prize competitions and taxes before charging fees.</P>
    </Screen>
  );
}
