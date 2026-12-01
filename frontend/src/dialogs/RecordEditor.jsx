// Create / edit dialog for every record type (edit() in app.js).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { recordPayload, statusMap, title, values } from '../lib/format.js';
import { Area, Btn, Form, FormError, Input, Select, useOS } from '../ui.jsx';
import { ReportEvidence } from '../delivery/Detail.jsx';

const STREAMS_TASK = ['Organic', 'Performance', 'Website', 'Video', 'Design', 'Operations'];
const STREAMS_SCOPE = ['Organic', 'Performance', 'Video', 'Website', 'Design', 'Operations'];
const lineId = () => 'line_' + Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
let rowKey = 0;
const withKey = a => ({ key: ++rowKey, a });

function taskStages(status = 'planned') {
  return [status, ...({ planned: ['in_progress', 'archived'], in_progress: ['internal_review', 'archived'], internal_review: ['changes_requested', 'archived'], internal_approved: [], client_review: ['changes_requested', 'archived'], changes_requested: ['in_progress', 'internal_review', 'archived'], approved: ['published', 'archived'], published: ['archived'], archived: ['planned'] }[status] || [])];
}
const uniq = a => Array.from(new Set(a));

export function ScopeRow({ a, onRemove }) {
  const os = useOS();
  const id = a.id || lineId();
  return (
    <div className="scope-row">
      <input type="hidden" data-scope="id" defaultValue={id} />
      <div className="scope-main">
        <Select label="Deliverable type" name="scope_type" options={os.deliverableOptions(a.title)} value={a.title || 'Social media creative'} data-scope="title" />
        <label>Quantity<input aria-label="Monthly quantity" data-scope="quantity" type="number" min="1" max="100" defaultValue={a.quantity || 1} required /></label>
        <Select label="Stream" name="scope_channel" options={STREAMS_SCOPE} value={a.channel || 'Organic'} data-scope="channel" />
        <label>Minutes each<input aria-label="Estimated minutes" data-scope="estimate_minutes" type="number" min="0" defaultValue={a.estimate_minutes ?? 60} /></label>
        <Btn action="remove-row" cls="icon-button" aria-label="Remove deliverable" onClick={onRemove}>×</Btn>
      </div>
      <label>Components / scope split<textarea data-scope="components" rows="2" placeholder="For Basic SEO: keyword review, on-page checks, monthly report…" defaultValue={a.components || ''}></textarea></label>
    </div>
  );
}

function ActionFields({ a }) {
  const os = useOS();
  switch (a.type) {
    case 'email': return <><Input label="Recipient email" name="a.to" value={a.to || ''} type="email" required /><Input label="Subject" name="a.subject" value={a.subject || 'Onespace: {{title}}'} /><Area label="Message" name="a.message" value={a.message || '{{title}} is now {{status}}.'} /></>;
    case 'webhook': return <Select label="Connection" name="a.connection_id" options={os.records('connection').map(c => [c.id, c.title])} value={a.connection_id} />;
    case 'update_status': return <Select label="New stage" name="a.status" options={['in_progress', 'internal_review', 'paused']} value={a.status} />;
    default: return <><Input label="Task title" name="a.title" value={a.title || 'Follow up'} required /><Input label="Due in days" name="a.days" value={a.days ?? 1} type="number" min="0" max="365" /></>;
  }
}

function ActionRow({ a, onChange, onRemove }) {
  return (
    <div className="action-row">
      <Select label="Action" name="action_type" options={['create_task', 'email', 'webhook', 'update_status']} value={a.type} onChange={e => onChange({ type: e.target.value })} />
      <div className="action-fields" key={a.type}><ActionFields a={a} /></div>
      <Btn action="remove-row" cls="text-button" onClick={onRemove}>Remove</Btn>
    </div>
  );
}

function AgreementFields({ d, onFillParty, onRender }) {
  const os = useOS();
  return (
    <fieldset><legend>Prepare from a template</legend>
      <Select label="Agreement type / template" name="d.template_id" options={[['', 'Manual wording'], ...(os.S.templates || []).filter(t => t.active || t.id === d.template_id).map(t => [t.id, t.title + ' · v' + t.version])]} value={d.template_id || ''} />
      <input type="hidden" name="d.template_version" defaultValue={d.template_version || ''} />
      <div className="form-grid">
        <Select label="Other party" name="d.party_type" options={['client', 'vendor', 'other']} value={d.party_type || 'client'} />
        <Input label="Legal / party name" name="d.party_name" value={d.party_name || ''} />
        <Input label="Party email" name="d.party_email" value={d.party_email || ''} type="email" />
        <Input label="Start date" name="d.start_date" value={d.start_date || os.today()} type="date" />
        <Input label="End date" name="d.end_date" value={d.end_date || ''} type="date" />
      </div>
      <Area label="Party address" name="d.party_address" value={d.party_address || ''} />
      <Area label="Payment schedule / terms" name="d.payment_terms" value={d.payment_terms || ''} />
      <Btn action="fill-party" onClick={onFillParty}>Fill party details from client</Btn>{' '}
      <Btn action="render-template" onClick={onRender}>Generate terms from template</Btn>
      <p className="hint">Fill the scope, commitments and fee below, then generate wording. You can edit the generated terms. Generating again replaces the draft wording after confirmation. Vendor / other-party documents can be reviewed internally and printed; online acceptance uses a linked client portal.</p>
    </fieldset>
  );
}

export function RecordEditor({ type, r = null, defaults = {} }) {
  const os = useOS(), S = os.S;
  const d = r?.data || {}, v = (k, f = '') => d[k] ?? f;
  const [scopeRows, setScopeRows] = useState(() => (v('monthly_deliverables', []) || []).map(withKey));
  const [actionRows, setActionRows] = useState(() => (v('actions', [{ type: 'create_task', title: 'Follow up', days: 1 }]) || []).map(withKey));
  const [reportSnap, setReportSnap] = useState(null);
  const scopeEditor = label => <>
    <div id="scope-rows">{scopeRows.map(row => <ScopeRow key={row.key} a={row.a} onRemove={() => setScopeRows(rows => rows.filter(x => x.key !== row.key))} />)}</div>
    <Btn action="add-scope" onClick={() => setScopeRows(rows => [...rows, withKey({})])}>{label}</Btn>
  </>;
  const form = () => document.querySelector('#record-form');

  function fillParty() {
    const f = form(), rec = os.record(f.querySelector('[name="client_id"]').value);
    if (!rec) { os.toast('Select a client first.', true); return; }
    f.querySelector('[name="d.party_name"]').value = rec.data.company || rec.title;
    f.querySelector('[name="d.party_email"]').value = rec.data.email || '';
  }
  async function renderTemplate() {
    try {
      const f = form(), raw = values(f), terms = f.querySelector('[name="d.body"]');
      if (terms.value && !window.confirm('Replace the current draft wording with this template?')) return;
      const vars = { agency_name: S.settings.agency, party_name: raw['d.party_name'], party_address: raw['d.party_address'], party_email: raw['d.party_email'], start_date: raw['d.start_date'], end_date: raw['d.end_date'], service_scope: raw['d.scope'], fee: os.money(Math.round(Number(raw['d.fee_minor'] || 0) * 100)), payment_terms: raw['d.payment_terms'], deliverables: recordPayload(f).data.monthly_deliverables.map(l => `${l.quantity} × ${l.title}${l.components ? ' — ' + l.components : ''}`).join('\n') };
      const result = await api('templates/render', { id: raw['d.template_id'], variables: vars });
      terms.value = result.body;
      f.querySelector('[name="d.template_version"]').value = result.template_version;
      os.toast('Terms filled. Review and edit before submission.');
    } catch (e) { os.toast(e.message, true); }
  }
  function previewAgreement() {
    const b = recordPayload(form());
    os.openPreview({ title: b.title, party: b.data.party_name || os.clientName(+b.client_id), body: b.data.body });
  }
  async function previewReport(e) {
    const el = e.currentTarget;
    el.disabled = true;
    try {
      const b = recordPayload(form());
      setReportSnap(await api('delivery/report-preview', { ...b.data, client_id: b.client_id, project_id: b.project_id }));
    } catch (err) { os.toast(err.message, true); }
    finally { el.disabled = false; }
  }

  const statusOptions = type === 'task' ? (r ? (r.data.delivery ? taskStages(r.status).filter(x => x !== 'published') : taskStages(r.status)) : ['planned'])
    : type === 'project' ? (r ? [r.status, ...(['active', 'paused'].includes(r.status) ? ['paused', 'completed'] : [])] : ['draft'])
      : ['agreement', 'report'].includes(type) ? [r?.status || 'draft'] : statusMap[type] || [];
  const sections = v('portal_sections', ['agreement', 'task', 'report']) || [];
  const members = (v('members', []) || []).map(Number);

  return (
    <Form id="record-form" data-type={type} data-id={r?.id || 0} data-version={r?.version || 0} onSubmit={async f => {
      await api('records' + (+f.dataset.id ? '/' + f.dataset.id : ''), recordPayload(f));
      os.closeDialog(); await os.refresh(); os.toast('Saved successfully.');
    }}>
      <div className="form-content">
        <Input label={type === 'client' ? 'Client name' : 'Title'} name="title" value={r?.title || ''} required maxLength={240} />
        {!['client', 'connection', 'automation'].includes(type) && <div className="form-grid">
          <Select label="Client" name="client_id" options={type === 'agreement' ? [['', 'Choose client or other party'], [0, 'Vendor / other party (no client portal)'], ...os.clientsOptions().slice(1)] : os.clientsOptions()} value={r?.client_id || defaults.client_id || ''} required={type !== 'agreement'} />
          {type !== 'project' && <Select label="Engagement (optional)" name="project_id" options={[[0, 'No engagement'], ...os.records('project').map(p => [p.id, `${os.clientName(p.client_id)} · ${p.title}`])]} value={r?.project_id || 0} />}
        </div>}
        {['project', 'task', 'campaign'].includes(type) && <div className="form-grid">
          <Select label="Owner" name="assigned_to" options={os.teamOptions()} value={r?.assigned_to || 0} />
          <Input label="Due date" name="due_date" value={r?.due_date || ''} type="date" />
        </div>}
        <Select label="Status" name="status" options={uniq(statusOptions)} value={r?.status || statusMap[type][0]} />

        {type === 'client' && <>
          <div className="form-grid">
            <Input label="Company / legal name" name="d.company" value={v('company')} />
            <Input label="Contact name" name="d.contact" value={v('contact')} />
            <Input label="Email" name="d.email" value={v('email')} type="email" />
            <Input label="Phone" name="d.phone" value={v('phone')} type="tel" />
          </div>
          <Input label="GST / tax ID (optional)" name="d.tax_id" value={v('tax_id')} />
          <p className="hint">Email, mobile and tax ID must be unique, including archived clients. Use country codes; 10-digit mobile numbers default to India (+91).</p>
          {S.permissions.team && <fieldset><legend>Client portal</legend>
            <Select label="Portal access" name="d.portal_enabled" options={[[false, 'Inactive'], [true, 'Active']]} value={v('portal_enabled', false)} />
            <Select label="Onboarding" name="d.agreement_first" options={[[true, 'Agreement approval first'], [false, 'Show selected sections immediately']]} value={v('agreement_first', true)} />
            <label>Visible sections<select name="d.portal_sections" multiple size="6" defaultValue={sections}>
              {[['agreement', 'Agreements'], ['project', 'Projects & scope'], ['task', 'Delivery & approvals'], ['campaign', 'Performance'], ['report', 'Reports'], ['funds', 'Client funds']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
            <p className="hint">Create a Client account in People with their registered email. First OTP sign-in verifies that email. Turning access off blocks existing sessions too. Agreement-first shows agreements until one is accepted.</p>
          </fieldset>}
          <Input label="Website" name="d.website" value={v('website')} type="url" />
          <Area label="Internal notes" name="d.internal_notes" value={v('internal_notes')} />
        </>}

        {type === 'project' && <>
          <Select label="Agreement requirement" name="d.agreement_policy" options={[['required', 'Accepted agreement required'], ['existing_signed', 'Existing signed agreement'], ['legacy_exception', 'Legacy client · request exception']]} value={v('agreement_policy', 'required')} />
          <div className="form-grid">
            <Input label="Existing signed document (HTTPS)" name="d.existing_agreement_url" value={v('existing_agreement_url')} type="url" />
            <Input label="Signed date" name="d.existing_agreement_date" value={v('existing_agreement_date')} type="date" />
          </div>
          <Area label="Reason for legacy exception" name="d.exception_reason" value={v('exception_reason')} />
          <p className="hint">For a revised agreement, pause the previous WPD before activating its replacement. Set the new scope start date; existing tasks keep their original scope snapshot. The named scope approvers review this policy with your fee and commitments. Changing an active scope returns it to draft and pauses new recurring task generation until approved again.</p>
          <Select label="Approved agreement (optional)" name="d.agreement_id" options={[[0, 'Manual scope'], ...os.records('agreement').filter(a => a.status === 'accepted').map(a => [a.id, os.clientName(a.client_id) + ' · ' + a.title])]} value={v('agreement_id', 0)} />
          <p className="hint">Linking an accepted agreement uses its fee and committed deliverables. Amend the agreement with a new revision when scope changes.</p>
          <div className="form-grid">
            <Select label="Engagement type" name="d.kind" options={['project', 'retainer']} value={v('kind', 'project')} />
            <Input label={`Agency fee (${os.currency()})`} name="d.fee_minor" value={v('fee_minor', 0) / 100} type="number" min="0" step="0.01" />
            <Input label="Start date" name="d.start_date" value={v('start_date', os.today())} type="date" />
            <Input label="End date" name="d.end_date" value={v('end_date')} type="date" />
            <Input label="Budgeted hours" name="d.hour_budget" value={v('hour_budget', 0)} type="number" min="0" step="0.5" />
            <Input label="Billing renewal day (reference)" name="d.renewal_day" value={v('renewal_day', 1)} type="number" min="1" max="28" />
          </div>
          <Area label="Scope of work" name="d.scope" value={v('scope')} />
          <label>Project team<select name="d.members" multiple size="4" defaultValue={members.map(String)}>
            {os.teamOptions().slice(1).map(([id, n]) => <option key={id} value={String(id)}>{n}</option>)}
          </select><small>Team members can access work in their assigned projects.</small></label>
          <label>Monthly deliverables</label>
          {scopeEditor('+ Add recurring deliverable')}
          <p className="hint">For retainers only. Quantity becomes monthly unplanned slots. Describe measurable support allowances (hours or requests) in the scope split.</p>
        </>}

        {type === 'task' && <>
          <div className="form-grid">
            <Select label="Work stream" name="d.channel" options={STREAMS_TASK} value={v('channel', 'Organic')} />
            <Select label="Priority" name="d.priority" options={['normal', 'high', 'urgent']} value={v('priority', 'normal')} />
            <Select label="Deliverable type" name="d.deliverable" options={os.deliverableOptions(v('deliverable'))} value={v('deliverable', 'Social media creative')} />
            <Input label="Estimated minutes" name="d.estimate_minutes" value={v('estimate_minutes', 60)} type="number" min="0" />
          </div>
          <Select label="Work category" name="d.work_kind" options={[['committed', 'Committed in plan'], ['additional_billable', 'Additional · billable'], ['complimentary', 'Additional · complimentary']]} value={v('work_kind', 'committed')} />
          <div className="form-grid">
            <Input label="Service month" name="d.service_month" value={v('service_month', os.today().slice(0, 7))} type="month" />
            <Input label={'Additional work amount (' + os.currency() + ')'} name="d.amount_minor" value={v('amount_minor', 0) / 100} type="number" min="0" step="0.01" />
            <Select label="Invoice" name="d.invoice_status" options={[['not_required', 'No invoice needed'], ['to_invoice', 'Needs invoice'], ['invoiced', 'Already invoiced']]} value={v('invoice_status', 'not_required')} />
            <Input label="Invoice reference" name="d.invoice_reference" value={v('invoice_reference')} />
          </div>
          <Area label="Additional work / billing note" name="d.billing_note" value={v('billing_note')} />
          <p className="hint">Only billable additional work carries a charge. Complimentary work is tracked separately at zero charge. Invoice status tracks your billing handoff; it does not issue a tax invoice.</p>
          <Area label="Brief / description" name="d.description" value={v('description')} />
          <Input label="Review asset link (HTTPS)" name="d.asset_url" value={v('asset_url')} type="url" />
          <p className="hint">Use a client-accessible Drive or review link. Sending to client review makes this deliverable visible in the portal.</p>
        </>}

        {type === 'campaign' && <>
          <div className="form-grid">
            <Select label="Platform" name="d.platform" options={['Meta', 'Google', 'LinkedIn', 'Other']} value={v('platform', 'Meta')} />
            <Input label="Objective" name="d.objective" value={v('objective')} />
            <Input label="Ad account ID" name="d.account_id" value={v('account_id')} />
            <Input label="Platform campaign ID" name="d.external_campaign_id" value={v('external_campaign_id')} />
            <Input label="Measurement start" name="d.period_start" value={v('period_start', os.today())} type="date" required />
            <Input label="Measurement end" name="d.period_end" value={v('period_end', os.today())} type="date" required />
            {['budget_minor', 'spend_minor', 'revenue_minor', 'leads', 'conversions', 'impressions', 'clicks'].map(k => (
              <Input key={k} label={title(k.replace('_minor', '')) + (k.endsWith('_minor') ? ` (${os.currency()})` : '')} name={'d.' + k} value={v(k, 0) / (k.endsWith('_minor') ? 100 : 1)} type="number" min="0" step={k.endsWith('_minor') ? '0.01' : '1'} />
            ))}
          </div>
          <p className="hint">Spend here is a performance metric. Record actual deductions separately in Client funds to preserve the financial ledger.</p>
        </>}

        {type === 'agreement' && <>
          <AgreementFields d={d} onFillParty={fillParty} onRender={renderTemplate} />
          <Select label="Engagement type" name="d.engagement_kind" options={['retainer', 'project']} value={v('engagement_kind', 'retainer')} />
          <h3>Committed deliverables per month</h3>
          {scopeEditor('+ Add commitment')}
          <div className="form-grid">
            <Input label="Revision" name="d.revision" value={v('revision', 1)} type="number" min="1" />
            <Input label={`Fee (${os.currency()})`} name="d.fee_minor" value={v('fee_minor', 0) / 100} type="number" min="0" step="0.01" />
          </div>
          <Area label="Scope summary" name="d.scope" value={v('scope')} />
          <Area label="Full agreement terms" name="d.body" value={v('body')} required />
          <p className="hint">Sent agreements are locked. Client acceptance records the person, time, version and document hash. It is not a qualified digital signature service.</p>
          <Btn action="agreement-preview" onClick={previewAgreement}>Preview agreement</Btn>
        </>}

        {type === 'report' && <>
          <div className="form-grid">
            <Select label="Report type" name="d.kind" options={['monthly', 'project']} value={v('kind', 'monthly')} />
            <Input label="Period start" name="d.period_start" value={v('period_start', os.today().slice(0, 8) + '01')} type="date" required />
            <Input label="Period end" name="d.period_end" value={v('period_end', os.today())} type="date" required />
          </div>
          <Area label="Results & context" name="d.summary" value={v('summary')} />
          <Area label="Next steps" name="d.next_steps" value={v('next_steps')} />
          <p className="hint">Submitting freezes the delivery and campaign snapshot; publishing shares the approved version and shares the report in the client portal.</p>
          <Btn action="report-preview" onClick={previewReport}>Preview delivery evidence</Btn>
        </>}

        {type === 'connection' && <>
          <Input label="Provider / service" name="d.provider" value={v('provider', 'Custom webhook')} />
          <Input label="Public HTTPS endpoint" name="d.endpoint" value={v('endpoint')} type="url" required />
          <Input label={v('has_secret') ? 'Bearer token (leave blank to keep)' : 'Bearer token (optional)'} name="d.secret" value="" type="password" autoComplete="new-password" />
          <Area label="Purpose" name="d.description" value={v('description')} />
          <p className="hint">Testing makes a GET request. Webhook actions send a minimal record summary by POST. Credentials stay on the server.</p>
        </>}

        {type === 'automation' && <>
          <div className="form-grid">
            <Select label="When" name="d.trigger" options={[['record.created', 'A record is created'], ['record.updated', 'A record is updated'], ['status.changed', 'A stage changes'], ['daily.overdue', 'A task is overdue (daily)']]} value={v('trigger', 'status.changed')} />
            <Select label="Record type" name="d.filter_type" options={['task', 'project', 'campaign']} value={v('filter_type', 'task')} />
            <Select label="Only when status is" name="d.filter_status" options={[['', 'Any status'], ...Array.from(new Set([...statusMap.task, ...statusMap.project, ...statusMap.campaign]))]} value={v('filter_status')} />
          </div>
          <label>Then do these actions</label>
          <div id="action-rows">{actionRows.map(row => (
            <ActionRow key={row.key} a={row.a} onChange={a => setActionRows(rows => rows.map(x => x.key === row.key ? { ...x, a } : x))} onRemove={() => setActionRows(rows => rows.filter(x => x.key !== row.key))} />
          ))}</div>
          <Btn action="add-action" onClick={() => { if (actionRows.length >= 5) os.toast('Use up to five actions.', true); else setActionRows(rows => [...rows, withKey({ type: 'create_task', title: 'Follow up', days: 1 })]); }}>+ Add action</Btn>
          <p className="hint">Email templates support {'{{title}}'}, {'{{status}}'} and {'{{id}}'}. Actions run in order, retry on failure, and never auto-approve client work.</p>
        </>}

        {['project', 'task', 'campaign'].includes(type) && <label className="check-label"><input type="checkbox" name="visible" defaultChecked={!!r?.visible} /> Show in the client portal</label>}
        <FormError />
        {reportSnap && <div id="report-preview-content"><h3>Current report preview</h3><p className="hint">Snapshot freezes when submitted for approval.</p><ReportEvidence s={reportSnap} /></div>}
      </div>
      <div className="form-footer">
        <Btn action="close" onClick={os.closeDialog}>Cancel</Btn>
        <button className="button primary" type="submit">Save {title(type).toLowerCase()}</button>
      </div>
    </Form>
  );
}
