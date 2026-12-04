// Approvals queue and the More menu.
import { Image, View } from 'react-native';
import { router } from 'expo-router';
import { useOS } from '../lib/os';
import { go, hrPage, openRecord, openSheet } from '../lib/nav';
import { ROLE_LABEL, title } from '../lib/format';
import { LeaveBadge, leaveRange, useApi } from './hr';
import { risk } from '../lib/logic';
import { Badge, Card, Empty, Eyebrow, Li, List, Loading, Page, Section, Small, Stat, Stats, T, Top } from '../ui/kit';
import { ProfileButton, ProfilePhoto } from '../ui/parts';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';

const logo = require('../../assets/mindstory-logo.png');

export function Approvals() {
  const os = useOS();
  const [leave] = useApi('hr/leave/requests?status=pending');
  if (!os.S) return <Loading />;
  const S = os.S;
  const pending = S.records.filter(r => r.data.approval?.status === 'pending');
  const mine = pending.filter(r => r.data.approval.steps[r.data.approval.cursor]?.user_id === S.user.id);
  const readyRows = S.records.filter(r => r.status === 'internal_approved');
  const leaveMine = (leave?.requests || []).filter(r => r.can_decide);
  const row = (r, first) => {
    const a = r.data.approval, s = a.steps[a.cursor];
    return <Li key={r.id} first={first} onPress={() => openRecord(r)} main={r.title} sub={`${title(r.type)} · ${os.clientName(r.client_id)} · Waiting for ${s.name} (${s.label})`} right={<Badge tone="nt" text={`${a.cursor + 1} / ${a.steps.length}`} />} />;
  };
  return (
    <Page onRefresh={os.refresh} header={<Top eyebrow="Clear ownership" title="Approvals" sub="Review the exact version submitted. Each step belongs to a named person." right={<ProfileButton />} />}>
      <View style={{ height: 14 }} />
      <Stats cols={3}>
        <Stat compact label="Waiting for me" value={mine.length + (leaveMine.length)} warn={mine.length + leaveMine.length > 0} />
        <Stat compact label="In progress" value={pending.length} />
        <Stat compact label="Ready to share" value={readyRows.length} />
      </Stats>
      {leaveMine.length > 0 && <Section title="Leave waiting for you">
        <List items={leaveMine} render={(r, first) => <Li key={'lv' + r.id} first={first} onPress={() => openSheet('leave-review', { k: os.stash(r) })} main={`${r.employee_name} · ${r.type} · ${leaveRange(r)}`} sub={`Leave · ${r.code} · ${r.days} day(s)`} right={<LeaveBadge s={r.status} />} />} />
      </Section>}
      <Section title="Your review queue">
        <List items={mine} render={row} empty={<Empty text="Nothing waiting here" sub="Submitted items appear here for the named approvers." />} />
      </Section>
      <Section title="All visible submissions">
        <List items={pending} render={row} empty={<Empty text="No open submissions" sub="Submitted items appear here while review is pending." />} />
      </Section>
      {readyRows.length > 0 && (
        <Section title="Ready to share / activate">
          <List items={readyRows} render={(r, first) => <Li key={r.id} first={first} onPress={() => openRecord(r)} main={r.title} sub={`${os.clientName(r.client_id)} · every internal step done`} right={<Badge s="internal_approved" />} />} />
        </Section>
      )}
    </Page>
  );
}

// Tinted icon circles for the More menu (Option B design).
const TINT = {
  folder: ['#fff4d6', '#7a5600'], chat: ['#f1ebfb', '#5b3f99'], sun: ['#e6f3f3', '#1f6363'],
  leaf: ['#eaf1ff', '#2f55a8'], key: ['#1b1d21', '#ffffff'], task: ['#fff0e4', '#9a4a07'], receipt: ['#f1f2f4', '#50555c'],
  grid: ['#eaf1ff', '#2f55a8'], alert: ['#fff0e4', '#9a4a07'], people: ['#e8f5ec', '#22693a'], chart: ['#f1ebfb', '#5b3f99'],
  doc: ['#fff4d6', '#7a5600'], money: ['#e6f3f3', '#1f6363'], clock: ['#eaf1ff', '#2f55a8'], shield: ['#f1f2f4', '#50555c'], gear: ['#f1f2f4', '#50555c'],
};

function Item({ icon, label, sub, count, path, first, later }) {
  if (later) return <Li first={first} chev={false} left={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#f1f2f4', alignItems: 'center', justifyContent: 'center', opacity: 0.6 }}><Icon name={icon} size={19} color="#50555c" /></View>} main={label} sub={sub} right={<Badge tone="nt" text="Later" />} />;
  return (
    <Li first={first} onPress={() => go(path)}
      left={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: (TINT[icon] || TINT.gear)[0], alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={19} color={(TINT[icon] || TINT.gear)[1]} /></View>}
      main={label} sub={sub}
      right={count ? <View style={{ backgroundColor: C.primary, borderRadius: 10, minWidth: 22, alignItems: 'center', paddingHorizontal: 7, paddingVertical: 2 }}><T w={700} size={11.5} color="#fff">{count}</T></View> : null} />
  );
}

export function More() {
  const os = useOS();
  if (!os.S) return <Loading />;
  const S = os.S, a = os.allowed;
  const attention = os.records('task').filter(r => risk(os, r).length).length;
  const agency = [
    a.includes('monthly') && { icon: 'grid', label: 'Monthly delivery', sub: 'Commitments by service month', path: '/monthly' },
    a.includes('attention') && { icon: 'alert', label: 'Needs attention', sub: 'Blockers, overdue, leave conflicts', path: '/attention', count: attention || '' },
    a.includes('clients') && { icon: 'people', label: 'Clients', sub: 'Relationships and work plans', path: '/clients' },
    a.includes('campaigns') && { icon: 'chart', label: 'Performance', sub: 'Campaigns and results', path: '/performance' },
    a.includes('agreements') && { icon: 'doc', label: 'Agreements', sub: 'Drafts, approvals, acceptance', path: '/agreements' },
    a.includes('funds') && { icon: 'money', label: 'Client funds', sub: 'Deposits, spend, reversals', path: '/funds' },
    a.includes('billing') && { icon: 'money', label: 'Monthly billing', sub: 'Additional work to invoice', path: '/billing' },
    a.includes('reports') && { icon: 'chart', label: 'Reports', sub: 'Monthly and project reports', path: '/reports' },
  ].filter(Boolean);
  const role = S.user.role;
  const hr = [
    a.includes('myteam') && { icon: 'people', label: 'My team', sub: 'Members, workload, who is in', path: '/team' },
    a.includes('team') && role !== 'hr' && { icon: 'people', label: 'Employees', sub: 'People, roles, teams and managers', path: '/people' },
    a.includes('attendance') && { icon: 'clock', label: 'Attendance', sub: role === 'member' ? 'Punch in and out' : 'Today and history', path: hrPage(S, 'attendance') },
    a.includes('leave') && { icon: 'leaf', label: 'Leave', sub: 'Balance, requests and apply', path: hrPage(S, 'leave'), count: S.hr?.leave_waiting || '' },
    a.includes('payroll') && { icon: 'receipt', label: 'Payroll', sub: 'Salaries and monthly payslips', path: '/payroll' },
    a.includes('payslips') && { icon: 'receipt', label: 'Payslips', sub: 'Your monthly payslips', path: '/payslips' },
    a.includes('documents') && { icon: 'folder', label: 'Documents', sub: 'Letters, ID proofs and policies', path: '/documents', count: S.hr?.quick?.documents || '' },
    a.includes('opinions') && { icon: 'chat', label: 'Opinions', sub: 'Polls, surveys and ideas', path: '/opinions', count: S.hr?.quick?.opinions || '' },
    a.includes('holidays') && { icon: 'sun', label: 'Holidays', sub: 'Holiday list and optional days', path: '/holidays' },
    role === 'hr' && { icon: 'receipt', label: 'Claims', sub: 'Coming later', path: '', later: true },
  ].filter(Boolean);
  const ops = [
    a.includes('roles') && { icon: 'key', label: 'Roles & permissions', sub: 'Who sees what', path: '/roles' },
    a.includes('approvals') && ['hr', 'member'].includes(role) && { icon: 'check', label: 'Approvals', sub: 'Items routed to you', path: '/approvals' },
    a.includes('mywork') && ['hr', 'head'].includes(role) && { icon: 'task', label: 'My work', sub: 'Your own tasks', path: '/mywork' },
    a.includes('time') && { icon: 'clock', label: 'Time', sub: 'Timer and logged effort', path: '/time' },
    a.includes('audit') && { icon: 'shield', label: 'Audit trail', sub: 'Who did what', path: '/audit' },
    a.includes('settings') && { icon: 'gear', label: 'Settings', sub: 'Workflows, approvals, automations', path: '/settings' },
  ].filter(Boolean);
  return (
    <Page onRefresh={os.refresh}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 6 }}>
        <Image source={logo} accessibilityLabel="Mindstory" style={{ height: 34, width: 56 }} resizeMode="contain" />
        <View style={{ flex: 1 }}><T w={600}>{S.settings.agency}</T><Small>Agency account</Small></View>
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>
        <Card style={{ backgroundColor: C.peach, borderColor: C.peach }}><Li first onPress={() => go('/profile')} left={<ProfilePhoto size={48} />} main={S.user.name} sub={<Small color={C.peachText} style={{ marginTop: 2 }}>{(ROLE_LABEL[S.user.role] || 'Team account') + (S.user.team ? ' · ' + S.user.team : '') + ' · My profile'}</Small>} /></Card>
      </View>
      {agency.length > 0 && <><Eyebrow style={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 8 }}>Your agency</Eyebrow>
        <View style={{ paddingHorizontal: 20 }}><Card>{agency.map((x, i) => <Item key={x.path} {...x} first={i === 0} />)}</Card></View></>}
      {hr.length > 0 && <><Eyebrow style={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 8 }}>People &amp; HR</Eyebrow>
        <View style={{ paddingHorizontal: 20 }}><Card>{hr.map((x, i) => <Item key={x.label} {...x} first={i === 0} />)}</Card></View></>}
      {ops.length > 0 && <><Eyebrow style={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 8 }}>Operations</Eyebrow>
        <View style={{ paddingHorizontal: 20 }}><Card>{ops.map((x, i) => <Item key={x.path} {...x} first={i === 0} />)}</Card></View></>}
      <View style={{ paddingHorizontal: 20, paddingTop: 20, gap: 6 }}>
        <Card><Li first onPress={os.logout} chev={false} left={<Icon name="logout" size={20} color={C.late} />} main="Sign out" mainColor={C.late} /></Card>
        <Small style={{ textAlign: 'center', marginTop: 12 }}>onespace · By Mindstory · v{S.version}</Small>
      </View>
    </Page>
  );
}

export const openApprovals = () => router.navigate('/approvals');
