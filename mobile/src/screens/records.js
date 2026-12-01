// Clients, Performance, Agreements, Reports, Client funds and Monthly billing.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { openNew, openRecord, openSheet } from '../lib/nav';
import { exportCsv } from '../lib/device';
import { title } from '../lib/format';
import { Badge, Bar, Btn, Card, Empty, Hint, IconBtn, Li, List, Loading, Mono, Page, Row, Search, Section, Small, Stat, Stats, T, Top } from '../ui/kit';
import { Field, Select } from '../ui/form';
import { ProfileButton } from '../ui/parts';
import { C } from '../ui/theme';

function ClientFilter({ value, onChange }) {
  const os = useOS();
  if (os.S.user.client) return null;
  return <View style={{ paddingHorizontal: 20, paddingBottom: 4 }}><Select value={value} onChange={onChange} options={[['', 'All clients'], ...os.records('client').map(r => [r.id, r.title])]} /></View>;
}

const searchRows = (os, rows, q, client) => rows.filter(r => (!q || JSON.stringify([r.title, os.clientName(r.client_id)]).toLowerCase().includes(q.toLowerCase())) && (!client || r.client_id === +client));

export function ProjectRows({ ps }) {
  const os = useOS();
  return <List items={ps} empty={<Empty text="No engagements yet" sub="Add a project or retainer for a client." />}
    render={(p, first) => <Li key={p.id} first={first} onPress={() => openRecord(p)} main={p.title} sub={`${os.clientName(p.client_id)} · ${os.money(p.data.fee_minor)}`}
      right={<View style={{ alignItems: 'flex-end', gap: 4 }}><Badge s={p.data.kind || 'project'} /><Badge s={p.status} /></View>} />} />;
}

export function Clients() {
  const os = useOS();
  const [q, setQ] = useState('');
  if (!os.S) return <Loading />;
  const S = os.S;
  const list = os.records('client').filter(r => !q || r.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Clients" right={(S.permissions.manage || S.permissions.finance) && <IconBtn name="plus" label="Add client" onPress={() => openNew('client')} />} />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Every relationship, with the whole picture.</Small></View>
      <Search value={q} onChange={setQ} placeholder="Find a client…" />
      <View style={{ paddingHorizontal: 20, gap: 10 }}>
        {list.length ? list.map(r => {
          const ps = os.records('project').filter(p => p.client_id === r.id && p.status === 'active');
          const ts = os.records('task').filter(t => t.client_id === r.id && !['published', 'archived'].includes(t.status));
          return (
            <Pressable key={r.id} onPress={() => openRecord(r)} accessibilityRole="button" style={({ pressed }) => [{ backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 16 }, pressed && { opacity: 0.85 }]}>
              <Row style={{ justifyContent: 'space-between' }}><Mono name={r.title} size={44} /><Badge s={r.status} /></Row>
              <T w={600} size={16} style={{ marginTop: 12 }}>{r.title}</T>
              <Small>{r.data.company || r.data.contact || 'Client profile'}</Small>
              <Row style={{ marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.lineSoft, gap: 14 }}>
                <Small><T w={600} size={12}>{ps.length}</T> active engagements</Small>
                <Small><T w={600} size={12}>{ts.length}</T> open deliverables</Small>
                <T color={C.faint} style={{ marginLeft: 'auto' }}>↗</T>
              </Row>
            </Pressable>
          );
        }) : <Empty text="Your clients belong here" sub="Add your first client to get started." />}
      </View>
      <Section title="Work plans · projects & retainers" action={S.permissions.manage ? '+ Add' : ''} onAction={() => openNew('project')}>
        <Small style={{ marginTop: -6, marginBottom: 10 }}>WPD: approved scope, fees and monthly commitments.</Small>
        <ProjectRows ps={os.records('project')} />
      </Section>
    </Page>
  );
}

export function Performance() {
  const os = useOS();
  const [q, setQ] = useState('');
  const [client, setClient] = useState('');
  if (!os.S) return <Loading />;
  const cs = searchRows(os, os.records('campaign'), q, client);
  const spend = cs.reduce((n, r) => n + (r.data.spend_minor || 0), 0), leads = cs.reduce((n, r) => n + (r.data.leads || 0), 0);
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Performance" right={os.S.permissions.manage && <IconBtn name="plus" label="Add campaign" onPress={() => openNew('campaign')} />} />}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}><Small>Campaigns, measurement periods and results in one view.</Small></View>
      <Stats cols={3}>
        <Stat compact label="Spend" value={os.money(spend)} />
        <Stat compact label="Leads" value={leads} />
        <Stat compact label="Cost / lead" value={leads ? os.money(spend / leads) : '—'} />
      </Stats>
      <Search value={q} onChange={setQ} placeholder="Search performance…" />
      <ClientFilter value={client} onChange={setClient} />
      <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 10 }}>
        <Card highlight style={{ padding: 12 }}><T size={12} color={C.highlightText}>Metrics are entered manually or through the API. Connecting a webhook does not automatically sync an ad account.</T></Card>
        <List items={cs} empty={<Empty text="Make performance visible" sub="Add a campaign and its reporting period." />}
          render={(r, first) => (
            <Li key={r.id} first={first} onPress={() => openRecord(r)} main={r.title} sub={`${os.clientName(r.client_id)} · ${r.data.platform || 'Meta'} · ${os.date(r.data.period_start)} – ${os.date(r.data.period_end)}`} right={<Badge s={r.status} />}>
              <Row style={{ marginTop: 8, gap: 14 }}>
                <Small>Budget <T w={600} size={12}>{os.money(r.data.budget_minor)}</T></Small>
                <Small>Spend <T w={600} size={12}>{os.money(r.data.spend_minor)}</T></Small>
                <Small>Leads <T w={600} size={12}>{r.data.leads || 0}</T></Small>
              </Row>
            </Li>
          )} />
      </View>
    </Page>
  );
}

export function Agreements({ tab }) {
  const os = useOS();
  const [q, setQ] = useState('');
  const [client, setClient] = useState('');
  if (!os.S) return <Loading />;
  const rs = searchRows(os, os.records('agreement'), q, client);
  const header = tab
    ? <Top eyebrow="Clear scope, shared expectations" title="Agreements" right={<ProfileButton />} />
    : <Bar title="Agreements" right={!os.S.user.client && <IconBtn name="plus" label="Draft agreement" onPress={() => openNew('agreement')} />} />;
  return (
    <Page onRefresh={os.refresh} header={header}>
      <View style={{ paddingHorizontal: 20, paddingTop: tab ? 6 : 0 }}><Small>Draft → internal approval → client review → acceptance. Every revision stays traceable.</Small></View>
      <Search value={q} onChange={setQ} placeholder="Search agreements…" />
      <ClientFilter value={client} onChange={setClient} />
      <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
        <List items={rs} empty={<Empty text="Start with a clear agreement" sub={os.S.user.client ? 'Agreements shared with you appear here.' : 'Create a draft and send it to the client portal.'} />}
          render={(r, first) => <Li key={r.id} first={first} onPress={() => openRecord(r)} main={r.title} sub={`${os.clientName(r.client_id)} · Revision ${r.data.revision || 1} · ${os.money(r.data.fee_minor)}`} right={<Badge s={r.status} />} />} />
      </View>
    </Page>
  );
}

export function Reports({ tab }) {
  const os = useOS();
  const [q, setQ] = useState('');
  const [client, setClient] = useState('');
  if (!os.S) return <Loading />;
  const rs = searchRows(os, os.records('report'), q, client);
  const header = tab
    ? <Top eyebrow="Make progress visible" title="Reports" right={<ProfileButton />} />
    : <Bar title="Reports" right={!os.S.user.client && <IconBtn name="plus" label="Create report" onPress={() => openNew('report')} />} />;
  return (
    <Page onRefresh={os.refresh} header={header}>
      <View style={{ paddingHorizontal: 20, paddingTop: tab ? 6 : 0 }}><Small>Monthly and project reports, with a frozen snapshot when published.</Small></View>
      <Search value={q} onChange={setQ} placeholder="Search reports…" />
      <ClientFilter value={client} onChange={setClient} />
      <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 12 }}>
        {rs.length ? rs.map(r => (
          <Pressable key={r.id} onPress={() => openRecord(r)} accessibilityRole="button" style={({ pressed }) => [{ backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 12, overflow: 'hidden' }, pressed && { opacity: 0.85 }]}>
            <View style={{ backgroundColor: C.ink, padding: 16, minHeight: 130, justifyContent: 'space-between' }}>
              <T w={700} size={13} color="#fff">onespace<T w={700} size={13} color={C.brand}>.</T></T>
              <View>
                <T size={12} color="#d6d3cf">{os.clientName(r.client_id)}</T>
                <T w={600} size={20} color="#fff" style={{ marginTop: 2 }}>{r.title}</T>
                <T size={12} color="#d6d3cf" style={{ marginTop: 4 }}>{os.date(r.data.period_start)} — {os.date(r.data.period_end)}</T>
              </View>
            </View>
            <Row style={{ justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 16 }}>
              <T w={600} size={13}>{r.data.kind === 'project' ? 'Project report' : 'Monthly report'}</T><Badge s={r.status} />
            </Row>
          </Pressable>
        )) : <Empty text="Give progress a clear story" sub={os.S.user.client ? 'Reports shared with you appear here.' : 'Publish delivery outcomes, recorded metrics and next steps.'} />}
        {tab && <Hint>Reports include delivery evidence your account manager chose to share, such as published links and screenshots.</Hint>}
      </View>
    </Page>
  );
}

export function Funds() {
  const os = useOS();
  const [client, setClient] = useState('');
  if (!os.S) return <Loading />;
  const S = os.S;
  const rows = S.ledger.filter(r => !client || +r.client_id === +client);
  const balance = rows.reduce((n, r) => n + (+r.amount_minor), 0);
  const deposits = rows.filter(r => r.kind === 'deposit').reduce((n, r) => n + (+r.amount_minor), 0);
  const spent = rows.filter(r => ['spend', 'tax'].includes(r.kind)).reduce((n, r) => n - (+r.amount_minor), 0);
  const csv = () => exportCsv('onespace-client-funds.csv', [['Date', 'Client', 'Type', 'Amount minor', 'Currency', 'Note'], ...rows.map(r => [r.entry_date, os.clientName(r.client_id), r.kind, r.amount_minor, r.currency, r.note])]).catch(e => os.toast(e.message, true));
  return (
    <Page onRefresh={os.refresh}
      header={<Bar title="Client funds" right={<>{!S.user.client && <IconBtn name="share" label="Export CSV" onPress={csv} />}{S.permissions.finance && <IconBtn name="plus" label="Record entry" onPress={() => openNew('ledger', { client_id: client })} />}</>} />}>
      <View style={{ paddingHorizontal: 20, paddingTop: 6 }}>
        <Card highlight={balance < 0} style={{ paddingVertical: 18, paddingHorizontal: 16 }}>
          <Small>Available balance</Small>
          <T w={600} size={30} ls={-1} style={{ marginTop: 2 }}>{os.money(balance)}</T>
          <Small style={{ marginTop: 6 }}>Advertising deposits, spend, tax and refunds. Separate from agency fees. Includes corrections and refunds.</Small>
        </Card>
      </View>
      <View style={{ height: 10 }} />
      <Stats>
        <Stat label="Deposits received" value={os.money(deposits)} sub="Original deposit entries" />
        <Stat label="Spend & tax recorded" value={os.money(spent)} sub="Original entries before reversals" />
      </Stats>
      <View style={{ height: 10 }} />
      <ClientFilter value={client} onChange={setClient} />
      <Section title="Funds ledger">
        <Small style={{ marginTop: -6, marginBottom: 10 }}>Corrections create a reversal. Original entries stay visible.</Small>
        <List items={rows} empty={<Empty text="A clean ledger" sub="Record client deposits before recording ad spend." />}
          render={(r, first) => {
            const canReverse = S.permissions.finance && r.kind !== 'reversal' && !S.ledger.some(l => +l.reversal_of === +r.id);
            return (
              <Li key={r.id} first={first} chev={false} main={r.note || title(r.kind)} sub={`${os.date(r.entry_date)} · ${os.clientName(r.client_id)}${r.external_id ? ' · ' + r.external_id : ''}`}
                right={<View style={{ alignItems: 'flex-end', gap: 4 }}><T w={600} color={+r.amount_minor > 0 ? C.calmText : C.ink}>{os.money(r.amount_minor)}</T><Badge s={r.kind} /></View>}>
                {canReverse && <Btn small variant="text" label="Reverse" style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} onPress={() => openSheet('reverse', { id: r.id })} />}
              </Li>
            );
          }} />
      </Section>
    </Page>
  );
}

export function Billing() {
  const os = useOS();
  const [month, setMonth] = useState('');
  const [client, setClient] = useState('');
  const [data, setData] = useState(null);
  const m = os.S && /^\d{4}-\d{2}$/.test(month) ? month : os.today().slice(0, 7);
  const fetchMonth = useCallback(() => api('billing?month=' + encodeURIComponent(m) + '&client_id=' + encodeURIComponent(client)), [m, client]);
  const load = async () => { try { setData(await fetchMonth()); } catch (e) { os.toast(e.message, true); } };
  useEffect(() => {
    let live = true;
    fetchMonth().then(d => { if (live) setData(d); }).catch(e => os.toast(e.message, true));
    return () => { live = false; };
  }, [fetchMonth, os.S]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!os.S) return <Loading />;
  const rows = data?.rows || [], extras = rows.filter(r => r.work_kind === 'additional_billable');
  const total = s => extras.filter(r => r.invoice_status === s).reduce((n, r) => n + r.amount_minor, 0);
  const groups = Array.from(new Set(rows.map(r => r.client_id))).map(id => { const rr = rows.filter(r => r.client_id === id); return { id, name: rr[0].client_name, rows: rr }; });
  const csv = () => exportCsv('onespace-billing-' + m + '.csv', [['Month', 'Client', 'Task ID', 'Work', 'Category', 'Amount minor', 'Invoice status', 'Invoice reference'], ...rows.map(r => [r.service_month, r.client_name, r.task_code, r.title, r.work_kind, r.amount_minor, r.invoice_status, r.invoice_reference])]).catch(e => os.toast(e.message, true));
  return (
    <Page onRefresh={load} header={<Bar title="Monthly billing" right={<IconBtn name="share" label="Export CSV" onPress={csv} />} />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Track additional work and invoice references. Tax invoices are issued in your accounting system.</Small></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Service month" type="month" value={month || m} onChange={setMonth} /></View>
        <View style={{ flex: 1 }}><Select label="Client" value={client} onChange={setClient} options={[['', 'All clients'], ...os.records('client').map(r => [r.id, r.title])]} /></View>
      </View>
      <View style={{ height: 14 }} />
      {!data ? <Loading text="Loading the selected month…" /> : <>
        <Stats cols={3}>
          <Stat compact label="To invoice" value={os.money(total('to_invoice'))} warn={total('to_invoice') > 0} />
          <Stat compact label="Invoiced" value={os.money(total('invoiced'))} />
          <Stat compact label="Complimentary" value={rows.filter(r => r.work_kind === 'complimentary').length} />
        </Stats>
        {groups.length ? groups.map(g => {
          const extra = g.rows.filter(r => r.work_kind !== 'committed');
          return (
            <Section key={g.id} title={g.name} right={<T w={600} size={13}>{os.money(g.rows.filter(r => r.invoice_status === 'to_invoice').reduce((n, r) => n + r.amount_minor, 0))} to invoice</T>}>
              <Small style={{ marginTop: -6, marginBottom: 10 }}>{g.rows.filter(r => r.work_kind === 'committed').length} committed · {g.rows.filter(r => r.work_kind === 'complimentary').length} complimentary</Small>
              <List items={extra} empty={<Card style={{ padding: 14 }}><Small>No additional work this month.</Small></Card>}
                render={(r, first) => (
                  <Li key={r.id} first={first} chev={false} main={r.title} sub={`${r.task_code} · ${title(r.status)}`}
                    right={<View style={{ alignItems: 'flex-end', gap: 4 }}><T w={600}>{os.money(r.amount_minor)}</T><Badge s={r.invoice_status} /></View>}>
                    <Row style={{ marginTop: 6, flexWrap: 'wrap' }}>
                      <Badge s={r.work_kind} />
                      {!!r.invoice_reference && <Small>{r.invoice_reference}</Small>}
                      {r.work_kind === 'additional_billable' && <Btn small label="Update" style={{ marginLeft: 'auto' }} onPress={() => openSheet('billing', { key: os.stash(r) })} />}
                    </Row>
                  </Li>
                )} />
            </Section>
          );
        }) : <View style={{ padding: 20 }}><Empty text="No work in this month" sub="Task service month determines where additional work appears." /></View>}
      </>}
    </Page>
  );
}

