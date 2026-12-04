// HR module (phase 1) and the role-based home screens: punch card, attendance, leave, team, roles.
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { go, hrPage, openNew, openRecord, openSheet } from '../lib/nav';
import { ROLE_LABEL, taskCode } from '../lib/format';
import { Avatar, Badge, Bar, Btn, Card, Chips, Empty, Hint, IconBtn, Li, List, Loading, Mono, Page, Progress, Row, Section, Small, Stat, Stats, T, Top } from '../ui/kit';
import { Hero } from './home';
import { Icon } from '../ui/Icon';
import { QuickActions } from './quick';
import { C } from '../ui/theme';

const STATUS = { present: ['ok', 'Present'], late: ['rv', 'Late in'], on_leave: ['pr', 'On leave'], not_in: ['nt', 'Not in'] };
const LEAVE_TONE = { pending: 'pd', approved: 'ok', rejected: 'ch', cancelled: 'nt' };
const cap = s => s[0].toUpperCase() + s.slice(1);
export const fmtDay = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const leaveRange = r => (r.from_date === r.to_date ? fmtDay(r.from_date) : `${fmtDay(r.from_date)} – ${fmtDay(r.to_date)}`);
const hm = m => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
const clock = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
const StatusBadge = ({ s }) => <Badge tone={(STATUS[s] || STATUS.not_in)[0]} text={(STATUS[s] || [0, s])[1]} />;
export const LeaveBadge = ({ s }) => <Badge tone={LEAVE_TONE[s] || 'nt'} text={cap(s)} />;

// Loads an API path, and reloads whenever the screen gets focus again (after a sheet closes).
// Shown when a screen's data cannot load (for example the server is older than the app).
export function LoadError({ error, retry }) {
  return (
    <Page header={<Bar title="" />}>
      <View style={{ padding: 20 }}><Empty text="Could not load this page" sub={/not found|404/i.test(error) ? 'The server has not been updated for this feature yet. Ask your admin to update Onespace.' : error} /></View>
      <View style={{ paddingHorizontal: 20 }}><Btn full label="Try again" onPress={retry} /></View>
    </Page>
  );
}

export function useApi(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const ready = !!useOS().S; // wait for the session (matters when a screen is opened from a link)
  const load = useCallback(async () => {
    if (!ready) return;
    try { setData(await api(path)); setError(''); } catch (e) { setError(e.message); }
  }, [path, ready]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return [data, load, error];
}

async function location() {
  try {
    const L = await import('expo-location');
    const { status } = await L.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const p = await L.getCurrentPositionAsync({ accuracy: L.Accuracy.Balanced });
    return p.coords;
  } catch { return null; } // no location: the punch is still recorded
}

// Punch In/Out card with a live "Total hours today" timer.
export function PunchCard({ me, onChange, style }) {
  const os = useOS();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!me?.punched_in) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [me?.punched_in]);
  if (!me) return null;
  let total = 0, start = 0;
  me.logs.forEach(l => { if (l.type === 'in') start = Date.parse(l.timestamp); else if (start) { total += Date.parse(l.timestamp) - start; start = 0; } });
  const secs = Math.max(0, Math.floor((total + (me.punched_in && start ? now - start : 0)) / 1000));
  const lastIn = me.logs.filter(l => l.type === 'in').slice(-1)[0];
  async function punch() {
    setBusy(true);
    const type = me.punched_in ? 'out' : 'in';
    const c = await location();
    await os.act(() => api('hr/attendance/punch', { type, source: 'mobile', lat: c?.latitude, lng: c?.longitude }), type === 'in' ? 'Punched in.' : 'Punched out.');
    await onChange?.();
    setBusy(false);
  }
  return (
    <Card style={style}>
      <View style={{ padding: 16 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Badge tone={me.punched_in ? 'ok' : 'nt'} text={me.punched_in ? 'Punched in · ' + lastIn?.local : me.logs.length ? 'Punched out' : 'Not punched in'} />
          <Small>{fmtDay(me.date)}</Small>
        </Row>
        <Small w={600} style={{ marginTop: 14 }}>Total hours today</Small>
        <T w={700} size={40} ls={-1.4} lh={46} color={secs ? C.ink : C.faint} style={{ fontVariant: ['tabular-nums'] }}>{clock(secs)}</T>
        <Btn variant="primary" full icon={me.punched_in ? 'logout' : 'login'} label={me.punched_in ? 'Punch out' : 'Punch in'} busy={busy} onPress={punch} style={{ marginTop: 14, minHeight: 52 }} />
      </View>
      <Row style={{ borderTopWidth: 1, borderTopColor: C.lineSoft, paddingHorizontal: 16, paddingVertical: 12 }}>
        <Icon name="pin" size={17} color={C.muted} />
        <Small style={{ flex: 1 }}>Your approximate location is saved with each punch, if you allow it.</Small>
      </Row>
    </Card>
  );
}

const PersonRow = ({ r, first }) => (
  <Li key={r.employee_id} first={first} chev={false} left={<Avatar name={r.name} size={36} />} main={r.name}
    sub={r.status === 'on_leave' ? `On leave${r.leave ? ' · ' + r.leave.code : ''}` : r.first_in_local ? `In ${r.first_in_local} · ${hm(r.total_minutes)}${r.team ? ' · ' + r.team : ''}` : 'No punch yet'}
    right={<StatusBadge s={r.status} />} />
);

function LogRow({ l, first }) {
  const inn = l.type === 'in';
  return <Li first={first} chev={false} left={<View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: inn ? C.calmBg : C.peach, alignItems: 'center', justifyContent: 'center' }}><Icon name={inn ? 'login' : 'logout'} size={17} color={inn ? C.calmText : C.monoText} /></View>}
    main={`Punch ${l.type} · ${l.local}`} sub={`${l.source === 'mobile' ? 'Mobile app' : 'Web'} · ${l.has_location ? 'location saved' : 'location not shared'}`} />;
}

// ---- Attendance ----------------------------------------------------------------------------

export function Attendance({ stacked }) {
  const os = useOS();
  const [d, reload, err] = useApi('hr/attendance/today');
  const [tab, setTab] = useState('me');
  if (!os.S || !d) return err ? <LoadError error={err} retry={reload} /> : <Loading />;
  const showTeam = d.scope !== 'self';
  return (
    <Page onRefresh={reload} header={<Top back={stacked} eyebrow={d.scope === 'all' ? 'People & HR' : 'You'} title="Attendance" sub="Punch in and out. Times in India time (IST)." />}>
      {showTeam && <View style={{ paddingTop: 12 }}><Chips items={[['me', 'Me'], ['team', d.scope === 'all' ? 'Everyone' : 'My team']]} value={tab} onChange={setTab} /></View>}
      {tab === 'me' || !showTeam ? <>
        <View style={{ paddingHorizontal: 20, paddingTop: 14 }}><PunchCard me={d.me} onChange={reload} /></View>
        <Section title="Today’s logs">
          <List items={d.me.logs} render={(l, f) => <LogRow key={l.timestamp} l={l} first={f} />} empty={<Empty text="No punches yet" sub="Punch in when you start work." />} />
        </Section>
      </> : <>
        <View style={{ height: 12 }} />
        <Stats>
          <Stat icon="people" tone="ok" label="Present" value={d.counts.present} sub="Punched in" />
          <Stat icon="leaf" tone="info" label="On leave" value={d.counts.on_leave} sub="Approved leave" />
          <Stat icon="clock" tone="warn" label="Late in" value={d.counts.late} sub={`After ${d.rules.day_start}`} />
          <Stat icon="alert" tone="nt" label="Not in" value={d.counts.not_in} sub="No punch yet" />
        </Stats>
        <Section title="Today">
          <List items={d.team} render={(r, f) => <PersonRow key={r.employee_id} r={r} first={f} />} empty={<Empty text="Nobody in view" sub="Reporting lines are set in People." />} />
        </Section>
      </>}
      <Hint style={{ paddingHorizontal: 20 }}>{d.scope === 'all' ? 'HR and Main Admins see everyone.' : d.scope === 'team' ? 'You see yourself and the people who report to you.' : 'You see only your own attendance.'}</Hint>
    </Page>
  );
}

// ---- Leave ---------------------------------------------------------------------------------

export function Leave({ stacked }) {
  const os = useOS();
  const [tab, setTab] = useState('pending');
  const [req, reloadReq, err1] = useApi('hr/leave/requests?status=' + tab);
  const [bal, reloadBal, err2] = useApi('hr/leave/balance');
  if (!os.S || !req || !bal) return err1 || err2 ? <LoadError error={err1 || err2} retry={async () => { await reloadReq(); await reloadBal(); }} /> : <Loading />;
  const reload = async () => { await reloadReq(); await reloadBal(); };
  const c = req.counts;
  return (
    <Page onRefresh={reload} header={<Bar title="Leave" back={!!stacked} right={<Btn small variant="primary" icon="plus" label="Apply" onPress={() => openSheet('leave')} />} />}>
      <Section title={`Balance · ${bal.year}`} style={{ paddingTop: 8 }}>
        <Card>{bal.balances.map((b, i) => (
          <Li key={b.code} first={i === 0} chev={false} left={<Badge tone={{ CL: 'pd', SL: 'pr', LOP: 'ch', WH: 'ok' }[b.code] || 'nt'} text={b.code} />} main={b.name}
            sub={b.unlimited ? `${b.availed} used this year` : `${b.availed} used of ${b.quota}${b.pending ? ` · ${b.pending} pending` : ''}`}
            right={b.unlimited ? null : <T w={700}>{b.balance} left</T>} />
        ))}</Card>
      </Section>
      <View style={{ paddingTop: 22 }}>
        <Chips items={['pending', 'approved', 'rejected', 'cancelled'].map(s => [s, `${cap(s)} · ${c[s] || 0}`])} value={tab} onChange={setTab} />
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <List items={req.requests} empty={<Empty text={`No ${tab} requests`} sub="Requests appear here as soon as they are sent." />}
          render={(r, f) => <Li key={r.id} first={f} onPress={() => openSheet('leave-review', { k: os.stash(r) })} left={<Avatar name={r.employee_name} size={36} />}
            main={`${r.mine ? '' : r.employee_name + ' · '}${r.type} · ${leaveRange(r)}`} sub={`${r.code} · ${r.days} day(s) · ${r.status === 'pending' ? 'waiting for ' + r.approver_name : r.status}`}
            right={r.can_decide ? <Badge tone="pd" text="Review" /> : <LeaveBadge s={r.status} />} />} />
      </View>
      <Hint style={{ paddingHorizontal: 20 }}>The counts come from Approvals. Approving deducts the balance; rejecting changes nothing.</Hint>
    </Page>
  );
}

// ---- Team (Team Head) ----------------------------------------------------------------------

export function Team() {
  const os = useOS();
  const [d, reload] = useApi('hr/attendance/today');
  if (!os.S) return <Loading />;
  const S = os.S, month = os.today().slice(0, 7);
  const members = S.team.filter(u => u.reports_to === S.user.id);
  const st = id => d?.team.find(r => r.employee_id === id);
  const open = id => os.records('task').filter(r => r.assigned_to === id && !['approved', 'published', 'archived'].includes(r.status));
  return (
    <Page onRefresh={reload} header={<Top eyebrow="My team" title={S.user.team ? S.user.team + ' team' : 'My team'} sub={`${members.length} people report to you.`} right={S.permissions.manage ? <IconBtn name="plus" label="Assign task" onPress={() => openNew('task')} /> : null} />}>
      <Section title="Members">
        <List items={members} empty={<Empty text="Nobody reports to you yet" sub="HR or a Main Admin sets reporting lines in People." />}
          render={(u, f) => {
            const mins = S.time.filter(t => +t.user_id === u.id && t.work_date.startsWith(month)).reduce((n, t) => n + (+t.minutes), 0);
            return <Li key={u.id} first={f} chev={false} left={<Avatar name={u.name} size={36} />} main={u.name}
              sub={`${u.job_title ? u.job_title + ' · ' : ''}${open(u.id).length} open · ${(mins / 60).toFixed(1)} h this month`} right={st(u.id) ? <StatusBadge s={st(u.id).status} /> : null} />;
          }} />
      </Section>
      <Section title="Team deliverables" action="Delivery" onAction={() => go('/delivery')}>
        <List items={os.records('task').filter(r => members.some(m => m.id === r.assigned_to) && !['published', 'archived'].includes(r.status)).sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9')).slice(0, 8)}
          empty={<Empty text="No open team work" sub="Assigned deliverables appear here." />}
          render={(r, f) => <Li key={r.id} first={f} onPress={() => openRecord(r)} left={<Mono name={os.clientName(r.client_id)} />} main={r.title} sub={`${taskCode(r)} · ${os.person(r.assigned_to)} · ${os.date(r.due_date)}`} right={<Badge s={r.status} />} />} />
      </Section>
    </Page>
  );
}

// ---- Roles & permissions (Main Admin) ------------------------------------------------------

export function Roles() {
  const os = useOS();
  if (!os.S) return <Loading />;
  const S = os.S;
  const staff = S.team.filter(u => u.role !== 'client');
  const n = k => staff.filter(u => u.role === k).length;
  const tone = { admin: 'pd', hr: 'pd', head: 'pr', member: 'nt' };
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Roles & permissions" right={<IconBtn name="plus" label="Invite user" onPress={() => openNew('person')} />} />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Each person has one role. Menus, home and actions follow it. Finance is an add-on.</Small></View>
      <Section title="Users">
        <List items={staff} render={(u, f) => <Li key={u.id} first={f} onPress={!u.owner && u.id !== S.user.id ? () => openSheet('person', { id: u.id }) : undefined} chev={!u.owner && u.id !== S.user.id}
          left={<Avatar name={u.name} size={36} />} main={u.name} sub={`${u.team || 'No team'}${u.reports_to ? ' · reports to ' + os.person(u.reports_to) : ''}${u.owner ? ' · owner' : ''}`}
          right={<Badge tone={tone[u.role]} text={ROLE_LABEL[u.role] + (u.roles.includes('onespace_finance') && u.role !== 'admin' && u.role !== 'member' ? ' + Finance' : '')} />} />} />
      </Section>
      <Section title="Roles">
        <Card>{[['admin', 'Everything, including settings', 'shield'], ['hr', 'Employees, attendance, leave, payroll', 'people'], ['head', 'Own team, delivery, approvals', 'grid'], ['member', 'Own tasks, projects, profile', 'user']].map(([k, d, icon], i) => (
          <Li key={k} first={i === 0} chev={false} left={<View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: k === 'admin' ? C.ink : C.peach, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={17} color={k === 'admin' ? '#fff' : C.monoText} /></View>}
            main={ROLE_LABEL[k]} sub={d} right={<T w={700}>{n(k)}</T>} />
        ))}</Card>
      </Section>
      <Hint style={{ paddingHorizontal: 20 }}>Changing a role takes effect at the person’s next screen load and is written to the Audit trail.</Hint>
    </Page>
  );
}

// ---- Role home screens ---------------------------------------------------------------------

function LeaveWaiting({ items }) {
  const os = useOS();
  return <List items={items} empty={<Empty text="Nothing waiting" sub="Leave routed to you appears here." />}
    render={(r, f) => <Li key={r.id} first={f} onPress={() => openSheet('leave-review', { k: os.stash(r) })} chev={false} left={<Avatar name={r.employee_name} size={36} />}
      main={`${r.employee_name} · ${r.type} · ${leaveRange(r)}`} sub={`${r.code} · ${r.days} day(s)`} right={<Badge tone="pd" text="Review" />} />} />;
}

function Tiles({ children }) {
  return <View style={{ paddingHorizontal: 20, paddingTop: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{children.map((c, i) => <View key={i} style={{ width: '48%', flexGrow: 1 }}>{c}</View>)}</View>;
}

export function HRHome() {
  const os = useOS();
  const [ov, reload] = useApi('hr/overview');
  if (!os.S || !ov) return <Loading />;
  const S = os.S, a = ov.attendance;
  const staff = S.team.filter(u => u.role !== 'client');
  const noManager = staff.filter(u => !u.reports_to && u.role !== 'admin');
  return (
    <Page onRefresh={reload} topColor={C.peach} header={<Hero eyebrow={fmtDay(a.date)} title="People operations." sub={`Attendance, leave and records for ${staff.length} people.`} />}>
      <View style={{ marginTop: -44, paddingHorizontal: 20 }}><PunchCard me={a.me} onChange={reload} /></View>
      <QuickActions title={os.S.permissions.hr ? 'HR actions' : 'Quick actions'} />
      <Tiles>{[
        <Stat key="p" icon="people" tone="ok" label="Present today" value={a.counts.present} sub={`of ${staff.length}`} />,
        <Stat key="l" icon="leaf" tone="info" label="On leave" value={a.counts.on_leave} sub="Approved leave" />,
        <Stat key="r" icon="doc" tone="warn" label="Pending leave" value={ov.pending_count} sub={`${ov.waiting.length} waiting for you`} />,
        <Stat key="t" icon="clock" tone="nt" label="Late in" value={a.counts.late} sub={`After ${a.rules.day_start}`} />,
      ]}</Tiles>
      <Section title="Leave waiting for you" action="Leave" onAction={() => go(hrPage(os.S, 'leave'))}><LeaveWaiting items={ov.waiting} /></Section>
      {noManager.length > 0 && <Section title="Needs a look">
        <Card>{noManager.map((u, i) => <Li key={u.id} first={i === 0} onPress={() => openSheet('person', { id: u.id })} left={<Avatar name={u.name} size={36} />} main={u.name} sub="No reporting manager · leave goes to HR" />)}</Card>
      </Section>}
      <Section title="Today" action="Attendance" onAction={() => go(hrPage(os.S, 'attendance'))}>
        <List items={a.team.filter(r => r.status !== 'present').slice(0, 6)} render={(r, f) => <PersonRow key={r.employee_id} r={r} first={f} />} empty={<Empty text="Everyone is in" sub="Late, on leave and missing punches show here." />} />
      </Section>
    </Page>
  );
}

export function HeadHome() {
  const os = useOS();
  const [ov, reload] = useApi('hr/overview');
  if (!os.S || !ov) return <Loading />;
  const S = os.S, today = os.today();
  const members = S.team.filter(u => u.reports_to === S.user.id);
  const ids = [S.user.id, ...members.map(m => m.id)];
  const open = os.records('task').filter(r => ids.includes(r.assigned_to) && !['approved', 'published', 'archived'].includes(r.status));
  const overdue = open.filter(r => r.due_date && r.due_date < today);
  const reviews = S.records.filter(r => r.data.approval?.status === 'pending' && r.data.approval.steps[r.data.approval.cursor]?.user_id === S.user.id);
  const unassigned = os.records('task').filter(r => !r.assigned_to && !['published', 'archived'].includes(r.status));
  return (
    <Page onRefresh={reload} topColor={C.peach} header={<Hero eyebrow={`Team Head${S.user.team ? ' · ' + S.user.team : ''}`} title="Your team, in focus." sub="Assign work, follow projects and clear approvals." />}>
      <View style={{ marginTop: -44, paddingHorizontal: 20 }}><PunchCard me={ov.attendance.me} onChange={reload} /></View>
      <QuickActions title={os.S.permissions.hr ? 'HR actions' : 'Quick actions'} />
      <Tiles>{[
        <Stat key="p" icon="people" tone="ok" label="Team present" value={`${ov.attendance.team.filter(r => ['present', 'late'].includes(r.status)).length} / ${members.length}`} sub={`${ov.attendance.counts.on_leave} on leave`} />,
        <Stat key="o" icon="task" tone="warn" label="Open tasks" value={open.length} sub="You and your team" />,
        <Stat key="d" icon="alert" tone="nt" label="Overdue" value={overdue.length} sub="Past due date" />,
        <Stat key="w" icon="check" tone="info" label="Waiting for you" value={reviews.length + ov.waiting.length} sub={`${reviews.length} reviews · ${ov.waiting.length} leave`} />,
      ]}</Tiles>
      <Section title="Team workload" action="Team" onAction={() => go('/team')}>
        <List items={members} empty={<Empty text="No direct reports yet" sub="Reporting lines are set in People." />}
          render={(u, f) => { const n = open.filter(r => r.assigned_to === u.id).length; return <Li key={u.id} first={f} chev={false} left={<Avatar name={u.name} size={36} />} main={u.name} sub={`${n} open · ${overdue.filter(r => r.assigned_to === u.id).length} overdue`} right={<View style={{ width: 80 }}><Progress value={Math.min(100, n * 12)} /></View>} />; }} />
      </Section>
      <Section title="Leave waiting for you"><LeaveWaiting items={ov.waiting} /></Section>
      {unassigned.length > 0 && <Section title="Needs an owner">
        <Card>{unassigned.slice(0, 5).map((r, i) => <Li key={r.id} first={i === 0} onPress={() => openRecord(r)} left={<Mono name={os.clientName(r.client_id)} />} main={r.title} sub={`${os.clientName(r.client_id)} · ${os.date(r.due_date)}`} right={<Badge tone="pd" text="Assign" />} chev={false} />)}</Card>
      </Section>}
    </Page>
  );
}

export function MemberHome() {
  const os = useOS();
  const [ov, reload] = useApi('hr/overview');
  if (!os.S || !ov) return <Loading />;
  const S = os.S, today = os.today();
  const mine = os.records('task').filter(r => r.assigned_to === S.user.id && !['approved', 'published', 'archived'].includes(r.status)).sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9'));
  const cl = ov.balance.find(b => b.code === 'CL');
  const projects = os.records('project').filter(p => p.status === 'active' && (p.data.members || []).includes(S.user.id));
  return (
    <Page onRefresh={reload} topColor={C.peach} header={<Hero eyebrow={fmtDay(ov.attendance.date)} title={`Hello, ${S.user.name.split(' ')[0]}.`} sub="Your tasks and your day. Nothing else to dig through." />}>
      <View style={{ marginTop: -44, paddingHorizontal: 20 }}><PunchCard me={ov.attendance.me} onChange={reload} /></View>
      <QuickActions title={os.S.permissions.hr ? 'HR actions' : 'Quick actions'} />
      <Tiles>{[
        <Stat key="t" icon="task" tone="warn" label="My open tasks" value={mine.length} sub={`${mine.filter(r => r.due_date && r.due_date < today).length} overdue`} />,
        <Stat key="l" icon="leaf" tone="ok" label="Leave balance" value={cl ? cl.balance : '—'} sub="Casual leave left" />,
      ]}</Tiles>
      <Section title="My tasks" action="All" onAction={() => go('/mywork')}>
        <List items={mine.slice(0, 5)} empty={<Empty text="Your queue is clear" sub="New work appears here when it is assigned to you." />}
          render={(r, f) => <Li key={r.id} first={f} onPress={() => openRecord(r)} main={r.title} sub={`${os.clientName(r.client_id)} · ${os.date(r.due_date)}`} right={<Badge s={r.due_date && r.due_date < today ? 'changes_requested' : r.status} text={r.due_date && r.due_date < today ? 'Overdue' : undefined} />} />} />
      </Section>
      {projects.length > 0 && <Section title="My projects">
        <Card>{projects.map((p, i) => { const ts = os.records('task').filter(t => t.project_id === p.id && t.status !== 'archived'); const done = ts.filter(t => t.status === 'published').length; return <Li key={p.id} first={i === 0} chev={false} left={<Mono name={os.clientName(p.client_id)} />} main={p.title} sub={`${os.clientName(p.client_id)} · ${done} / ${ts.length} delivered`} right={<View style={{ width: 80 }}><Progress value={ts.length ? done / ts.length * 100 : 0} /></View>} />; })}</Card>
      </Section>}
      {ov.my_requests.length > 0 && <Section title="My leave" action="Leave" onAction={() => go(hrPage(os.S, 'leave'))}>
        <Card>{ov.my_requests.slice(0, 3).map((r, i) => <Li key={r.id} first={i === 0} chev={false} main={`${r.type} · ${leaveRange(r)}`} sub={`${r.code} · ${r.status === 'pending' ? 'waiting for ' + r.approver_name : r.status}`} right={<LeaveBadge s={r.status} />} />)}</Card>
      </Section>}
    </Page>
  );
}

