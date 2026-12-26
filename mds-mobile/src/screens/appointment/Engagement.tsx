import React, { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { engagementSession, responseLabels, visitLabel } from '@mdsystem/core/services/engagement';
import { axiosRequest } from '../../core';

type Visit = { id: number; source: string; clinic: string; day: string };
type Task = { id: number; kind: string; version: number; clinic: string; due: string; response: string | null; contacted_at: string | null };
type Data = { tasks: Task[]; visits: Visit[]; topics: string[]; responses: (keyof typeof responseLabels)[];
  busy: boolean; notice?: string; error?: string };
type Session = ReturnType<typeof engagementSession>;

function Choice({ label, onPress, selected = false, disabled = false }: {
  label: string; onPress: () => void; selected?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
    style={[styles.choice, selected && styles.active, disabled && !selected && { opacity: 0.55 }]}>
    <Text style={{ color: selected ? 'white' : '#125342', fontWeight: '600' }}>{label}</Text>
  </Pressable>;
}

function Rating({ visit, data, session }: { visit: Visit; data: Data; session: Session }) {
  const [rating, setRating] = useState(0);
  const [topic, setTopic] = useState(data.topics[0]);
  return <View style={styles.group}>
    <Text style={styles.title}>{visitLabel(visit)} · {visit.source === 'ticket' ? 'Walk-in' : 'Appointment'} #{visit.id}</Text>
    <View style={styles.row}>{data.topics.map(t => <Choice key={t} label={t} selected={topic === t} onPress={() => setTopic(t)} />)}</View>
    <View style={styles.row}>{[1,2,3,4,5].map(n => <Choice key={n} label={String(n)} selected={rating === n} onPress={() => setRating(n)} />)}</View>
    <Choice label="Send rating" disabled={data.busy || !rating} onPress={() => session.rate(visit,rating,topic)} />
  </View>;
}

export default function Engagement() {
  const session = useRef<Session | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [expanded, setExpanded] = useState(false);
  useFocusEffect(useCallback(() => {
    const active = engagementSession(axiosRequest,setData);
    session.current = active;
    active.refresh();
    return active.stop;
  }, []));
  const current = session.current;
  if (!current || !data || !(data.tasks.length || data.visits.length || data.notice || data.error)) return null;
  return <View style={styles.panel}>
    <View style={styles.row}>
      <Text style={styles.title}>Follow-ups and feedback</Text>
      <Choice label="Refresh" disabled={data.busy} onPress={current.refresh} />
    </View>
    {!!data.notice && <Text accessibilityLiveRegion="polite" style={styles.body}>{data.notice}</Text>}
    {!!data.error && <Text accessibilityRole="alert" style={styles.body}>{data.error}</Text>}
    {data.tasks.length > 0 && <Text style={styles.body}>Book an appointment separately if needed. Contact requests go to the clinic team.</Text>}
    {data.tasks.map(task => <View key={task.id} style={styles.group}>
      <Text style={styles.title}>{task.kind === 'Missed visit' ? 'Visit follow-up' : task.kind}</Text>
      <Text style={styles.body}>{visitLabel(task)} {task.contacted_at ? '· Clinic recorded contact' : task.response && '· ' + task.response}</Text>
      <View style={styles.row}>{data.responses.map(r => <Choice key={r} label={responseLabels[r]}
        selected={task.response === r && !task.contacted_at} disabled={data.busy || (task.response === r && !task.contacted_at)}
        onPress={() => {
          if (r !== 'Declined') current.respond(task,r);
          else Alert.alert('Close this follow-up?', 'You will stop receiving reminders for this task.', [
            { text:'Keep',style:'cancel' }, { text:'Decline',style:'destructive',onPress:() => current.respond(task,r) },
          ]);
        }} />)}</View>
    </View>)}
    {data.visits.length > 0 && <Choice label={expanded ? 'Hide ratings' : 'Rate a completed visit'} onPress={() => setExpanded(!expanded)} />}
    {expanded && data.visits.length > 0 && <>
      <Text style={styles.body}>Optional · 1 is poor and 5 is excellent. One rating per visit. Staff see a summary by topic.</Text>
      {data.visits.map(v => <Rating key={v.source + v.id} visit={v} data={data} session={current} />)}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { padding: 16, gap: 10, backgroundColor: '#eef7f5', borderRadius: 16, marginBottom: 16 },
  group: { gap: 8, borderTopWidth: 1, borderColor: '#bddad1', paddingTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  title: { color: '#105243', fontSize: 16, fontWeight: '700' },
  body: { color: '#16483f' },
  choice: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10,
    backgroundColor: 'white', paddingHorizontal: 10 },
  active: { backgroundColor: '#106451' },
});
