// Attendance (0.8), design "Option B · Month calendar" + "tap a day": punch strip, month calendar,
// month totals, short-day alert, request tiles (late in / early out, regularize, report, overtime, break,
// team report), today's logs. Plus the request forms, My requests, request detail, report, team report
// and approvals. Data: /api/hr/attendance/* (see docs/API.md).
import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { confirm } from '../lib/device';
import { go, openSheet } from '../lib/nav';
import { Badge, Bar, Btn, Card, Empty, Loading, Page, Row, Small, T, goBack } from '../ui/kit';
import { FormError, Sheet, useSubmit } from '../ui/form';
import { Icon } from '../ui/Icon';
import { C, F } from '../ui/theme';
import { LoadError, LogRow, PersonRow, location } from './hr';
import { Avatar, BigDate, Box, CalendarModal, Code, ErrLine, ErrorCard, Label, MenuItem, BottomSheet, Sec, Skeleton, StatusChips, dmy, stamp } from './leave';

// ---- shared bits ----------------------------------------------------------------------------

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GREEN = '#22693a', RED = '#a23c25';
export const KIND = {
  late_early: { label: 'Late in / early out', short: 'Late / early', icon: 'clock', tint: ['#fff0e4', '#9a4a07'] },
  regularize: { label: 'Regularization', short: 'Regularize', icon: 'fix', tint: ['#eaf1ff', '#2f55a8'] },
  overtime: { label: 'Overtime', short: 'Overtime', icon: 'bolt', tint: ['#f1ebfb', '#5b3f99'] },
  break: { label: 'Break permission', short: 'Break', icon: 'coffee', tint: ['#e6f3f3', '#1f6363'] },
};
// Calendar colours: [background, text]
const DAY = { present: ['#e8f5ec', GREEN], in: ['#e8f5ec', GREEN], late: ['#fff0e4', '#9a4a07'], short: ['#fff0e4', '#9a4a07'], leave: ['#eaf1ff', '#2f55a8'],
  absent: ['#ffece8', RED], holiday: ['#e6f3f3', '#1f6363'], weekoff: ['#f1f2f4', '#9aa0a8'], not_in: ['#fff', C.ink], future: ['#fff', '#a3a8b0'] };
const DAY_LABEL = { present: 'Present', in: 'In now', late: 'Late', short: 'Short', leave: 'On leave', absent: 'Absent', holiday: 'Holiday', weekoff: 'Week off', not_in: 'Not in yet', future: 'Upcoming' };
const DAY_TONE = { present: 'ok', in: 'ok', late: 'pd', short: 'pd', leave: 'rv', absent: 'ch', holiday: 'pr', weekoff: 'nt', not_in: 'nt', future: 'nt' };
const RSTATUS = { pending: ['pd', 'Pending'], approved: ['ok', 'Approved'], rejected: ['ch', 'Rejected'] };
const hh = v => { const m = Math.max(0, Math.round(v || 0)); return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}`; };
const clock = m => `${Math.floor((m || 0) / 60)}:${String((m || 0) % 60).padStart(2, '0')}`;
const pad = n => String(n).padStart(2, '0');
const monthOf = d => d.slice(0, 7);
const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(y, m, 0).getDate())}`; };
const shiftYm = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const longDay = d => { const x = new Date(d + 'T12:00:00'); return `${WD[x.getDay()]}, ${x.getDate()} ${MON[x.getMonth()].slice(0, 3)}`; };
const shortDay = d => { const x = new Date(d + 'T12:00:00'); return `${WD[x.getDay()].slice(0, 3)} ${x.getDate()} ${MON[x.getMonth()].slice(0, 3)}`; };
const oldServer = e => /no route|not found|404/i.test(String(e || ''));
const UPDATE_MSG = 'Your Onespace server needs the 0.8 update for this. Ask your admin to run the update; punching in and out works now.';
const toMin = t => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : 0);
const ampm = t => { if (!t) return ''; const h = +t.slice(0, 2), m = t.slice(3, 5); return `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`; };

const EXTRA = { present: ['#e8f5ec', GREEN], absent: ['#ffece8', RED], report: ['#e8f5ec', GREEN], team: ['#fff0e4', '#9a4a07'], leave: ['#eaf1ff', '#2f55a8'] };
function Tint({ kind, size = 40, icon }) {
  const k = KIND[kind] || { tint: EXTRA[kind] || ['#e8f5ec', GREEN], icon };
  return <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: k.tint[0], alignItems: 'center', justifyContent: 'center' }}><Icon name={icon || k.icon} size={size * 0.5} color={k.tint[1]} /></View>;
}

function useData(path) {
  const os = useOS();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const ready = !!os.S;
  const load = useCallback(async () => {
    if (!ready || !path) return;
    try { setD(await api(path)); setError(''); } catch (e) { setError(e.message); }
  }, [path, ready]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return [d, load, error];
}

// ---- time picker ---------------------------------------------------------------------------

function TimeModal({ visible, value, title, onPick, onClose }) {
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>{visible && <TimeBody value={value} title={title} onPick={onPick} onClose={onClose} />}</Modal>;
}
function TimeBody({ value, title, onPick, onClose }) {
  const [h, setH] = useState(value ? +value.slice(0, 2) : 9);
  const [m, setM] = useState(value ? +value.slice(3, 5) : 0);
  const cell = (on, label, onPress, key, a11y) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={a11y}
      style={{ width: '16.66%', height: 40, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ minWidth: 40, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : 'transparent' }}><T w={on ? 700 : 500} color={on ? '#fff' : C.ink}>{label}</T></View>
    </Pressable>
  );
  return (
    <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(27,29,33,.38)', justifyContent: 'center', padding: 20 }}>
      <Pressable onPress={() => {}} style={{ backgroundColor: C.paper, borderRadius: 20, padding: 16, maxWidth: 420, width: '100%', alignSelf: 'center' }}>
        <Small center>{title}</Small>
        <T w={700} size={34} center ls={-1}>{ampm(`${pad(h)}:${pad(m)}`)}</T>
        <T w={600} size={12} color={C.muted} style={{ marginTop: 10 }}>Hour</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{Array.from({ length: 24 }, (_, i) => cell(i === h, pad(i), () => setH(i), 'h' + i, `${pad(i)} hours`))}</View>
        <T w={600} size={12} color={C.muted} style={{ marginTop: 10 }}>Minute</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{Array.from({ length: 12 }, (_, i) => cell(i * 5 === m, pad(i * 5), () => setM(i * 5), 'm' + i, `${pad(i * 5)} minutes`))}</View>
        <Row style={{ gap: 10, marginTop: 14 }}><Btn label="Cancel" style={{ flex: 1 }} onPress={onClose} /><Btn variant="primary" label="Done" style={{ flex: 1 }} onPress={() => { onPick(`${pad(h)}:${pad(m)}`); onClose(); }} /></Row>
      </Pressable>
    </Pressable>
  );
}

function TimeField({ label, req, value, onPress, error, color }) {
  return (
    <View style={{ flex: 1 }}>
      <Label text={label} req={req} />
      {value ? <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label} ${ampm(value)}, change`} style={{ marginTop: 6, minHeight: 48, justifyContent: 'center' }}>
        <T w={700} size={30} ls={-1} color={color || C.ink}>{value}</T>
      </Pressable> : <Btn icon="clock" label="Pick time" onPress={onPress} style={{ marginTop: 6, justifyContent: 'flex-start', borderColor: error ? '#d9826a' : C.input }} />}
    </View>
  );
}

// ---- Attendance home (Option B) ------------------------------------------------------------

function PunchStrip({ me, onChange }) {
  const os = useOS();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!me?.punched_in) return undefined; const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, [me?.punched_in]);
  if (!me) return null;
  let total = 0, start = 0;
  me.logs.forEach(l => { if (l.type === 'in') start = Date.parse(l.timestamp); else if (start) { total += Date.parse(l.timestamp) - start; start = 0; } });
  const mins = Math.max(0, Math.floor((total + (me.punched_in && start ? Math.max(0, now - start) : 0)) / 60000));
  const first = me.logs.find(l => l.type === 'in');
  const punch = async () => {
    setBusy(true);
    const type = me.punched_in ? 'out' : 'in';
    const c = await location();
    await os.act(() => api('hr/attendance/punch', { type, source: 'mobile', lat: c?.latitude, lng: c?.longitude }), type === 'in' ? 'Punched in.' : 'Punched out.');
    await onChange?.();
    setNow(Date.now());
    setBusy(false);
  };
  return (
    <Card style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: me.punched_in ? '#2e8b57' : '#c8ccd2', marginLeft: 4 }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T w={700}>{me.punched_in ? `In since ${first?.local || ''}` : me.logs.length ? 'Punched out' : 'Not punched in yet'}</T>
        <Small numberOfLines={1}>{hh(mins)} worked today · location saved if you allow it</Small>
      </View>
      <Btn small icon={me.punched_in ? 'logout' : 'login'} label={me.punched_in ? 'Out' : 'Punch in'} busy={busy} onPress={punch}
        style={me.punched_in ? { backgroundColor: C.ink, borderColor: C.ink } : { backgroundColor: C.primary, borderColor: C.primary }} color="#fff" />
    </Card>
  );
}

function MonthCalendar({ ym, days, today, onPick, onShift }) {
  const [y, m] = ym.split('-').map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday first
  const byDate = Object.fromEntries((days || []).map(d => [d.date, d]));
  const cells = [...Array(lead).fill(null), ...Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${ym}-${pad(i + 1)}`)];
  return (
    <Card style={{ padding: 14 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Pressable onPress={() => onShift(-1)} accessibilityLabel="Previous month" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Icon name="back" size={18} color={C.ink} /></Pressable>
        <T w={700} size={16}>{MON[m - 1]} {y}</T>
        <Pressable onPress={() => onShift(1)} accessibilityLabel="Next month" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', transform: [{ scaleX: -1 }] }}><Icon name="back" size={18} color={C.ink} /></Pressable>
      </Row>
      <View style={{ flexDirection: 'row', marginTop: 4 }}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <T key={i} w={600} size={12} color={C.muted} center style={{ width: '14.28%' }}>{d}</T>)}</View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
        {cells.map((d, i) => {
          if (!d) return <View key={'e' + i} style={{ width: '14.28%', height: 46 }} />;
          const f = byDate[d];
          const st = f?.status || (d > today ? 'future' : 'not_in');
          const isToday = d === today;
          const [bg, fg] = isToday ? [C.ink, '#fff'] : DAY[st] || DAY.future;
          const dashed = st === 'future';
          return (
            <Pressable key={d} onPress={() => onPick(d)} accessibilityRole="button" accessibilityLabel={`${+d.slice(8)} ${MON[m - 1]}, ${DAY_LABEL[st]}`} style={{ width: '14.28%', height: 46, padding: 3 }}>
              <View style={{ flex: 1, borderRadius: 12, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: dashed ? 1.5 : 0, borderStyle: dashed ? 'dashed' : 'solid', borderColor: '#dfe2e6' }}>
                <T w={isToday || st === 'late' || st === 'short' ? 700 : 600} size={14} color={fg}>{+d.slice(8)}</T>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
        {[['present', 'Present'], ['late', 'Late / short'], ['leave', 'Leave'], ['absent', 'Absent'], ['holiday', 'Holiday'], ['weekoff', 'Week off']].map(([k, t]) => (
          <Row key={k} style={{ gap: 6 }}><View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: DAY[k][0], borderWidth: 1, borderColor: DAY[k][1] }} /><Small>{t}</Small></Row>
        ))}
      </View>
      <Small style={{ marginTop: 8 }}>Tap a day to see its punches or fix it.</Small>
    </Card>
  );
}

function Tile({ kind, icon, label, sub, badge, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label + (badge ? `, ${badge} pending` : '')}
      style={({ pressed }) => [{ flexBasis: '31%', flexGrow: 1, minHeight: 112, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6, paddingVertical: 12 }, pressed && { opacity: 0.8 }]}>
      <Tint kind={kind} icon={icon} size={46} />
      <T w={700} size={13} center lh={16}>{label}</T>
      <Small center style={{ fontSize: 11.5, lineHeight: 14 }}>{sub}</Small>
      {!!badge && <View style={{ position: 'absolute', top: 8, right: 8, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: '#c0392b', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}><T w={700} size={11} lh={13} color="#fff">{badge}</T></View>}
    </Pressable>
  );
}

function DaySheet({ date, today, me, onClose }) {
  const [d, , error] = useData(date ? 'hr/attendance/day?date=' + date : '');
  const ready = d && d.date === date;
  return (
    <BottomSheet visible={!!date} onClose={onClose}>
      {!ready && error ? <View>
        <T w={700} size={17}>{date ? longDay(date) : ''}</T>
        {oldServer(error) ? <Small style={{ marginTop: 6 }}>{UPDATE_MSG}</Small> : <View style={{ marginTop: 10 }}><ErrorCard error={error} retry={onClose} /></View>}
        {date === today && me && <>
          <T w={600} size={12} color={C.muted} style={{ marginTop: 14, marginBottom: 4 }}>Punches</T>
          {me.logs.length ? me.logs.map((l, i) => <LogRow key={i} l={l} first={i === 0} />) : <Small>No punches yet today.</Small>}
        </>}
      </View> : !ready ? <View style={{ height: 220 }}><Loading /></View> : <ScrollView style={{ maxHeight: 560 }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><T w={700} size={17}>{longDay(d.date)}</T><Small>Shift {d.shift.code} · {ampm(d.shift.start)} – {ampm(d.shift.end)}</Small></View>
          <Badge tone={DAY_TONE[d.status]} text={d.status === 'late' && d.short_minutes ? 'Late · short' : DAY_LABEL[d.status]} />
        </Row>
        {d.leave && <Small style={{ marginTop: 8 }}>On approved leave ({d.leave.code}).</Small>}
        {(d.first_in || d.status === 'in') && <Row style={{ gap: 8, marginTop: 14 }}>
          {[['In', d.first_in || '—', GREEN], ['Out', d.last_out || (d.punched_in ? 'In now' : '—'), RED], ['Worked', clock(d.worked_minutes) + ' h', C.ink]].map(([k, v, c]) => (
            <View key={k} style={{ flex: 1, backgroundColor: C.bg, borderRadius: 12, padding: 10 }}><Small>{k}</Small><T w={700} size={17} color={c}>{v}</T></View>
          ))}
        </Row>}
        {(d.late_minutes > 0 || d.short_minutes > 0) && <T w={600} size={13} color="#9a4a07" style={{ marginTop: 10 }}>
          {[d.late_minutes > 0 && `${hh(d.late_minutes)} late`, d.short_minutes > 0 && `${hh(d.short_minutes)} short`].filter(Boolean).join(' · ')}</T>}
        {d.excused_late && <Small style={{ marginTop: 6 }}>Late in was approved, so it is not counted.</Small>}
        {d.overtime_minutes > 0 && <Small style={{ marginTop: 6 }}>Approved overtime: {hh(d.overtime_minutes)}</Small>}
        <T w={600} size={12} color={C.muted} style={{ marginTop: 14, marginBottom: 4 }}>Punches</T>
        {d.logs.length ? d.logs.map((l, i) => <LogRow key={i} l={l} first={i === 0} />) : <Small>No punches on this day.</Small>}
        {d.requests.length > 0 && <>
          <T w={600} size={12} color={C.muted} style={{ marginTop: 14, marginBottom: 4 }}>Requests for this day</T>
          {d.requests.map(r => <Pressable key={r.id} onPress={() => { onClose(); go('/att-detail?id=' + r.id); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
            <Code text={r.code} /><T style={{ flex: 1 }} numberOfLines={1}>{r.kind_label}</T><Badge tone={RSTATUS[r.status][0]} text={RSTATUS[r.status][1]} /></Pressable>)}
        </>}
        <Row style={{ gap: 10, marginTop: 16 }}>
          {d.date >= today || d.first_in
            ? <Btn icon="clock" label="Late in / early out" style={{ flex: 1 }} onPress={() => { onClose(); go(`/att-request?kind=late_early&date=${d.date}`); }} /> : null}
          {d.can_regularize && <Btn variant="primary" icon="fix" label="Regularize" style={{ flex: 1 }} onPress={() => { onClose(); go(`/att-request?kind=regularize&date=${d.date}`); }} />}
        </Row>
      </ScrollView>}
    </BottomSheet>
  );
}

export function AttendanceHome({ stacked }) {
  const os = useOS();
  const today = os.today();
  const [ym, setYm] = useState(monthOf(today));
  const [pick, setPick] = useState('');
  const [t, reloadToday, errT] = useData('hr/attendance/today');
  const [rep, reloadRep, errR] = useData(`hr/attendance/report?from=${ym}-01&to=${lastDay(ym)}`);
  const [sum, reloadSum] = useData('hr/attendance/summary');
  if (!os.S || !t) return errT ? <LoadError error={errT} retry={reloadToday} /> : <Loading />;
  const refresh = async () => { await Promise.all([reloadToday(), reloadRep(), reloadSum(), os.refresh()]); };
  const role = os.S.user.role;
  const approver = ['admin', 'hr', 'head'].includes(role) || (sum?.waiting_for_me || 0) > 0;
  const waiting = sum?.waiting_for_me || 0;
  const shortDay = rep?.days.filter(d => d.date < today && (d.status === 'short' || d.status === 'late' || d.status === 'absent')).slice(-1)[0];
  const tot = rep?.totals;
  const L = sum?.limits, U = sum?.used, P = sum?.pending || {};
  const approvalBtn = approver ? (
    <Pressable onPress={() => go('/att-approvals')} accessibilityRole="button" accessibilityLabel={`Approval, ${waiting} waiting`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: C.input, backgroundColor: C.paper }}>
      <Icon name="check" size={18} color={C.ink} /><T w={600} size={14.5}>Approval</T>
      {waiting > 0 && <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: '#c0392b', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}><T w={700} size={11} lh={13} color="#fff">{waiting}</T></View>}
    </Pressable>
  ) : null;
  return (
    <Page onRefresh={refresh} header={<Bar title="Attendance" back={!!stacked} right={approvalBtn} />}>
      <View style={{ paddingHorizontal: 20 }}><PunchStrip me={t.me} onChange={refresh} /></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        {errR && !oldServer(errR) && <View style={{ marginBottom: 12 }}><ErrorCard error={errR} retry={reloadRep} /></View>}
        {errR && oldServer(errR) && <Card style={{ padding: 12, marginBottom: 12, flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: '#fff8f2', borderColor: '#f6dcc6' }}>
          <Icon name="alert" size={18} color="#9a4a07" /><Small style={{ flex: 1 }}>{UPDATE_MSG}</Small></Card>}
        <MonthCalendar ym={ym} today={today} days={rep?.from?.startsWith(ym) ? rep.days : []} onPick={setPick} onShift={n => setYm(shiftYm(ym, n))} />
      </View>
      <Row style={{ gap: 8, paddingHorizontal: 20, paddingTop: 12 }}>
        {[[tot?.present, 'Present', GREEN], [tot?.late, 'Late', '#9a4a07'], [tot?.absent, 'Absent', RED], [tot ? clock(tot.overtime_minutes).replace(':00', '') + ' h' : '—', 'Overtime', '#5b3f99']].map(([n, l, c]) => (
          <Card key={l} style={{ flex: 1, paddingVertical: 10, alignItems: 'center' }}><T w={700} size={20} color={c}>{n ?? '—'}</T><Small style={{ fontSize: 11.5 }}>{l}</Small></Card>
        ))}
      </Row>
      {shortDay && <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <Card style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff8f2', borderColor: '#f6dcc6' }}>
          <Icon name="alert" size={18} color="#9a4a07" />
          <T size={14} style={{ flex: 1 }}><T w={700} size={14}>{longDay(shortDay.date)}</T>{shortDay.status === 'absent' ? ' · no punches' : ` · ${shortDay.first_in ? 'in ' + shortDay.first_in + ', ' : ''}${shortDay.short_minutes ? hh(shortDay.short_minutes) + ' short' : hh(shortDay.late_minutes) + ' late'}`}</T>
          <Btn small label="Regularize" onPress={() => go(`/att-request?kind=regularize&date=${shortDay.date}`)} />
        </Card>
      </View>}
      <Row style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 10, justifyContent: 'space-between' }}>
        <T w={700} size={16}>Requests & reports</T>
        <Pressable onPress={() => go('/att-requests')} hitSlop={8} accessibilityRole="link"><T w={600} size={13.5} color={C.activeText}>My requests ›</T></Pressable>
      </Row>
      <View style={{ paddingHorizontal: 20, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Tile kind="late_early" label={'Late in /\nearly out'} sub={L ? `${Math.max(0, L.late_early - U.late_early)} of ${L.late_early} left` : ' '} badge={P.late_early} onPress={() => go('/att-requests?kind=late_early')} />
        <Tile kind="regularize" label="Regularize" sub={L ? `${Math.max(0, L.regularize - U.regularize)} of ${L.regularize} left` : 'Missed punch'} badge={P.regularize} onPress={() => go('/att-requests?kind=regularize')} />
        <Tile kind="report" icon="chart" label="Report" sub="Day · week · month" onPress={() => go('/att-report')} />
        <Tile kind="overtime" label="Overtime" sub={U ? `${hh(U.overtime_minutes)} this month` : ' '} badge={P.overtime} onPress={() => go('/att-requests?kind=overtime')} />
        <Tile kind="break" label="Break" sub={L ? `${hh(Math.max(0, L.break_minutes - U.break_minutes))} left` : ' '} badge={P.break} onPress={() => go('/att-requests?kind=break')} />
        {sum?.team ? <Tile kind="team" icon="people" label="Team report" sub={`${sum.team.in} of ${sum.team.total} in`} onPress={() => go('/att-team')} />
          : <Tile kind="leave" icon="leaf" label="Leave" sub="Apply or check" onPress={() => go(['hr', 'member'].includes(role) ? '/leave' : '/my-leave')} />}
      </View>
      <T w={600} size={12} color={C.muted} style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>Today’s logs</T>
      <Card style={{ marginHorizontal: 20 }}>
        {t.me.logs.length ? t.me.logs.map((l, i) => <LogRow key={l.timestamp} l={l} first={i === 0} />) : <View style={{ padding: 16 }}><Empty text="No punches yet" sub="Punch in when you start work." /></View>}
      </Card>
      <DaySheet date={pick} today={today} me={t.me} onClose={() => setPick('')} />
    </Page>
  );
}

// ---- Request form --------------------------------------------------------------------------

export function AttRequestForm() {
  const os = useOS();
  const p = useLocalSearchParams();
  const kind = KIND[p.kind] ? p.kind : 'late_early';
  const k = KIND[kind];
  const [sum] = useData('hr/attendance/summary');
  const [f, setF] = useState({ date: p.date || os.today(), sub_type: 'late', from_time: '', to_time: '', as_per_shift: false, reason: '', punches: [{ type: 'in', time: '' }, { type: 'out', time: '' }] });
  const [errs, setErrs] = useState({});
  const [cal, setCal] = useState(false);
  const [timeFor, setTimeFor] = useState(null);
  const [day] = useData(f.date ? 'hr/attendance/day?date=' + f.date : '');
  const set = (key, v) => { setF(x => ({ ...x, [key]: v })); setErrs(e => ({ ...e, [key]: '', form: '' })); };
  const sh = sum?.shift;
  const L = sum?.limits, U = sum?.used;
  const mins = kind === 'overtime' || kind === 'break' ? Math.max(0, toMin(f.to_time) - toMin(f.from_time)) : 0;
  const save = useSubmit(async () => {
    const e = {};
    if (!f.date) e.date = 'Choose the date.';
    if (!f.reason.trim()) e.reason = kind === 'break' ? 'Add the purpose.' : 'Add a reason.';
    if (kind === 'late_early') {
      if (f.sub_type !== 'early' && !f.from_time) e.from_time = 'Pick the time you will arrive.';
      if (f.sub_type !== 'late' && !f.to_time) e.to_time = 'Pick the time you will leave.';
    }
    if ((kind === 'overtime' || kind === 'break') && (!f.from_time || !f.to_time)) e.from_time = 'Pick the From and To times.';
    if (kind === 'regularize' && !f.as_per_shift && f.punches.some(x => !x.time)) e.punches = 'Pick a time for every punch, or tick “As per shift time”.';
    setErrs(e);
    if (Object.values(e).some(Boolean)) throw Error('Fix the fields marked in red.');
    const body = { kind, date: f.date, reason: f.reason };
    if (kind === 'late_early') Object.assign(body, { sub_type: f.sub_type, from_time: f.sub_type !== 'early' ? f.from_time : '', to_time: f.sub_type !== 'late' ? f.to_time : '' });
    if (kind === 'regularize') Object.assign(body, f.as_per_shift ? { as_per_shift: true } : { punches: f.punches });
    if (kind === 'overtime' || kind === 'break') Object.assign(body, { from_time: f.from_time, to_time: f.to_time });
    try {
      const r = await api('hr/attendance/requests', body);
      await os.refresh(); os.toast(`${r.code} sent to ${r.approver_name} for approval.`); goBack();
    } catch (err) { setErrs({ form: err.message }); throw err; }
  });
  if (!os.S) return <Loading />;
  const limitRow = L ? {
    late_early: [['Monthly limit', L.late_early, GREEN], ['Used', U.late_early, RED], ['Left', Math.max(0, L.late_early - U.late_early), C.ink]],
    regularize: [['Monthly limit', L.regularize, GREEN], ['Used', U.regularize, RED], ['Shift', sh ? `${sh.code} · ${sh.start}–${sh.end}` : '', GREEN]],
    overtime: [['This month', hh(U.overtime_minutes), GREEN], ['Pending', hh(U.overtime_pending_minutes), '#9a4a07'], ['Shift ends', sh?.end, C.ink]],
    break: [['Monthly limit', hh(L.break_minutes), GREEN], ['Used', hh(U.break_minutes), RED], ['Left', hh(Math.max(0, L.break_minutes - U.break_minutes)), C.ink]],
  }[kind] : null;
  const setPunch = (i, v) => { setF(x => ({ ...x, punches: x.punches.map((q, j) => (j === i ? { ...q, time: v } : q)) })); setErrs(e => ({ ...e, punches: '' })); };
  return (
    <Page header={<Bar title={k.label} />}>
      {limitRow && <Card style={{ marginHorizontal: 20, flexDirection: 'row' }}>{limitRow.map(([a, b, c], i) => (
        <View key={a} style={{ flex: 1, padding: 12, borderLeftWidth: i ? 1 : 0, borderLeftColor: C.lineSoft }}><Small>{a}</Small><T w={700} size={16} color={c} numberOfLines={1}>{b}</T></View>
      ))}</Card>}
      <Card style={{ marginHorizontal: 20, marginTop: 12, overflow: 'hidden' }}>
        {kind === 'late_early' && <Sec first>
          <Label text="Type" req />
          <Row style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>{[['late', 'Late in'], ['early', 'Early out'], ['both', 'Both']].map(([v, l]) => {
            const on = f.sub_type === v;
            return <Pressable key={v} onPress={() => set('sub_type', v)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1.5, borderColor: on ? C.primary : C.input, backgroundColor: on ? C.peach : C.paper }}>
              <Box on={on} /><T w={600}>{l}</T></Pressable>;
          })}</Row>
        </Sec>}
        <Sec first={kind !== 'late_early'}>
          <Row style={{ alignItems: 'stretch', gap: 12 }}>
            <BigDate label={kind === 'regularize' || kind === 'overtime' ? 'Date' : kind === 'break' ? 'Choose date' : 'Date'} req value={f.date} onPress={() => setCal(true)} error={!!errs.date} />
            <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 16 }}>
              <Label text="System log" />
              <T w={700} size={20} style={{ marginTop: 8 }}><T w={700} size={20} color={GREEN}>{day?.first_in || '—'}</T><T size={14} color={C.muted}> – </T><T w={700} size={20} color={RED}>{day?.last_out || '—'}</T></T>
              <Small>First in – last out</Small>
            </View>
          </Row>
          <ErrLine text={errs.date} />
        </Sec>
        {kind === 'late_early' && <Sec>
          <Row style={{ gap: 12 }}>
            {f.sub_type !== 'early' && <TimeField label="I will arrive by" req value={f.from_time} onPress={() => setTimeFor('from_time')} error={!!errs.from_time} />}
            {f.sub_type !== 'late' && <TimeField label="I will leave at" req value={f.to_time} onPress={() => setTimeFor('to_time')} error={!!errs.to_time} />}
          </Row>
          {sh && <Small style={{ marginTop: 6 }}>Shift {sh.code}: {ampm(sh.start)} – {ampm(sh.end)}{f.from_time && f.sub_type !== 'early' && toMin(f.from_time) > toMin(sh.start) ? ` · late by ${hh(toMin(f.from_time) - toMin(sh.start))}` : ''}{f.to_time && f.sub_type !== 'late' && toMin(f.to_time) < toMin(sh.end) ? ` · early by ${hh(toMin(sh.end) - toMin(f.to_time))}` : ''}</Small>}
          <ErrLine text={errs.from_time || errs.to_time} />
        </Sec>}
        {kind === 'regularize' && <Sec>
          <Row style={{ justifyContent: 'space-between' }}>
            <Pressable onPress={() => set('as_per_shift', !f.as_per_shift)} accessibilityRole="checkbox" accessibilityState={{ checked: f.as_per_shift }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
              <Box on={f.as_per_shift} /><T w={600}>As per shift time</T>
            </Pressable>
            {!f.as_per_shift && f.punches.length < 12 && <Btn small icon="plus" label="Add punch" onPress={() => setF(x => ({ ...x, punches: [...x.punches, { type: 'in', time: '' }, { type: 'out', time: '' }] }))} />}
          </Row>
          {(f.as_per_shift ? [{ type: 'in', time: sh?.start }, { type: 'out', time: sh?.end }] : f.punches).map((q, i) => (
            <Row key={i} style={{ gap: 10, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.lineSoft }}>
              <Tint kind={q.type === 'in' ? 'present' : 'absent'} icon={q.type === 'in' ? 'login' : 'logout'} size={34} />
              <T w={600} style={{ flex: 1 }}>{q.type === 'in' ? 'Log in' : 'Log out'}</T>
              <Btn small label={q.time || 'Pick time'} disabled={f.as_per_shift} onPress={() => setTimeFor('p' + i)} />
              {!f.as_per_shift && f.punches.length > 2 && i >= 2 && i % 2 === 0 && <Pressable onPress={() => setF(x => ({ ...x, punches: x.punches.filter((_, j) => j !== i && j !== i + 1) }))} accessibilityLabel="Remove this pair" style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={16} color={C.body} /></Pressable>}
            </Row>
          ))}
          <ErrLine text={errs.punches} />
        </Sec>}
        {(kind === 'overtime' || kind === 'break') && <>
          <Sec>
            <Row style={{ gap: 10, alignItems: 'flex-end' }}>
              <TimeField label={kind === 'break' ? 'From time' : 'From'} req value={f.from_time} onPress={() => setTimeFor('from_time')} error={!!errs.from_time} />
              <View style={{ paddingBottom: 12 }}><Icon name="arrow" size={22} color={C.info} /></View>
              <TimeField label={kind === 'break' ? 'To time' : 'To'} req value={f.to_time} onPress={() => setTimeFor('to_time')} error={!!errs.from_time} />
            </Row>
            <ErrLine text={errs.from_time} />
          </Sec>
          <Sec><Row style={{ justifyContent: 'space-between' }}><Label text="Total hours" /><T w={700} size={26} color={kind === 'overtime' ? '#5b3f99' : '#1f6363'}>{hh(mins)}</T></Row></Sec>
        </>}
        <Sec>
          <Label text={kind === 'break' ? 'Purpose' : 'Reason'} req />
          <TextInput multiline value={f.reason} onChangeText={v => set('reason', v)} placeholder={kind === 'break' ? 'What is the break for?' : 'Tap to add a reason'} placeholderTextColor={C.faint} accessibilityLabel={kind === 'break' ? 'Purpose' : 'Reason'}
            style={{ marginTop: 6, minHeight: 84, borderWidth: 1, borderColor: errs.reason ? '#d9826a' : C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} />
          <ErrLine text={errs.reason} />
        </Sec>
      </Card>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><Card style={{ padding: 12, flexDirection: 'row', gap: 10, backgroundColor: C.bg }}><Icon name={k.icon} size={18} color={k.tint[1]} /><Small style={{ flex: 1 }}>{{
        late_early: 'An approved request is not marked late or short. Your Team Head, then HR approve it.',
        regularize: `Fix a missed or wrong punch for the last ${L?.regularize_days || 30} days. Corrected punches replace that day only after approval; the original log stays in the audit trail.`,
        overtime: `Time after your shift ends, at least ${L?.ot_min_minutes || 30} minutes and inside your punched time.`,
        break: 'Hours off inside your shift. Approved breaks are not counted as shortage.',
      }[kind]}</Small></Card></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
        <Btn variant="primary" icon="check" label={kind === 'regularize' ? 'Submit' : kind === 'break' ? 'Apply' : 'Send request'} full busy={save.busy} onPress={save.run} />
        <FormError error={errs.form} />
      </View>
      <CalendarModal visible={cal} title="Date" value={f.date} onClose={() => setCal(false)} onPick={d => set('date', d)} />
      <TimeModal visible={!!timeFor} title={timeFor?.startsWith('p') ? 'Punch time' : 'Time'}
        value={timeFor?.startsWith('p') ? f.punches[+timeFor.slice(1)]?.time : f[timeFor]} onClose={() => setTimeFor(null)}
        onPick={v => (timeFor.startsWith('p') ? setPunch(+timeFor.slice(1), v) : set(timeFor, v))} />
    </Page>
  );
}

// ---- My requests ---------------------------------------------------------------------------

function ReqRow({ r, first, onMenu, showName }) {
  const k = KIND[r.kind];
  const when = r.kind === 'late_early' ? [r.from_time && `in by ${ampm(r.from_time)}`, r.to_time && `out at ${ampm(r.to_time)}`].filter(Boolean).join(' · ')
    : r.kind === 'regularize' ? r.punches.map(p => `${p.type} ${p.time}`).join(' · ') : `${r.from_time} – ${r.to_time} · ${hh(r.minutes)}`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', borderTopWidth: first ? 0 : 1, borderTopColor: C.lineSoft }}>
      <Pressable onPress={() => go('/att-detail?id=' + r.id)} accessibilityRole="button" accessibilityLabel={`${r.code}, ${k.label}`} style={({ pressed }) => [{ flex: 1, minWidth: 0, paddingVertical: 14, paddingLeft: 16 }, pressed && { opacity: 0.7 }]}>
        <Row style={{ gap: 8, flexWrap: 'wrap' }}>
          <Code text={r.code} />
          <View style={{ backgroundColor: k.tint[0], borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 }}><T w={700} size={11.5} lh={15} color={k.tint[1]}>{r.kind === 'late_early' ? { late: 'Late in', early: 'Early out', both: 'Late + early' }[r.sub_type] : k.short}</T></View>
          <Badge tone={RSTATUS[r.status][0]} text={RSTATUS[r.status][1]} />
        </Row>
        {showName && <Small style={{ marginTop: 6 }}>{r.employee_name}</Small>}
        <T w={700} size={15} style={{ marginTop: 7 }} numberOfLines={2}>{r.reason}</T>
        <T size={12.5} w={500} color="#1f6363" style={{ marginTop: 3 }}>{dmy(r.date)} · {when}</T>
        {r.status === 'pending' && <Small style={{ marginTop: 2 }}>Waiting for {r.approver_name}{r.steps > 1 ? ` · step ${r.step_now} of ${r.steps}` : ''}</Small>}
      </Pressable>
      {onMenu && <Pressable onPress={() => onMenu(r)} accessibilityRole="button" accessibilityLabel={'More for ' + r.code} style={{ width: 44, height: 44, marginTop: 8, marginRight: 4, alignItems: 'center', justifyContent: 'center' }}><Icon name="dots" size={20} color={C.body} /></Pressable>}
    </View>
  );
}

export function AttRequests() {
  const os = useOS();
  const p = useLocalSearchParams();
  const [kind, setKind] = useState(KIND[p.kind] ? p.kind : '');
  const [status, setStatus] = useState('pending');
  const [pages, setPages] = useState(1);
  const [menu, setMenu] = useState(null);
  const [d, reload, error] = useData(`hr/attendance/requests?scope=mine&kind=${kind}&status=${status}&per_page=${20 * pages}`);
  if (!os.S) return <Loading />;
  const del = async r => {
    setMenu(null);
    if (!(await confirm(`Delete ${r.code}?`, 'The request is removed and approvers stop seeing it.', 'Delete'))) return;
    await os.act(() => api(`hr/attendance/requests/${r.id}/decision`, { action: 'delete' }), `${r.code} deleted.`);
    await reload();
  };
  const k = KIND[kind];
  return (
    <Page onRefresh={reload} onScroll={e => { const { layoutMeasurement: l, contentOffset: o, contentSize: s } = e.nativeEvent; if (d?.has_more && l.height + o.y >= s.height - 300) setPages(n => n + 1); }}
      header={<Bar title={k ? k.label : 'My requests'} />}>
      <StatusChips items={[['', 'All'], ...Object.entries(KIND).map(([v, x]) => [v, x.short])]} value={kind} onChange={v => { setKind(v); setPages(1); }} />
      {k && <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><Btn variant="primary" icon="plus" full label={{ late_early: 'Late in / early out request', regularize: 'Regularization request', overtime: 'Request overtime', break: 'Break permission request' }[kind]} onPress={() => go('/att-request?kind=' + kind)} /></View>}
      <View style={{ paddingTop: 14 }}><StatusChips items={[['pending', 'Pending', d?.counts.pending || 0], ['approved', 'Approved', d?.counts.approved || 0], ['rejected', 'Rejected', d?.counts.rejected || 0]]} value={status} onChange={v => { setStatus(v); setPages(1); }} /></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        {!d ? (error ? <ErrorCard error={error} retry={reload} /> : <Skeleton />) : d.requests.length ? <Card>{d.requests.map((r, i) => <ReqRow key={r.id} r={r} first={i === 0} onMenu={setMenu} />)}</Card>
          : <Card style={{ padding: 22, alignItems: 'center' }}><Tint kind={kind || 'regularize'} icon={k ? k.icon : 'check'} size={48} /><T w={700} style={{ marginTop: 10 }}>No {status} {k ? k.label.toLowerCase() : ''} requests</T><Small center>Requests appear here as soon as they are sent.</Small></Card>}
        {!!error && d && <View style={{ marginTop: 12 }}><ErrorCard error={error} retry={reload} /></View>}
      </View>
      <BottomSheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.code}>
        {menu && <>
          <MenuItem icon="eye" label="View details" onPress={() => { const r = menu; setMenu(null); go('/att-detail?id=' + r.id); }} />
          {menu.can_delete && <MenuItem icon="trash" label="Delete request" danger onPress={() => del(menu)} />}
        </>}
      </BottomSheet>
    </Page>
  );
}

// ---- Request detail ------------------------------------------------------------------------

export function AttDetail() {
  const os = useOS();
  const { id } = useLocalSearchParams();
  const [r, reload, error] = useData('hr/attendance/requests/' + id);
  if (!os.S || !r) return error ? <LoadError error={error} retry={reload} /> : <Loading />;
  const k = KIND[r.kind];
  const del = async () => {
    if (!(await confirm(`Delete ${r.code}?`, 'The request is removed and approvers stop seeing it.', 'Delete'))) return;
    if (await os.act(() => api(`hr/attendance/requests/${r.id}/decision`, { action: 'delete' }), `${r.code} deleted.`)) goBack();
  };
  const decide = async action => { if (await os.act(() => api(`hr/attendance/requests/${r.id}/decision`, { action }), action === 'approve' ? 'Approved.' : 'Rejected.')) reload(); };
  const line = (a, b) => <Sec>{<><T w={600} size={12} color={C.muted}>{a}</T><T style={{ marginTop: 2 }}>{b}</T></>}</Sec>;
  return (
    <Page onRefresh={reload} header={<Bar title={r.code} />}>
      <Row style={{ paddingHorizontal: 20, gap: 8 }}><Badge tone={RSTATUS[r.status][0]} text={RSTATUS[r.status][1]} /><Small>Sent {stamp(r.created_at)}</Small></Row>
      <Card style={{ marginHorizontal: 20, marginTop: 12, overflow: 'hidden' }}>
        <Sec first><Row style={{ gap: 10 }}><Tint kind={r.kind} size={36} /><View><T w={600} size={12} color={C.muted}>{k.label}</T><T w={700} size={16}>{r.kind === 'late_early' ? { late: 'Late in', early: 'Early out', both: 'Late in and early out' }[r.sub_type] : k.label}</T></View></Row>{!r.mine && <Small style={{ marginTop: 6 }}>{r.employee_name}</Small>}</Sec>
        {line('Date', longDay(r.date))}
        {r.kind === 'late_early' && line('Times', [r.from_time && `Arrive by ${ampm(r.from_time)}`, r.to_time && `Leave at ${ampm(r.to_time)}`].filter(Boolean).join(' · ') + ` · ${hh(r.minutes)}`)}
        {r.kind === 'regularize' && line('Corrected punches', r.punches.map(p => `${p.type === 'in' ? 'Log in' : 'Log out'} ${ampm(p.time)}`).join('\n') + `\n${hh(r.minutes)} worked`)}
        {(r.kind === 'overtime' || r.kind === 'break') && line('Time', `${ampm(r.from_time)} – ${ampm(r.to_time)} · ${hh(r.minutes)}`)}
        {line(r.kind === 'break' ? 'Purpose' : 'Reason', r.reason)}
      </Card>
      <T w={600} size={12} color={C.muted} style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>Approval</T>
      <Card style={{ marginHorizontal: 20 }}>
        {r.timeline.map((a, i) => (
          <View key={a.step} style={{ flexDirection: 'row', gap: 12, padding: 16, borderTopWidth: i ? 1 : 0, borderTopColor: C.lineSoft }}>
            <Avatar initials={a.initials} status={a.status} />
            <View style={{ flex: 1 }}>
              <T w={700}>{a.name} <T size={12.5} color={C.muted}>· {a.role}</T></T>
              <T w={600} size={13.5} color={{ approved: GREEN, pending: '#9a4a07', rejected: RED, waiting: C.muted, skipped: C.faint }[a.status]} style={{ marginTop: 2 }}>
                {{ approved: `Approved · ${stamp(a.decided_at)}`, pending: 'Waiting for approval', rejected: `Rejected · ${stamp(a.decided_at)}`, waiting: 'Next, after the step above', skipped: 'Not needed' }[a.status]}</T>
              {!!a.decided_by_name && <Small>By {a.decided_by_name}</Small>}
              {!!a.remark && <View style={{ marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: a.status === 'rejected' ? '#ffece8' : C.bg }}><T size={13.5}>“{a.remark}”</T></View>}
            </View>
          </View>
        ))}
      </Card>
      {r.can_decide && <Row style={{ gap: 10, paddingHorizontal: 20, paddingTop: 18 }}>
        <Btn icon="x" label="Reject" color={RED} style={{ flex: 1 }} onPress={() => openSheet('att-reject', { k: os.stash(r) })} />
        <Btn variant="primary" icon="check" label="Approve" style={{ flex: 1 }} onPress={() => decide('approve')} />
      </Row>}
      {r.can_delete && <View style={{ paddingHorizontal: 20, paddingTop: 18 }}><Btn icon="trash" label="Delete request" full color={RED} onPress={del} /><Small center style={{ marginTop: 8 }}>You can delete it while it is still pending.</Small></View>}
    </Page>
  );
}

// ---- Report --------------------------------------------------------------------------------

export function AttReport() {
  const os = useOS();
  const today = os.today();
  const [range, setRange] = useState('week');
  const [detail, setDetail] = useState(false);
  const p = useLocalSearchParams();
  const emp = p.employee_id || '';
  const t = new Date(today + 'T12:00:00');
  const monday = new Date(t); monday.setDate(t.getDate() - ((t.getDay() + 6) % 7));
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const from = range === 'today' ? today : range === 'week' ? iso(monday) : `${today.slice(0, 7)}-01`;
  const [d, reload, error] = useData(`hr/attendance/report?from=${from}&to=${today}${emp ? '&employee_id=' + emp : ''}`);
  if (!os.S) return <Loading />;
  const tt = d?.totals;
  const stat = (l, v, c, sub) => <View style={{ flex: 1, padding: 14 }}><Small w={600}>{l}</Small><T w={700} size={24} ls={-0.6} color={c}>{v}</T>{!!sub && <Small>{sub}</Small>}</View>;
  return (
    <Page onRefresh={reload} header={<Bar title={d?.name && emp ? d.name : 'Attendance report'} right={os.S.permissions.hr || os.S.user.role === 'head' ? <Btn small icon="people" label="Team" onPress={() => go('/att-team')} /> : null} />}>
      <View style={{ paddingHorizontal: 20 }}>
        <Row style={{ gap: 4, padding: 4, borderRadius: 12, backgroundColor: C.lineSoft }}>
          {[['today', 'Today'], ['week', 'Week'], ['month', 'Month']].map(([v, l]) => <Pressable key={v} onPress={() => setRange(v)} accessibilityRole="tab" accessibilityState={{ selected: range === v }}
            style={{ flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: range === v ? C.paper : 'transparent' }}><T w={600} size={13.5} color={range === v ? C.ink : C.muted}>{l}</T></Pressable>)}
        </Row>
      </View>
      {!d ? <View style={{ padding: 20 }}>{error ? <ErrorCard error={error} retry={reload} /> : <Skeleton />}</View> : <>
        <Card style={{ marginHorizontal: 20, marginTop: 12, overflow: 'hidden' }}>
          <Row style={{ alignItems: 'stretch' }}>{stat(range === 'today' ? 'Log in' : 'Log in (avg)', tt.avg_in || '—', GREEN)}<View style={{ width: 1, backgroundColor: C.lineSoft }} />{stat(range === 'today' ? 'Log out' : 'Log out (avg)', tt.avg_out || '—', RED)}</Row>
          <Row style={{ alignItems: 'stretch', borderTopWidth: 1, borderTopColor: C.lineSoft }}>{stat('Worked', clock(tt.worked_minutes) + ' h', C.ink, tt.expected_minutes ? `of ${clock(tt.expected_minutes)} h` : '')}<View style={{ width: 1, backgroundColor: C.lineSoft }} />{stat('Shortage', clock(tt.short_minutes) + ' h', tt.short_minutes ? RED : C.faint, tt.short ? `${tt.short} short day${tt.short > 1 ? 's' : ''}` : '')}</Row>
          <Sec><Row style={{ gap: 10, alignItems: 'flex-end' }}><BigDate label="From" value={d.from} onPress={() => {}} /><View style={{ paddingBottom: 12 }}><Icon name="arrow" size={22} color={C.info} /></View><BigDate label="To" value={d.to} onPress={() => {}} /></Row></Sec>
        </Card>
        <Row style={{ gap: 8, paddingHorizontal: 20, paddingTop: 12, flexWrap: 'wrap' }}>
          {[[`${tt.present} present`, DAY.present], [`${tt.late} late`, DAY.late], [`${tt.absent} absent`, DAY.absent], [`${tt.leave} leave`, DAY.leave], [`${hh(tt.overtime_minutes)} overtime`, ['#f1ebfb', '#5b3f99']]].map(([l, [bg, fg]]) => (
            <View key={l} style={{ backgroundColor: bg, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }}><T w={700} size={12.5} color={fg}>{l}</T></View>))}
        </Row>
        <View style={{ paddingHorizontal: 20, paddingTop: 16 }}><Btn variant={detail ? undefined : 'primary'} icon="chart" full label={detail ? 'Hide detailed report' : 'Show me detailed report'} onPress={() => setDetail(!detail)} /></View>
        {detail && <Card style={{ marginHorizontal: 20, marginTop: 12 }}>
          <Row style={{ paddingHorizontal: 16, paddingVertical: 10 }}><T w={600} size={12} color={C.muted} style={{ flex: 1.4 }}>Day</T><T w={600} size={12} color={C.muted} style={{ flex: 1 }}>In</T><T w={600} size={12} color={C.muted} style={{ flex: 1 }}>Out</T><T w={600} size={12} color={C.muted} style={{ flex: 1, textAlign: 'right' }}>Worked</T></Row>
          {[...d.days].reverse().filter(x => x.status !== 'future').map(x => (
            <View key={x.date} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.lineSoft }}>
              <View style={{ flex: 1.4 }}><T w={700} size={13.5}>{shortDay(x.date)}</T><View style={{ marginTop: 3, alignSelf: 'flex-start' }}><Badge tone={DAY_TONE[x.status]} text={DAY_LABEL[x.status]} /></View></View>
              <T w={600} size={13.5} color={GREEN} style={{ flex: 1 }}>{x.first_in || '—'}</T>
              <T w={600} size={13.5} color={RED} style={{ flex: 1 }}>{x.last_out || '—'}</T>
              <T w={700} size={13.5} style={{ flex: 1, textAlign: 'right' }}>{x.worked_minutes ? clock(x.worked_minutes) : '—'}</T>
            </View>
          ))}
        </Card>}
        <Small style={{ paddingHorizontal: 20, paddingTop: 12 }}>Shift {d.shift?.code} · {ampm(d.shift?.start)} – {ampm(d.shift?.end)}. Approved breaks and late in / early out are not counted as shortage.</Small>
      </>}
    </Page>
  );
}

// ---- Team report (HR / Team Head) ------------------------------------------------------------

export function AttTeam() {
  const os = useOS();
  const [date, setDate] = useState(os.today());
  const [cal, setCal] = useState(false);
  const [d, reload, error] = useData('hr/attendance?date=' + date);
  if (!os.S || !d) return error ? <LoadError error={error} retry={reload} /> : <Loading />;
  const rows = d.rows.filter(r => r.employee_id !== os.S.user.id);
  const c = k => rows.filter(r => (k === 'present' ? ['present', 'late'].includes(r.status) : r.status === k)).length;
  return (
    <Page onRefresh={reload} header={<Bar title="Team report" />}>
      <View style={{ paddingHorizontal: 20 }}><Btn icon="cal" label={date === os.today() ? 'Today, ' + dmy(date) : longDay(date)} onPress={() => setCal(true)} style={{ alignSelf: 'flex-start' }} /></View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 20, paddingTop: 12 }}>
        {[['people', GREEN, c('present'), 'Present'], ['leaf', '#2f55a8', c('on_leave'), 'On leave'], ['clock', '#9a4a07', c('late'), 'Late in'], ['alert', RED, c('not_in'), 'Not in']].map(([ic, col, n, l]) => (
          <Card key={l} style={{ flexBasis: '47%', flexGrow: 1, padding: 14 }}><Icon name={ic} size={18} color={col} /><T w={700} size={26} style={{ marginTop: 4 }}>{n}</T><Small>{l}</Small></Card>
        ))}
      </View>
      <T w={600} size={12} color={C.muted} style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>People</T>
      <Card style={{ marginHorizontal: 20 }}>
        {rows.length ? rows.map((r, i) => <Pressable key={r.employee_id} onPress={() => go('/att-report?employee_id=' + r.employee_id)}><PersonRow r={r} first={i === 0} /></Pressable>)
          : <View style={{ padding: 16 }}><Empty text="Nobody in view" sub="Reporting lines are set in People." /></View>}
      </Card>
      <Small style={{ paddingHorizontal: 20, paddingTop: 12 }}>{os.S.permissions.hr ? 'HR and Main Admins see everyone.' : 'You see the people who report to you.'} Tap a person for their report.</Small>
      <CalendarModal visible={cal} title="Day" value={date} onClose={() => setCal(false)} onPick={setDate} />
    </Page>
  );
}

// ---- Approvals -----------------------------------------------------------------------------

export function AttApprovals() {
  const os = useOS();
  const [kind, setKind] = useState('');
  const [busy, setBusy] = useState(0);
  const [d, reload, error] = useData('hr/attendance/approvals');
  if (!os.S || !d) return error ? <LoadError error={error} retry={reload} /> : <Loading />;
  const rows = d.requests.filter(r => !kind || r.kind === kind);
  const approve = async r => {
    setBusy(r.id);
    const out = await os.act(() => api(`hr/attendance/requests/${r.id}/decision`, { action: 'approve' }), o => (o.status === 'approved' ? `${r.code} approved.` : `${r.code} approved. Sent to ${o.approver_name}.`));
    setBusy(0);
    if (out) { await reload(); await os.refresh(); }
  };
  return (
    <Page onRefresh={reload} header={<Bar title="Attendance approvals" />}>
      <StatusChips items={[['', 'All', d.waiting], ...Object.entries(KIND).map(([v, x]) => [v, x.short, d.counts[v]])]} value={kind} onChange={setKind} />
      {rows.length === 0 ? <View style={{ padding: 20 }}><Empty text="Nothing waiting" sub="Late in / early out, regularization, overtime and break requests from your team appear here." /></View> : rows.map(r => (
        <Card key={r.id} style={{ marginHorizontal: 20, marginTop: 12, padding: 16 }}>
          <Row style={{ gap: 12 }}>
            <Avatar initials={r.employee_name.split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase()} />
            <View style={{ flex: 1, minWidth: 0 }}><T w={700} numberOfLines={1}>{r.employee_name}</T><Small>{KIND[r.kind].label}{r.steps > 1 ? ` · step ${r.step_now} of ${r.steps}` : ''}</Small></View>
          </Row>
          <ReqRow r={r} first />
          <Row style={{ gap: 10, marginTop: 4 }}>
            <Btn icon="x" label="Reject" color={RED} style={{ flex: 1 }} onPress={() => openSheet('att-reject', { k: os.stash(r) })} />
            <Btn variant="primary" icon="check" label="Approve" busy={busy === r.id} style={{ flex: 1 }} onPress={() => approve(r)} />
          </Row>
        </Card>
      ))}
    </Page>
  );
}

export function AttRejectSheet({ r }) {
  const os = useOS();
  const [note, setNote] = useState('');
  const save = useSubmit(async () => {
    await api(`hr/attendance/requests/${r.id}/decision`, { action: 'reject', note });
    await os.refresh(); goBack(); os.toast(`${r.code} rejected.`);
  });
  if (!r) return null;
  return (
    <Sheet title={`Reject ${r.code}?`} footer={<><Btn label="Back" style={{ flex: 1 }} onPress={() => goBack()} /><Btn label="Reject request" icon="x" busy={save.busy} style={{ flex: 1.4, backgroundColor: '#b23a26', borderColor: '#b23a26' }} color="#fff" onPress={save.run} /></>}>
      <Small>{`${r.employee_name} · ${KIND[r.kind].label} · ${dmy(r.date)}. They see your remark.`}</Small>
      <View><Label text="Remark (optional)" />
        <TextInput multiline value={note} onChangeText={setNote} accessibilityLabel="Remark" placeholder="Why it can't be approved" placeholderTextColor={C.faint}
          style={{ marginTop: 6, minHeight: 90, borderWidth: 1, borderColor: C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} /></View>
      <FormError error={save.error} />
    </Sheet>
  );
}
