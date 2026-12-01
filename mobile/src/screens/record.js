// Record detail for every type (Details dialog in the web app): client, engagement,
// deliverable, campaign, agreement, report, connection and automation.
import { useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { openEdit, openNew, openRecord, openSheet } from '../lib/nav';
import { openLink, printHtml, sharePdf } from '../lib/device';
import { agreementHtml, reportHtml } from '../lib/printdoc';
import { taskCode, title } from '../lib/format';
import { editState, workflowActions } from '../lib/logic';
import { Badge, Bar, Btn, Card, DetailGrid, Empty, H1, H2, Hint, IconBtn, Li, List, Loading, Page, Prose, Row, Section, Small, T } from '../ui/kit';
import { Check, Field, FormError, useSubmit } from '../ui/form';
import { ApprovalHistory, DeliveryPlan, ReportContent, ScopeSummary } from '../ui/parts';
import { ProjectRows } from './records';
import { C } from '../ui/theme';

export function RecordDetail() {
  const { id } = useLocalSearchParams();
  const os = useOS();
  if (!os.S) return <Loading />;
  const r = os.record(id);
  if (!r) return (
    <Page header={<Bar title="Not available" />}>
      <View style={{ padding: 20 }}><Empty text="This record is not available" sub="It may have been archived, or it is not shared with you." /></View>
    </Page>
  );
  return <Detail r={r} />;
}

function Detail({ r }) {
  const os = useOS(), S = os.S;
  const client = S.user.client;
  const actions = workflowActions(S, r);
  const { editable, locked, canRevise } = editState(S, r);
  const printable = ['report', 'agreement'].includes(r.type);
  const decide = client && ((r.type === 'task' && r.status === 'client_review') || (r.type === 'agreement' && r.status === 'sent'));

  const runWorkflow = async kind => {
    if (kind === 'revise') {
      const result = await os.act(() => api('workflow/' + r.id, { version: r.version, action: 'revise' }), null);
      if (result) openEdit({ type: result.type, id: result.id });
      return;
    }
    openSheet('workflow', { id: r.id, kind });
  };
  const timer = action => os.act(() => api('timer', action === 'start' ? { action, task_id: r.id } : { action }), action === 'start' ? 'Timer started.' : 'Time saved.');
  const doc = () => (r.type === 'report' ? reportHtml(os, r) : agreementHtml(os, r));
  const printMenu = () => {
    if (Platform.OS === 'web') { printHtml(r.title, doc()).catch(e => os.toast(e.message, true)); return; }
    Alert.alert(r.title, undefined, [
      { text: 'Print', onPress: () => printHtml(r.title, doc()).catch(e => os.toast(e.message, true)) },
      { text: 'Share as PDF', onPress: () => sharePdf(r.title, doc()).catch(e => os.toast(e.message, true)) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const primary = actions.find(a => a.primary);
  const secondary = [
    ...actions.filter(a => a !== primary).map(a => <Btn key={a.kind} label={a.label} variant={a.text ? 'text' : 'default'} onPress={() => runWorkflow(a.kind)} />),
    editable && !locked && <Btn key="edit" icon="edit" label="Edit details" onPress={() => openEdit(r)} />,
    canRevise && <Btn key="revise" label="Create revision" onPress={() => runWorkflow('revise')} />,
    r.type === 'task' && !client && (S.timer ? <Btn key="timer" icon="stop" label="Stop timer" onPress={() => timer('stop')} /> : <Btn key="timer" icon="play" label="Start timer" onPress={() => timer('start')} />),
    printable && <Btn key="print" icon="printer" label="Print / save PDF" onPress={printMenu} />,
  ].filter(Boolean);

  const barTitle = r.type === 'task' ? taskCode(r) : ({ client: 'Client', project: 'Engagement', campaign: 'Campaign', agreement: 'Agreement', report: 'Report', connection: 'Connection', automation: 'Automation' })[r.type] || title(r.type);
  const footer = decide ? null : primary ? <Btn variant="primary" label={primary.label} style={{ flex: 1 }} onPress={() => runWorkflow(primary.kind)} /> : null;

  return (
    <Page onRefresh={os.refresh} footer={footer}
      header={<Bar title={barTitle} right={printable ? <IconBtn name="printer" label="Print or share" plain onPress={printMenu} /> : editable && !locked ? <IconBtn name="edit" label="Edit details" plain onPress={() => openEdit(r)} /> : null} />}>
      <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge s={r.status} />
          <Small>{r.type !== 'client' ? os.clientName(r.client_id) + ' · ' : ''}Record v{r.version}</Small>
        </Row>
        <H1 size={24} style={{ marginTop: 10 }}>{r.title}</H1>
      </View>
      <Body r={r} />
      <DeliveryPlan r={r} />
      {!client && ['agreement', 'project', 'task', 'report'].includes(r.type) && (
        <Section title="Approval route"><ApprovalHistory r={r} /></Section>
      )}
      {decide && <Decision r={r} />}
      {secondary.length > 0 && (
        <View style={{ paddingHorizontal: 20, paddingTop: 18, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {secondary.map(b => <View key={b.key} style={{ flexGrow: 1, flexBasis: '45%' }}>{b}</View>)}
        </View>
      )}
    </Page>
  );
}

function Body({ r }) {
  const os = useOS(), S = os.S, d = r.data, client = S.user.client;
  const pad = children => <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>{children}</View>;
  switch (r.type) {
    case 'client': {
      const open = os.records('task').filter(t => t.client_id === r.id && !['published', 'archived'].includes(t.status));
      return <>
        {pad(<DetailGrid pairs={[['Contact', d.contact], ['Email', d.email], ['Phone', d.phone], ['Company', d.company], d.tax_id && ['GST / tax ID', d.tax_id], d.website && ['Website', d.website], ['Client portal', d.portal_enabled ? 'Active' : 'Inactive']]} />)}
        {!!d.internal_notes && <Section title="Internal notes"><Card style={{ padding: 16 }}><Prose>{d.internal_notes}</Prose></Card></Section>}
        <Section title="Projects & retainers" action={S.permissions.manage ? '+ Add' : ''} onAction={() => openNew('project', { client_id: r.id })}>
          <ProjectRows ps={os.records('project').filter(p => p.client_id === r.id)} />
        </Section>
        <Section title="Open deliverables" action={S.permissions.manage ? '+ Add' : ''} onAction={() => openNew('task', { client_id: r.id })}>
          <List items={open} empty={<Card style={{ padding: 14 }}><Small>No open deliverables.</Small></Card>}
            render={(t, first) => <Li key={t.id} first={first} onPress={() => openRecord(t)} main={t.title} sub={`${taskCode(t)} · ${os.date(t.due_date)}`} right={<Badge s={t.status} />} />} />
        </Section>
      </>;
    }
    case 'project': return <>
      {pad(<DetailGrid pairs={[['Type', title(d.kind)], ['Agency fee', os.money(d.fee_minor)], ['Start', os.date(d.start_date)], ['End', os.date(d.end_date)], ['Owner', os.person(r.assigned_to)], ['Budgeted hours', d.hour_budget || 0], ['Agreement', d.agreement_id ? os.record(d.agreement_id)?.title || '#' + d.agreement_id : title(d.agreement_policy || 'required')], ['Renewal day', d.renewal_day || '—']]} />)}
      <Section title="Scope"><Card style={{ padding: 16 }}><Prose>{d.scope || 'No scope added.'}</Prose></Card></Section>
      {d.kind === 'retainer' && <Section title="WPD · monthly commitments"><Card style={{ padding: 16, paddingTop: 8 }}>{(d.monthly_deliverables || []).length ? <ScopeSummary lines={d.monthly_deliverables} /> : <Small style={{ paddingTop: 8 }}>No monthly commitments yet.</Small>}</Card></Section>}
      {(d.members || []).length > 0 && <Section title="Project team"><Card style={{ padding: 16 }}><T>{d.members.map(m => os.person(m)).join(', ')}</T></Card></Section>}
    </>;
    case 'task': {
      const money = !client && (S.permissions.manage || S.permissions.finance);
      return <>
        <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>
          <Row style={{ flexWrap: 'wrap' }}>
            <Badge s={d.work_kind || 'committed'} />
            {money && <><T w={600}>{os.money(d.amount_minor)}</T><Badge s={d.invoice_status || 'not_required'} />{!!d.invoice_reference && <Small>{d.invoice_reference}</Small>}</>}
          </Row>
        </View>
        {pad(<DetailGrid pairs={[['Work stream', d.channel || 'Organic'], ['Due', os.date(r.due_date)], ...(client ? [] : [['Owner', os.person(r.assigned_to)], ['Estimate', (d.estimate_minutes || 0) + ' minutes']])]} />)}
        <Section title="Brief">
          <Card style={{ padding: 16, gap: 12 }}>
            <Prose>{d.description || 'No brief added.'}</Prose>
            {d.asset_url ? <Btn label="Open work for review ↗" onPress={() => openLink(d.asset_url)} /> : <Small>No review asset linked yet.</Small>}
          </Card>
        </Section>
        {!!d.feedback && <Section title="Client feedback"><Card style={{ padding: 16 }}><Prose>{d.feedback}</Prose></Card></Section>}
        {!!d.decision_name && <View style={{ paddingHorizontal: 20 }}><Hint>Decision by {d.decision_name} · {d.decided_at}</Hint></View>}
        {!client && !!d.billing_note && <Section title="Billing note"><Card style={{ padding: 16 }}><Prose>{d.billing_note}</Prose></Card></Section>}
      </>;
    }
    case 'campaign': return pad(<DetailGrid pairs={[...['platform', 'objective', 'period_start', 'period_end', 'leads', 'conversions', 'impressions', 'clicks'].map(k => [title(k), k.startsWith('period') ? os.date(d[k]) : d[k] ?? '—']), ['Budget', os.money(d.budget_minor)], ['Spend', os.money(d.spend_minor)], ['Revenue', os.money(d.revenue_minor)]]} />);
    case 'agreement': return <AgreementBody r={r} />;
    case 'report': return pad(<ReportContent r={r} />);
    case 'automation': return (
      <Section title="Rule">
        <Card style={{ padding: 16, gap: 8 }}>
          <T>When <T w={600}>{d.trigger}</T> for {d.filter_type}{d.filter_status ? ' in ' + d.filter_status : ''}:</T>
          {(d.actions || []).map((a, i) => <T key={i} color={C.body}>{i + 1}. {title(a.type)} {a.to || a.title || a.status || ''}</T>)}
        </Card>
      </Section>
    );
    case 'connection': return pad(<DetailGrid pairs={[['Provider', d.provider || 'Custom API'], ['Last test', d.last_http_code ? 'HTTP ' + d.last_http_code : 'Not tested'], ['Endpoint', d.endpoint], ['Credentials', d.has_secret ? 'Stored securely' : 'None']]} />);
    default: return null;
  }
}

function AgreementBody({ r }) {
  const os = useOS(), d = r.data;
  const [full, setFull] = useState(false);
  const long = String(d.body || '').length > 900;
  return <>
    <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
      <DetailGrid pairs={[['Agreement revision', d.revision || 1, d.previous_revision_id ? 'Previous version: #' + d.previous_revision_id : ''], ['Fee', os.money(d.fee_minor)], d.party_name && ['Other party', d.party_name], d.start_date && ['Period', os.date(d.start_date) + (d.end_date ? ' – ' + os.date(d.end_date) : '')]]} />
    </View>
    <Section title="Scope">
      <Card style={{ padding: 16, gap: 4 }}>
        {!!d.scope && <Prose>{d.scope}</Prose>}
        <ScopeSummary lines={d.monthly_deliverables} />
        {!d.scope && !(d.monthly_deliverables || []).length && <Small>No scope added.</Small>}
      </Card>
    </Section>
    <Section title="Terms">
      <Card style={{ padding: 16, backgroundColor: '#fffdfa' }}>
        <Prose>{long && !full ? String(d.body).slice(0, 900) + '…' : d.body || 'No terms added.'}</Prose>
        {long && <Pressable onPress={() => setFull(f => !f)} style={{ marginTop: 10 }} accessibilityRole="button"><T w={500} size={13} color={C.activeText}>{full ? 'Show less' : 'Read full terms'}</T></Pressable>}
      </Card>
    </Section>
    {!!d.decision_name && <View style={{ paddingHorizontal: 20, paddingTop: 14 }}><Card highlight style={{ padding: 14 }}><T size={13} color={C.highlightText}>{title(r.status)} by {d.decision_name} · {d.decided_at}{d.feedback ? '\n' + d.feedback : ''}</T></Card></View>}
    {!!d.document_hash && <View style={{ paddingHorizontal: 20 }}><Hint>Document SHA-256: {d.document_hash}</Hint></View>}
  </>;
}

// Client decision on a deliverable or an agreement (DecisionForm in the web app).
function Decision({ r }) {
  const os = useOS();
  const [decision, setDecision] = useState('approve');
  const [name, setName] = useState(os.S.user.name);
  const [feedback, setFeedback] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const submit = useSubmit(async () => {
    if (!confirmed) throw Error('Confirm that you have reviewed this version.');
    await api(`records/${r.id}/decision`, { name, feedback, decision, version: r.version });
    await os.refresh();
    os.toast('Saved successfully.');
  });
  const agreement = r.type === 'agreement';
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 18 }}>
      <Card style={{ padding: 16, gap: 12 }}>
        <H2>Your decision</H2>
        <Row>
          {[['approve', agreement ? 'Accept agreement' : 'Approve work'], ['changes', 'Request changes']].map(([v, l]) => (
            <Pressable key={v} onPress={() => setDecision(v)} accessibilityRole="radio" accessibilityState={{ selected: decision === v }}
              style={{ flex: 1, minHeight: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderColor: decision === v ? C.activeLine : C.input, backgroundColor: decision === v ? C.active : C.paper }}>
              <T w={decision === v ? 600 : 400} size={13} color={decision === v ? C.activeText : C.body} center>{l}</T>
            </Pressable>
          ))}
        </Row>
        <Field label="Your full name" value={name} onChange={setName} required />
        <Field label="Feedback (required for changes)" multiline rows={4} value={feedback} onChange={setFeedback} />
        <Check label="I have reviewed this version and confirm my decision." value={confirmed} onChange={setConfirmed} />
        {agreement && <Small>Acceptance records your name, the time, this version and its document fingerprint.</Small>}
        <FormError error={submit.error} />
        <Btn variant="primary" label="Submit decision" busy={submit.busy} onPress={submit.run} />
      </Card>
    </View>
  );
}
