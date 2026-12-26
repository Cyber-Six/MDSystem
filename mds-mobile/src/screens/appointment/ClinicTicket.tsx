import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { axiosRequest } from '../../core';
import { watchClinicQueue, queueMessage } from '@mdsystem/core/services/clinic-queue';

type Visit = { ticket: string; state: string; clinic: string; lane: string; ahead: number | null; estimate: number | null };

export default function ClinicTicket() {
  const [visit, setVisit] = useState<Visit | null>(null);
  const [offline, setOffline] = useState(false);
  useFocusEffect(React.useCallback(() => watchClinicQueue({
    load: async () => (await axiosRequest.get('/clinic-queue/mine')).data,
    receive: (data: { visit: Visit | null }) => { setVisit(data.visit); setOffline(false); },
    failed: () => setOffline(true),
  }).stop, []));
  if (!visit && !offline) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: '#e6f5f0', padding: 16, borderRadius: 16, marginBottom: 16 }}>
      {!offline && visit && <Text style={{ fontSize: 20, fontWeight: '700', color: '#105243' }}>
        {visit.ticket} · {visit.clinic} · {visit.lane}
      </Text>}
      <Text style={{ color: '#105243' }}>{offline || !visit ? 'Live queue unavailable. Check with the clinic desk.' : queueMessage(visit)}</Text>
    </View>
  );
}
