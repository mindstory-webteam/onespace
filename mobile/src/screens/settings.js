// Settings and its sub-screens: approval flows, agreement templates, delivery workflows and
// the working calendar, automations, integrations and recurring work.
import { useState } from 'react';
import { View } from 'react-native';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { go, openEdit, openNew, openRecord, openSheet } from '../lib/nav';
import { title } from '../lib/format';
import { APPROVAL_MODULES, cfgOf, staffOf } from '../lib/logic';
import { Avatar, Badge, Bar, Btn, Card, Empty, Eyebrow, Hint, IconBtn, Li, List, Loading, Page, Row, Section, Small, T } from '../ui/kit';
import { Field, FormError, Multi, Select, useSubmit } from '../ui/form';
import { Disclosure } from '../ui/parts';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';
import { runRetainers } from './home';

const tile = (icon, accent) => <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: accent ? C.active : C.mono, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={18} color={accent ? C.activeText : C.monoText} /></View>;

export function Settings() {
  const os = useOS();
  const S = os.S;
  const [f, setF] = useState(() => S ? { agency: S.settings.agency, currency: S.settings.currency, daily_hours: String(S.settings.daily_hours ?? 8), timezone: S.settings.timezone, deliverable_types: S.settings.deliverable_types || os.deliverableOptions().join('\n') } : {});
  const save = useSubmit(async () => { await api('settings', f); await os.refresh(); os.toast('Saved successfully.'); });
  if (!S) return <Loading />;
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const flows = S.approval_flows?.modules || {};
  const cfg = cfgOf(S);
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter((_, i) => cfg.working_days.includes(i + 1));
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Settings" />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Agency defaults, integrations, automations and updates.</Small></View>
      <Eyebrow style={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 }}>Control centre</Eyebrow>
      <View style={{ paddingHorizontal: 20 }}>
        <Card>
          <Li first onPress={() => go('/approval-flows')} left={tile('check')} main="Approval flows" sub={Object.entries(APPROVAL_MODULES).map(([k, l]) => `${l} ${(flows[k] || []).length}`).join(' · ')} />
          <Li onPress={() => go('/templates')} left={tile('doc')} main="Agreement templates" sub={`${(S.templates || []).filter(t => t.active).length} active templates`} />
          <Li onPress={() => go('/delivery-workflows')} left={tile('list')} main="Delivery workflows" sub={`${cfg.templates.length} workflows · ${days.join(', ') || 'No working days'}`} />
          <Li onPress={() => go('/delivery-workflows')} left={tile('cal')} main="Working days & leave" sub={`${cfg.holidays.length} holidays · ${cfg.leave.length} leave entries`} />
        </Card>
      </View>
      <Eyebrow style={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 }}>Agency</Eyebrow>
      <View style={{ paddingHorizontal: 20 }}>
        <Card style={{ padding: 16, gap: 12 }}>
          <Field label="Agency name" value={f.agency} onChange={set('agency')} />
          <Row gap={10} style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Select label="Currency" value={f.currency} onChange={set('currency')} options={['INR', 'USD', 'EUR', 'GBP', 'AED'].map(c => [c, c])} /></View>
            <View style={{ flex: 1 }}><Field label="Daily hours" type="number" value={f.daily_hours} onChange={set('daily_hours')} /></View>
          </Row>
          <Field label="Timezone" value={f.timezone} onChange={set('timezone')} placeholder="Asia/Kolkata" />
          <Field label="Deliverable catalogue · one type per line" multiline rows={6} value={f.deliverable_types} onChange={set('deliverable_types')} />
          <Small>Dates follow the agency timezone. Currency locks after financial records are added.</Small>
          <FormError error={save.error} />
          <Btn variant="primary" label="Save defaults" busy={save.busy} onPress={save.run} />
        </Card>
      </View>
      <Eyebrow style={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 }}>Connections</Eyebrow>
      <View style={{ paddingHorizontal: 20 }}>
        <Card>
          <Li first onPress={() => go('/automations')} left={tile('bolt')} main="Automations" sub={`${os.records('automation').length} rules · ${S.jobs.length} recent jobs`} />
          <Li onPress={() => go('/automations')} left={tile('link')} main="Integrations hub" sub={`${os.records('connection').length} reusable HTTPS endpoints`} />
        </Card>
      </View>
      <Section title="Recurring work">
        <Card style={{ padding: 16, gap: 10 }}>
          <T size={13} color={C.body}>Active retainers prepare unplanned slots once per month. Use Monthly delivery to plan future months, choose dates and release ready work. Running again does not duplicate slots.</T>
          <Btn label="Generate due deliverables" onPress={() => runRetainers(os)} />
          <Small>Past months are not automatically backfilled.</Small>
          <Disclosure label="Recent activity">
            {S.audit.length ? S.audit.slice(0, 15).map(a => <Small key={a.id} style={{ marginTop: 4 }}>{a.action} · {a.created_at} UTC</Small>) : <Small>No activity yet.</Small>}
          </Disclosure>
        </Card>
      </Section>
      <Section title="Updates" right={<Badge s="current" />}>
        <Card style={{ padding: 16, gap: 6 }}>
          <T w={600}>Installed version {S.version}</T>
          <T size={13} color={C.body}>Install each release as one complete update: replace the backend and frontend folders, reinstall dependencies and rebuild the frontend. Client records stay in the database in backend/data. Back up that folder first.</T>
          <Small>See “Updating” in the README for the exact commands. Mobile app updates ship through the app stores or EAS Update.</Small>
        </Card>
      </Section>
    </Page>
  );
}

let flowKey = 0;

export function ApprovalFlows() {
  const os = useOS();
  const S = os.S;
  const [routes, setRoutes] = useState(() => Object.fromEntries(Object.keys(APPROVAL_MODULES).map(k => [k, (S?.approval_flows?.modules[k] || []).map(s => ({ key: ++flowKey, label: s.label, user_id: s.user_id }))])));
  const save = useSubmit(async () => {
    await api('approval-flows', { version: S.approval_flows?.version || 1, modules: Object.fromEntries(Object.entries(routes).map(([k, rows]) => [k, rows.map(r => ({ label: r.label, user_id: +r.user_id }))])) });
    await os.refresh();
    os.toast('Saved successfully.');
  });
  if (!S) return <Loading />;
  const update = (k, fn) => setRoutes(r => ({ ...r, [k]: fn(r[k]) }));
  const people = [[0, 'Choose a person'], ...os.teamOptions().slice(1)];
  return (
    <Page header={<Bar title="Approval flows" />} footer={<Btn variant="primary" label="Save approval flows" busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}><Small>All steps are required in order. Choose actual people, even if their role changes. If a submitter is explicitly named, they may approve that step; choose another person for independent review. Empty routes block submission. Existing submissions keep their original route.</Small></View>
      <View style={{ paddingHorizontal: 20, gap: 12 }}>
        {Object.entries(APPROVAL_MODULES).map(([k, l]) => (
          <Card key={k} style={{ padding: 14, gap: 10 }}>
            <Row style={{ justifyContent: 'space-between' }}><T w={600} size={16}>{l}</T><Small>{routes[k].length} steps</Small></Row>
            {!routes[k].length && <Small color={C.late}>Not configured</Small>}
            {routes[k].map((row, i) => (
              <View key={row.key} style={{ gap: 8, paddingTop: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.lineSoft }}>
                <Row>
                  <Avatar name={String(i + 1)} size={28} />
                  <T w={600} style={{ flex: 1 }}>Step {i + 1}</T>
                  <IconBtn name="up" label="Move step up" plain size={18} onPress={() => update(k, rows => { if (!i) return rows; const n = [...rows]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} />
                  <IconBtn name="x" label="Remove step" plain size={18} onPress={() => update(k, rows => rows.filter(x => x.key !== row.key))} />
                </Row>
                <Field label="Step name" value={row.label} onChange={v => update(k, rows => rows.map(x => x.key === row.key ? { ...x, label: v } : x))} />
                <Select label="Approver" value={row.user_id || 0} onChange={v => update(k, rows => rows.map(x => x.key === row.key ? { ...x, user_id: v } : x))} options={people} />
              </View>
            ))}
            <Btn label="+ Add step" onPress={() => update(k, rows => [...rows, { key: ++flowKey, label: 'Review', user_id: 0 }])} />
          </Card>
        ))}
        <FormError error={save.error} />
      </View>
    </Page>
  );
}

export function Templates() {
  const os = useOS();
  if (!os.S) return <Loading />;
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Agreement templates" right={<IconBtn name="plus" label="Add template" onPress={() => openSheet('template')} />} />}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}><Small>Changes affect future drafts. Existing agreements retain their wording and template version.</Small></View>
      <View style={{ paddingHorizontal: 20 }}>
        <List items={os.S.templates || []} empty={<Empty text="No templates yet" sub="Add reusable agreement wording." />}
          render={(t, first) => <Li key={t.id} first={first} onPress={() => openSheet('template', { tid: t.id })} left={tile('doc')} main={t.title} sub={`Version ${t.version} · ${t.active ? 'Active' : 'Inactive'}`} />} />
      </View>
    </Page>
  );
}

let leaveKey = 0;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function DeliveryWorkflows() {
  const os = useOS();
  const c = os.S ? cfgOf(os.S) : null;
  const [days, setDays] = useState(() => c?.working_days || []);
  const [sats, setSats] = useState(() => c?.saturdays_off || []);
  const [holidays, setHolidays] = useState(() => (c?.holidays || []).join('\n'));
  const [leave, setLeave] = useState(() => (c?.leave || []).map(l => ({ key: ++leaveKey, ...l })));
  const save = useSubmit(async () => {
    await api('delivery/config', { ...cfgOf(os.S), working_days: days.map(Number).sort(), saturdays_off: sats.map(Number).sort(), holidays: holidays.split(/\s+/).filter(Boolean), leave: leave.map(({ key, ...l }) => ({ ...l, user_id: +l.user_id })) });
    await os.refresh();
    os.toast('Saved successfully.');
  });
  if (!os.S) return <Loading />;
  const staff = staffOf(os.S);
  const setL = (key, k, v) => setLeave(rows => rows.map(r => r.key === key ? { ...r, [k]: v } : r));
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Delivery workflows" />} footer={<Btn variant="primary" label="Save calendar" busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Set defaults once. Account managers adjust dates and people per task.</Small></View>
      <Section title="Workflows" action="+ Add" onAction={() => openSheet('delivery-template')}>
        <List items={c.templates} empty={<Empty text="No workflows yet" sub="Add a delivery workflow to plan tasks." />}
          render={(t, first) => <Li key={t.id} first={first} onPress={() => openSheet('delivery-template', { tid: t.id })} main={t.title} sub={`${t.steps.length} steps · ${t.client_approval ? 'Client signoff required' : 'Internal approval'}${t.types.length ? ' · ' + t.types.join(', ') : ''}`} />} />
      </Section>
      <Section title="Working calendar">
        <Card style={{ padding: 16, gap: 14 }}>
          <Multi label="Working days" value={days} onChange={setDays} options={DAY_NAMES.map((d, i) => [i + 1, d])} />
          <Multi label="Saturdays off each month" value={sats} onChange={setSats} options={[1, 2, 3, 4, 5].map(i => [i, ['1st', '2nd', '3rd', '4th', '5th'][i - 1]])} />
          <Field label="Holiday dates (YYYY-MM-DD, one per line)" multiline rows={4} value={holidays} onChange={setHolidays} />
        </Card>
      </Section>
      <Section title="Team leave" action="+ Add leave" onAction={() => setLeave(rows => [...rows, { key: ++leaveKey, user_id: 0, from: os.today(), to: os.today() }])}>
        {leave.length ? (
          <View style={{ gap: 10 }}>
            {leave.map(l => (
              <Card key={l.key} style={{ padding: 14, gap: 10 }}>
                <Select label="Person" value={l.user_id || 0} onChange={v => setL(l.key, 'user_id', v)} options={staff} />
                <Row gap={10}>
                  <View style={{ flex: 1 }}><Field label="From" type="date" value={l.from} onChange={v => setL(l.key, 'from', v)} /></View>
                  <View style={{ flex: 1 }}><Field label="To" type="date" value={l.to} onChange={v => setL(l.key, 'to', v)} /></View>
                </Row>
                <Btn small variant="text" color={C.late} label="Remove" style={{ alignSelf: 'flex-start' }} onPress={() => setLeave(rows => rows.filter(x => x.key !== l.key))} />
              </Card>
            ))}
          </View>
        ) : <Card style={{ padding: 14 }}><Small>No leave recorded.</Small></Card>}
        <Hint>Calendar changes flag existing plans for review. They never silently move a publication date.</Hint>
        <FormError error={save.error} />
      </Section>
    </Page>
  );
}

export function Automations() {
  const os = useOS();
  const [testing, setTesting] = useState(0);
  if (!os.S) return <Loading />;
  const S = os.S;
  async function test(r) {
    setTesting(r.id);
    try { const out = await api(`connections/${r.id}/test`, {}); await os.refresh(); os.toast(`Endpoint responded: HTTP ${out.http_code}`, !out.ok); }
    catch (e) { os.toast(e.message, true); } finally { setTesting(0); }
  }
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Automations" />}>
      <View style={{ paddingHorizontal: 20 }}><Small>When something happens, run a set of actions. Actions retry on failure and never auto-approve client work.</Small></View>
      <Section title="Rules" action="+ Create rule" onAction={() => openNew('automation')}>
        <List items={os.records('automation')} empty={<Empty text="Let routine work happen" sub="Create a trigger, choose conditions and add actions." />}
          render={(r, first) => <Li key={r.id} first={first} onPress={() => openRecord(r)} left={tile('bolt', true)} main={r.title}
            sub={`${title(r.data.trigger?.replaceAll('.', ' '))} · ${r.data.filter_type}${r.data.filter_status ? ' is ' + title(r.data.filter_status) : ''} → ${(r.data.actions || []).map(a => title(a.type)).join(', ')}`} right={<Badge s={r.status} />} />} />
      </Section>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <Btn icon="play" label="Run pending jobs" onPress={() => os.act(() => api('automations/run', {}), 'Pending jobs processed.')} />
      </View>
      <Section title={`Recent jobs (${S.jobs.length})`}>
        <List items={S.jobs.slice(0, 20)} empty={<Card style={{ padding: 14 }}><Small>No jobs yet.</Small></Card>}
          render={(j, first) => <Li key={j.id} first={first} chev={false} main={`#${j.id} · ${title(j.status)}`} sub={`${j.attempts} attempts${j.last_error ? ' · ' + j.last_error : ''}`} right={<Badge s={j.status} />} />} />
        <Hint>Jobs run on the server’s background worker every hour, or immediately with Run pending jobs. Configure SMTP before relying on scheduled emails.</Hint>
      </Section>
      <Section title="Integrations hub" action="+ Add" onAction={() => openNew('connection')}>
        <List items={os.records('connection')} empty={<Empty text="Connect once, reuse everywhere" sub="Add your own API or automation webhook." />}
          render={(r, first) => (
            <Li key={r.id} first={first} chev={false} left={tile('link')} main={r.title} sub={`${r.data.provider || 'Custom API'} · ${r.data.last_http_code ? 'Last test: HTTP ' + r.data.last_http_code : 'Not tested'}`}
              right={<Row gap={0}><Btn small variant="text" label="Test" busy={testing === r.id} onPress={() => test(r)} /><Btn small variant="text" label="Edit" onPress={() => openEdit(r)} /></Row>} />
          )} />
        <Hint>Native Meta, Google and Zoho sync adapters are not included in this version. Use the REST API (see /api/docs) for external access.</Hint>
      </Section>
    </Page>
  );
}
