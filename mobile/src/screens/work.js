// Delivery screens: My work, Delivery (list + board), Monthly delivery, Needs attention and
// the client portal's Work tab.
import { useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useOS } from '../lib/os';
import { openNew, openRecord, openSheet } from '../lib/nav';
import { CHANNELS, statusMap, taskCode, title } from '../lib/format';
import { completed, ready, risk } from '../lib/logic';
import { Badge, Bar, Btn, Card, Empty, Eyebrow, H2, IconBtn, Li, List, Loading, Page, Row, Search, Section, Segmented, Small, Stat, Stats, T, Top, Chips, Hint } from '../ui/kit';
import { Field, Select } from '../ui/form';
import { DeliveryRow, ProfileButton, TaskRow } from '../ui/parts';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';

export function MyWork() {
  const os = useOS();
  if (!os.S) return <Loading />;
  const S = os.S, mine = [];
  for (const r of os.records('task').filter(x => !completed(x))) {
    const p = r.data.delivery;
    for (const s of p?.steps || []) if (+s.user_id === S.user.id && ready(s, p)) mine.push({ r, s });
  }
  const owned = os.records('task').filter(r => r.assigned_to === S.user.id && !completed(r));
  return (
    <Page onRefresh={os.refresh} header={<Top eyebrow="Your next action" title="My work" sub="A clear brief, your part, and the next handover." right={<ProfileButton />} />}>
      <View style={{ height: 14 }} />
      <Stats cols={3}>
        <Stat compact label="Ready for me" value={mine.length} />
        <Stat compact label="I coordinate" value={owned.length} />
        <Stat compact label="Attention" value={owned.filter(r => risk(os, r).length).length} warn={owned.some(r => risk(os, r).length)} />
      </Stats>
      <Section title="Ready for you">
        {mine.length ? (
          <View style={{ gap: 12 }}>
            {mine.map(({ r, s }) => (
              <Card key={r.id + ':' + s.id} style={{ padding: 16, gap: 8 }}>
                <Eyebrow>{os.clientName(r.client_id)} · {taskCode(r)}</Eyebrow>
                <H2 size={18}>{s.label}</H2>
                <Pressable onPress={() => openRecord(r)} accessibilityRole="link"><T w={500} color={C.activeText}>{r.title} ↗</T></Pressable>
                <T size={13} color={C.body} numberOfLines={4}>{r.data.description || 'Open the task for its brief.'}</T>
                <Small>Due {os.date(s.due_date)} · {s.estimate_minutes || 0} estimated minutes</Small>
                <Row style={{ marginTop: 4 }}>
                  {s.status !== 'in_progress' && <Btn label="Start" style={{ flex: 1 }} onPress={() => openSheet('step', { id: r.id, a: 'start', step: s.id })} />}
                  <Btn variant="primary" label="Complete my part" style={{ flex: 1 }} onPress={() => openSheet('step', { id: r.id, a: 'finish_step', step: s.id })} />
                </Row>
              </Card>
            ))}
          </View>
        ) : <Empty text="Your queue is clear" sub="Released steps appear automatically when prerequisites are done." />}
      </Section>
      <Section title="Deliverables I coordinate">
        <List items={owned} render={(r, f) => <DeliveryRow key={r.id} r={r} first={f} />} empty={<Empty text="Nothing here" sub="Your work appears here when it is ready." />} />
      </Section>
    </Page>
  );
}

const GROUPS = { all: null, progress: ['in_progress', 'changes_requested'], review: ['internal_review', 'internal_approved', 'client_review'], planned: ['planned'], done: ['approved', 'published'] };

export function Delivery() {
  const os = useOS();
  const [f, setF] = useState({ query: '', client: '', status: '', channel: '', kind: '', invoice: '' });
  const [group, setGroup] = useState('all');
  const [view, setView] = useState('list');
  const [showFilters, setShowFilters] = useState(false);
  const { width } = useWindowDimensions();
  if (!os.S) return <Loading />;
  const S = os.S, set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const base = filterTasks(os.records('task'), f, os);
  const ts = group === 'all' ? base : base.filter(r => GROUPS[group].includes(r.status));
  const active = ['client', 'status', 'channel', 'kind', 'invoice'].filter(k => f[k]).length;
  const colW = Math.min(300, width - 80);
  return (
    <Page onRefresh={os.refresh}
      header={<Top eyebrow="Plan. Create. Review." title="Delivery" sub={S.user.client ? 'See what is in progress and approve work ready for you.' : 'Organic deliverables, creative work and project tasks.'}
        right={S.permissions.manage && <IconBtn name="plus" label="Add deliverable" onPress={() => openNew('task')} />} />}>
      <Search value={f.query} onChange={v => set('query', v)} placeholder="Search delivery…"
        right={<View><IconBtn name="filter" label={showFilters ? 'Hide filters' : 'Show filters'} onPress={() => setShowFilters(s => !s)} />{active > 0 && <View style={{ position: 'absolute', top: -4, right: -4, width: 18, height: 18, borderRadius: 9, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' }}><T w={600} size={10} color="#fff">{active}</T></View>}</View>} />
      {showFilters && (
        <View style={{ paddingHorizontal: 20, paddingBottom: 10 }}>
          <Card style={{ padding: 14, gap: 12 }}>
            <Select label="Client" value={f.client} onChange={v => set('client', v)} options={[['', 'All clients'], ...os.records('client').map(r => [r.id, r.title])]} />
            <Select label="Stage" value={f.status} onChange={v => set('status', v)} options={[['', 'Every stage'], ...statusMap.task]} />
            <Select label="Channel" value={f.channel} onChange={v => set('channel', v)} options={[['', 'Every channel'], ...CHANNELS.map(c => [c, c])]} />
            <Select label="Work category" value={f.kind} onChange={v => set('kind', v)} options={[['', 'All work categories'], ['committed', 'Committed scope'], ['additional_billable', 'Additional billable'], ['complimentary', 'Complimentary']]} />
            {!S.user.client && (S.permissions.manage || S.permissions.finance) && <Select label="Invoicing" value={f.invoice} onChange={v => set('invoice', v)} options={[['', 'All invoice statuses'], 'to_invoice', 'invoiced', 'not_required']} />}
            {active > 0 && <Btn variant="text" label="Clear filters" onPress={() => setF(p => ({ ...p, client: '', status: '', channel: '', kind: '', invoice: '' }))} />}
          </Card>
        </View>
      )}
      {view === 'list' && <Chips value={group} onChange={setGroup} items={[['all', `All ${base.length}`], ['progress', 'In progress'], ['review', 'Review'], ['planned', 'Planned'], ['done', 'Published']]} />}
      <Row style={{ paddingHorizontal: 20, paddingTop: 12, justifyContent: 'space-between' }}>
        <Small style={{ flex: 1 }}>{view === 'board' ? 'Swipe across stages' : `${ts.length} deliverables`}</Small>
        <Segmented value={view} onChange={setView} items={[['list', 'List'], ['board', 'Board']]} />
      </Row>
      {view === 'list' ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
          <List items={ts} render={(r, first) => <TaskRow key={r.id} r={r} first={first} />} empty={<Empty text="No deliverables in this view" sub="Add work or adjust your filters." />} />
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={colW + 12} decelerationRate="fast" contentContainerStyle={{ gap: 12, padding: 20, paddingTop: 14, alignItems: 'flex-start' }}>
          {statusMap.task.filter(x => x !== 'archived').map(s => {
            const cards = base.filter(r => r.status === s);
            return (
              <View key={s} style={{ width: colW, backgroundColor: C.column, borderRadius: 14, padding: 12, gap: 10, minHeight: 200 }}>
                <T w={600} size={13}>{title(s)} <T size={12} color={C.muted}>{cards.length}</T></T>
                {cards.map(r => (
                  <Pressable key={r.id} onPress={() => openRecord(r)} accessibilityRole="button" style={({ pressed }) => [{ backgroundColor: C.paper, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 12 }, pressed && { opacity: 0.8 }]}>
                    <Small>{os.clientName(r.client_id)}</Small>
                    <T w={600} style={{ marginTop: 2, marginBottom: 6 }}>{r.title}</T>
                    <Row style={{ justifyContent: 'space-between' }}><Small>{r.data.channel || 'Organic'}</Small><Small>{os.date(r.due_date)}</Small></Row>
                  </Pressable>
                ))}
              </View>
            );
          })}
        </ScrollView>
      )}
    </Page>
  );
}

function filterTasks(rows, f, os) {
  return rows.filter(r => (!f.query || JSON.stringify([r.title, taskCode(r), os.clientName(r.client_id), r.data.channel]).toLowerCase().includes(f.query.toLowerCase()))
    && (!f.client || r.client_id === +f.client) && (!f.status || r.status === f.status) && (!f.channel || r.data.channel === f.channel)
    && (!f.kind || (r.data.work_kind || 'committed') === f.kind) && (!f.invoice || r.data.invoice_status === f.invoice));
}

export function Monthly() {
  const os = useOS();
  const [month, setMonth] = useState('');
  const [client, setClient] = useState('');
  if (!os.S) return <Loading />;
  const m = /^\d{4}-\d{2}$/.test(month) ? month : os.today().slice(0, 7);
  const all = os.records('task').filter(r => r.status !== 'archived' && (!client || r.client_id === +client));
  const rows = all.filter(r => (r.data.service_month || r.due_date?.slice(0, 7)) === m);
  const carry = all.filter(r => (r.data.service_month || '') < m && r.data.service_month && !completed(r));
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Monthly delivery" />}
      footer={<Btn variant="primary" full label="Prepare monthly slots" style={{ flex: 1 }} onPress={() => openSheet('generate', { month: m })} />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Committed work, extra requests and carryovers. One deliverable counts once.</Small></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Service month" type="month" value={month || m} onChange={setMonth} /></View>
        <View style={{ flex: 1 }}><Select label="Client" value={client} onChange={setClient} options={[['', 'All clients'], ...os.records('client').map(r => [r.id, r.title])]} /></View>
      </View>
      <View style={{ height: 14 }} />
      <Stats>
        <Stat label="Committed" value={rows.filter(r => (r.data.work_kind || 'committed') === 'committed').length} sub="Original service month" />
        <Stat label="Completed" value={rows.filter(r => r.status === 'published').length} sub="Of this month’s slots, at any date" />
        <Stat label="Extra work" value={rows.filter(r => r.data.work_kind && r.data.work_kind !== 'committed').length} sub="Billable or complimentary" />
        <Stat label="Carryover pending" value={carry.length} sub="Earlier commitments still open" warn={carry.length > 0} />
      </Stats>
      <Section title={`${m} · Work plan`}>
        <Small style={{ marginTop: -6, marginBottom: 10 }}>Plan and release tasks individually.</Small>
        <List items={rows} render={(r, f) => <DeliveryRow key={r.id} r={r} first={f} />} empty={<Empty text="Nothing here" sub="Prepare monthly slots or add deliverables for this month." />} />
      </Section>
      {carry.length > 0 && (
        <Section title="Earlier work still pending">
          <Small style={{ marginTop: -6, marginBottom: 10 }}>Original service month stays unchanged.</Small>
          <List items={carry} render={(r, f) => <DeliveryRow key={r.id} r={r} first={f} />} />
        </Section>
      )}
    </Page>
  );
}

export function Attention() {
  const os = useOS();
  if (!os.S) return <Loading />;
  const rows = os.records('task').filter(r => risk(os, r).length);
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Needs attention" />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Resolve blockers, review leave conflicts and protect delivery dates.</Small></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
        <List items={rows} empty={<Empty text="Nothing needs attention" sub="Dates and blockers will appear here when action is needed." />}
          render={(r, first) => (
            <Li key={r.id} first={first} align="flex-start" chev={false} onPress={() => openRecord(r)}
              left={<View style={{ paddingTop: 2 }}><Icon name="alert" size={20} color={C.late} /></View>}
              main={r.title} sub={`${os.clientName(r.client_id)} · ${risk(os, r).join(' · ')}`}>
              {os.S.permissions.manage && <Btn small label="Review plan" style={{ alignSelf: 'flex-start', marginTop: 8 }} onPress={() => openSheet('plan', { id: r.id })} />}
            </Li>
          )} />
      </View>
    </Page>
  );
}

const PORTAL_GROUPS = [['all', 'All'], ['review', 'Needs approval'], ['progress', 'In progress'], ['done', 'Published']];

export function PortalWork() {
  const os = useOS();
  const [group, setGroup] = useState('all');
  const [query, setQuery] = useState('');
  if (!os.S) return <Loading />;
  const base = os.records('task').filter(r => !query || (r.title + ' ' + taskCode(r)).toLowerCase().includes(query.toLowerCase()));
  const rows = base.filter(r => group === 'all' || (group === 'review' ? r.status === 'client_review' : group === 'done' ? ['approved', 'published'].includes(r.status) : !['client_review', 'approved', 'published', 'archived'].includes(r.status)));
  return (
    <Page onRefresh={os.refresh} header={<Top eyebrow="Delivery" title="Your work" sub="See what is in progress and approve work ready for you." right={<ProfileButton />} />}>
      <Search value={query} onChange={setQuery} placeholder="Search your work…" />
      <Chips value={group} onChange={setGroup} items={PORTAL_GROUPS} />
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <List items={rows} empty={<Empty text="No deliverables in this view" sub="Shared work will appear here." />}
          render={(r, first) => <Li key={r.id} first={first} onPress={() => openRecord(r)} main={r.title} sub={`${taskCode(r)} · ${r.data.channel || 'Organic'} · ${os.date(r.due_date)}`} right={<Badge s={r.status} />} />} />
      </View>
      <View style={{ paddingHorizontal: 20 }}><Hint>Open an item in Client review to approve it or request changes.</Hint></View>
    </Page>
  );
}
