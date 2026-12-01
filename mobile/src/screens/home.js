// Home for the agency (overview dashboard) and for clients (portal home).
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { go, openNew, openRecord, openSheet } from '../lib/nav';
import { monthLong, taskCode } from '../lib/format';
import { reviewLabel, reviewsOf } from '../lib/logic';
import { Btn, Card, Dot, Empty, Fab, Li, List, Loading, Mono, Page, Progress, Row, Section, Small, Stat, Stats, T, Top } from '../ui/kit';
import { ProfileButton, TaskRow, TimerPill } from '../ui/parts';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';

export async function runRetainers(os) {
  await os.act(() => api('retainers/run', {}), r => `${r.created} deliverables created.`);
}

function useHomeData() {
  const os = useOS(), S = os.S, today = os.today();
  const all = os.records('task').filter(r => r.status !== 'archived'), month = today.slice(0, 7);
  const tasks = all.filter(r => (r.data.service_month || r.due_date?.slice(0, 7)) === month);
  const open = all.filter(r => !['approved', 'published'].includes(r.status));
  const overdue = open.filter(r => r.due_date && r.due_date < today);
  const reviews = reviewsOf(S);
  const due = [...open].sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')).slice(0, 7);
  const active = os.records('project').filter(r => r.status === 'active');
  const done = tasks.filter(r => r.status === 'published');
  const extras = tasks.filter(r => r.data.work_kind === 'additional_billable' && r.data.invoice_status === 'to_invoice');
  const hours = S.time.filter(t => t.work_date.startsWith(month)).reduce((n, t) => n + (+t.minutes), 0) / 60;
  return { os, S, today, month, tasks, open, overdue, reviews, due, active, done, extras, hours, period: monthLong(month), retainers: active.filter(p => p.data.kind === 'retainer') };
}

const DecisionRow = ({ r, first }) => {
  const os = useOS();
  return <Li first={first} onPress={() => openRecord(r)} left={<Mono accent />} main={r.title} sub={`${os.clientName(r.client_id)} · ${reviewLabel(r)}`} />;
};

export function AgencyHome() {
  const os = useOS();
  if (!os.S) return <Loading />;
  return <AgencyHomeBody />;
}

function AgencyHomeBody() {
  const { os, S, open, overdue, reviews, due, active, done, tasks, extras, hours, period, retainers, today } = useHomeData();
  const P = S.permissions;
  return (
    <Page onRefresh={os.refresh} fab={P.manage && <Fab onPress={() => openSheet('create')} />}
      header={<Top eyebrow={period} title="Your agency, in focus." sub="The work to move forward. The decisions to make today." right={<ProfileButton />} />}>
      <TimerPill />
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <Card highlight style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
          <Row><Dot color={C.primary} /><T w={600} style={{ flex: 1 }}>{overdue.length ? overdue.length + ' deliverables need attention' : 'Ready for a productive day'}</T>
            {P.manage && <Pressable onPress={() => openNew('client')} hitSlop={8}><T w={500} size={13} color={C.activeText}>Add client</T></Pressable>}</Row>
          <Small style={{ marginLeft: 15, marginTop: 4 }}>{os.records('client').filter(r => r.status === 'active').length} active clients · {active.length} engagements</Small>
        </Card>
      </View>
      <View style={{ height: 12 }} />
      <Stats>
        <Stat label="Due or overdue" value={open.filter(r => r.due_date && r.due_date <= today).length} sub={overdue.length + ' overdue'} warn={overdue.length > 0} />
        <Stat label="Awaiting approval" value={reviews.length} sub={os.records('agreement').filter(r => r.status === 'sent').length + ' agreements to decide'} />
        <Stat label="Published this period" value={done.length + ' / ' + tasks.length} sub={'Scheduled for ' + period} />
        <Stat label="Time this period" value={hours.toFixed(1) + ' h'} sub="Recorded team effort" />
      </Stats>
      <Section title="Next in delivery" action={os.allowed.includes('work') ? 'All delivery' : ''} onAction={() => router.navigate('/delivery')}>
        <List items={due} render={(r, first) => <TaskRow key={r.id} r={r} first={first} />}
          empty={<Empty text="No open deliverables" sub="Add a client, agree the scope, then plan delivery.">{P.manage && <Btn label="Plan a deliverable" onPress={() => openNew('task')} />}</Empty>} />
      </Section>
      <Section title="Decisions waiting" right={<View style={{ minWidth: 26, height: 26, borderRadius: 13, backgroundColor: C.active, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><T w={600} size={12} color={C.activeText}>{reviews.length}</T></View>}>
        <List items={reviews.slice(0, 5)} render={(r, first) => <DecisionRow key={r.id} r={r} first={first} />} empty={<Empty text="Nothing waiting" sub="Items needing a decision appear here." />} />
        {reviews.length > 5 && <Btn variant="text" label={`All ${reviews.length} in Approvals`} onPress={() => router.navigate('/approvals')} />}
      </Section>
      <Section title="Monthly commitments" action={P.manage ? 'Generate' : ''} onAction={() => runRetainers(os)}>
        <Small style={{ marginTop: -6, marginBottom: 10 }}>Planned scope versus published delivery · {period}</Small>
        <List items={retainers} empty={<Empty text="Commitments start with scope" sub="Add monthly quantities to an agreement or retainer." />}
          render={(p, first) => {
            const planned = (p.data.monthly_deliverables || []).reduce((n, i) => n + i.quantity, 0);
            const published = tasks.filter(t => t.project_id === p.id && (t.data.work_kind || 'committed') === 'committed' && t.status === 'published').length;
            return (
              <Li key={p.id} first={first} chev={false} onPress={() => openRecord(p)} left={<Mono name={os.clientName(p.client_id)} />} main={os.clientName(p.client_id)} sub={p.title}
                right={<View style={{ width: 86, alignItems: 'flex-end' }}><T w={600} size={13}>{planned ? published + ' / ' + planned : 'Set scope'}</T><View style={{ width: 86, marginTop: 6 }}><Progress value={planned ? published / planned * 100 : 0} /></View></View>} />
            );
          }} />
      </Section>
      <Section title="Additional work" action={P.manage || P.finance ? 'Billing' : ''} onAction={() => go('/billing')}>
        <Card style={{ padding: 16, gap: 10 }}>
          <Row gap={10}>
            <View style={{ flex: 1 }}><Small>Billable extras</Small><T w={600} size={22}>{tasks.filter(r => r.data.work_kind === 'additional_billable').length}</T></View>
            <View style={{ flex: 1 }}><Small>Complimentary</Small><T w={600} size={22}>{tasks.filter(r => r.data.work_kind === 'complimentary').length}</T></View>
          </Row>
          {(P.manage || P.finance) && (
            <Row style={{ borderTopWidth: 1, borderTopColor: C.lineSoft, paddingTop: 10 }}>
              <Small style={{ flex: 1 }}>Waiting to invoice · {extras.length} tasks</Small>
              <T w={600}>{os.money(extras.reduce((n, t) => n + (t.data.amount_minor || 0), 0))}</T>
            </Row>
          )}
          {extras.slice(0, 3).map(t => (
            <Pressable key={t.id} onPress={() => openRecord(t)} accessibilityRole="link"><T w={500} size={13} color={C.activeText}>{taskCode(t)} · {t.title}</T></Pressable>
          ))}
        </Card>
      </Section>
    </Page>
  );
}

export function PortalHome() {
  const os = useOS();
  if (!os.S) return <Loading />;
  return <PortalHomeBody />;
}

function PortalHomeBody() {
  const { os, S, tasks, done } = useHomeData();
  const waiting = S.records.filter(r => (r.type === 'task' && r.status === 'client_review') || (r.type === 'agreement' && r.status === 'sent'));
  const first = S.user.name.split(' ')[0];
  const balance = S.ledger.reduce((n, r) => n + (+r.amount_minor), 0);
  const tiles = [
    os.allowed.includes('work') && ['list', 'Delivery', 'Progress and approvals', () => router.navigate('/portal/work')],
    os.allowed.includes('agreements') && ['doc', 'Agreements', 'Scope and terms', () => router.navigate('/portal/agreements')],
    os.allowed.includes('campaigns') && ['chart', 'Performance', 'Campaign results', () => go('/performance')],
    os.allowed.includes('funds') && ['money', 'Client funds', 'Balance ' + os.money(balance), () => go('/funds')],
    os.allowed.includes('reports') && ['chart', 'Reports', 'Shared progress reports', () => router.navigate('/portal/reports')],
  ].filter(Boolean);
  return (
    <Page onRefresh={os.refresh} header={<Top eyebrow="Your client portal" title={`Welcome, ${first}.`} sub="Review your agreement, follow delivery and approve work." right={<ProfileButton />} />}>
      <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
        <Card highlight style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
          <Row><Dot color={C.primary} /><T w={600}>{waiting.length ? `${waiting.length} item${waiting.length > 1 ? 's' : ''} need your decision` : 'A clear view of your work'}</T></Row>
          <Small style={{ marginLeft: 15, marginTop: 4 }}>Only the sections shared with you appear here.</Small>
        </Card>
      </View>
      <Section title="Waiting for you">
        <List items={waiting} empty={<Empty text="Nothing waiting" sub="Work ready for your approval appears here." />}
          render={(r, f) => <Li key={r.id} first={f} onPress={() => openRecord(r)} left={<Mono accent />} main={r.title} sub={r.type === 'agreement' ? 'Agreement waiting for acceptance' : 'Creative ready for your approval'} />} />
      </Section>
      <View style={{ height: 12 }} />
      <Stats>
        <Stat label="Delivered this month" value={done.length + ' / ' + tasks.length} sub="Published / planned" />
        <Stat label="Reports available" value={os.records('report').filter(r => r.status === 'published').length} sub="Shared by your account manager" />
      </Stats>
      {!!tiles.length && (
        <Section title="Your workspace">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {tiles.map(([icon, t, sub, onPress]) => (
              <Pressable key={t} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ width: '48%', flexGrow: 1, minHeight: 96, padding: 14, gap: 6, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 12 }, pressed && { opacity: 0.8 }]}>
                <Icon name={icon} size={20} color={C.activeText} />
                <T w={600}>{t}</T>
                <Small>{sub}</Small>
              </Pressable>
            ))}
          </View>
        </Section>
      )}
      {os.allowed.includes('agreements') && (
        <Section title="Your next step">
          <Card style={{ padding: 16, gap: 10 }}>
            <T color={C.body}>Review your agreement before delivery begins. You can accept the current version or send feedback to your account manager.</T>
            <Btn label="View agreements ↗" onPress={() => router.navigate('/portal/agreements')} />
          </Card>
        </Section>
      )}
    </Page>
  );
}

