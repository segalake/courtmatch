import { router } from 'expo-router';
import React, { useState } from 'react';
import { Button, Chip, Empty, Row, Screen, Segmented } from '../../components/ui';
import { MatchCard } from '../../components/MatchCard';
import { useApp } from '../../lib/store';

type Filter = 'upcoming' | 'past' | 'cancelled' | 'division';

export default function Matches() {
  const me = useApp((s) => s.me);
  const matches = useApp((s) => s.matches);
  const divisions = useApp((s) => s.divisions);
  const myDivs = divisions.filter((d) => d.playerIds.includes(me));
  const [filter, setFilter] = useState<Filter>('upcoming');
  const [div, setDiv] = useState<string | undefined>(myDivs[0]?.id);
  const now = Date.now();
  const mine = (m: (typeof matches)[number]) => m.playerA === me || m.playerB === me;

  let list = matches.filter((m) => {
    const t = new Date(m.start).getTime();
    switch (filter) {
      case 'upcoming': return mine(m) && (m.status === 'proposed' || m.status === 'confirmed') && t > now - m.durationMin * 60000;
      case 'past': return mine(m) && (m.status === 'completed' || m.status === 'disputed' || (m.status === 'confirmed' && t < now));
      case 'cancelled': return mine(m) && m.status === 'cancelled';
      case 'division': return m.divisionId === div && m.status !== 'cancelled';
    }
  });
  list = list.sort((a, b) => (filter === 'upcoming' ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start)));

  return (
    <Screen>
      <Row>
        <Button title="Find matches" icon="search" onPress={() => router.push('/find')} style={{ flex: 1 }} />
        <Button title="Invitations" icon="flash" variant="secondary" onPress={() => router.push('/offers')} />
      </Row>
      <Segmented value={filter} onChange={setFilter} options={[
        { value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'Results' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'division', label: 'Division' },
      ]} />
      {filter === 'division' && <Row>{divisions.map((d) => <Chip key={d.id} label={d.name} selected={div === d.id} onPress={() => setDiv(d.id)} />)}</Row>}
      {list.length === 0 ? <Empty text="Nothing here yet." /> : list.map((m) => <MatchCard key={m.id} match={m} />)}
    </Screen>
  );
}
