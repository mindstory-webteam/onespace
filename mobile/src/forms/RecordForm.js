// Create / edit any record type (RecordEditor in the web app), with the same fields,
// defaults, conversions and status rules.
import { useState } from 'react';
import { View } from 'react-native';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { closeSheet, openSheet } from '../lib/nav';
import { confirm } from '../lib/device';
import { SCOPE_STREAMS, CHANNELS, dataValue, statusMap, title, uniq } from '../lib/format';
import { taskStages } from '../lib/logic';
import { Btn, Card, H2, Hint, IconBtn, Row, Small, T } from '../ui/kit';
import { Check, Field, FormError, Group, Multi, Select, Sheet, Two, useSubmit } from '../ui/form';
import { ReportEvidence } from '../ui/parts';
import { C } from '../ui/theme';

let rowKey = 0;
const hex = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
const lineId = () => 'line_' + hex() + hex() + hex() + hex();
const scopeRow = (a = {}) => ({ key: ++rowKey, id: a.id || lineId(), title: a.title || 'Social media creative', quantity: String(a.quantity || 1), channel: a.channel || 'Organic', estimate_minutes: String(a.estimate_minutes ?? 60), components: a.components || '' });
const ACTION_DEFAULTS = { email: { to: '', subject: 'Onespace: {{title}}', message: '{{title}} is now {{status}}.' }, webhook: { connection_id: '' }, update_status: { status: 'in_progress' }, create_task: { title: 'Follow up', days: 1 } };
const actionRow = (a = { type: 'create_task' }) => ({ key: ++rowKey, ...ACTION_DEFAULTS[a.type], ...a });

const DEFAULTS = {
  client: { company: '', contact: '', email: '', phone: '', tax_id: '', website: '', internal_notes: '', portal_enabled: false, agreement_first: true, portal_sections: ['agreement', 'task', 'report'] },
  project: { agreement_policy: 'required', existing_agreement_url: '', existing_agreement_date: '', exception_reason: '', agreement_id: 0, kind: 'project', fee_minor: 0, start_date: '@today', end_date: '', hour_budget: 0, renewal_day: 1, scope: '', members: [] },
  task: { channel: 'Organic', priority: 'normal', deliverable: 'Social media creative', estimate_minutes: 60, work_kind: 'committed', service_month: '@month', amount_minor: 0, invoice_status: 'not_required', invoice_reference: '', billing_note: '', description: '', asset_url: '' },
  campaign: { platform: 'Meta', objective: '', account_id: '', external_campaign_id: '', period_start: '@today', period_end: '@today', budget_minor: 0, spend_minor: 0, revenue_minor: 0, leads: 0, conversions: 0, impressions: 0, clicks: 0 },
  agreement: { template_id: '', template_version: '', party_type: 'client', party_name: '', party_email: '', start_date: '@today', end_date: '', party_address: '', payment_terms: '', engagement_kind: 'retainer', revision: 1, fee_minor: 0, scope: '', body: '' },
  report: { kind: 'monthly', period_start: '@first', period_end: '@today', summary: '', next_steps: '' },
  connection: { provider: 'Custom webhook', endpoint: '', secret: '', description: '' },
  automation: { trigger: 'status.changed', filter_type: 'task', filter_status: '' },
};

export function RecordForm({ type, id, defaults = {} }) {
  const os = useOS(), S = os.S;
  const r = id ? os.record(id) : null;
  const d = r?.data || {};
  const today = os.today();
  const [b, setB] = useState(() => ({
    title: r?.title || '', client_id: r?.client_id || defaults.client_id || '', project_id: r?.project_id || 0,
    assigned_to: r?.assigned_to || 0, due_date: r?.due_date || '', status: r?.status || statusMap[type][0], visible: !!r?.visible,
  }));
  const [dv, setDv] = useState(() => {
    const out = {};
    for (const [k, def] of Object.entries(DEFAULTS[type] || {})) {
      let v = d[k] ?? (def === '@today' ? today : def === '@month' ? today.slice(0, 7) : def === '@first' ? today.slice(0, 8) + '01' : def);
      if (k.endsWith('_minor')) v = String((+v || 0) / 100);
      else if (typeof v === 'number') v = String(v);
      if (k === 'secret') v = '';
      if (k === 'members') v = (v || []).map(Number);
      out[k] = v;
    }
    return out;
  });
  const [scope, setScope] = useState(() => (d.monthly_deliverables || []).map(scopeRow));
  const [actions, setActions] = useState(() => (d.actions || [{ type: 'create_task', title: 'Follow up', days: 1 }]).map(actionRow));
  const [snap, setSnap] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const setBase = k => v => setB(p => ({ ...p, [k]: v }));
  const set = k => v => setDv(p => ({ ...p, [k]: v }));

  function payload() {
    const data = {};
    for (const [k, v] of Object.entries(dv)) {
      if (['members', 'portal_sections'].includes(k)) continue;
      if (type === 'client' && ['portal_enabled', 'agreement_first'].includes(k) && !S.permissions.team) continue;
      data[k] = typeof v === 'boolean' ? v : dataValue(k, v);
    }
    if (type === 'client' && S.permissions.team) data.portal_sections = dv.portal_sections;
    if (type === 'project') data.members = dv.members.map(Number);
    if (['project', 'agreement'].includes(type)) data.monthly_deliverables = scope.map(({ key, ...l }) => ({ ...l, quantity: +l.quantity, estimate_minutes: +l.estimate_minutes }));
    if (type === 'automation') data.actions = actions.map(({ key, ...a }) => ({ ...a, ...(a.days !== undefined ? { days: +a.days } : {}), ...(a.connection_id !== undefined ? { connection_id: +a.connection_id } : {}) }));
    const out = { type, version: r?.version || 0, title: b.title, status: b.status, visible: b.visible ? 1 : 0, data };
    if (!['client', 'connection', 'automation'].includes(type)) { out.client_id = +b.client_id || 0; if (type !== 'project') out.project_id = +b.project_id || 0; }
    if (['project', 'task', 'campaign'].includes(type)) { out.assigned_to = +b.assigned_to || 0; out.due_date = b.due_date; }
    return out;
  }

  const save = useSubmit(async () => {
    if (!b.title.trim()) throw Error('Add a title first.');
    if (!['client', 'connection', 'automation', 'agreement'].includes(type) && !b.client_id) throw Error('Choose a client.');
    if (type === 'agreement' && b.client_id === '') throw Error('Choose a client or other party.');
    await api('records' + (r ? '/' + r.id : ''), payload());
    await os.refresh();
    os.toast('Saved successfully.');
    closeSheet();
  });

  function fillParty() {
    const rec = os.record(b.client_id);
    if (!rec) { save.setError('Select a client first.'); return; }
    setDv(p => ({ ...p, party_name: rec.data.company || rec.title, party_email: rec.data.email || '' }));
  }
  async function renderTemplate() {
    try {
      if (!dv.template_id) throw Error('Choose an agreement template first.');
      if (dv.body && !(await confirm('Replace wording?', 'Replace the current draft wording with this template?', 'Replace'))) return;
      const vars = { agency_name: S.settings.agency, party_name: dv.party_name, party_address: dv.party_address, party_email: dv.party_email, start_date: dv.start_date, end_date: dv.end_date, service_scope: dv.scope, fee: os.money(Math.round(Number(dv.fee_minor || 0) * 100)), payment_terms: dv.payment_terms, deliverables: scope.map(l => `${l.quantity} × ${l.title}${l.components ? ' — ' + l.components : ''}`).join('\n') };
      const result = await api('templates/render', { id: dv.template_id, variables: vars });
      setDv(p => ({ ...p, body: result.body, template_version: result.template_version }));
      os.toast('Terms filled. Review and edit before submission.');
    } catch (e) { save.setError(e.message); }
  }
  async function previewReport() {
    setPreviewing(true);
    try { const p = payload(); setSnap(await api('delivery/report-preview', { ...p.data, client_id: p.client_id, project_id: p.project_id })); }
    catch (e) { save.setError(e.message); } finally { setPreviewing(false); }
  }

  const statusOptions = type === 'task' ? (r ? (r.data.delivery ? taskStages(r.status).filter(x => x !== 'published') : taskStages(r.status)) : ['planned'])
    : type === 'project' ? (r ? [r.status, ...(['active', 'paused'].includes(r.status) ? ['paused', 'completed'] : [])] : ['draft'])
      : ['agreement', 'report'].includes(type) ? [r?.status || 'draft'] : statusMap[type] || [];
  const scopeEditor = label => (
    <View style={{ gap: 10 }}>
      {scope.map((row, i) => {
        const up = (k, v) => setScope(rows => rows.map(x => x.key === row.key ? { ...x, [k]: v } : x));
        return (
          <Card key={row.key} style={{ padding: 12, gap: 10, backgroundColor: '#f7f8fa', borderColor: '#eceef1' }}>
            <Row><T w={600} style={{ flex: 1 }}>Line {i + 1}</T><IconBtn name="x" label="Remove deliverable" plain size={18} onPress={() => setScope(rows => rows.filter(x => x.key !== row.key))} /></Row>
            <Select label="Deliverable type" value={row.title} onChange={v => up('title', v)} options={os.deliverableOptions(row.title).map(x => [x, x])} />
            <Two>
              <Field label="Quantity / month" type="int" value={row.quantity} onChange={v => up('quantity', v)} />
              <Field label="Minutes each" type="int" value={row.estimate_minutes} onChange={v => up('estimate_minutes', v)} />
            </Two>
            <Select label="Stream" value={row.channel} onChange={v => up('channel', v)} options={SCOPE_STREAMS.map(x => [x, x])} />
            <Field label="Components / scope split" multiline rows={2} value={row.components} onChange={v => up('components', v)} placeholder="For Basic SEO: keyword review, on-page checks, monthly report…" />
          </Card>
        );
      })}
      <Btn label={label} onPress={() => setScope(rows => [...rows, scopeRow()])} />
    </View>
  );
  const sections = [['agreement', 'Agreements'], ['project', 'Projects & scope'], ['task', 'Delivery & approvals'], ['campaign', 'Performance'], ['report', 'Reports'], ['funds', 'Client funds']];

  return (
    <Sheet title={(r ? 'Edit ' : 'New ') + title(type).toLowerCase()} footer={<>
      <Btn label="Cancel" onPress={() => closeSheet()} />
      <Btn variant="primary" label={'Save ' + title(type).toLowerCase()} busy={save.busy} style={{ flex: 1 }} onPress={save.run} />
    </>}>
      <Field label={type === 'client' ? 'Client name' : 'Title'} value={b.title} onChange={setBase('title')} required maxLength={240} />
      {!['client', 'connection', 'automation'].includes(type) && (
        <Select label="Client" required={type !== 'agreement'} value={b.client_id} onChange={setBase('client_id')}
          options={type === 'agreement' ? [['', 'Choose client or other party'], [0, 'Vendor / other party (no client portal)'], ...os.clientsOptions().slice(1)] : os.clientsOptions()} />
      )}
      {!['client', 'connection', 'automation', 'project'].includes(type) && (
        <Select label="Engagement (optional)" value={b.project_id} onChange={setBase('project_id')} options={[[0, 'No engagement'], ...os.records('project').map(p => [p.id, `${os.clientName(p.client_id)} · ${p.title}`])]} />
      )}
      {['project', 'task', 'campaign'].includes(type) && <Two>
        <Select label="Owner" value={b.assigned_to} onChange={setBase('assigned_to')} options={os.teamOptions()} />
        <Field label="Due date" type="date" value={b.due_date} onChange={setBase('due_date')} />
      </Two>}
      <Select label="Status" value={b.status} onChange={setBase('status')} options={uniq(statusOptions)} />

      {type === 'client' && <>
        <Two>
          <Field label="Company / legal name" value={dv.company} onChange={set('company')} />
          <Field label="Contact name" value={dv.contact} onChange={set('contact')} />
        </Two>
        <Field label="Email" type="email" value={dv.email} onChange={set('email')} />
        <Field label="Phone" type="tel" value={dv.phone} onChange={set('phone')} />
        <Field label="GST / tax ID (optional)" value={dv.tax_id} onChange={set('tax_id')} />
        <Hint>Email, mobile and tax ID must be unique, including archived clients. Use country codes; 10-digit mobile numbers default to India (+91).</Hint>
        {S.permissions.team && <Group title="Client portal">
          <Select label="Portal access" value={dv.portal_enabled} onChange={set('portal_enabled')} options={[[false, 'Inactive'], [true, 'Active']]} />
          <Select label="Onboarding" value={dv.agreement_first} onChange={set('agreement_first')} options={[[true, 'Agreement approval first'], [false, 'Show selected sections immediately']]} />
          <Multi label="Visible sections" value={dv.portal_sections || []} onChange={set('portal_sections')} options={sections} />
          <Small>Create a Client account in People with their registered email. First OTP sign-in verifies that email. Turning access off blocks existing sessions too. Agreement-first shows agreements until one is accepted.</Small>
        </Group>}
        <Field label="Website" type="url" value={dv.website} onChange={set('website')} />
        <Field label="Internal notes" multiline value={dv.internal_notes} onChange={set('internal_notes')} />
      </>}

      {type === 'project' && <>
        <Select label="Agreement requirement" value={dv.agreement_policy} onChange={set('agreement_policy')} options={[['required', 'Accepted agreement required'], ['existing_signed', 'Existing signed agreement'], ['legacy_exception', 'Legacy client · request exception']]} />
        {dv.agreement_policy === 'existing_signed' && <>
          <Field label="Existing signed document (HTTPS)" type="url" value={dv.existing_agreement_url} onChange={set('existing_agreement_url')} />
          <Field label="Signed date" type="date" value={dv.existing_agreement_date} onChange={set('existing_agreement_date')} />
        </>}
        {dv.agreement_policy === 'legacy_exception' && <Field label="Reason for legacy exception" multiline value={dv.exception_reason} onChange={set('exception_reason')} />}
        <Hint>For a revised agreement, pause the previous WPD before activating its replacement. Set the new scope start date; existing tasks keep their original scope snapshot. The named scope approvers review this policy with your fee and commitments. Changing an active scope returns it to draft and pauses new recurring task generation until approved again.</Hint>
        <Select label="Approved agreement (optional)" value={dv.agreement_id} onChange={set('agreement_id')} options={[[0, 'Manual scope'], ...os.records('agreement').filter(a => a.status === 'accepted').map(a => [a.id, os.clientName(a.client_id) + ' · ' + a.title])]} />
        <Hint>Linking an accepted agreement uses its fee and committed deliverables. Amend the agreement with a new revision when scope changes.</Hint>
        <Two>
          <Select label="Engagement type" value={dv.kind} onChange={set('kind')} options={['project', 'retainer']} />
          <Field label={`Agency fee (${os.currency()})`} type="number" value={dv.fee_minor} onChange={set('fee_minor')} />
          <Field label="Start date" type="date" value={dv.start_date} onChange={set('start_date')} />
          <Field label="End date" type="date" value={dv.end_date} onChange={set('end_date')} />
          <Field label="Budgeted hours" type="number" value={dv.hour_budget} onChange={set('hour_budget')} />
          <Field label="Billing renewal day" type="int" value={dv.renewal_day} onChange={set('renewal_day')} />
        </Two>
        <Field label="Scope of work" multiline value={dv.scope} onChange={set('scope')} />
        <Multi label="Project team" value={dv.members} onChange={set('members')} options={os.teamOptions().slice(1)} hint="Team members can access work in their assigned projects." />
        <H2 size={15}>Monthly deliverables</H2>
        {scopeEditor('+ Add recurring deliverable')}
        <Hint>For retainers only. Quantity becomes monthly unplanned slots. Describe measurable support allowances (hours or requests) in the scope split.</Hint>
      </>}

      {type === 'task' && <>
        <Two>
          <Select label="Work stream" value={dv.channel} onChange={set('channel')} options={CHANNELS.map(x => [x, x])} />
          <Select label="Priority" value={dv.priority} onChange={set('priority')} options={['normal', 'high', 'urgent']} />
        </Two>
        <Select label="Deliverable type" value={dv.deliverable} onChange={set('deliverable')} options={os.deliverableOptions(dv.deliverable).map(x => [x, x])} />
        <Field label="Estimated minutes" type="int" value={dv.estimate_minutes} onChange={set('estimate_minutes')} />
        <Select label="Work category" value={dv.work_kind} onChange={set('work_kind')} options={[['committed', 'Committed in plan'], ['additional_billable', 'Additional · billable'], ['complimentary', 'Additional · complimentary']]} />
        <Two>
          <Field label="Service month" type="month" value={dv.service_month} onChange={set('service_month')} />
          <Field label={'Amount (' + os.currency() + ')'} type="number" value={dv.amount_minor} onChange={set('amount_minor')} />
        </Two>
        <Select label="Invoice" value={dv.invoice_status} onChange={set('invoice_status')} options={[['not_required', 'No invoice needed'], ['to_invoice', 'Needs invoice'], ['invoiced', 'Already invoiced']]} />
        <Field label="Invoice reference" value={dv.invoice_reference} onChange={set('invoice_reference')} />
        <Field label="Additional work / billing note" multiline rows={3} value={dv.billing_note} onChange={set('billing_note')} />
        <Hint>Only billable additional work carries a charge. Complimentary work is tracked separately at zero charge. Invoice status tracks your billing handoff; it does not issue a tax invoice.</Hint>
        <Field label="Brief / description" multiline value={dv.description} onChange={set('description')} />
        <Field label="Review asset link (HTTPS)" type="url" value={dv.asset_url} onChange={set('asset_url')} />
        <Hint>Use a client-accessible Drive or review link. Sending to client review makes this deliverable visible in the portal.</Hint>
      </>}

      {type === 'campaign' && <>
        <Two>
          <Select label="Platform" value={dv.platform} onChange={set('platform')} options={['Meta', 'Google', 'LinkedIn', 'Other'].map(x => [x, x])} />
          <Field label="Objective" value={dv.objective} onChange={set('objective')} />
          <Field label="Ad account ID" value={dv.account_id} onChange={set('account_id')} />
          <Field label="Platform campaign ID" value={dv.external_campaign_id} onChange={set('external_campaign_id')} />
          <Field label="Measurement start" type="date" required value={dv.period_start} onChange={set('period_start')} />
          <Field label="Measurement end" type="date" required value={dv.period_end} onChange={set('period_end')} />
          {['budget_minor', 'spend_minor', 'revenue_minor', 'leads', 'conversions', 'impressions', 'clicks'].map(k => (
            <Field key={k} label={title(k.replace('_minor', '')) + (k.endsWith('_minor') ? ` (${os.currency()})` : '')} type={k.endsWith('_minor') ? 'number' : 'int'} value={dv[k]} onChange={set(k)} />
          ))}
        </Two>
        <Hint>Spend here is a performance metric. Record actual deductions separately in Client funds to preserve the financial ledger.</Hint>
      </>}

      {type === 'agreement' && <>
        <Group title="Prepare from a template">
          <Select label="Agreement type / template" value={dv.template_id} onChange={set('template_id')} options={[['', 'Manual wording'], ...(S.templates || []).filter(t => t.active || t.id === d.template_id).map(t => [t.id, t.title + ' · v' + t.version])]} />
          <Select label="Other party" value={dv.party_type} onChange={set('party_type')} options={['client', 'vendor', 'other']} />
          <Field label="Legal / party name" value={dv.party_name} onChange={set('party_name')} />
          <Field label="Party email" type="email" value={dv.party_email} onChange={set('party_email')} />
          <Two>
            <Field label="Start date" type="date" value={dv.start_date} onChange={set('start_date')} />
            <Field label="End date" type="date" value={dv.end_date} onChange={set('end_date')} />
          </Two>
          <Field label="Party address" multiline rows={3} value={dv.party_address} onChange={set('party_address')} />
          <Field label="Payment schedule / terms" multiline rows={3} value={dv.payment_terms} onChange={set('payment_terms')} />
          <Row style={{ flexWrap: 'wrap' }}>
            <Btn small label="Fill party from client" onPress={fillParty} />
            <Btn small label="Generate terms from template" onPress={renderTemplate} />
          </Row>
          <Small>Fill the scope, commitments and fee below, then generate wording. You can edit the generated terms. Generating again replaces the draft wording after confirmation. Vendor / other-party documents can be reviewed internally and printed; online acceptance uses a linked client portal.</Small>
        </Group>
        <Select label="Engagement type" value={dv.engagement_kind} onChange={set('engagement_kind')} options={['retainer', 'project']} />
        <H2 size={15}>Committed deliverables per month</H2>
        {scopeEditor('+ Add commitment')}
        <Two>
          <Field label="Revision" type="int" value={dv.revision} onChange={set('revision')} />
          <Field label={`Fee (${os.currency()})`} type="number" value={dv.fee_minor} onChange={set('fee_minor')} />
        </Two>
        <Field label="Scope summary" multiline value={dv.scope} onChange={set('scope')} />
        <Field label="Full agreement terms" required multiline rows={10} value={dv.body} onChange={set('body')} />
        <Hint>Sent agreements are locked. Client acceptance records the person, time, version and document hash. It is not a qualified digital signature service.</Hint>
        <Btn icon="doc" label="Preview agreement" onPress={() => openSheet('preview', { key: os.stash({ title: b.title, party: dv.party_name || os.clientName(+b.client_id), body: dv.body }) })} />
      </>}

      {type === 'report' && <>
        <Select label="Report type" value={dv.kind} onChange={set('kind')} options={['monthly', 'project']} />
        <Two>
          <Field label="Period start" type="date" required value={dv.period_start} onChange={set('period_start')} />
          <Field label="Period end" type="date" required value={dv.period_end} onChange={set('period_end')} />
        </Two>
        <Field label="Results & context" multiline value={dv.summary} onChange={set('summary')} />
        <Field label="Next steps" multiline value={dv.next_steps} onChange={set('next_steps')} />
        <Hint>Submitting freezes the delivery and campaign snapshot; publishing shares the approved version and shares the report in the client portal.</Hint>
        <Btn label="Preview delivery evidence" busy={previewing} onPress={previewReport} />
        {snap && <View style={{ gap: 6 }}><H2 size={15}>Current report preview</H2><Small>Snapshot freezes when submitted for approval.</Small><ReportEvidence s={snap} /></View>}
      </>}

      {type === 'connection' && <>
        <Field label="Provider / service" value={dv.provider} onChange={set('provider')} />
        <Field label="Public HTTPS endpoint" type="url" required value={dv.endpoint} onChange={set('endpoint')} />
        <Field label={d.has_secret ? 'Bearer token (leave blank to keep)' : 'Bearer token (optional)'} secure value={dv.secret} onChange={set('secret')} />
        <Field label="Purpose" multiline value={dv.description} onChange={set('description')} />
        <Hint>Testing makes a GET request. Webhook actions send a minimal record summary by POST. Credentials stay on the server.</Hint>
      </>}

      {type === 'automation' && <>
        <Select label="When" value={dv.trigger} onChange={set('trigger')} options={[['record.created', 'A record is created'], ['record.updated', 'A record is updated'], ['status.changed', 'A stage changes'], ['daily.overdue', 'A task is overdue (daily)']]} />
        <Two>
          <Select label="Record type" value={dv.filter_type} onChange={set('filter_type')} options={['task', 'project', 'campaign']} />
          <Select label="Only when status is" value={dv.filter_status} onChange={set('filter_status')} options={[['', 'Any status'], ...uniq([...statusMap.task, ...statusMap.project, ...statusMap.campaign])]} />
        </Two>
        <H2 size={15}>Then do these actions</H2>
        {actions.map((a, i) => {
          const up = patch => setActions(rows => rows.map(x => x.key === a.key ? { ...x, ...patch } : x));
          return (
            <Card key={a.key} style={{ padding: 12, gap: 10, backgroundColor: '#f7f8fa', borderColor: '#eceef1' }}>
              <Row><T w={600} style={{ flex: 1 }}>Action {i + 1}</T><Btn small variant="text" color={C.late} label="Remove" onPress={() => setActions(rows => rows.filter(x => x.key !== a.key))} /></Row>
              <Select label="Action" value={a.type} onChange={v => setActions(rows => rows.map(x => x.key === a.key ? { key: a.key, type: v, ...ACTION_DEFAULTS[v], ...(v === 'webhook' ? { connection_id: os.records('connection')[0]?.id ?? '' } : {}) } : x))} options={['create_task', 'email', 'webhook', 'update_status']} />
              {a.type === 'email' && <>
                <Field label="Recipient email" type="email" required value={a.to ?? ''} onChange={v => up({ to: v })} />
                <Field label="Subject" value={a.subject} onChange={v => up({ subject: v })} />
                <Field label="Message" multiline value={a.message} onChange={v => up({ message: v })} />
              </>}
              {a.type === 'webhook' && <Select label="Connection" value={a.connection_id ?? ''} onChange={v => up({ connection_id: v })} options={os.records('connection').map(c => [c.id, c.title])} />}
              {a.type === 'update_status' && <Select label="New stage" value={a.status ?? ''} onChange={v => up({ status: v })} options={['in_progress', 'internal_review', 'paused']} />}
              {a.type === 'create_task' && <>
                <Field label="Task title" required value={a.title} onChange={v => up({ title: v })} />
                <Field label="Due in days" type="int" value={String(a.days ?? '')} onChange={v => up({ days: v })} />
              </>}
            </Card>
          );
        })}
        <Btn label="+ Add action" onPress={() => { if (actions.length >= 5) save.setError('Use up to five actions.'); else setActions(rows => [...rows, actionRow()]); }} />
        <Hint>Email templates support {'{{title}}'}, {'{{status}}'} and {'{{id}}'}. Actions run in order, retry on failure, and never auto-approve client work.</Hint>
      </>}

      {['project', 'task', 'campaign'].includes(type) && <Check label="Show in the client portal" value={b.visible} onChange={setBase('visible')} />}
      <FormError error={save.error} />
    </Sheet>
  );
}
